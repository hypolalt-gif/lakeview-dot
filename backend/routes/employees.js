const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { getSetting } = require('../services/settingsService');
const { broadcast } = require('../services/realtime');
const {
  verifyToken,
  verifyBotOrToken,
  requireEmployee,
  requireManagement
} = require('../middleware/auth');

const router = express.Router();

function nextEmployeeId() {
  const prefix = getSetting('employee_id_prefix', 'LVDOT');
  const count = db.prepare('SELECT count(*) as c FROM employees').get().c;
  let num = count + 1;
  while (true) {
    const candidate = `${prefix}-${String(num).padStart(4, '0')}`;
    const exists = db.prepare('SELECT id FROM employees WHERE employee_id = ?').get(candidate);
    if (!exists) return candidate;
    num++;
  }
}

function nextCallsign(division = 'DOT') {
  const prefix = getSetting('callsign_prefix', 'LV');
  const count = db.prepare('SELECT count(*) as c FROM employees').get().c;
  return `${prefix}-${division}-${String(count + 100)}`;
}

// Get own full profile + records (Employee self-service)
router.get('/me', verifyToken, requireEmployee, (req, res) => {
  try {
    const empId = req.employee.id;
    const supervisor = req.employee.supervisor_id
      ? db.prepare('SELECT id, employee_id, display_name, rank, callsign FROM employees WHERE id = ?').get(req.employee.supervisor_id)
      : null;
    const certifications = db.prepare('SELECT * FROM certifications WHERE employee_id = ? ORDER BY issued_at DESC').all(empId);
    const promotions = db.prepare('SELECT * FROM employee_ranks WHERE employee_id = ? ORDER BY created_at DESC').all(empId);
    const divisions = db.prepare('SELECT * FROM employee_division_memberships WHERE employee_id = ?').all(empId);
    const assignments = db.prepare('SELECT * FROM assignments WHERE assigned_to = ? ORDER BY created_at DESC LIMIT 20').all(empId);
    const history = db.prepare('SELECT * FROM employee_history WHERE employee_id = ? ORDER BY created_at DESC LIMIT 30').all(empId);

    // Only return disciplinary history if authorized (own finalized records or OOS)
    const disciplinary = db.prepare(`
      SELECT action_id, action_type, reason, status, finalized_at, created_at
      FROM disciplinary_actions
      WHERE employee_id = ? AND status IN ('Approved', 'Executed')
      ORDER BY created_at DESC
    `).all(empId);

    res.json({
      employee: req.employee,
      supervisor,
      certifications,
      promotions,
      divisions,
      assignments,
      history,
      disciplinary
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update permitted personal fields only (never rank, hours, status, or permissions)
router.patch('/me', verifyToken, requireEmployee, (req, res) => {
  try {
    const robloxUsername = sanitizeString(req.body.roblox_username, 64);
    const displayName = sanitizeString(req.body.display_name, 80);

    const prev = { roblox_username: req.employee.roblox_username, display_name: req.employee.display_name };
    db.prepare(`
      UPDATE employees
      SET roblox_username = COALESCE(NULLIF(?, ''), roblox_username),
          display_name = COALESCE(NULLIF(?, ''), display_name),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(robloxUsername, displayName, req.employee.id);

    const updated = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.employee.id);
    logAudit({
      actionType: 'EMPLOYEE_SELF_UPDATE',
      actorId: req.employee.id,
      actorDiscordId: req.user.discord_id,
      actorName: req.employee.display_name,
      targetEmployeeId: req.employee.id,
      previousValue: prev,
      newValue: { roblox_username: updated.roblox_username, display_name: updated.display_name },
      source: 'website'
    });

    res.json({ employee: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Directory & Search (Employees can see basic roster; Management sees full details)
router.get('/', verifyBotOrToken, (req, res) => {
  try {
    if (!req.isBotRequest && !req.employee && !req.permissions?.isManagement && !req.permissions?.isAdmin) {
      return res.status(403).json({ error: 'Employee or Management access required' });
    }

    const { q, rank, division, status, onDuty } = req.query;
    let sql = `
      SELECT e.*, s.display_name as supervisor_name
      FROM employees e
      LEFT JOIN employees s ON e.supervisor_id = s.id
      WHERE e.employee_id != 'SYS'
    `;
    const params = [];

    if (q) {
      sql += ` AND (lower(e.display_name) LIKE ? OR lower(e.employee_id) LIKE ? OR lower(COALESCE(e.callsign,'')) LIKE ? OR lower(COALESCE(e.discord_username,'')) LIKE ? OR e.discord_id = ?)`;
      const like = `%${String(q).toLowerCase()}%`;
      params.push(like, like, like, like, String(q));
    }
    if (rank) {
      sql += ` AND e.rank = ?`;
      params.push(rank);
    }
    if (division) {
      sql += ` AND e.division = ?`;
      params.push(division);
    }
    if (status) {
      sql += ` AND e.status = ?`;
      params.push(status);
    }
    if (onDuty === '1' || onDuty === 'true') {
      sql += ` AND e.is_on_duty = 1`;
    }
    if (!req.permissions?.isOOS) {
      sql += `
        AND COALESCE(e.is_oos, 0) = 0
        AND COALESCE(e.division, '') != 'OOS'
        AND NOT EXISTS (
          SELECT 1 FROM employee_division_memberships m
          WHERE m.employee_id = e.id AND m.division_code = 'OOS'
        )
      `;
    }

    sql += ` ORDER BY e.is_on_duty DESC, e.display_name ASC`;
    const rows = db.prepare(sql).all(...params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Lookup single employee by id, employee_id, or discord_id
router.get('/:identifier', verifyBotOrToken, (req, res) => {
  try {
    const idf = req.params.identifier;
    const emp = db.prepare(`
      SELECT e.*, s.display_name as supervisor_name
      FROM employees e
      LEFT JOIN employees s ON e.supervisor_id = s.id
      WHERE e.id = ? OR e.employee_id = ? OR e.discord_id = ?
    `).get(idf, idf, idf);

    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    const hasOosMembership = db.prepare(`
      SELECT 1 FROM employee_division_memberships
      WHERE employee_id = ? AND division_code = 'OOS'
    `).get(emp.id);
    if (
      !req.permissions?.isOOS &&
      (emp.is_oos || emp.division === 'OOS' || hasOosMembership)
    ) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    const isSelf = req.employee && req.employee.id === emp.id;
    const canViewFull = isSelf || req.permissions?.isManagement || req.permissions?.isOOS || req.permissions?.isFTO;
    if (!canViewFull) return res.status(403).json({ error: 'Unauthorized' });

    const rankHistory = db.prepare('SELECT * FROM employee_ranks WHERE employee_id = ? ORDER BY created_at DESC').all(emp.id);
    const divisionHistory = db.prepare('SELECT * FROM employee_divisions WHERE employee_id = ? ORDER BY created_at DESC').all(emp.id);
    const callsignHistory = db.prepare('SELECT * FROM employee_callsigns WHERE employee_id = ? ORDER BY assigned_at DESC').all(emp.id);
    const assignments = db.prepare('SELECT * FROM assignments WHERE assigned_to = ? ORDER BY created_at DESC LIMIT 20').all(emp.id);
    const certifications = db.prepare('SELECT * FROM certifications WHERE employee_id = ? ORDER BY issued_at DESC').all(emp.id);
    const training = db.prepare('SELECT * FROM training_records WHERE trainee_employee_id = ? ORDER BY started_at DESC').all(emp.id);
    const loaHistory = db.prepare('SELECT * FROM loa_requests WHERE employee_id = ? ORDER BY created_at DESC').all(emp.id);
    const history = db.prepare('SELECT * FROM employee_history WHERE employee_id = ? ORDER BY created_at DESC LIMIT 50').all(emp.id);

    // Only OOS or Deputy/Director can view full disciplinary history
    let disciplinary = [];
    if (req.permissions?.isOOS) {
      disciplinary = db.prepare('SELECT * FROM disciplinary_actions WHERE employee_id = ? ORDER BY created_at DESC').all(emp.id);
    }

    res.json({
      employee: emp,
      rankHistory,
      divisionHistory,
      callsignHistory,
      assignments,
      certifications,
      training,
      loaHistory,
      history,
      disciplinary
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Hire / Create Employee (Management+)
router.post('/', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const {
      discordId,
      discordUsername,
      robloxUsername,
      displayName,
      callsign,
      rank = 'Probationary',
      division = 'HOD',
      supervisorId,
      notes,
      isOos = false,
      isFto = false
    } = req.body;

    if ((isOos || String(division).toUpperCase() === 'OOS') && !req.permissions?.isOOSLead) {
      return res.status(403).json({ error: 'Only OOS Lead Agent or Department Oversight may enroll OOS members.' });
    }

    if (!displayName) {
      return res.status(400).json({ error: 'displayName is required' });
    }
    if (discordId) {
      const existing = db.prepare('SELECT id FROM employees WHERE discord_id = ?').get(discordId);
      if (existing) return res.status(409).json({ error: 'An employee with this Discord ID already exists.' });
    }

    const employeeId = req.body.employeeId ? sanitizeString(req.body.employeeId, 32) : nextEmployeeId();
    const finalCallsign = callsign ? sanitizeString(callsign, 32) : nextCallsign(division);

    const rankRow = db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(rank);
    const isMgmtFlag = rankRow?.is_management ? 1 : 0;
    const isExecFlag = rankRow?.is_executive ? 1 : 0;

    const info = db.prepare(`
      INSERT INTO employees (
        employee_id, discord_id, discord_username, roblox_username, display_name,
        callsign, rank, division, status, training_status, supervisor_id, notes,
        is_oos, is_fto, is_management, is_executive
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      employeeId,
      discordId || null,
      discordUsername || null,
      robloxUsername || null,
      sanitizeString(displayName, 80),
      finalCallsign,
      rank,
      division,
      rank === 'Probationary' ? 'In Progress' : 'Completed',
      supervisorId || null,
      notes || null,
      isOos ? 1 : 0,
      isFto || division === 'FTO' ? 1 : 0,
      isMgmtFlag,
      isExecFlag
    );

    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(info.lastInsertRowid);

    db.prepare(`INSERT INTO employee_division_memberships (employee_id, division_code, is_primary, assigned_by) VALUES (?, ?, 1, ?)`)
      .run(emp.id, division, req.employee?.id || null);

    db.prepare(`INSERT INTO employee_callsigns (employee_id, callsign, assigned_by, is_active) VALUES (?, ?, ?, 1)`)
      .run(emp.id, finalCallsign, req.employee?.id || null);

    db.prepare(`INSERT INTO employee_history (history_id, employee_id, change_type, new_value, reason, changed_by, source) VALUES (?, ?, 'HIRED', ?, 'Initial hire', ?, ?)`)
      .run(generateId('HIS'), emp.id, JSON.stringify({ rank, division, employeeId, callsign: finalCallsign }), req.employee?.id || null, req.authSource || 'website');

    // Link existing user if discordId matches
    if (discordId) {
      const user = db.prepare('SELECT id FROM users WHERE discord_id = ?').get(discordId);
      if (user) {
        db.prepare('UPDATE employees SET user_id = ? WHERE id = ?').run(user.id, emp.id);
      }
      await enqueueAndDispatch('SYNC_RANK_ROLE', {
        discordId,
        oldRank: null,
        newRank: rank,
        displayName: emp.display_name
      }, { actorId: req.employee?.id, actorName: req.employee?.display_name || 'Management' });
    }

    logAudit({
      actionType: 'EMPLOYEE_CREATED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      newValue: { employeeId: emp.employee_id, rank, division, callsign: finalCallsign },
      source: req.authSource || 'website',
      relatedRecordId: emp.employee_id
    });

    broadcast('employee:updated', { action: 'created', employeeId: emp.employee_id });
    res.status(201).json({ employee: emp });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Edit Employee general fields (callsign, supervisor, roblox_username, display_name, notes, flags)
router.patch('/:identifier', verifyBotOrToken, (req, res) => {
  try {
    if (!req.permissions?.isManagement && !req.permissions?.isOOSLead) {
      return res.status(403).json({ error: 'Management or OOS leadership authorization required.' });
    }
    if (
      !req.permissions?.isManagement &&
      Object.keys(req.body).some(key => !['is_oos', 'oos_role'].includes(key))
    ) {
      return res.status(403).json({ error: 'OOS leadership may only modify OOS membership through this endpoint.' });
    }

    const idf = req.params.identifier;
    const emp = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(idf, idf, idf);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const {
      display_name,
      roblox_username,
      callsign,
      supervisor_id,
      notes,
      training_status,
      is_fto,
      is_oos,
      oos_role
    } = req.body;

    // Only Director / Executive / Lead OOS can grant OOS access!
    let nextIsOos = emp.is_oos;
    let nextOosRole = emp.oos_role;
    if (typeof is_oos !== 'undefined' || typeof oos_role !== 'undefined') {
      if (!req.permissions?.isOOSLead) {
        return res.status(403).json({ error: 'Only OOS Lead Agent or Department Oversight can modify OOS membership.' });
      }
      if (typeof is_oos !== 'undefined') nextIsOos = is_oos ? 1 : 0;
      if (typeof oos_role !== 'undefined') {
        const validOosRoles = [
          'Trainee Agent', 'Agent', 'Senior Agent', 'Supervisory Agent',
          'Supervisor', 'Lead Agent', 'Department Oversight'
        ];
        if (oos_role && !validOosRoles.includes(oos_role)) {
          return res.status(400).json({ error: `Invalid OOS role. Allowed: ${validOosRoles.join(', ')}` });
        }
        nextOosRole = oos_role || null;
      }
    }

    db.prepare(`
      UPDATE employees SET
        display_name = COALESCE(?, display_name),
        roblox_username = COALESCE(?, roblox_username),
        callsign = COALESCE(?, callsign),
        supervisor_id = ?,
        notes = COALESCE(?, notes),
        training_status = COALESCE(?, training_status),
        is_fto = COALESCE(?, is_fto),
        is_oos = ?,
        oos_role = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      display_name ?? null,
      roblox_username ?? null,
      callsign ?? null,
      supervisor_id !== undefined ? supervisor_id : emp.supervisor_id,
      notes ?? null,
      training_status ?? null,
      typeof is_fto !== 'undefined' ? (is_fto ? 1 : 0) : null,
      nextIsOos,
      nextOosRole,
      emp.id
    );

    if (callsign && callsign !== emp.callsign) {
      db.prepare('UPDATE employee_callsigns SET is_active = 0 WHERE employee_id = ?').run(emp.id);
      db.prepare('INSERT INTO employee_callsigns (employee_id, callsign, assigned_by, is_active) VALUES (?, ?, ?, 1)')
        .run(emp.id, callsign, req.employee?.id || null);
    }

    const updated = db.prepare('SELECT * FROM employees WHERE id = ?').get(emp.id);
    logAudit({
      actionType: 'EMPLOYEE_EDITED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      previousValue: { display_name: emp.display_name, callsign: emp.callsign, supervisor_id: emp.supervisor_id },
      newValue: { display_name: updated.display_name, callsign: updated.callsign, supervisor_id: updated.supervisor_id },
      source: req.authSource || 'website',
      relatedRecordId: emp.employee_id
    });

    broadcast('employee:updated', { action: 'edited', employeeId: emp.employee_id });
    res.json({ employee: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Change Rank (Promote / Demote) -> DB + History + Audit + Notification + Discord Role Sync
router.post('/:identifier/rank', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const idf = req.params.identifier;
    const { newRank, reason } = req.body;
    const emp = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(idf, idf, idf);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    if (!newRank) return res.status(400).json({ error: 'newRank is required' });

    const newRankDef = db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(newRank);
    const oldRankDef = db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(emp.rank);

    // Prevent regular management from promoting someone to Executive/Director
    if (newRankDef?.is_executive && !req.permissions?.isExecutive && !req.permissions?.isDirector) {
      return res.status(403).json({ error: 'Only Executive Command can assign Executive or Director ranks.' });
    }

    const oldRank = emp.rank;
    const isPromotion = (newRankDef?.level || 0) >= (oldRankDef?.level || 0);

    db.prepare(`
      UPDATE employees SET
        rank = ?,
        is_management = ?,
        is_executive = ?,
        is_deputy = ?,
        is_director = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      newRank,
      newRankDef?.is_management ? 1 : 0,
      newRankDef?.is_executive ? 1 : 0,
      newRank === 'Deputy Director' ? 1 : 0,
      newRank === 'Director' ? 1 : 0,
      emp.id
    );

    db.prepare(`INSERT INTO employee_ranks (employee_id, old_rank, new_rank, changed_by, reason) VALUES (?, ?, ?, ?, ?)`)
      .run(emp.id, oldRank, newRank, req.employee?.id || null, reason || null);

    db.prepare(`INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, new_value, reason, changed_by, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(generateId('HIS'), emp.id, isPromotion ? 'PROMOTION' : 'DEMOTION', oldRank, newRank, reason || null, req.employee?.id || null, req.authSource || 'website');

    logAudit({
      actionType: isPromotion ? 'EMPLOYEE_PROMOTED' : 'EMPLOYEE_DEMOTED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      previousValue: oldRank,
      newValue: newRank,
      reason: reason || null,
      source: req.authSource || 'website',
      relatedRecordId: emp.employee_id
    });

    createNotification({
      recipientEmployeeId: emp.id,
      recipientDiscordId: emp.discord_id,
      category: 'rank',
      title: `Rank Updated: ${newRank}`,
      message: `Your rank was updated from ${oldRank} to ${newRank}.${reason ? ` Reason: ${reason}` : ''}`,
      link: '/portal/profile'
    });

    let syncResult = null;
    if (emp.discord_id) {
      syncResult = await enqueueAndDispatch('SYNC_RANK_ROLE', {
        discordId: emp.discord_id,
        oldRank,
        newRank,
        displayName: emp.display_name,
        reason: reason || ''
      }, { actorId: req.employee?.id, actorName: req.employee?.display_name || 'Management' });
    }

    const updated = db.prepare('SELECT * FROM employees WHERE id = ?').get(emp.id);
    broadcast('employee:updated', { action: 'rank', employeeId: emp.employee_id, newRank });
    res.json({ employee: updated, syncResult });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Transfer Division
router.post('/:identifier/transfer', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const idf = req.params.identifier;
    const { newDivision, reason } = req.body;
    const emp = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(idf, idf, idf);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    if (!newDivision) return res.status(400).json({ error: 'newDivision is required' });

    const divExists = db.prepare('SELECT code FROM divisions WHERE code = ?').get(newDivision);
    if (!divExists) return res.status(400).json({ error: 'Invalid division code' });

    const oldDivision = emp.division;
    db.prepare(`
      UPDATE employees SET division = ?, is_fto = CASE WHEN ? = 'FTO' THEN 1 ELSE is_fto END, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newDivision, newDivision, emp.id);

    db.prepare(`INSERT INTO employee_divisions (employee_id, old_division, new_division, changed_by, reason) VALUES (?, ?, ?, ?, ?)`)
      .run(emp.id, oldDivision, newDivision, req.employee?.id || null, reason || null);

    db.prepare(`UPDATE employee_division_memberships SET is_primary = 0 WHERE employee_id = ?`).run(emp.id);
    db.prepare(`
      INSERT INTO employee_division_memberships (employee_id, division_code, is_primary, assigned_by)
      VALUES (?, ?, 1, ?)
      ON CONFLICT(employee_id, division_code) DO UPDATE SET is_primary = 1
    `).run(emp.id, newDivision, req.employee?.id || null);

    db.prepare(`INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, new_value, reason, changed_by, source) VALUES (?, ?, 'DIVISION_TRANSFER', ?, ?, ?, ?, ?)`)
      .run(generateId('HIS'), emp.id, oldDivision, newDivision, reason || null, req.employee?.id || null, req.authSource || 'website');

    logAudit({
      actionType: 'EMPLOYEE_TRANSFERRED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      previousValue: oldDivision,
      newValue: newDivision,
      reason: reason || null,
      source: req.authSource || 'website',
      relatedRecordId: emp.employee_id
    });

    createNotification({
      recipientEmployeeId: emp.id,
      recipientDiscordId: emp.discord_id,
      category: 'division',
      title: `Division Transfer: ${newDivision}`,
      message: `You have been transferred from ${oldDivision} to ${newDivision}.`,
      link: '/portal/profile'
    });

    broadcast('employee:updated', { action: 'transfer', employeeId: emp.employee_id, newDivision });
    res.json({ employee: db.prepare('SELECT * FROM employees WHERE id = ?').get(emp.id) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Change Employment Status (Active, LOA, Suspended, Terminated, Blacklisted, Archived, Reinstate)
router.post('/:identifier/status', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const idf = req.params.identifier;
    const { status, reason } = req.body;
    const allowed = ['Active', 'LOA', 'Suspended', 'Terminated', 'Blacklisted', 'Archived', 'Inactive'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Allowed: ${allowed.join(', ')}` });
    }

    const emp = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(idf, idf, idf);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    // Severe disciplinary statuses should only be applied by OOS/Executive/Director or via approved disciplinary action
    if (['Suspended', 'Terminated', 'Blacklisted'].includes(status) && !req.permissions?.isOOS && !req.permissions?.isExecutive) {
      return res.status(403).json({ error: 'Suspensions, Terminations, and Blacklists require OOS/Executive authorization and approval workflow.' });
    }

    const prevStatus = emp.status;
    db.prepare(`
      UPDATE employees SET
        status = ?,
        is_on_duty = CASE WHEN ? != 'Active' THEN 0 ELSE is_on_duty END,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(status, status, emp.id);

    db.prepare(`INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, new_value, reason, changed_by, source) VALUES (?, ?, 'STATUS_CHANGE', ?, ?, ?, ?, ?)`)
      .run(generateId('HIS'), emp.id, prevStatus, status, reason || null, req.employee?.id || null, req.authSource || 'website');

    logAudit({
      actionType: 'EMPLOYEE_STATUS_CHANGED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      previousValue: prevStatus,
      newValue: status,
      reason: reason || null,
      source: req.authSource || 'website',
      relatedRecordId: emp.employee_id
    });

    if (emp.discord_id) {
      if (status === 'LOA') {
        await enqueueAndDispatch('SYNC_LOA_ROLE', { discordId: emp.discord_id, onLoa: true }, { actorName: req.employee?.display_name || 'System' });
      } else if (prevStatus === 'LOA' && status === 'Active') {
        await enqueueAndDispatch('SYNC_LOA_ROLE', { discordId: emp.discord_id, onLoa: false }, { actorName: req.employee?.display_name || 'System' });
      }
      if (status !== 'Active') {
        await enqueueAndDispatch('SYNC_DUTY_ROLE', { discordId: emp.discord_id, onDuty: false }, { actorName: req.employee?.display_name || 'System' });
      }
    }

    broadcast('employee:updated', { action: 'status', employeeId: emp.employee_id, status });
    res.json({ employee: db.prepare('SELECT * FROM employees WHERE id = ?').get(emp.id) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
