const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { broadcast } = require('../services/realtime');
const {
  verifyToken,
  verifyBotOrToken,
  requireEmployee,
  requireManagement,
  requireInternalOrManagement
} = require('../middleware/auth');

const router = express.Router();

// Get own LOAs (Employee)
router.get('/my', verifyToken, requireEmployee, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT l.*, r.display_name as reviewer_name
      FROM loa_requests l
      LEFT JOIN employees r ON l.reviewed_by = r.id
      WHERE l.employee_id = ?
      ORDER BY l.created_at DESC
    `).all(req.employee.id);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Management: list all LOA requests
router.get('/', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { status } = req.query;
    let sql = `
      SELECT l.*, e.employee_id as emp_code, e.display_name, e.rank, e.division, e.discord_id,
             r.display_name as reviewer_name
      FROM loa_requests l
      JOIN employees e ON l.employee_id = e.id
      LEFT JOIN employees r ON l.reviewed_by = r.id
      WHERE 1=1
    `;
    const params = [];
    if (status) {
      sql += ` AND l.status = ?`;
      params.push(status);
    }
    sql += ` ORDER BY l.created_at DESC`;
    res.json(db.prepare(sql).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Submit an LOA Request (Website or Discord Bot)
router.post('/request', verifyBotOrToken, async (req, res) => {
  try {
    const { discordId, reason, startDate, expectedReturn, additionalInfo } = req.body;
    const emp = (req.isBotRequest && discordId)
      ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(discordId)
      : req.employee;

    if (!emp) return res.status(404).json({ error: 'Employee profile not found.' });
    if (!reason || !startDate || !expectedReturn) {
      return res.status(400).json({ error: 'Reason, start date, and expected return date are required.' });
    }

    const requestId = generateId('LOA');
    db.prepare(`
      INSERT INTO loa_requests (request_id, employee_id, reason, start_date, expected_return, additional_info, status)
      VALUES (?, ?, ?, ?, ?, ?, 'Pending')
    `).run(requestId, emp.id, sanitizeString(reason, 1000), startDate, expectedReturn, sanitizeString(additionalInfo || '', 1000));

    logAudit({
      actionType: 'LOA_REQUESTED',
      actorId: emp.id,
      actorDiscordId: emp.discord_id,
      actorName: emp.display_name,
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      newValue: { requestId, startDate, expectedReturn, reason },
      source: req.authSource || 'website',
      relatedRecordId: requestId
    });

    createNotification({
      targetRole: 'Management',
      category: 'loa',
      title: `New LOA Request (${requestId})`,
      message: `${emp.display_name} requested LOA from ${startDate} to ${expectedReturn}.`,
      link: '/portal/management'
    });

    await enqueueAndDispatch('POST_LOA_REQUEST', {
      requestId,
      discordId: emp.discord_id,
      displayName: emp.display_name,
      reason,
      startDate,
      expectedReturn
    }, { actorId: emp.id, actorName: emp.display_name });

    broadcast('loa:updated', { action: 'created', requestId });
    res.status(201).json({ success: true, requestId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Review / Extend / Force-End / Return LOA (Management+)
router.post('/action', verifyBotOrToken, async (req, res) => {
  try {
    // Enforce management permission for both website and Discord button clicks
    if (!req.permissions?.isManagement && !req.permissions?.isAdmin) {
      return res.status(403).json({ error: 'Management authorization required to review LOAs.' });
    }

    const { requestId, action, notes, newReturnDate } = req.body;
    const loa = db.prepare(`
      SELECT l.*, e.discord_id, e.display_name, e.id as emp_db_id
      FROM loa_requests l
      JOIN employees e ON l.employee_id = e.id
      WHERE l.request_id = ? OR l.id = ?
    `).get(requestId, requestId);

    if (!loa) return res.status(404).json({ error: 'LOA request not found' });

    const reviewerId = req.employee?.id || null;
    const reviewerName = req.employee?.display_name || 'Management';

    if (
      reviewerId === loa.emp_db_id ||
      (req.user?.discord_id && req.user.discord_id === loa.discord_id)
    ) {
      return res.status(403).json({ error: 'You cannot review your own LOA request.' });
    }

    if (action === 'approve') {
      db.prepare(`
        UPDATE loa_requests
        SET status = 'Approved', reviewed_by = ?, review_notes = ?, approved_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(reviewerId, sanitizeString(notes || '', 500), loa.id);

      db.prepare(`UPDATE employees SET status = 'LOA', is_on_duty = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(loa.emp_db_id);

      if (loa.discord_id) {
        await enqueueAndDispatch('SYNC_LOA_ROLE', { discordId: loa.discord_id, onLoa: true, displayName: loa.display_name, requestId: loa.request_id }, { actorName: reviewerName });
        await enqueueAndDispatch('SYNC_DUTY_ROLE', { discordId: loa.discord_id, onDuty: false }, { actorName: reviewerName });
      }
      createNotification({
        recipientEmployeeId: loa.emp_db_id,
        recipientDiscordId: loa.discord_id,
        category: 'loa',
        title: 'LOA Request Approved',
        message: `Your LOA (${loa.request_id}) was approved until ${loa.expected_return}.`,
        link: '/portal/loa'
      });
    } else if (action === 'decline' || action === 'reject') {
      db.prepare(`
        UPDATE loa_requests
        SET status = 'Declined', reviewed_by = ?, review_notes = ?, approved_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(reviewerId, sanitizeString(notes || '', 500), loa.id);

      createNotification({
        recipientEmployeeId: loa.emp_db_id,
        recipientDiscordId: loa.discord_id,
        category: 'loa',
        title: 'LOA Request Declined',
        message: `Your LOA (${loa.request_id}) was declined.${notes ? ` Notes: ${notes}` : ''}`,
        link: '/portal/loa'
      });
    } else if (action === 'request-info') {
      db.prepare(`
        UPDATE loa_requests SET status = 'Info Requested', reviewed_by = ?, review_notes = ? WHERE id = ?
      `).run(reviewerId, sanitizeString(notes || '', 500), loa.id);

      createNotification({
        recipientEmployeeId: loa.emp_db_id,
        recipientDiscordId: loa.discord_id,
        category: 'loa',
        title: 'LOA Information Requested',
        message: `Management requested more info for LOA ${loa.request_id}: ${notes || ''}`,
        link: '/portal/loa'
      });
    } else if (action === 'extend') {
      if (!newReturnDate) return res.status(400).json({ error: 'newReturnDate is required for extension' });
      db.prepare(`
        UPDATE loa_requests SET expected_return = ?, review_notes = COALESCE(review_notes, '') || ? WHERE id = ?
      `).run(newReturnDate, `\n[Extended by ${reviewerName} to ${newReturnDate}]`, loa.id);
    } else if (action === 'force-end' || action === 'return') {
      db.prepare(`
        UPDATE loa_requests SET status = 'Completed', actual_return = CURRENT_TIMESTAMP, review_notes = COALESCE(review_notes, '') || ? WHERE id = ?
      `).run(notes ? `\n[Returned: ${notes}]` : '', loa.id);

      db.prepare(`UPDATE employees SET status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'LOA'`).run(loa.emp_db_id);

      if (loa.discord_id) {
        await enqueueAndDispatch('SYNC_LOA_ROLE', { discordId: loa.discord_id, onLoa: false, displayName: loa.display_name, requestId: loa.request_id }, { actorName: reviewerName });
      }
      createNotification({
        recipientEmployeeId: loa.emp_db_id,
        recipientDiscordId: loa.discord_id,
        category: 'loa',
        title: 'Returned from LOA',
        message: `Your LOA (${loa.request_id}) has been marked completed and your status is Active.`,
        link: '/portal/loa'
      });
    } else {
      return res.status(400).json({ error: 'Invalid LOA action' });
    }

    logAudit({
      actionType: `LOA_${action.toUpperCase()}`,
      actorId: reviewerId,
      actorDiscordId: req.user?.discord_id || null,
      actorName: reviewerName,
      targetEmployeeId: loa.emp_db_id,
      targetDiscordId: loa.discord_id,
      newValue: { requestId: loa.request_id, action, notes, newReturnDate },
      source: req.authSource || 'website',
      relatedRecordId: loa.request_id
    });

    broadcast('loa:updated', { action, requestId: loa.request_id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Check for expired LOAs (Called by Bot scheduler)
router.get('/check-expired', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  try {
    const expired = db.transaction(() => {
      const due = db.prepare(`
        SELECT l.id, l.request_id, e.id as emp_db_id, e.discord_id, e.display_name
        FROM loa_requests l
        JOIN employees e ON l.employee_id = e.id
        WHERE l.status = 'Approved' AND date(l.expected_return) <= date('now')
      `).all();
      const updateLoa = db.prepare(`
        UPDATE loa_requests
        SET status = 'Completed', actual_return = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'Approved'
      `);
      const restoreEmp = db.prepare(`
        UPDATE employees SET status = 'Active', updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'LOA'
      `);
      const processed = [];

      for (const loa of due) {
        if (updateLoa.run(loa.id).changes === 0) continue;
        restoreEmp.run(loa.emp_db_id);
        processed.push(loa);
      }
      return processed;
    })();

    for (const loa of expired) {
      logAudit({
        actionType: 'LOA_EXPIRED_AUTO_RETURN',
        actorName: 'System',
        targetEmployeeId: loa.emp_db_id,
        targetDiscordId: loa.discord_id,
        relatedRecordId: loa.request_id,
        source: 'system'
      });
    }

    res.json(expired);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
