const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { getSetting } = require('../services/settingsService');
const { broadcast } = require('../services/realtime');
const { serializeEmployee } = require('../utils/employeeVisibility');
const {
  DIVISION_CODES,
  canAccessDivision,
  canManageDivision,
  verifyToken,
  verifyBotOrToken,
  requireEmployee,
  requireManagement,
  requireManagementOrOOSMembership,
  requireManagementOrOOSMemberCreate
} = require('../middleware/auth');

const router = express.Router();

function isOOSRestrictedEmployee(employee) {
  if (!employee) return false;
  return Boolean(employee.is_oos || String(employee.division || '').toUpperCase() === 'OOS' ||
    db.prepare(`
      SELECT 1 FROM employee_division_memberships
      WHERE employee_id = ? AND division_code = 'OOS'
    `).get(employee.id));
}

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
      employee: serializeEmployee(req.employee, 'self'),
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
    const requestedDivision = division ? String(division).toUpperCase() : null;
    if (requestedDivision && !DIVISION_CODES.includes(requestedDivision)) {
      return res.status(400).json({ error: 'Invalid division code.' });
    }
    if (
      requestedDivision &&
      !req.permissions?.isManagement &&
      !req.permissions?.isExecutive &&
      !canAccessDivision(req.permissions, requestedDivision)
    ) {
      return res.status(403).json({ error: `${requestedDivision} division membership required.` });
    }
    let sql = `
      SELECT e.*, s.display_name as supervisor_name
      FROM employees e
      LEFT JOIN employees s ON e.supervisor_id = s.id
      WHERE e.employee_id != 'SYS'
    `;
    const params = [];

    if (q) {
      const like = `%${String(q).toLowerCase()}%`;
      if (req.permissions?.isManagement || req.permissions?.isExecutive) {
        sql += ` AND (lower(e.display_name) LIKE ? OR lower(e.employee_id) LIKE ? OR lower(COALESCE(e.callsign,'')) LIKE ? OR lower(COALESCE(e.discord_username,'')) LIKE ? OR e.discord_id = ?)`;
        params.push(like, like, like, like, String(q));
      } else {
        sql += ` AND (lower(e.display_name) LIKE ? OR lower(e.employee_id) LIKE ? OR lower(COALESCE(e.callsign,'')) LIKE ?)`;
        params.push(like, like, like);
      }
    }
    if (rank) {
      sql += ` AND e.rank = ?`;
      params.push(rank);
    }
    if (division) {
      sql += ` AND (
        upper(e.division) = ? OR EXISTS (
          SELECT 1 FROM employee_division_memberships m
          WHERE m.employee_id = e.id AND upper(m.division_code) = ?
        )`;
      params.push(requestedDivision, requestedDivision);
      if (requestedDivision === 'FTO') sql += ` OR e.is_fto = 1 OR e.is_executive = 1`;
      if (requestedDivision === 'OOS') sql += ` OR e.is_oos = 1`;
      sql += ')';
    }
    if (status) {
      if (!req.permissions?.isManagement && !req.permissions?.isExecutive) {
        return res.status(403).json({ error: 'Employment status filters require Management or Executive authorization.' });
      }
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
    const visibility = req.permissions?.isExecutive
      ? 'executive'
      : req.permissions?.isManagement
        ? 'management'
        : requestedDivision
          ? 'division'
          : 'directory';
    res.json(rows.map((row) => serializeEmployee(row, visibility)));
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
    const isRestrictedOOS = isOOSRestrictedEmployee(emp);
    if (!req.permissions?.canReviewOOS && isRestrictedOOS) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    const isSelf = req.employee && req.employee.id === emp.id;
    const canViewManagement = Boolean(req.permissions?.isManagement || req.permissions?.isExecutive);
    const targetDivisions = new Set(
      db.prepare('SELECT upper(division_code) as code FROM employee_division_memberships WHERE employee_id = ?')
        .all(emp.id).map((membership) => membership.code)
    );
    if (emp.division) targetDivisions.add(String(emp.division).toUpperCase());
    if (emp.is_oos) targetDivisions.add('OOS');
    if (emp.is_fto) targetDivisions.add('FTO');
    const sharesDivision = Object.keys(req.permissions?.divisionRoles || {})
      .some((code) => targetDivisions.has(code));
    if (!isSelf && !canViewManagement && !sharesDivision) {
      return res.status(403).json({ error: 'Employee self-service or shared division access required.' });
    }

    if (!isSelf && !canViewManagement) {
      return res.json({
        employee: serializeEmployee(emp, 'division'),
        rankHistory: [],
        divisionHistory: [],
        callsignHistory: [],
        assignments: [],
        certifications: [],
        training: [],
        loaHistory: [],
        history: [],
        disciplinary: []
      });
    }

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
    if (req.permissions?.isExecutive || req.permissions?.isOOSSupervisor) {
      disciplinary = db.prepare('SELECT * FROM disciplinary_actions WHERE employee_id = ? ORDER BY created_at DESC').all(emp.id);
    }

    res.json({
      employee: serializeEmployee(emp, req.permissions?.isExecutive ? 'executive' : isSelf ? 'self' : 'management'),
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
router.post('/', verifyBotOrToken, requireManagementOrOOSMemberCreate, async (req, res) => {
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

    if (!displayName) {
      return res.status(400).json({ error: 'displayName is required' });
    }
    const divisionCode = String(division || '').toUpperCase();
    if (!DIVISION_CODES.includes(divisionCode)) {
      return res.status(400).json({ error: 'A valid division is required.' });
    }
    if ((isOos || divisionCode === 'OOS') && !req.permissions?.isOOSLead) {
      return res.status(403).json({ error: 'Only authorized OOS leadership may enroll OOS members.' });
    }
    if (isFto && !canManageDivision(req.permissions, 'FTO')) {
      return res.status(403).json({ error: 'FTO membership must be assigned by an FTO Director or Executive Board.' });
    }
    if (discordId) {
      const existing = db.prepare('SELECT id FROM employees WHERE discord_id = ?').get(discordId);
      if (existing) return res.status(409).json({ error: 'An employee with this Discord ID already exists.' });
    }

    const employeeId = req.body.employeeId ? sanitizeString(req.body.employeeId, 32) : nextEmployeeId();
    const finalCallsign = callsign ? sanitizeString(callsign, 32) : nextCallsign(divisionCode);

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
      divisionCode,
      rank === 'Probationary' ? 'In Progress' : 'Completed',
      supervisorId || null,
      notes || null,
      isOos ? 1 : 0,
      isFto || divisionCode === 'FTO' ? 1 : 0,
      isMgmtFlag,
      isExecFlag
    );

    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(info.lastInsertRowid);

    db.prepare(`INSERT INTO employee_division_memberships (employee_id, division_code, role_in_division, is_primary, assigned_by) VALUES (?, ?, 'Member', 1, ?)`)
      .run(emp.id, divisionCode, req.employee?.id || null);
    if (isFto && divisionCode !== 'FTO') {
      db.prepare(`INSERT OR IGNORE INTO employee_division_memberships (employee_id, division_code, role_in_division, is_primary, assigned_by) VALUES (?, 'FTO', 'Member', 0, ?)`)
        .run(emp.id, req.employee?.id || null);
    }
    if (isOos && divisionCode !== 'OOS') {
      db.prepare(`INSERT OR IGNORE INTO employee_division_memberships (employee_id, division_code, role_in_division, is_primary, assigned_by) VALUES (?, 'OOS', 'Member', 0, ?)`)
        .run(emp.id, req.employee?.id || null);
    }

    db.prepare(`INSERT INTO employee_callsigns (employee_id, callsign, assigned_by, is_active) VALUES (?, ?, ?, 1)`)
      .run(emp.id, finalCallsign, req.employee?.id || null);

    db.prepare(`INSERT INTO employee_history (history_id, employee_id, change_type, new_value, reason, changed_by, source) VALUES (?, ?, 'HIRED', ?, 'Initial hire', ?, ?)`)
      .run(generateId('HIS'), emp.id, JSON.stringify({ rank, division: divisionCode, employeeId, callsign: finalCallsign }), req.employee?.id || null, req.authSource || 'website');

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
      await enqueueAndDispatch('SYNC_PERMISSION_ROLES', { discordId }, {
        actorId: req.employee?.id,
        actorName: req.employee?.display_name || 'Management'
      });
    }

    logAudit({
      actionType: 'EMPLOYEE_CREATED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      newValue: { employeeId: emp.employee_id, rank, division: divisionCode, callsign: finalCallsign },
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
router.patch('/:identifier', verifyBotOrToken, requireManagementOrOOSMembership, (req, res) => {
  try {
    const idf = req.params.identifier;
    const emp = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(idf, idf, idf);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    if (isOOSRestrictedEmployee(emp) && !req.permissions?.canReviewOOS) {
      return res.status(404).json({ error: 'Employee not found' });
    }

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

    if (typeof is_fto !== 'undefined' && !canManageDivision(req.permissions, 'FTO')) {
      return res.status(403).json({ error: 'Only FTO Directors or Executive Board may change FTO membership.' });
    }
    if ((is_fto === false || is_fto === 0) && String(emp.division || '').toUpperCase() === 'FTO') {
      return res.status(409).json({ error: 'Transfer the employee out of FTO before removing primary membership.' });
    }

    // Only Director / Executive / Lead OOS can grant OOS access!
    let nextIsOos = emp.is_oos;
    let nextOosRole = emp.oos_role;
    if (typeof is_oos !== 'undefined' || typeof oos_role !== 'undefined') {
      if (!req.permissions?.isOOSLead) {
        return res.status(403).json({ error: 'Only OOS Lead Agent or Department Oversight can modify OOS membership.' });
      }
      if (typeof is_oos !== 'undefined' && ![true, false, 0, 1].includes(is_oos)) {
        return res.status(400).json({ error: 'is_oos must be a boolean.' });
      }
      if (typeof is_oos !== 'undefined') nextIsOos = is_oos ? 1 : 0;
      if (nextIsOos === 0 && String(emp.division || '').toUpperCase() === 'OOS') {
        return res.status(409).json({ error: 'Transfer the employee out of OOS before removing primary membership.' });
      }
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

    if (typeof is_fto !== 'undefined') {
      if (is_fto) {
        db.prepare(`INSERT OR IGNORE INTO employee_division_memberships (employee_id, division_code, role_in_division, is_primary, assigned_by) VALUES (?, 'FTO', 'Member', 0, ?)`)
          .run(emp.id, req.employee?.id || null);
      } else if (String(emp.division || '').toUpperCase() !== 'FTO') {
        db.prepare(`DELETE FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'FTO' AND is_primary = 0`)
          .run(emp.id);
      }
    }
    if (typeof is_oos !== 'undefined' || typeof oos_role !== 'undefined') {
      if (nextIsOos) {
        const supervisory = ['Supervisory Agent', 'Supervisor', 'Lead Agent', 'Department Oversight'].includes(nextOosRole);
        db.prepare(`
          INSERT INTO employee_division_memberships
            (employee_id, division_code, role_in_division, is_primary, assigned_by)
          VALUES (?, 'OOS', ?, ?, ?)
          ON CONFLICT(employee_id, division_code) DO UPDATE SET
            role_in_division = CASE WHEN employee_division_memberships.role_in_division = 'Director'
              THEN 'Director' ELSE excluded.role_in_division END,
            assigned_by = excluded.assigned_by,
            assigned_at = CURRENT_TIMESTAMP
        `).run(emp.id, supervisory ? 'Supervisor' : 'Member', String(emp.division || '').toUpperCase() === 'OOS' ? 1 : 0, req.employee?.id || null);
      } else {
        db.prepare(`DELETE FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'OOS' AND is_primary = 0`)
          .run(emp.id);
      }
    }
    if (typeof is_fto !== 'undefined') {
      db.prepare(`
        INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, new_value, reason, changed_by, source)
        VALUES (?, ?, 'FTO_MEMBERSHIP_UPDATED', ?, ?, 'FTO membership updated.', ?, ?)
      `).run(
        generateId('HIS'), emp.id, JSON.stringify({ isFto: Boolean(emp.is_fto) }),
        JSON.stringify({ isFto: Boolean(is_fto) }), req.employee?.id || null, req.authSource || 'website'
      );
      logAudit({
        actionType: 'FTO_MEMBERSHIP_UPDATED',
        actorId: req.employee?.id || null,
        actorDiscordId: req.user?.discord_id,
        actorName: req.employee?.display_name || 'Executive Board',
        targetEmployeeId: emp.id,
        targetDiscordId: emp.discord_id,
        previousValue: Boolean(emp.is_fto),
        newValue: Boolean(is_fto),
        source: req.authSource || 'website'
      });
    }
    if (typeof is_oos !== 'undefined' || typeof oos_role !== 'undefined') {
      db.prepare(`
        INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, new_value, reason, changed_by, source)
        VALUES (?, ?, 'OOS_MEMBERSHIP_UPDATED', ?, ?, 'OOS membership updated.', ?, ?)
      `).run(
        generateId('HIS'), emp.id,
        JSON.stringify({ isOos: Boolean(emp.is_oos), oosRole: emp.oos_role }),
        JSON.stringify({ isOos: Boolean(nextIsOos), oosRole: nextOosRole }),
        req.employee?.id || null, req.authSource || 'website'
      );
      logAudit({
        actionType: 'OOS_MEMBERSHIP_UPDATED',
        actorId: req.employee?.id || null,
        actorDiscordId: req.user?.discord_id,
        actorName: req.employee?.display_name || 'Executive Board',
        targetEmployeeId: emp.id,
        targetDiscordId: emp.discord_id,
        previousValue: { isOos: Boolean(emp.is_oos), role: emp.oos_role },
        newValue: { isOos: Boolean(nextIsOos), role: nextOosRole },
        source: req.authSource || 'website'
      });
    }
    if (typeof is_fto !== 'undefined' || typeof is_oos !== 'undefined' || typeof oos_role !== 'undefined') {
      if (emp.discord_id) {
        enqueueAndDispatch('SYNC_PERMISSION_ROLES', { discordId: emp.discord_id }, {
          actorId: req.employee?.id,
          actorName: req.employee?.display_name || 'Management'
        }).catch((err) => console.error('FTO membership role sync enqueue failed:', err.message));
      }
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
    if (isOOSRestrictedEmployee(emp) && !req.permissions?.canReviewOOS) {
      return res.status(404).json({ error: 'Employee not found' });
    }
    if (!newRank) return res.status(400).json({ error: 'newRank is required' });

    const newRankDef = db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(newRank);
    const oldRankDef = db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(emp.rank);
    if (!newRankDef) return res.status(400).json({ error: 'newRank must match a configured rank.' });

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
    if (emp.user_id) {
      db.prepare(`
        UPDATE users
        SET is_executive = ?, is_director = ?
        WHERE id = ? AND is_admin = 0
      `).run(Number(Boolean(newRankDef.is_executive)), Number(newRank === 'Director'), emp.user_id);
    }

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
      await enqueueAndDispatch('SYNC_PERMISSION_ROLES', { discordId: emp.discord_id }, {
        actorId: req.employee?.id,
        actorName: req.employee?.display_name || 'Management'
      });
    }

    const updated = db.prepare('SELECT * FROM employees WHERE id = ?').get(emp.id);
    broadcast('employee:updated', { action: 'rank', employeeId: emp.employee_id, newRank });
    res.json({ employee: updated, syncResult });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Transfer Division
router.post('/:identifier/transfer', verifyBotOrToken, (req, res) => {
  try {
    const idf = req.params.identifier;
    const { newDivision, reason } = req.body;
    const emp = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(idf, idf, idf);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    if (isOOSRestrictedEmployee(emp) && !req.permissions?.canReviewOOS) {
      return res.status(404).json({ error: 'Employee not found' });
    }
    if (!newDivision) return res.status(400).json({ error: 'newDivision is required' });

    const divisionCode = String(newDivision).toUpperCase();
    const divExists = db.prepare('SELECT code FROM divisions WHERE code = ?').get(divisionCode);
    if (!divExists) return res.status(400).json({ error: 'Invalid division code' });

    const oldDivision = emp.division;
    if (
      !req.permissions?.isManagement &&
      !req.permissions?.isExecutive &&
      !canManageDivision(req.permissions, String(oldDivision || '').toUpperCase()) &&
      !canManageDivision(req.permissions, divisionCode) &&
      !(String(oldDivision || '').toUpperCase() === 'OOS' && req.permissions?.isOOSLead)
    ) {
      return res.status(403).json({ error: 'Department Management or an authorized division Director is required.' });
    }
    if (
      (String(oldDivision || '').toUpperCase() === 'OOS' || divisionCode === 'OOS') &&
      !req.permissions?.isOOSLead
    ) {
      return res.status(403).json({ error: 'Only authorized OOS leadership may transfer employees into or out of OOS.' });
    }
    if (
      (String(oldDivision || '').toUpperCase() === 'OOS' || divisionCode === 'FTO') &&
      !req.permissions?.isExecutive &&
      !canManageDivision(req.permissions, String(oldDivision || '').toUpperCase()) &&
      !canManageDivision(req.permissions, divisionCode) &&
      !(String(oldDivision || '').toUpperCase() === 'OOS' && req.permissions?.isOOSLead)
    ) {
      return res.status(403).json({ error: 'Division Director or authorized OOS leadership required for this transfer.' });
    }
    db.prepare(`
      UPDATE employees SET division = ?, is_fto = CASE WHEN ? = 'FTO' THEN 1 ELSE 0 END, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(divisionCode, divisionCode, emp.id);

    db.prepare(`INSERT INTO employee_divisions (employee_id, old_division, new_division, changed_by, reason) VALUES (?, ?, ?, ?, ?)`)
      .run(emp.id, oldDivision, divisionCode, req.employee?.id || null, reason || null);

    if (String(oldDivision || '').toUpperCase() !== divisionCode) {
      db.prepare(`DELETE FROM employee_division_memberships WHERE employee_id = ? AND upper(division_code) = upper(?) AND is_primary = 1`)
        .run(emp.id, oldDivision || '');
    }
    db.prepare(`UPDATE employee_division_memberships SET is_primary = 0 WHERE employee_id = ?`).run(emp.id);
    db.prepare(`
      INSERT INTO employee_division_memberships (employee_id, division_code, role_in_division, is_primary, assigned_by)
      VALUES (?, ?, 'Member', 1, ?)
      ON CONFLICT(employee_id, division_code) DO UPDATE SET is_primary = 1, assigned_by = excluded.assigned_by
    `).run(emp.id, divisionCode, req.employee?.id || null);
    db.prepare(`
      UPDATE employees
      SET is_fto = CASE WHEN EXISTS (
            SELECT 1 FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'FTO'
          ) THEN 1 ELSE 0 END,
          is_oos = CASE WHEN EXISTS (
            SELECT 1 FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'OOS'
          ) THEN 1 ELSE 0 END,
          oos_role = CASE WHEN EXISTS (
            SELECT 1 FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'OOS'
          ) THEN oos_role ELSE NULL END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(emp.id, emp.id, emp.id, emp.id);

    db.prepare(`INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, new_value, reason, changed_by, source) VALUES (?, ?, 'DIVISION_TRANSFER', ?, ?, ?, ?, ?)`)
      .run(generateId('HIS'), emp.id, oldDivision, divisionCode, reason || null, req.employee?.id || null, req.authSource || 'website');

    logAudit({
      actionType: 'EMPLOYEE_TRANSFERRED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      previousValue: oldDivision,
      newValue: divisionCode,
      reason: reason || null,
      source: req.authSource || 'website',
      relatedRecordId: emp.employee_id
    });

    createNotification({
      recipientEmployeeId: emp.id,
      recipientDiscordId: emp.discord_id,
      category: 'division',
      title: `Division Transfer: ${newDivision}`,
      message: `You have been transferred from ${oldDivision} to ${divisionCode}.`,
      link: '/portal/profile'
    });

    broadcast('employee:updated', { action: 'transfer', employeeId: emp.employee_id, newDivision: divisionCode });
    if (emp.discord_id) {
      enqueueAndDispatch('SYNC_PERMISSION_ROLES', { discordId: emp.discord_id }, {
        actorId: req.employee?.id,
        actorName: req.employee?.display_name || 'Management'
      }).catch((err) => console.error('Division transfer role sync enqueue failed:', err.message));
    }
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
    if (isOOSRestrictedEmployee(emp) && !req.permissions?.canReviewOOS) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    if (['Suspended', 'Terminated', 'Blacklisted'].includes(status)) {
      return res.status(403).json({ error: 'Suspensions, terminations, and blacklists must use the OOS disciplinary review workflow.' });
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
      await enqueueAndDispatch('SYNC_PERMISSION_ROLES', { discordId: emp.discord_id }, {
        actorId: req.employee?.id,
        actorName: req.employee?.display_name || 'Management'
      });
    }

    broadcast('employee:updated', { action: 'status', employeeId: emp.employee_id, status });
    res.json({ employee: db.prepare('SELECT * FROM employees WHERE id = ?').get(emp.id) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
