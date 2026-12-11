const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { broadcast } = require('../services/realtime');
const {
  verifyToken,
  verifyBotOrToken,
  optionalAuth,
  requireEmployee,
  requireManagement,
  canAccessDivision,
  canManageDivision
} = require('../middleware/auth');

const router = express.Router();

// ==================== ASSIGNMENTS ====================
router.get('/assignments/my', verifyToken, requireEmployee, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT a.*, sup.display_name as supervisor_name
      FROM assignments a
      LEFT JOIN employees sup ON a.assigned_by = sup.id
      WHERE a.assigned_to = ?
      ORDER BY a.created_at DESC
    `).all(req.employee.id);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/assignments', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT a.*, emp.display_name as assignee_name, emp.employee_id as emp_code, emp.discord_id as assignee_discord_id,
             sup.display_name as supervisor_name
      FROM assignments a
      JOIN employees emp ON a.assigned_to = emp.id
      LEFT JOIN employees sup ON a.assigned_by = sup.id
      ORDER BY a.created_at DESC
    `).all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/assignments', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const { title, description, assignmentType = 'Patrol', divisionCode, assignedTo, dueDate, shiftStart, shiftEnd, location, priority = 'Normal' } = req.body;
    if (!title || !assignedTo) return res.status(400).json({ error: 'title and assignedTo are required' });

    const emp = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(assignedTo, assignedTo, assignedTo);
    if (!emp) return res.status(404).json({ error: 'Target employee not found' });

    const assignmentId = generateId('ASN');
    db.prepare(`
      INSERT INTO assignments (
        assignment_id, title, description, assignment_type, division_code,
        assigned_to, assigned_by, due_date, shift_start, shift_end, location, status, priority
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Assigned', ?)
    `).run(
      assignmentId,
      sanitizeString(title, 160),
      sanitizeString(description || '', 1500),
      assignmentType,
      divisionCode || emp.division,
      emp.id,
      req.employee?.id || null,
      dueDate || null,
      shiftStart || null,
      shiftEnd || null,
      sanitizeString(location || '', 160),
      priority
    );

    logAudit({
      actionType: 'ASSIGNMENT_CREATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      relatedRecordId: assignmentId,
      newValue: { title, priority, location },
      source: req.authSource || 'website'
    });

    createNotification({
      recipientEmployeeId: emp.id,
      recipientDiscordId: emp.discord_id,
      category: 'assignment',
      title: `New Assignment: ${title}`,
      message: `${description || title}${location ? ` @ ${location}` : ''}`,
      link: '/portal/assignments'
    });

    if (emp.discord_id) {
      await enqueueAndDispatch('DM_EMPLOYEE', {
        discordId: emp.discord_id,
        title: `📋 New Assignment (${assignmentId})`,
        message: `**${title}**\nPriority: ${priority}\nLocation: ${location || 'N/A'}\nDetails: ${description || 'See portal for details.'}`
      }).catch(() => {});
    }

    broadcast('assignments:updated', { action: 'created', assignmentId });
    res.status(201).json({ success: true, assignmentId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/assignments/:assignmentId', verifyToken, requireEmployee, async (req, res) => {
  try {
    const asn = db.prepare(`
      SELECT a.*, e.discord_id, e.display_name
      FROM assignments a JOIN employees e ON a.assigned_to = e.id
      WHERE a.assignment_id = ? OR a.id = ?
    `).get(req.params.assignmentId, req.params.assignmentId);
    if (!asn) return res.status(404).json({ error: 'Assignment not found' });

    const isOwner = asn.assigned_to === req.employee.id;
    if (!isOwner && !req.permissions?.isManagement) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const { status, title, description, location, priority } = req.body;
    db.prepare(`
      UPDATE assignments SET
        status = COALESCE(?, status),
        title = COALESCE(?, title),
        description = COALESCE(?, description),
        location = COALESCE(?, location),
        priority = COALESCE(?, priority),
        completed_at = CASE WHEN ? = 'Completed' THEN CURRENT_TIMESTAMP ELSE completed_at END
      WHERE id = ?
    `).run(status ?? null, req.permissions?.isManagement ? (title ?? null) : null, req.permissions?.isManagement ? (description ?? null) : null, req.permissions?.isManagement ? (location ?? null) : null, req.permissions?.isManagement ? (priority ?? null) : null, status ?? '', asn.id);

    if (asn.discord_id && status) {
      await enqueueAndDispatch('DM_EMPLOYEE', {
        discordId: asn.discord_id,
        title: `📋 Assignment Updated (${asn.assignment_id})`,
        message: `**${asn.title}** status is now **${status}**.`
      }).catch(() => {});
    }

    broadcast('assignments:updated', { action: 'updated', assignmentId: asn.assignment_id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/assignments/:assignmentId', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const asn = db.prepare('SELECT * FROM assignments WHERE assignment_id = ? OR id = ?').get(req.params.assignmentId, req.params.assignmentId);
    if (!asn) return res.status(404).json({ error: 'Assignment not found' });

    db.prepare(`UPDATE assignments SET status = 'Cancelled' WHERE id = ?`).run(asn.id);
    logAudit({
      actionType: 'ASSIGNMENT_CANCELLED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: asn.assigned_to,
      relatedRecordId: asn.assignment_id,
      source: req.authSource || 'website'
    });
    broadcast('assignments:updated', { action: 'cancelled', assignmentId: asn.assignment_id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SCHEDULES / CALENDAR ====================
router.get('/schedules', verifyToken, requireEmployee, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT s.*, c.display_name as creator_name
      FROM schedules s
      LEFT JOIN employees c ON s.created_by = c.id
      ORDER BY s.start_time ASC
    `).all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/schedules', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { title, eventType = 'Shift', divisionCode, startTime, endTime, location, description, assignedEmployeeIds = [] } = req.body;
    if (!title || !startTime) return res.status(400).json({ error: 'title and startTime are required' });

    const scheduleId = generateId('SCH');
    db.prepare(`
      INSERT INTO schedules (schedule_id, title, event_type, division_code, start_time, end_time, location, description, assigned_employees_json, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(scheduleId, sanitizeString(title, 160), eventType, divisionCode || null, startTime, endTime || null, sanitizeString(location || '', 160), sanitizeString(description || '', 1000), JSON.stringify(assignedEmployeeIds), req.employee?.id || null);

    logAudit({
      actionType: 'SCHEDULE_CREATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      relatedRecordId: scheduleId,
      newValue: { title, eventType, startTime },
      source: req.authSource || 'website'
    });

    broadcast('schedules:updated', { action: 'created', scheduleId });
    res.status(201).json({ success: true, scheduleId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== ANNOUNCEMENTS ====================
router.get('/announcements', optionalAuth, (req, res) => {
  try {
    const { division, all } = req.query;
    let sql = `
      SELECT a.*, e.display_name as author_name
      FROM announcements a
      LEFT JOIN employees e ON a.author_id = e.id
      WHERE 1=1
    `;
    const params = [];
    if (!req.employee || all !== '1') {
      sql += ` AND a.is_public = 1`;
    }
    if (division) {
      sql += ` AND a.division_code = ?`;
      params.push(division);
    }
    sql += ` ORDER BY a.is_pinned DESC, a.created_at DESC LIMIT 50`;
    res.json(db.prepare(sql).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/announcements', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const { title, content, divisionCode, isPublic = true, isPinned = false, postToDiscord = true } = req.body;
    if (!title || !content) return res.status(400).json({ error: 'title and content are required' });

    const info = db.prepare(`
      INSERT INTO announcements (title, content, author_id, division_code, is_public, is_pinned)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(sanitizeString(title, 200), sanitizeString(content, 4000), req.employee?.id || null, divisionCode || null, isPublic ? 1 : 0, isPinned ? 1 : 0);

    const annId = info.lastInsertRowid;

    let discordSync = { status: 'skipped', taskId: null, error: null };

    if (postToDiscord) {
      const syncResult = await enqueueAndDispatch('POST_ANNOUNCEMENT', {
        id: annId,
        title,
        content,
        divisionCode: divisionCode || null,
        authorName: req.employee?.display_name || 'Department Management'
      }, { actorId: req.employee?.id, actorName: req.employee?.display_name || 'Management' });

      discordSync = {
        status: syncResult.ok ? 'completed' : 'failed',
        taskId: syncResult.taskId,
        error: syncResult.error || null
      };
    } else {
      discordSync = { status: 'skipped', taskId: null, error: null };
    }

    logAudit({
      actionType: 'ANNOUNCEMENT_CREATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      relatedRecordId: String(annId),
      newValue: { title, divisionCode, isPublic },
      source: req.authSource || 'website'
    });

    createNotification({
      category: 'announcement',
      title: `New Announcement: ${title}`,
      message: content.slice(0, 140),
      link: '/portal/announcements'
    });

    broadcast('announcements:updated', { action: 'created', id: annId });
    res.status(201).json({ success: true, id: annId, discordSync });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Edit announcement (Management+)
router.patch('/announcements/:id', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const ann = db.prepare('SELECT * FROM announcements WHERE id = ?').get(req.params.id);
    if (!ann) return res.status(404).json({ error: 'Announcement not found' });

    const { title, content, divisionCode, isPublic, isPinned } = req.body || {};
    db.prepare(`
      UPDATE announcements SET
        title = COALESCE(?, title),
        content = COALESCE(?, content),
        division_code = COALESCE(?, division_code),
        is_public = COALESCE(?, is_public),
        is_pinned = COALESCE(?, is_pinned)
      WHERE id = ?
    `).run(
      title ? sanitizeString(title, 200) : null,
      content ? sanitizeString(content, 4000) : null,
      divisionCode !== undefined ? (divisionCode || null) : null,
      typeof isPublic !== 'undefined' ? (isPublic ? 1 : 0) : null,
      typeof isPinned !== 'undefined' ? (isPinned ? 1 : 0) : null,
      ann.id
    );

    logAudit({
      actionType: 'ANNOUNCEMENT_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      relatedRecordId: String(ann.id),
      source: req.authSource || 'website'
    });

    broadcast('announcements:updated', { action: 'updated', id: ann.id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete announcement (Management+)
router.delete('/announcements/:id', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const ann = db.prepare('SELECT * FROM announcements WHERE id = ?').get(req.params.id);
    if (!ann) return res.status(404).json({ error: 'Announcement not found' });
    db.prepare('DELETE FROM announcements WHERE id = ?').run(ann.id);

    logAudit({
      actionType: 'ANNOUNCEMENT_DELETED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      relatedRecordId: String(ann.id),
      previousValue: ann.title,
      source: req.authSource || 'website'
    });

    broadcast('announcements:updated', { action: 'deleted', id: ann.id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Retry Discord sync for an announcement
router.post('/announcements/:id/retry', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const ann = db.prepare('SELECT * FROM announcements WHERE id = ?').get(req.params.id);
    if (!ann) return res.status(404).json({ error: 'Announcement not found' });

    const syncResult = await enqueueAndDispatch('POST_ANNOUNCEMENT', {
      id: ann.id,
      title: ann.title,
      content: ann.content,
      divisionCode: ann.division_code || null,
      authorName: req.employee?.display_name || 'Department Management'
    }, { actorId: req.employee?.id, actorName: req.employee?.display_name || 'Management' });

    res.json({ success: syncResult.ok, discordSync: syncResult });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== TOW & WORK LOGS ====================
router.get('/worklogs', verifyBotOrToken, (req, res) => {
  try {
    if (!req.isBotRequest && !req.employee && !req.permissions?.isManagement) {
      return res.status(403).json({ error: 'Employee authentication required.' });
    }
    const { employeeId, logType } = req.query;
    let sql = `
      SELECT w.*, e.display_name as employee_name, e.employee_id as emp_code, e.callsign
      FROM tow_work_logs w
      JOIN employees e ON w.employee_id = e.id
      WHERE 1=1
    `;
    const params = [];
    if (!req.isBotRequest && !req.permissions?.isManagement && req.employee) {
      sql += ' AND w.employee_id = ?';
      params.push(req.employee.id);
    } else if (employeeId) {
      sql += ' AND (e.id = ? OR e.employee_id = ? OR e.discord_id = ?)';
      params.push(employeeId, employeeId, employeeId);
    }
    if (logType) {
      sql += ' AND w.log_type = ?';
      params.push(logType);
    }
    sql += ' ORDER BY w.created_at DESC LIMIT 150';
    res.json(db.prepare(sql).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/worklogs', verifyBotOrToken, (req, res) => {
  try {
    const emp = (req.isBotRequest && req.body?.discordId)
      ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(req.body.discordId)
      : req.employee;
    if (!emp) return res.status(403).json({ error: 'Active employee profile required to log work.' });

    const { logType = 'Tow Log', vehicleUnit, location, clientOrPlate, summary, notes, status = 'Completed' } = req.body || {};
    if (!location || !summary) return res.status(400).json({ error: 'location and summary are required.' });

    const logId = generateId('WRK');
    db.prepare(`
      INSERT INTO tow_work_logs (log_id, employee_id, log_type, vehicle_unit, location, client_or_plate, summary, notes, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      logId,
      emp.id,
      sanitizeString(logType, 60),
      sanitizeString(vehicleUnit || '', 60),
      sanitizeString(location, 160),
      sanitizeString(clientOrPlate || '', 80),
      sanitizeString(summary, 1000),
      sanitizeString(notes || '', 1000),
      sanitizeString(status, 40)
    );

    logAudit({
      actionType: 'WORK_LOG_CREATED',
      actorId: emp.id,
      actorDiscordId: emp.discord_id,
      actorName: emp.display_name,
      relatedRecordId: logId,
      newValue: { logType, location },
      source: req.authSource || 'website'
    });

    broadcast('worklogs:updated', { action: 'created', logId });
    res.status(201).json({ success: true, logId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== DOCUMENTS ====================
router.get('/documents', verifyToken, requireEmployee, (req, res) => {
  try {
    const rankLevel = req.permissions?.rankLevel || 1;
    const rows = db.prepare(`
      SELECT d.*, e.display_name as author_name
      FROM documents d
      LEFT JOIN employees e ON d.author_id = e.id
      WHERE d.min_rank_level <= ?
      ORDER BY d.updated_at DESC
    `).all(rankLevel);
    const isManagement = Boolean(req.permissions?.isManagement);
    const isExecutive = Boolean(req.permissions?.isExecutive);
    const visible = rows.filter((document) => {
      const division = String(document.division_code || '').toUpperCase();
      const category = String(document.category || '').toUpperCase();
      const isOOSDocument = division === 'OOS' || category.includes('OOS');
      const isFTODocument = division === 'FTO' || category.includes('FTO');
      const hasDivisionAccess = !division || canAccessDivision(req.permissions, division) || (division === 'OOS' && req.permissions?.canReviewOOS);

      if (isOOSDocument && !req.permissions?.isOOS && !req.permissions?.canReviewOOS) return false;
      if (isFTODocument && !req.permissions?.isFTO) return false;
      if (division && !hasDivisionAccess) return false;
      if (!document.is_public && !isManagement && !isExecutive && (!division || !hasDivisionAccess)) return false;
      return true;
    });
    res.json(visible);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/documents', verifyToken, (req, res) => {
  try {
    const { title, category = 'Policy', divisionCode, content, url, minRankLevel = 1, isPublic = false } = req.body;
    if (!title || !content) return res.status(400).json({ error: 'title and content are required' });
    const code = divisionCode ? String(divisionCode).toUpperCase() : null;
    if (code && !db.prepare('SELECT code FROM divisions WHERE code = ? AND is_active = 1').get(code)) {
      return res.status(400).json({ error: 'Invalid division code.' });
    }
    if (code && !req.permissions?.isManagement && !canManageDivision(req.permissions, code)) {
      return res.status(403).json({ error: `${code} Director or Management authorization required.` });
    }
    if (!code && !req.permissions?.isManagement && !req.permissions?.isExecutive) {
      return res.status(403).json({ error: 'Department Management or Executive Board authorization required for department documents.' });
    }
    if ((code === 'OOS' || String(category).toUpperCase().includes('OOS')) &&
      !req.permissions?.isOOSLead && !req.permissions?.isExecutive) {
      return res.status(403).json({ error: 'OOS documents require OOS leadership or Executive Board authorization.' });
    }
    if (typeof isPublic !== 'boolean') return res.status(400).json({ error: 'isPublic must be a boolean.' });

    const docId = generateId('DOC');
    db.prepare(`
      INSERT INTO documents (doc_id, title, category, division_code, content, url, min_rank_level, author_id, is_public)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(docId, sanitizeString(title, 180), category, code, sanitizeString(content, 10000), sanitizeString(url || '', 500), Number(minRankLevel) || 1, req.employee?.id || null, isPublic ? 1 : 0);

    logAudit({
      actionType: 'DOCUMENT_CREATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      relatedRecordId: docId,
      newValue: { title, category, divisionCode },
      source: 'website'
    });

    res.status(201).json({ success: true, docId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== NOTIFICATIONS ====================
router.get('/notifications', verifyToken, (req, res) => {
  try {
    const empId = req.employee?.id || -1;
    const discordId = req.user.discord_id || '';
    const roles = ['general'];
    if (req.permissions?.isManagement) roles.push('Management');
    if (req.permissions?.isExecutive) roles.push('Executive');
    if (req.permissions?.isOOS) roles.push('OOS');
    if (req.permissions?.isFTO) roles.push('FTO');

    const isTrainee = req.employee?.oos_role === 'Trainee Agent';
    const confidentialCategories = ['oos', 'disciplinary', 'evidence', 'case', 'report', 'investigation'];

    let sql = `
      SELECT * FROM notifications
      WHERE (employee_id = ? OR (recipient_discord_id IS NOT NULL AND recipient_discord_id = ?))
         OR (employee_id IS NULL AND recipient_discord_id IS NULL AND (target_role IS NULL OR target_role IN (${roles.map(() => '?').join(',')})) ${isTrainee ? `AND type NOT IN (${confidentialCategories.map(() => '?').join(',')})` : ''})
      ORDER BY created_at DESC
      LIMIT 50
    `;

    const params = [empId, discordId, ...roles];
    if (isTrainee) params.push(...confidentialCategories);

    const rows = db.prepare(sql).all(...params);

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/notifications/:id/read', verifyToken, (req, res) => {
  try {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? OR notification_id = ?`).run(req.params.id, req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/notifications/read-all', verifyToken, (req, res) => {
  try {
    const empId = req.employee?.id || -1;
    const discordId = req.user.discord_id || '';
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE employee_id = ? OR recipient_discord_id = ?`).run(empId, discordId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
