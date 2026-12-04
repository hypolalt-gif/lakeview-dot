const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { broadcast } = require('../services/realtime');
const { optionalAuth, verifyToken, verifyBotOrToken, requireOOS } = require('../middleware/auth');
const { isConfiguredInternalApiKey, internalApiKeyMatches } = require('../utils/internalApiKey');

const router = express.Router();

// Submit a complaint (Public, Employee, or Discord Bot)
router.post('/', optionalAuth, verifyBotOrTokenOptional(), async (req, res) => {
  try {
    const {
      name,
      complainantDiscordId,
      category,
      subject,
      subjectEmployeeId,
      description,
      evidenceLinks
    } = req.body;

    if (!category || !description) {
      return res.status(400).json({ error: 'Category and description are required.' });
    }

    const complaintId = generateId('CMP');
    const actorName = sanitizeString(name || req.employee?.display_name || req.user?.discord_username || 'Anonymous', 80);
    const actorDiscord = complainantDiscordId || req.user?.discord_id || null;

    let subjectEmp = null;
    if (subjectEmployeeId) {
      subjectEmp = db.prepare('SELECT id, display_name FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?')
        .get(subjectEmployeeId, subjectEmployeeId, subjectEmployeeId);
    } else if (subject) {
      subjectEmp = db.prepare('SELECT id, display_name FROM employees WHERE lower(display_name) = lower(?) OR employee_id = ?')
        .get(sanitizeString(subject, 80), sanitizeString(subject, 40));
    }

    const subjectName = sanitizeString(subject || subjectEmp?.display_name || 'Unspecified', 80);
    const evidenceArr = Array.isArray(evidenceLinks) ? evidenceLinks : (evidenceLinks ? [String(evidenceLinks)] : []);

    const cmpInsert = db.prepare(`
      INSERT INTO complaints (
        complaint_id, complainant_discord_id, complainant_name, subject_employee_id,
        subject_name, category, description, evidence_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Submitted')
    `).run(
      complaintId,
      actorDiscord,
      actorName,
      subjectEmp?.id || null,
      subjectName,
      sanitizeString(category, 80),
      sanitizeString(description, 3000),
      JSON.stringify(evidenceArr)
    );

    // Automatically open a trackable OOS Case shell so every complaint is trackable
    const caseId = generateId('OOS');
    db.prepare(`
      INSERT INTO oos_cases (case_id, complaint_id, title, subject_employee_id, subject_name, status, summary)
      VALUES (?, ?, ?, ?, ?, 'Submitted', ?)
    `).run(
      caseId,
      cmpInsert.lastInsertRowid,
      `${category} — ${subjectName}`,
      subjectEmp?.id || null,
      subjectName,
      sanitizeString(description, 1500)
    );

    logAudit({
      actionType: 'COMPLAINT_SUBMITTED',
      actorId: req.employee?.id || null,
      actorDiscordId: actorDiscord,
      actorName,
      targetEmployeeId: subjectEmp?.id || null,
      newValue: { complaintId, caseId, category, subjectName },
      source: req.isBotRequest ? 'discord' : 'website',
      relatedRecordId: complaintId
    });

    createNotification({
      targetRole: 'OOS',
      category: 'oos',
      title: `New Complaint Submitted (${complaintId})`,
      message: `Category: ${category} | Subject: ${subjectName}`,
      link: '/portal/oos'
    });

    await enqueueAndDispatch('POST_OOS_COMPLAINT', {
      complaintId,
      caseId,
      name: actorName,
      category,
      subject: subjectName,
      description
    }, { actorName });

    broadcast('oos:updated', { action: 'complaint_submitted', complaintId, caseId });
    res.status(201).json({ success: true, complaintId, caseId });
  } catch (err) {
    console.error('Complaint submission error:', err);
    res.status(500).json({ error: 'Failed to submit complaint.' });
  }
});

// Helper middleware so public website AND bot can both use POST /api/complaints
function verifyBotOrTokenOptional() {
  const { INTERNAL_KEY, loadActorByDiscordId } = require('../middleware/auth');
  return (req, res, next) => {
    const internalKey = req.headers['x-internal-key'];
    if (isConfiguredInternalApiKey(INTERNAL_KEY) && internalApiKeyMatches(internalKey, INTERNAL_KEY)) {
      req.isBotRequest = true;
      const actorDiscordId = req.headers['x-actor-discord-id'] || req.body?.complainantDiscordId;
      const actor = actorDiscordId ? loadActorByDiscordId(actorDiscordId) : null;
      req.user = actor?.user || null;
      req.employee = actor?.employee || null;
    }
    next();
  };
}

// Logged-in user can view complaints they submitted
router.get('/my', verifyToken, (req, res) => {
  try {
    const discordId = req.user.discord_id;
    const rows = discordId
      ? db.prepare(`
          SELECT c.complaint_id, c.category, c.subject_name, c.status, c.outcome, c.created_at, o.case_id, o.status as case_status
          FROM complaints c
          LEFT JOIN oos_cases o ON o.complaint_id = c.id
          WHERE c.complainant_discord_id = ?
          ORDER BY c.created_at DESC
        `).all(discordId)
      : [];
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public / Tracker status check by complaintId
router.get('/track/:complaintId', (req, res) => {
  try {
    const row = db.prepare(`
      SELECT c.complaint_id, c.category, c.status, c.outcome, c.created_at, o.case_id, o.status as case_status
      FROM complaints c
      LEFT JOIN oos_cases o ON o.complaint_id = c.id
      WHERE c.complaint_id = ?
    `).get(req.params.complaintId);
    if (!row) return res.status(404).json({ error: 'Complaint not found' });
    res.json(row);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// OOS Queue: list all complaints (OOS ONLY — not regular management!)
router.get('/', verifyBotOrToken, requireOOS, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT c.*, e.display_name as subject_employee_name, e.employee_id as subject_emp_code,
             inv.display_name as investigator_name, o.case_id, o.status as case_status
      FROM complaints c
      LEFT JOIN employees e ON c.subject_employee_id = e.id
      LEFT JOIN employees inv ON c.assigned_investigator_id = inv.id
      LEFT JOIN oos_cases o ON o.complaint_id = c.id
      WHERE (? = 1 OR o.assigned_agent_id = ? OR o.assigned_agent_id IS NULL)
      ORDER BY c.created_at DESC
    `).all(req.permissions?.canReviewOOS ? 1 : 0, req.employee?.id || -1);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
