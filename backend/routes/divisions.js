const express = require('express');
const db = require('../database');
const { sanitizeString, generateId } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const {
  DIVISION_CODES,
  verifyToken,
  optionalAuth,
  canAccessDivision,
  canManageDivision
} = require('../middleware/auth');
const { serializeEmployee } = require('../utils/employeeVisibility');

const router = express.Router();
const DIVISION_ROLES = new Set(['Member', 'Supervisor', 'Director']);

function getDivisionCode(req) {
  return String(req.params.code || '').toUpperCase();
}

function mayManageDivisionMembership(req, code) {
  return canManageDivision(req.permissions, code) || (
    code === 'OOS' && req.permissions?.isOOSLead
  );
}

function findEmployee(identifier) {
  return db.prepare(`
    SELECT * FROM employees
    WHERE id = ? OR employee_id = ? OR discord_id = ?
  `).get(identifier, identifier, identifier);
}

function getDivisionMemberRows(code) {
  return db.prepare(`
    SELECT DISTINCT e.id, e.employee_id, e.display_name, e.rank, e.division,
           e.callsign, e.status, e.is_on_duty, e.total_hours, e.weekly_hours,
           COALESCE(m.role_in_division, 'Member') AS role_in_division,
           CASE WHEN m.id IS NULL THEN 0 ELSE 1 END AS has_membership
    FROM employees e
    LEFT JOIN employee_division_memberships m
      ON m.employee_id = e.id AND m.division_code = ?
    LEFT JOIN rank_definitions r ON r.name = e.rank
    LEFT JOIN users u ON u.id = e.user_id
    WHERE e.employee_id != 'SYS'
      AND (
        (e.division = ? AND e.is_management = 0 AND r.is_management = 0 AND r.is_executive = 0)
        OR m.id IS NOT NULL
        OR (e.is_oos = 1 AND ? = 'OOS')
        OR (e.is_fto = 1 AND ? = 'FTO')
        OR ((e.is_executive = 1 OR e.is_director = 1 OR e.is_deputy = 1
          OR r.is_executive = 1 OR u.is_executive = 1 OR u.is_director = 1 OR u.is_admin = 1) AND ? != 'OOS')
      )
    ORDER BY e.is_on_duty DESC, e.display_name ASC
  `).all(code, code, code, code, code);
}

