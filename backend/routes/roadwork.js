const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { broadcast } = require('../services/realtime');
const { verifyToken, verifyBotOrToken, requireEmployee, requireManagement } = require('../middleware/auth');

const router = express.Router();
const ROADWORK_STATUSES = ['Draft', 'Submitted', 'Pending Approval', 'Approved', 'Rejected', 'Scheduled', 'In Progress', 'Completed', 'Cancelled'];

// Public active/scheduled roadwork
router.get('/public', (req, res) => {
  try {
    const roadwork = db.prepare(`
      SELECT request_id, location, road_affected, work_type, description, proposed_start, proposed_end, equipment_required, personnel_required, safety_info, status
      FROM roadwork_requests
      WHERE is_public = 1 AND status IN ('Approved', 'Scheduled', 'In Progress')
      ORDER BY proposed_start ASC, created_at DESC
    `).all();
    res.json(roadwork);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Employee own roadwork requests
router.get('/my', verifyToken, requireEmployee, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT r.*, rev.display_name as reviewer_name
      FROM roadwork_requests r
      LEFT JOIN employees rev ON r.reviewed_by = rev.id
      WHERE r.employee_id = ?
      ORDER BY r.created_at DESC
    `).all(req.employee.id);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Management: all roadwork requests + stats
router.get('/', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { status } = req.query;
    let sql = `
      SELECT r.*, e.display_name as requester_name, e.employee_id as emp_code, rev.display_name as reviewer_name
      FROM roadwork_requests r
      LEFT JOIN employees e ON r.employee_id = e.id
      LEFT JOIN employees rev ON r.reviewed_by = rev.id
      WHERE 1=1
    `;
    const params = [];
    if (status) {
      sql += ` AND r.status = ?`;
      params.push(status);
    }
    sql += ` ORDER BY r.created_at DESC`;
    const rows = db.prepare(sql).all(...params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Submit roadwork request (Employee via Website or Discord Bot)
router.post('/', verifyBotOrToken, async (req, res) => {
  try {
    const {
      discordId,
      location,
      roadAffected,
      workType,
      description,
      proposedStart,
      proposedEnd,
      equipmentRequired,
      personnelRequired,
      safetyInfo,
      images,
      isDraft = false,
      isPublic = true
    } = req.body;

    const emp = (req.isBotRequest && discordId)
      ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(discordId)
      : req.employee;
    if (!emp) return res.status(403).json({ error: 'Employee profile required to submit roadwork.' });

    if (!location || !workType || !description) {
      return res.status(400).json({ error: 'location, workType, and description are required.' });
    }

    const requestId = generateId('RW');
    const initialStatus = isDraft ? 'Draft' : 'Pending Approval';

    db.prepare(`
      INSERT INTO roadwork_requests (
        request_id, employee_id, location, road_affected, work_type, description,
        proposed_start, proposed_end, equipment_required, personnel_required, safety_info,
        images_json, status, is_public
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      requestId,
      emp.id,
      sanitizeString(location, 160),
      sanitizeString(roadAffected || '', 160),
      sanitizeString(workType, 80),
      sanitizeString(description, 2000),
      proposedStart || null,
      proposedEnd || null,
      sanitizeString(equipmentRequired || '', 500),
      sanitizeString(personnelRequired || '', 500),
      sanitizeString(safetyInfo || '', 1000),
      JSON.stringify(Array.isArray(images) ? images : []),
      initialStatus,
      isPublic ? 1 : 0
    );

    logAudit({
      actionType: 'ROADWORK_SUBMITTED',
      actorId: emp.id,
      actorDiscordId: emp.discord_id,
      actorName: emp.display_name,
      relatedRecordId: requestId,
      newValue: { location, workType, status: initialStatus },
      source: req.authSource || 'website'
    });

    if (!isDraft) {
      createNotification({
        targetRole: 'Management',
        category: 'roadwork',
        title: `Roadwork Request Pending (${requestId})`,
        message: `${emp.display_name} submitted ${workType} at ${location}.`,
        link: '/portal/roadwork'
      });
    }

    broadcast('roadwork:updated', { action: 'submitted', requestId });
    res.status(201).json({ success: true, requestId, status: initialStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Management review / status change (Approve, Reject, Schedule, In Progress, Completed, Cancelled)
router.post('/:requestId/review', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const { status, notes } = req.body;
    if (!ROADWORK_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Allowed: ${ROADWORK_STATUSES.join(', ')}` });
    }

    const rw = db.prepare(`
      SELECT r.*, e.display_name as requester_name, e.discord_id as requester_discord_id
      FROM roadwork_requests r
      JOIN employees e ON r.employee_id = e.id
      WHERE r.request_id = ? OR r.id = ?
    `).get(req.params.requestId, req.params.requestId);

    if (!rw) return res.status(404).json({ error: 'Roadwork request not found' });

    const reviewerId = req.employee?.id || null;
    const reviewerName = req.employee?.display_name || 'Management';
    if (
      reviewerId === rw.employee_id ||
      (req.user?.discord_id && req.user.discord_id === rw.requester_discord_id)
    ) {
      return res.status(403).json({ error: 'You cannot review your own roadwork request.' });
    }

    db.prepare(`
      UPDATE roadwork_requests
      SET status = ?,
          reviewed_by = ?,
          approved_by = CASE WHEN ? = 'Approved' THEN ? ELSE approved_by END,
          review_notes = COALESCE(?, review_notes),
          approved_at = CASE WHEN ? = 'Approved' THEN CURRENT_TIMESTAMP ELSE approved_at END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(status, reviewerId, status, reviewerId, notes ? sanitizeString(notes, 1000) : null, status, rw.id);

    db.prepare(`INSERT INTO roadwork_approvals (request_id, reviewer_id, decision, notes) VALUES (?, ?, ?, ?)`)
      .run(rw.id, reviewerId, status, sanitizeString(notes || '', 500));

    // When approved, also add to schedules calendar & announce on Discord
    if (status === 'Approved' || status === 'Scheduled') {
      const existingSched = db.prepare(`SELECT id FROM schedules WHERE schedule_id = ?`).get(`SCH-${rw.request_id}`);
      if (!existingSched) {
        db.prepare(`
          INSERT INTO schedules (schedule_id, title, event_type, division_code, start_time, end_time, location, description, status, created_by)
          VALUES (?, ?, 'Roadwork', 'COD', ?, ?, ?, ?, 'Scheduled', ?)
        `).run(
          `SCH-${rw.request_id}`,
          `${rw.work_type}: ${rw.location}`,
          rw.proposed_start || new Date().toISOString(),
          rw.proposed_end || null,
          rw.location,
          rw.description,
          reviewerId
        );
      }

      await enqueueAndDispatch('POST_ROADWORK_NOTICE', {
        requestId: rw.request_id,
        location: rw.location,
        roadAffected: rw.road_affected,
        workType: rw.work_type,
        description: rw.description,
        proposedStart: rw.proposed_start,
        proposedEnd: rw.proposed_end,
        approvedBy: reviewerName
      }, { actorName: reviewerName }).catch(() => {});
    }

    logAudit({
      actionType: 'ROADWORK_STATUS_UPDATED',
      actorId: reviewerId,
      actorName: reviewerName,
      targetEmployeeId: rw.employee_id,
      relatedRecordId: rw.request_id,
      previousValue: rw.status,
      newValue: status,
      reason: notes || null,
      source: req.authSource || 'website'
    });

    createNotification({
      recipientEmployeeId: rw.employee_id,
      recipientDiscordId: rw.requester_discord_id,
      category: 'roadwork',
      title: `Roadwork ${status}: ${rw.request_id}`,
      message: `Your roadwork request for ${rw.location} is now ${status}.`,
      link: '/portal/roadwork'
    });

    broadcast('roadwork:updated', { action: 'reviewed', requestId: rw.request_id, status });
    res.json({ success: true, status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