// Public division summary; sensitive OOS details stay hidden without OOS authorization.
router.get('/', optionalAuth, (req, res) => {
  try {
    const divisions = req.permissions?.isOOS
      ? db.prepare('SELECT * FROM divisions WHERE is_active = 1 ORDER BY code ASC').all()
      : db.prepare("SELECT * FROM divisions WHERE is_active = 1 AND code != 'OOS' ORDER BY code ASC").all();
    const enriched = divisions.map((division) => {
      let config = {};
      try { config = JSON.parse(division.config_json || '{}'); } catch {}
      const memberCount = db.prepare(`
        SELECT count(DISTINCT e.id) AS count
        FROM employees e
        LEFT JOIN employee_division_memberships m
          ON m.employee_id = e.id AND m.division_code = ?
        LEFT JOIN rank_definitions r ON r.name = e.rank
        WHERE e.employee_id != 'SYS'
          AND ((e.division = ? AND e.is_management = 0 AND r.is_management = 0 AND r.is_executive = 0) OR m.id IS NOT NULL
            OR ((e.is_executive = 1 OR e.is_director = 1 OR e.is_deputy = 1 OR r.is_executive = 1) AND ? != 'OOS'))
      `).get(division.code, division.code, division.code).count;
      return {
        ...division,
        config,
        memberCount,
        myRole: req.permissions?.divisionRoles?.[division.code] || null
      };
    });
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Division details are available only to members and Executive Board.
router.get('/:code', verifyToken, (req, res) => {
  try {
    const code = getDivisionCode(req);
    if (!DIVISION_CODES.includes(code)) return res.status(404).json({ error: 'Division not found' });
    if (!canAccessDivision(req.permissions, code)) {
      return res.status(403).json({ error: `${code} division membership required.` });
    }

    const division = db.prepare('SELECT * FROM divisions WHERE code = ? AND is_active = 1').get(code);
    if (!division) return res.status(404).json({ error: 'Division not found' });

    let config = {};
    try { config = JSON.parse(division.config_json || '{}'); } catch {}
    const memberRows = getDivisionMemberRows(code);
    const members = memberRows.map((member) => ({
      ...serializeEmployee(member, 'division'),
      role_in_division: member.role_in_division,
      has_membership: Boolean(member.has_membership)
    }));
    const announcements = db.prepare(`
      SELECT id, title, content, author_name, division_code, created_at, is_pinned
      FROM announcements
      WHERE division_code = ?
      ORDER BY created_at DESC LIMIT 20
    `).all(code);
    const divisionDocuments = db.prepare(`
      SELECT doc_id, title, category, division_code, content, url, min_rank_level, is_public, updated_at
      FROM documents
      WHERE division_code = ? AND min_rank_level <= ?
      ORDER BY updated_at DESC
    `).all(code, req.permissions.rankLevel || 1);
    const documents = divisionDocuments.filter((document) => {
      const category = String(document.category || '').toUpperCase();
      if (category.includes('OOS') && !req.permissions.isOOS) return false;
      if (category.includes('FTO') && !req.permissions.isFTO) return false;
      return true;
    });

    let activity = [];
    const divisionRole = req.permissions.divisionRoles?.[code];
    const canReviewActivity = ['Supervisor', 'Director'].includes(divisionRole) ||
      req.permissions.isExecutive || (code === 'OOS' && req.permissions.isOOSSupervisor);
    if (canReviewActivity) {
      activity = db.prepare(`
        SELECT a.id, a.action_type, a.actor_name, a.related_record_id, a.created_at
        FROM audit_logs a
        JOIN employees e ON a.target_employee_id = e.id OR a.actor_id = e.id
        WHERE e.division = ? OR EXISTS (
          SELECT 1 FROM employee_division_memberships m
          WHERE m.employee_id = e.id AND m.division_code = ?
        )
        ORDER BY a.created_at DESC LIMIT 25
      `).all(code, code);
      if (code !== 'OOS') {
        activity = activity.filter((entry) => {
          const action = String(entry.action_type || '').toUpperCase();
          return !action.startsWith('OOS') && !action.startsWith('DISCIPLINARY') && action !== 'COMPLAINT_SUBMITTED';
        });
      }
    }

    res.json({
      division: { ...division, config },
      members,
      announcements,
      documents,
      activity,
      stats: {
        totalMembers: members.length,
        activeMembers: members.filter((member) => member.status === 'Active').length,
        onDutyMembers: members.filter((member) => member.is_on_duty).length,
        totalHours: Number(members.reduce((sum, member) => sum + (member.total_hours || 0), 0).toFixed(2))
      },
      myRole: divisionRole
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Only division Directors or Executive Board may update division configuration.
router.patch('/:code', verifyToken, (req, res) => {
  try {
    const code = getDivisionCode(req);
    if (!DIVISION_CODES.includes(code)) return res.status(404).json({ error: 'Division not found' });
    if (!canManageDivision(req.permissions, code)) {
      return res.status(403).json({ error: `${code} Director or Executive Board authorization required.` });
    }
    const division = db.prepare('SELECT * FROM divisions WHERE code = ?').get(code);
    if (!division) return res.status(404).json({ error: 'Division not found' });

    const { description, leadership_text, can_clock_in, config } = req.body;
    if (typeof can_clock_in !== 'undefined' && typeof can_clock_in !== 'boolean') {
      return res.status(400).json({ error: 'can_clock_in must be a boolean.' });
    }
    if (typeof config !== 'undefined' && (
      !config || typeof config !== 'object' || Array.isArray(config) ||
      Buffer.byteLength(JSON.stringify(config), 'utf8') > 10000
    )) {
      return res.status(400).json({ error: 'config must be an object no larger than 10 KB.' });
    }

    const nextConfig = typeof config === 'undefined' ? division.config_json : JSON.stringify(config);
    db.prepare(`
      UPDATE divisions
      SET description = COALESCE(?, description),
          leadership_text = COALESCE(?, leadership_text),
          can_clock_in = COALESCE(?, can_clock_in),
          config_json = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE code = ?
    `).run(
      typeof description === 'string' ? sanitizeString(description, 2000) : null,
      typeof leadership_text === 'string' ? sanitizeString(leadership_text, 500) : null,
      typeof can_clock_in === 'boolean' ? Number(can_clock_in) : null,
      nextConfig,
      code
    );

    logAudit({
      actionType: 'DIVISION_CONFIG_UPDATED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id,
      actorName: req.employee?.display_name || 'Executive Board',
      relatedRecordId: code,
      newValue: { description, leadership_text, can_clock_in },
      source: 'website'
    });
    res.json({ division: db.prepare('SELECT * FROM divisions WHERE code = ?').get(code) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Membership and leadership assignments are separate from department rank.
router.post('/:code/memberships', verifyToken, (req, res) => {
  try {
    const code = getDivisionCode(req);
    if (!DIVISION_CODES.includes(code)) return res.status(404).json({ error: 'Division not found' });
    if (!mayManageDivisionMembership(req, code)) {
      return res.status(403).json({ error: `${code} Director or authorized OOS leadership required.` });
    }

    const { employeeId, role = 'Member', isPrimary = false } = req.body;
    if (!employeeId || !DIVISION_ROLES.has(role) || typeof isPrimary !== 'boolean') {
      return res.status(400).json({ error: 'employeeId, a valid division role, and boolean isPrimary are required.' });
    }
    if (role === 'Director' && !req.permissions?.isExecutive) {
      return res.status(403).json({ error: 'Only Executive Board may assign or change a division Director.' });
    }
    const employee = findEmployee(String(employeeId));
    if (!employee || employee.employee_id === 'SYS') return res.status(404).json({ error: 'Employee not found.' });
    if (['Terminated', 'Blacklisted'].includes(employee.status)) {
      return res.status(409).json({ error: 'Inactive employees cannot receive division memberships.' });
    }

    const previous = db.prepare(`
      SELECT role_in_division, is_primary FROM employee_division_memberships
      WHERE employee_id = ? AND division_code = ?
    `).get(employee.id, code);
    if (previous?.role_in_division === 'Director' && !req.permissions?.isExecutive) {
      return res.status(403).json({ error: 'Only Executive Board may change an existing division Director.' });
    }
    if (role === 'Director' && req.employee?.id === employee.id) {
      return res.status(403).json({ error: 'Division Directors cannot appoint themselves.' });
    }
    if (isPrimary && String(employee.division || '').toUpperCase() === 'OOS' &&
      code !== 'OOS' && !req.permissions?.isOOSLead && !req.permissions?.isExecutive) {
      return res.status(403).json({ error: 'Authorized OOS leadership is required to transfer an employee out of OOS.' });
    }
    const updateMembership = db.transaction(() => {
      if (isPrimary) {
        const oldDivision = String(employee.division || '').toUpperCase();
        if (oldDivision && oldDivision !== code) {
          db.prepare(`
            INSERT INTO employee_divisions (employee_id, old_division, new_division, changed_by, reason)
            VALUES (?, ?, ?, ?, 'Primary division changed by division leadership.')
          `).run(employee.id, oldDivision, code, req.employee?.id || null);
          db.prepare(`
            INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, new_value, reason, changed_by, source)
            VALUES (?, ?, 'DIVISION_TRANSFER', ?, ?, 'Primary division changed by division leadership.', ?, 'website')
          `).run(generateId('HIS'), employee.id, oldDivision, code, req.employee?.id || null);
          db.prepare(`
            DELETE FROM employee_division_memberships
            WHERE employee_id = ? AND upper(division_code) = ? AND is_primary = 1
          `).run(employee.id, oldDivision);
          db.prepare('UPDATE employees SET division = ? WHERE id = ?').run(code, employee.id);
        }
        db.prepare('UPDATE employee_division_memberships SET is_primary = 0 WHERE employee_id = ?')
          .run(employee.id);
      }
      db.prepare(`
        INSERT INTO employee_division_memberships
          (employee_id, division_code, role_in_division, is_primary, assigned_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(employee_id, division_code) DO UPDATE SET
          role_in_division = excluded.role_in_division,
          is_primary = CASE WHEN excluded.is_primary = 1 THEN 1 ELSE employee_division_memberships.is_primary END,
          assigned_by = excluded.assigned_by,
          assigned_at = CURRENT_TIMESTAMP
      `).run(employee.id, code, role, Number(isPrimary), req.employee?.id || null);
      if (code === 'OOS') {
        db.prepare('UPDATE employees SET is_oos = 1 WHERE id = ?').run(employee.id);
      } else if (code === 'FTO') {
        db.prepare('UPDATE employees SET is_fto = 1 WHERE id = ?').run(employee.id);
      }
      db.prepare(`
        UPDATE employees
        SET is_oos = CASE WHEN upper(COALESCE(division, '')) = 'OOS' OR EXISTS (
              SELECT 1 FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'OOS'
            ) THEN 1 ELSE 0 END,
            is_fto = CASE WHEN upper(COALESCE(division, '')) = 'FTO' OR EXISTS (
              SELECT 1 FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'FTO'
            ) THEN 1 ELSE 0 END
        WHERE id = ?
      `).run(employee.id, employee.id, employee.id);
      db.prepare(`
        INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, new_value, reason, changed_by, source)
        VALUES (?, ?, 'DIVISION_MEMBERSHIP_UPDATED', ?, ?, ?, ?, 'website')
      `).run(
        generateId('HIS'),
        employee.id,
        previous ? JSON.stringify({ code, role: previous.role_in_division, isPrimary: Boolean(previous.is_primary) }) : null,
        JSON.stringify({ code, role, isPrimary }),
        'Division membership or leadership assignment updated.',
        req.employee?.id || null
      );
    });
    updateMembership();

    logAudit({
      actionType: 'DIVISION_MEMBERSHIP_UPDATED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id,
      actorName: req.employee?.display_name || 'Executive Board',
      targetEmployeeId: employee.id,
      targetDiscordId: employee.discord_id,
      relatedRecordId: code,
      previousValue: previous ? { role: previous.role_in_division } : null,
      newValue: { role, isPrimary },
      source: 'website'
    });
    if (employee.discord_id) {
      enqueueAndDispatch('SYNC_PERMISSION_ROLES', { discordId: employee.discord_id }, {
        actorId: req.employee?.id,
        actorName: req.employee?.display_name || 'Executive Board'
      }).catch((err) => console.error('Division role sync enqueue failed:', err.message));
    }
    res.status(201).json({ success: true, employeeId: employee.employee_id, division: code, role });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:code/memberships/:employeeId', verifyToken, (req, res) => {
  try {
    const code = getDivisionCode(req);
    if (!DIVISION_CODES.includes(code)) return res.status(404).json({ error: 'Division not found' });
    if (!mayManageDivisionMembership(req, code)) {
      return res.status(403).json({ error: `${code} Director or authorized OOS leadership required.` });
    }
    const employee = findEmployee(String(req.params.employeeId));
    if (!employee || employee.employee_id === 'SYS') return res.status(404).json({ error: 'Employee not found.' });
    if (String(employee.division || '').toUpperCase() === code) {
      return res.status(409).json({ error: 'Transfer the employee to another primary division before removing this membership.' });
    }
    const membership = db.prepare(`
      SELECT role_in_division FROM employee_division_memberships
      WHERE employee_id = ? AND division_code = ?
    `).get(employee.id, code);
    if (!membership) return res.status(404).json({ error: 'Division membership not found.' });
    if (membership.role_in_division === 'Director' && !req.permissions?.isExecutive) {
      return res.status(403).json({ error: 'Only Executive Board may remove a division Director.' });
    }

    const removeMembership = db.transaction(() => {
      db.prepare('DELETE FROM employee_division_memberships WHERE employee_id = ? AND division_code = ?')
        .run(employee.id, code);
      if (code === 'OOS') {
        db.prepare(`
          UPDATE employees SET is_oos = 0, oos_role = NULL
          WHERE id = ? AND upper(COALESCE(division, '')) != 'OOS'
        `).run(employee.id);
      } else if (code === 'FTO') {
        db.prepare(`
          UPDATE employees SET is_fto = 0
          WHERE id = ? AND upper(COALESCE(division, '')) != 'FTO'
        `).run(employee.id);
      }
      db.prepare(`
        INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, reason, changed_by, source)
        VALUES (?, ?, 'DIVISION_MEMBERSHIP_REMOVED', ?, 'Division membership removed.', ?, 'website')
      `).run(
        generateId('HIS'),
        employee.id,
        JSON.stringify({ code, role: membership.role_in_division }),
        req.employee?.id || null
      );
    });
    removeMembership();

    logAudit({
      actionType: 'DIVISION_MEMBERSHIP_REMOVED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id,
      actorName: req.employee?.display_name || 'Executive Board',
      targetEmployeeId: employee.id,
      targetDiscordId: employee.discord_id,
      relatedRecordId: code,
      previousValue: { role: membership.role_in_division },
      source: 'website'
    });
    if (employee.discord_id) {
      enqueueAndDispatch('SYNC_PERMISSION_ROLES', { discordId: employee.discord_id }, {
        actorId: req.employee?.id,
        actorName: req.employee?.display_name || 'Executive Board'
      }).catch((err) => console.error('Division role sync enqueue failed:', err.message));
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
