const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { getSetting } = require('../services/settingsService');
const { broadcast } = require('../services/realtime');
const { verifyBotOrToken, requireOOS, requireOOSLead, requireOOSLeadOrExecutive, requireActiveOOSInvestigator } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const router = express.Router();

// Evidence file upload configuration
const EVIDENCE_UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'evidence');
if (!fs.existsSync(EVIDENCE_UPLOAD_DIR)) {
  fs.mkdirSync(EVIDENCE_UPLOAD_DIR, { recursive: true });
}

const evidenceStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, EVIDENCE_UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    const ext = path.extname(file.originalname);
    cb(null, `evidence-${uniqueSuffix}${ext}`);
  }
});

const uploadEvidence = multer({
  storage: evidenceStorage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max per file
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      'image/jpeg', 'image/png', 'image/gif', 'image/webp',
      'video/mp4', 'video/webm', 'video/quicktime',
      'application/pdf', 'text/plain', 'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/zip'
    ];
    if (!allowedTypes.includes(file.mimetype)) {
      return cb(new Error(`Unsupported file type: ${file.mimetype}`), false);
    }
    cb(null, true);
  }
});

const CASE_STATUSES = [
  'Submitted',
  'Awaiting Review',
  'Assigned',
  'Under Investigation',
  'Awaiting Supervisor Review',
  'Awaiting Lead Agent Approval',
  'Completed',
  'Dismissed'
];

function canReviewAllCases(req) {
  return Boolean(req.permissions?.canReviewOOS);
}

function canAccessCase(req, oosCase) {
  return canReviewAllCases(req) || !oosCase.assigned_agent_id ||
    oosCase.assigned_agent_id === req.employee?.id;
}

function requireCaseAccess(req, res, oosCase) {
  if (!canAccessCase(req, oosCase)) {
    res.status(403).json({ error: 'This case is assigned to another investigator.' });
    return false;
  }
  return true;
}

router.use(verifyBotOrToken, requireOOS);

// OOS Dashboard Summary
router.get('/dashboard', requireActiveOOSInvestigator, (req, res) => {
  try {
    const openCases = db.prepare(`SELECT count(*) as c FROM oos_cases WHERE status NOT IN ('Completed', 'Dismissed')`).get().c;
    const completedCases = db.prepare(`SELECT count(*) as c FROM oos_cases WHERE status = 'Completed'`).get().c;
    const dismissedCases = db.prepare(`SELECT count(*) as c FROM oos_cases WHERE status = 'Dismissed'`).get().c;
    const totalComplaints = db.prepare(`SELECT count(*) as c FROM complaints`).get().c;
    const pendingSecondary = db.prepare(`SELECT count(*) as c FROM disciplinary_actions WHERE status = 'Pending Secondary Review'`).get().c;
    const pendingLead = db.prepare(`SELECT count(*) as c FROM disciplinary_actions WHERE status = 'Pending Lead Agent Approval'`).get().c;
    const totalDisciplinary = db.prepare(`SELECT count(*) as c FROM disciplinary_actions WHERE status IN ('Approved', 'Executed')`).get().c;

    const investigators = db.prepare(`
      SELECT e.id, e.employee_id, e.display_name, e.rank, e.oos_role
      FROM employees e
      WHERE (
        e.is_oos = 1 OR e.division = 'OOS' OR EXISTS (
          SELECT 1 FROM employee_division_memberships m
          WHERE m.employee_id = e.id AND m.division_code = 'OOS'
        )
      ) AND e.status = 'Active'
      ORDER BY e.display_name ASC
    `).all();

    res.json({
      stats: { openCases, completedCases, dismissedCases, totalComplaints, pendingSecondary, pendingLead, totalDisciplinary },
      investigators
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/audit', (req, res) => {
  try {
    if (!req.permissions?.canReviewOOS) {
      return res.status(403).json({ error: 'OOS supervisory authorization required.' });
    }
    const logs = db.prepare(`
      SELECT id, action_type, actor_name, related_record_id, details, created_at
      FROM audit_logs
      WHERE action_type LIKE 'OOS%'
         OR action_type LIKE 'DISCIPLINARY%'
         OR action_type = 'COMPLAINT_SUBMITTED'
      ORDER BY id DESC
      LIMIT 200
    `).all();
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List OOS Cases
router.get('/cases', requireActiveOOSInvestigator, (req, res) => {
  try {
    const { status } = req.query;
    let sql = `
      SELECT o.*, c.complaint_id as complaint_code, c.category, c.complainant_name,
             sub.display_name as subject_employee_name, sub.employee_id as subject_emp_code,
             ag.display_name as investigator_name, la.display_name as lead_agent_name
      FROM oos_cases o
      LEFT JOIN complaints c ON o.complaint_id = c.id
      LEFT JOIN employees sub ON o.subject_employee_id = sub.id
      LEFT JOIN employees ag ON o.assigned_agent_id = ag.id
      LEFT JOIN employees la ON o.lead_agent_id = la.id
      WHERE 1=1
    `;
    const params = [];
    if (status) {
      sql += ` AND o.status = ?`;
      params.push(status);
    }
    if (!canReviewAllCases(req)) {
      sql += ` AND (o.assigned_agent_id = ? OR o.assigned_agent_id IS NULL)`;
      params.push(req.employee?.id || -1);
    }
    sql += ` ORDER BY o.created_at DESC`;
    res.json(db.prepare(sql).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create standalone OOS Case
router.post('/cases', requireActiveOOSInvestigator, (req, res) => {
  try {
    const { title, subjectEmployeeId, subjectName, priority = 'Normal', summary } = req.body;
    if (!title) return res.status(400).json({ error: 'Case title is required' });

    const subEmp = subjectEmployeeId
      ? db.prepare('SELECT id, display_name FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(subjectEmployeeId, subjectEmployeeId, subjectEmployeeId)
      : null;

    const caseId = generateId('OOS');
    db.prepare(`
      INSERT INTO oos_cases (case_id, title, subject_employee_id, subject_name, assigned_agent_id, status, priority, summary)
      VALUES (?, ?, ?, ?, ?, 'Under Investigation', ?, ?)
    `).run(
      caseId,
      sanitizeString(title, 160),
      subEmp?.id || null,
      sanitizeString(subjectName || subEmp?.display_name || 'Unspecified', 80),
      req.employee?.id || null,
      priority,
      sanitizeString(summary || '', 2000)
    );

    logAudit({
      actionType: 'OOS_CASE_CREATED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id || null,
      actorName: req.employee?.display_name || 'OOS',
      targetEmployeeId: subEmp?.id || null,
      relatedRecordId: caseId,
      source: req.authSource || 'website'
    });

    broadcast('oos:updated', { action: 'case_created', caseId });
    res.status(201).json({ caseId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Case Detail (including complaint, evidence, reports, disciplinary actions)
router.get('/cases/:caseId', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare(`
      SELECT o.*, c.complaint_id as complaint_code, c.category, c.complainant_name, c.description as complaint_description,
             sub.display_name as subject_employee_name, sub.employee_id as subject_emp_code, sub.rank as subject_rank,
             ag.display_name as investigator_name, la.display_name as lead_agent_name
      FROM oos_cases o
      LEFT JOIN complaints c ON o.complaint_id = c.id
      LEFT JOIN employees sub ON o.subject_employee_id = sub.id
      LEFT JOIN employees ag ON o.assigned_agent_id = ag.id
      LEFT JOIN employees la ON o.lead_agent_id = la.id
      WHERE o.case_id = ? OR o.id = ?
    `).get(req.params.caseId, req.params.caseId);

    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const evidence = db.prepare(`
      SELECT ev.id, ev.evidence_id, ev.case_id, ev.evidence_type, ev.description, ev.url, ev.content,
             ev.discord_message_link, ev.is_restricted, ev.added_by, ev.created_at,
             ev.file_name, ev.file_size, ev.mime_type, ev.disk_hash, ev.original_discord_message_id,
             ev.access_count, ev.last_accessed_at,
             e.display_name as added_by_name
      FROM oos_evidence ev
      LEFT JOIN employees e ON ev.added_by = e.id
      WHERE ev.case_id = ?
      ORDER BY ev.created_at DESC
    `).all(oosCase.id).map(ev => ({
      ...ev,
      has_file: Boolean(ev.file_name),
      download_url: ev.file_name ? `/api/oos/evidence/${ev.evidence_id}/download` : null
    }));

    const reports = db.prepare(`
      SELECT r.*, a.display_name as author_name, rev.display_name as reviewer_name
      FROM investigation_reports r
      LEFT JOIN employees a ON r.author_id = a.id
      LEFT JOIN employees rev ON r.reviewed_by = rev.id
      WHERE r.case_id = ?
      ORDER BY r.created_at DESC
    `).all(oosCase.id);

    const actions = db.prepare(`
      SELECT d.*, p.display_name as proposed_by_name, t.display_name as target_name,
             sr.display_name as secondary_reviewer_name, la.display_name as lead_agent_name
      FROM disciplinary_actions d
      LEFT JOIN employees p ON d.proposed_by = p.id
      LEFT JOIN employees t ON d.employee_id = t.id
      LEFT JOIN employees sr ON d.secondary_reviewer_id = sr.id
      LEFT JOIN employees la ON d.lead_agent_id = la.id
      WHERE d.case_id = ?
      ORDER BY d.created_at DESC
    `).all(oosCase.id);

    res.json({ oosCase, evidence, reports, actions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Assign investigator to Case
router.post('/cases/:caseId/assign', requireActiveOOSInvestigator, (req, res) => {
  try {
    const investigatorId = req.body.investigatorId || req.employee?.id;
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'Case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const inv = db.prepare(`
      SELECT e.* FROM employees e
      WHERE (e.id = ? OR e.employee_id = ? OR e.discord_id = ?)
        AND e.status = 'Active'
        AND (
          e.is_oos = 1 OR e.division = 'OOS' OR EXISTS (
            SELECT 1 FROM employee_division_memberships m
            WHERE m.employee_id = e.id AND m.division_code = 'OOS'
          )
        )
    `).get(investigatorId, investigatorId, investigatorId);
    if (!inv) return res.status(404).json({ error: 'Active OOS investigator not found' });
    if (!canReviewAllCases(req) && inv.id !== req.employee?.id) {
      return res.status(403).json({ error: 'Investigators may only claim cases for themselves.' });
    }

    db.prepare(`
      UPDATE oos_cases
      SET assigned_agent_id = ?, status = CASE WHEN status IN ('Submitted', 'Awaiting Review') THEN 'Assigned' ELSE status END, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(inv.id, oosCase.id);

    if (oosCase.complaint_id) {
      db.prepare(`UPDATE complaints SET assigned_investigator_id = ?, status = 'Assigned' WHERE id = ?`).run(inv.id, oosCase.complaint_id);
    }

    createNotification({
      recipientEmployeeId: inv.id,
      recipientDiscordId: inv.discord_id,
      category: 'oos',
      title: `OOS Case Assigned: ${oosCase.case_id}`,
      message: `You have been assigned to investigate ${oosCase.title}.`,
      link: '/portal/oos'
    });

    logAudit({
      actionType: 'OOS_CASE_ASSIGNED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      targetEmployeeId: inv.id,
      relatedRecordId: oosCase.case_id,
      newValue: inv.display_name,
      source: req.authSource || 'website'
    });

    broadcast('oos:updated', { action: 'assigned', caseId: oosCase.case_id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Case Status / Findings / Close
router.patch('/cases/:caseId', requireActiveOOSInvestigator, (req, res) => {
  try {
    const { status, summary, findings, outcome } = req.body;
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'Case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    if (status && !CASE_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Allowed: ${CASE_STATUSES.join(', ')}` });
    }
    if (['Completed', 'Dismissed', 'Awaiting Supervisor Review', 'Awaiting Lead Agent Approval'].includes(status) &&
      !canReviewAllCases(req)) {
      return res.status(403).json({ error: 'OOS supervisory authorization is required for case review and closure.' });
    }

    const isClosed = status === 'Completed' || status === 'Dismissed';
    db.prepare(`
      UPDATE oos_cases
      SET status = COALESCE(?, status),
          summary = COALESCE(?, summary),
          findings = COALESCE(?, findings),
          outcome = COALESCE(?, outcome),
          closed_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE closed_at END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(status ?? null, summary ?? null, findings ?? null, outcome ?? null, isClosed ? 1 : 0, oosCase.id);

    if (oosCase.complaint_id && (status || outcome)) {
      db.prepare(`UPDATE complaints SET status = COALESCE(?, status), outcome = COALESCE(?, outcome) WHERE id = ?`)
        .run(status ?? null, outcome ?? null, oosCase.complaint_id);
    }

    logAudit({
      actionType: 'OOS_CASE_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      previousValue: oosCase.status,
      newValue: status || oosCase.status,
      source: req.authSource || 'website'
    });

    broadcast('oos:updated', { action: 'updated', caseId: oosCase.case_id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Restricted Evidence to Case
router.post('/cases/:caseId/evidence', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'Case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { evidenceType = 'Link', description, url, content, discordMessageLink } = req.body;
    if (!description && !url && !content) {
      return res.status(400).json({ error: 'Evidence description, url, or content is required.' });
    }

    const evidenceId = generateId('EVD');
    db.prepare(`
      INSERT INTO oos_evidence (evidence_id, case_id, evidence_type, description, url, content, discord_message_link, is_restricted, added_by,
        file_name, file_path, file_size, mime_type, disk_hash, original_discord_message_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      evidenceId,
      oosCase.id,
      sanitizeString(evidenceType, 40),
      sanitizeString(description || '', 500),
      sanitizeString(url || '', 1000),
      sanitizeString(content || '', 4000),
      sanitizeString(discordMessageLink || '', 500),
      req.employee?.id || null,
      sanitizeString(req.body?.file_name || '', 255),
      sanitizeString(req.body?.file_path || '', 500),
      req.body?.file_size ? parseInt(req.body.file_size, 10) : null,
      sanitizeString(req.body?.mime_type || '', 100),
      sanitizeString(req.body?.disk_hash || '', 64),
      sanitizeString(req.body?.original_discord_message_id || '', 50)
    );

    logAudit({
      actionType: 'OOS_EVIDENCE_ADDED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { evidenceId, evidenceType, fileName: req.body?.file_name || null },
      source: req.authSource || 'website'
    });

    res.status(201).json({ success: true, evidenceId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload evidence file to case
router.post('/cases/:caseId/evidence/upload', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, uploadEvidence.single('file'), async (req, res) => {
  try {
    const caseId = req.params.caseId;
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(caseId, caseId);
    if (!oosCase) return res.status(404).json({ error: 'Case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const { description, evidenceType = 'File', discordMessageId } = req.body;
    const filePath = req.file.path;
    const fileSize = req.file.size;
    const mimeType = req.file.mimetype;
    const originalName = req.file.originalname;

    // Compute disk hash for integrity verification
    const fileBuffer = fs.readFileSync(filePath);
    const diskHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    const evidenceId = generateId('EVD');
    const relativePath = path.relative(path.join(__dirname, '..', 'uploads'), filePath);
    db.prepare(`
      INSERT INTO oos_evidence (evidence_id, case_id, evidence_type, description, url, content, discord_message_link, is_restricted, added_by,
        file_name, file_path, file_size, mime_type, disk_hash, original_discord_message_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      evidenceId,
      oosCase.id,
      sanitizeString(evidenceType, 40),
      sanitizeString(description || '', 500),
      '', // url - file-based evidence has no external URL
      '', // content - file-based evidence has no inline content
      sanitizeString(req.body?.discord_message_link || '', 500),
      req.employee?.id || null,
      sanitizeString(originalName, 255),
      relativePath,
      fileSize,
      sanitizeString(mimeType, 100),
      diskHash,
      sanitizeString(discordMessageId || null, 50)
    );

    logAudit({
      actionType: 'OOS_EVIDENCE_UPLOADED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      actorDiscordId: req.user?.discord_id || req.employee?.discord_id || null,
      relatedRecordId: oosCase.case_id,
      newValue: { evidenceId, evidenceType, fileName: originalName, fileSize, mimeType, diskHash },
      source: req.authSource || 'website'
    });

    broadcast('oos:evidence_uploaded', { evidenceId, caseId: oosCase.case_id, fileName: originalName }, { publicOnly: false });
    res.status(201).json({ success: true, evidenceId, fileName: originalName, fileSize, mimeType, diskHash });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Download evidence file (secure, OOS access required)
router.get('/evidence/:evidenceId/download', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    // Verify case access
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    if (!evidence.file_path) {
      return res.status(400).json({ error: 'No file associated with this evidence record.' });
    }

    const fullPath = path.join(__dirname, '..', 'uploads', evidence.file_path);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'Evidence file not found on disk.' });
    }

    // Verify disk hash integrity if available
    if (evidence.disk_hash) {
      try {
        const currentHash = crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
        if (currentHash !== evidence.disk_hash) {
          return res.status(500).json({ error: 'Evidence file integrity check failed.' });
        }
      } catch {}
    }

    // Log access
    const logId = generateId('EVA');
    db.prepare(`
      INSERT INTO oos_evidence_access_log (log_id, evidence_id, accessed_by, accessed_by_discord_id, action, ip_address)
      VALUES (?, ?, ?, ?, 'download', ?)
    `).run(
      logId,
      evidence.id,
      req.employee?.id || null,
      req.user?.discord_id || req.employee?.discord_id || null,
      req.ip || null
    );
    db.prepare(`UPDATE oos_evidence SET access_count = COALESCE(access_count, 0) + 1, last_accessed_at = CURRENT_TIMESTAMP WHERE id = ?`).run(evidence.id);

    logAudit({
      actionType: 'OOS_EVIDENCE_ACCESSED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      actorDiscordId: req.user?.discord_id || req.employee?.discord_id || null,
      relatedRecordId: oosCase.case_id,
      newValue: { evidenceId: evidence.evidence_id, action: 'download', fileName: evidence.file_name },
      source: req.authSource || 'website'
    });

    broadcast('oos:evidence_accessed', { evidenceId: evidence.evidence_id, caseId: oosCase.case_id, action: 'download' }, { publicOnly: false });

    res.setHeader('Content-Disposition', `attachment; filename="${evidence.file_name || 'evidence'}"`);
    res.setHeader('Content-Type', evidence.mime_type || 'application/octet-stream');
    res.setHeader('Content-Length', evidence.file_size || fs.statSync(fullPath).size);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get evidence metadata (for preview, OOS access required)
router.get('/evidence/:evidenceId/metadata', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const accessLogs = db.prepare(`
      SELECT al.action, al.created_at, e.display_name as accessed_by_name
      FROM oos_evidence_access_log al
      LEFT JOIN employees e ON al.accessed_by = e.id
      WHERE al.evidence_id = ?
      ORDER BY al.created_at DESC
      LIMIT 50
    `).all(evidence.id);

    res.json({
      evidence_id: evidence.evidence_id,
      case_id: oosCase.case_id,
      evidence_type: evidence.evidence_type,
      description: evidence.description,
      file_name: evidence.file_name,
      file_size: evidence.file_size,
      mime_type: evidence.mime_type,
      disk_hash: evidence.disk_hash,
      is_restricted: evidence.is_restricted,
      added_by: evidence.added_by,
      created_at: evidence.created_at,
      access_count: evidence.access_count,
      last_accessed_at: evidence.last_accessed_at,
      has_file: Boolean(evidence.file_path),
      download_url: evidence.file_path ? `/api/oos/evidence/${evidence.evidenceId}/download` : null,
      access_history: accessLogs
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Submit Investigation Report
router.post('/cases/:caseId/reports', requireActiveOOSInvestigator, async (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'Case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { findings, recommendation } = req.body;
    if (!findings) return res.status(400).json({ error: 'Findings are required' });

    const reportId = generateId('REP');
    db.prepare(`
      INSERT INTO investigation_reports (report_id, case_id, author_id, findings, recommendation, status)
      VALUES (?, ?, ?, ?, ?, 'Submitted')
    `).run(reportId, oosCase.id, req.employee?.id || null, sanitizeString(findings, 5000), sanitizeString(recommendation || '', 1000));

    db.prepare(`UPDATE oos_cases SET status = 'Awaiting Supervisor Review', findings = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(sanitizeString(findings, 5000), oosCase.id);

    logAudit({
      actionType: 'OOS_REPORT_SUBMITTED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: reportId,
      newValue: { caseId: oosCase.case_id, recommendation },
      source: req.authSource || 'website'
    });

    await enqueueAndDispatch('OOS_NOTIFICATION', {
      title: `Investigation Report Submitted (${oosCase.case_id})`,
      message: `Report ${reportId} submitted by ${req.employee?.display_name || 'Investigator'} — awaiting supervisor review.`
    }).catch(() => {});

    broadcast('oos:updated', { action: 'report_submitted', caseId: oosCase.case_id, reportId });
    res.status(201).json({ success: true, reportId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List Disciplinary Actions (OOS / Deputy / Director)
router.get('/disciplinary', (req, res) => {
  try {
    if (!req.permissions?.canReviewOOS) {
      return res.status(403).json({ error: 'OOS supervisory authorization required.' });
    }
    const { status } = req.query;
    let sql = `
      SELECT d.*, o.case_id as case_code,
             t.display_name as target_name, t.employee_id as target_emp_code, t.rank as target_rank,
             p.display_name as proposed_by_name,
             sr.display_name as secondary_reviewer_name,
             la.display_name as lead_agent_name
      FROM disciplinary_actions d
      LEFT JOIN oos_cases o ON d.case_id = o.id
      JOIN employees t ON d.employee_id = t.id
      JOIN employees p ON d.proposed_by = p.id
      LEFT JOIN employees sr ON d.secondary_reviewer_id = sr.id
      LEFT JOIN employees la ON d.lead_agent_id = la.id
      WHERE 1=1
    `;
    const params = [];
    if (status) {
      sql += ` AND d.status = ?`;
      params.push(status);
    }
    sql += ` ORDER BY d.created_at DESC`;
    res.json(db.prepare(sql).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Propose Disciplinary Action (OOS, Deputy, Director ONLY)
router.post('/disciplinary', async (req, res) => {
  try {
    if (!req.employee) return res.status(403).json({ error: 'Employee profile required to propose disciplinary action.' });
    if (!req.permissions?.canReviewOOS) {
      return res.status(403).json({ error: 'OOS supervisory authorization is required to propose disciplinary action.' });
    }

    const { caseId, targetEmployeeId, actionType, reason, evidence } = req.body;
    if (!targetEmployeeId || !actionType || !reason) {
      return res.status(400).json({ error: 'targetEmployeeId, actionType, and reason are required.' });
    }

    const target = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?')
      .get(targetEmployeeId, targetEmployeeId, targetEmployeeId);
    if (!target) return res.status(404).json({ error: 'Target employee not found.' });

    let oosCase = null;
    if (caseId) {
      oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(caseId, caseId);
      if (!oosCase) return res.status(404).json({ error: 'OOS case not found.' });
      if (!requireCaseAccess(req, res, oosCase)) return;
    }

    const discSettings = getSetting('disciplinary_settings', {
      availableActions: ['Verbal Warning', 'Written Warning', 'Strike', 'Suspension', 'Demotion', 'Termination', 'Blacklist'],
      severeActions: ['Blacklist', 'Termination', 'Demotion', 'Suspension']
    });
    if (!Array.isArray(discSettings.availableActions) ||
      !discSettings.availableActions.includes(actionType)) {
      return res.status(400).json({ error: 'Invalid disciplinary action type.' });
    }
    const severeList = discSettings.severeActions || ['Blacklist', 'Termination', 'Demotion', 'Suspension'];
    const isSevere = severeList.some(s => s.toLowerCase() === String(actionType).toLowerCase()) ? 1 : 0;

    const actionId = generateId('DSC');
    const isExecutiveOverride = Boolean(req.permissions?.isExecutive);
    const initialStatus = isExecutiveOverride ? 'Executed' : 'Pending Secondary Review';
    db.prepare(`
      INSERT INTO disciplinary_actions (
        action_id, case_id, employee_id, action_type, reason, evidence,
        status, proposed_by, is_severe, executive_override, executive_override_reason, executive_override_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(
      actionId,
      oosCase?.id || null,
      target.id,
      sanitizeString(actionType, 60),
      sanitizeString(reason, 2000),
      sanitizeString(evidence || '', 2000),
      initialStatus,
      req.employee.id,
      isSevere,
      isExecutiveOverride ? 1 : 0,
      isExecutiveOverride ? sanitizeString(reason, 2000) : null
    );

    if (isExecutiveOverride) {
      logAudit({
        actionType: 'DISCIPLINARY_EXECUTIVE_OVERRIDE',
        actorId: req.employee.id,
        actorDiscordId: req.user?.discord_id || req.employee.discord_id,
        actorName: req.employee.display_name,
        targetEmployeeId: target.id,
        targetDiscordId: target.discord_id,
        newValue: { actionId, actionType, isSevere: Boolean(isSevere), reason, executiveOverride: true },
        reason: `Executive override bypassed secondary review: ${sanitizeString(reason, 2000)}`,
        source: req.authSource || 'website',
        relatedRecordId: actionId
      });

      const inserted = db.prepare('SELECT * FROM disciplinary_actions WHERE action_id = ?').get(actionId);
      await finalizeDisciplinaryAction(
        { ...inserted, target_discord_id: target.discord_id, target_name: target.display_name },
        req.employee,
        'executive',
        `Executive override: ${sanitizeString(reason, 2000)}`,
        res,
        req.authSource
      );
      return;
    }

    if (oosCase) {
      db.prepare(`UPDATE oos_cases SET status = 'Awaiting Supervisor Review', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(oosCase.id);
    }

    logAudit({
      actionType: 'DISCIPLINARY_PROPOSED',
      actorId: req.employee.id,
      actorDiscordId: req.user?.discord_id || req.employee.discord_id,
      actorName: req.employee.display_name,
      targetEmployeeId: target.id,
      targetDiscordId: target.discord_id,
      newValue: { actionId, actionType, isSevere: Boolean(isSevere), reason },
      source: req.authSource || 'website',
      relatedRecordId: actionId
    });

    createNotification({
      targetRole: 'OOS',
      category: 'disciplinary',
      title: `Disciplinary Secondary Review Needed (${actionId})`,
      message: `${req.employee.display_name} proposed "${actionType}" for ${target.display_name}. Secondary supervisor review is required.`,
      link: '/portal/oos'
    });

    await enqueueAndDispatch('OOS_NOTIFICATION', {
      title: `Disciplinary Review Required (${actionId})`,
      message: `Action: **${actionType}** against **${target.display_name}**\nProposed by: ${req.employee.display_name}\nStatus: Pending Secondary Review`
    }).catch(() => {});

    broadcast('oos:updated', { action: 'disciplinary_proposed', actionId });
    res.status(201).json({ success: true, actionId, isSevere: Boolean(isSevere), status: 'Pending Secondary Review' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Secondary Supervisor Review OR Lead Agent Approval (Enforces non-self-approval and mandatory chain!)
router.post('/disciplinary/:actionId/review', async (req, res) => {
  try {
    if (!req.employee) return res.status(403).json({ error: 'Employee profile required to review.' });

    const { decision, notes, stage } = req.body; // decision: 'approve' | 'reject'
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'decision must be approve or reject' });
    }

    const action = db.prepare(`
      SELECT d.*, t.discord_id as target_discord_id, t.display_name as target_name, t.rank as target_rank
      FROM disciplinary_actions d
      JOIN employees t ON d.employee_id = t.id
      WHERE d.action_id = ? OR d.id = ?
    `).get(req.params.actionId, req.params.actionId);

    if (!action) return res.status(404).json({ error: 'Disciplinary action not found' });

    // CRITICAL: Never let someone approve their own disciplinary proposal!
    if (action.proposed_by === req.employee.id) {
      return res.status(403).json({ error: 'Security violation blocked: you cannot review or approve your own disciplinary proposal.' });
    }

    const activeStage = stage || (action.status === 'Pending Lead Agent Approval' ? 'lead' : 'secondary');

    if (activeStage === 'secondary') {
      if (action.status !== 'Pending Secondary Review') {
        return res.status(400).json({ error: `Action is not awaiting secondary review (current: ${action.status}).` });
      }
      if (!req.permissions?.canReviewOOS) {
        return res.status(403).json({ error: 'Secondary review requires OOS supervisory authorization.' });
      }

      db.prepare(`
        INSERT INTO disciplinary_approvals (action_id, approver_id, approval_stage, decision, notes)
        VALUES (?, ?, 'Secondary Review', ?, ?)
      `).run(action.id, req.employee.id, decision, sanitizeString(notes || '', 1000));

      if (decision === 'reject') {
        db.prepare(`
          UPDATE disciplinary_actions
          SET status = 'Rejected by Secondary', secondary_reviewer_id = ?, secondary_approved = 0,
              secondary_approved_at = CURRENT_TIMESTAMP, secondary_notes = ?
          WHERE id = ?
        `).run(req.employee.id, sanitizeString(notes || '', 1000), action.id);
      } else if (action.is_severe) {
        db.prepare(`
          UPDATE disciplinary_actions
          SET status = 'Pending Lead Agent Approval', secondary_reviewer_id = ?, secondary_approved = 1,
              secondary_approved_at = CURRENT_TIMESTAMP, secondary_notes = ?
          WHERE id = ?
        `).run(req.employee.id, sanitizeString(notes || '', 1000), action.id);

        if (action.case_id) {
          db.prepare(`UPDATE oos_cases SET status = 'Awaiting Lead Agent Approval', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(action.case_id);
        }

        createNotification({
          targetRole: 'OOS',
          category: 'disciplinary',
          title: `Lead Agent Approval Required (${action.action_id})`,
          message: `Severe action "${action.action_type}" for ${action.target_name} passed secondary review and requires Lead Agent approval.`,
          link: '/portal/oos'
        });
      } else {
        // Non-severe punishment approved after secondary review -> finalize & apply!
        await finalizeDisciplinaryAction(action, req.employee, 'secondary', notes, res, req.authSource);
        return;
      }

      logAudit({
        actionType: 'DISCIPLINARY_SECONDARY_REVIEW',
        actorId: req.employee.id,
        actorName: req.employee.display_name,
        targetEmployeeId: action.employee_id,
        relatedRecordId: action.action_id,
        newValue: { decision, nextStatus: decision === 'reject' ? 'Rejected by Secondary' : 'Pending Lead Agent Approval' },
        reason: notes || null,
        source: req.authSource || 'website'
      });

      broadcast('oos:updated', { action: 'secondary_reviewed', actionId: action.action_id });
      return res.json({ success: true, status: decision === 'reject' ? 'Rejected by Secondary' : 'Pending Lead Agent Approval' });
    }

    if (activeStage === 'lead') {
      if (action.status !== 'Pending Lead Agent Approval') {
        return res.status(400).json({ error: `Action is not awaiting Lead Agent approval (current: ${action.status}).` });
      }
      if (!req.permissions?.canLeadOOS) {
        return res.status(403).json({ error: 'OOS Lead Agent or Department Oversight authorization is required for severe actions.' });
      }
      if (action.secondary_reviewer_id === req.employee.id) {
        return res.status(403).json({ error: 'A different Lead Agent must complete final approval.' });
      }

      db.prepare(`
        INSERT INTO disciplinary_approvals (action_id, approver_id, approval_stage, decision, notes)
        VALUES (?, ?, 'Lead Agent Approval', ?, ?)
      `).run(action.id, req.employee.id, decision, sanitizeString(notes || '', 1000));

      if (decision === 'reject') {
        db.prepare(`
          UPDATE disciplinary_actions
          SET status = 'Rejected by Lead Agent', lead_agent_id = ?, lead_approved = 0,
              lead_approved_at = CURRENT_TIMESTAMP, lead_notes = ?
          WHERE id = ?
        `).run(req.employee.id, sanitizeString(notes || '', 1000), action.id);

        logAudit({
          actionType: 'DISCIPLINARY_LEAD_REJECTED',
          actorId: req.employee.id,
          actorName: req.employee.display_name,
          targetEmployeeId: action.employee_id,
          relatedRecordId: action.action_id,
          reason: notes || null,
          source: req.authSource || 'website'
        });

        broadcast('oos:updated', { action: 'lead_rejected', actionId: action.action_id });
        return res.json({ success: true, status: 'Rejected by Lead Agent' });
      }

      await finalizeDisciplinaryAction(action, req.employee, 'lead', notes, res, req.authSource);
      return;
    }

    res.status(400).json({ error: 'Invalid approval stage' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function finalizeDisciplinaryAction(action, approver, stage, notes, res, source = 'website') {
  if (stage === 'secondary') {
    db.prepare(`
      UPDATE disciplinary_actions
      SET status = 'Executed', secondary_reviewer_id = ?, secondary_approved = 1,
          secondary_approved_at = CURRENT_TIMESTAMP, secondary_notes = ?, finalized_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(approver.id, sanitizeString(notes || '', 1000), action.id);
  } else {
    db.prepare(`
      UPDATE disciplinary_actions
      SET status = 'Executed', lead_agent_id = ?, lead_approved = 1,
          lead_approved_at = CURRENT_TIMESTAMP, lead_notes = ?, finalized_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(approver.id, sanitizeString(notes || '', 1000), action.id);
  }

  // Apply employee status consequences when applicable
  const typeLower = action.action_type.toLowerCase();
  if (typeLower.includes('blacklist')) {
    db.prepare(`UPDATE employees SET status = 'Blacklisted', is_on_duty = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(action.employee_id);
    if (action.target_discord_id) {
      await enqueueAndDispatch('SYNC_DUTY_ROLE', { discordId: action.target_discord_id, onDuty: false }).catch(() => {});
    }
  } else if (typeLower.includes('termination')) {
    db.prepare(`UPDATE employees SET status = 'Terminated', is_on_duty = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(action.employee_id);
    if (action.target_discord_id) {
      await enqueueAndDispatch('SYNC_DUTY_ROLE', { discordId: action.target_discord_id, onDuty: false }).catch(() => {});
    }
  } else if (typeLower.includes('suspension')) {
    db.prepare(`UPDATE employees SET status = 'Suspended', is_on_duty = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(action.employee_id);
    if (action.target_discord_id) {
      await enqueueAndDispatch('SYNC_DUTY_ROLE', { discordId: action.target_discord_id, onDuty: false }).catch(() => {});
    }
  } else if (typeLower.includes('demotion')) {
    const currentRank = db.prepare('SELECT level FROM rank_definitions WHERE name = ?').get(action.target_rank);
    if (currentRank && currentRank.level > 1) {
      const lowerRank = db.prepare('SELECT * FROM rank_definitions WHERE level = ?').get(currentRank.level - 1);
      if (lowerRank) {
        db.prepare(`
          UPDATE employees
          SET rank = ?, is_management = ?, is_executive = ?,
              is_deputy = ?, is_director = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(
          lowerRank.name,
          Number(Boolean(lowerRank.is_management)),
          Number(Boolean(lowerRank.is_executive)),
          Number(lowerRank.name === 'Deputy Director'),
          Number(lowerRank.name === 'Director'),
          action.employee_id
        );
        const target = db.prepare('SELECT user_id FROM employees WHERE id = ?').get(action.employee_id);
        if (target?.user_id) {
          db.prepare(`
            UPDATE users
            SET is_executive = ?, is_director = ?
            WHERE id = ? AND is_admin = 0
          `).run(Number(Boolean(lowerRank.is_executive)), Number(lowerRank.name === 'Director'), target.user_id);
        }
        db.prepare(`INSERT INTO employee_ranks (employee_id, old_rank, new_rank, changed_by, reason) VALUES (?, ?, ?, ?, ?)`)
          .run(action.employee_id, action.target_rank, lowerRank.name, approver.id, `OOS Disciplinary (${action.action_id})`);
        if (action.target_discord_id) {
          await enqueueAndDispatch('SYNC_RANK_ROLE', { discordId: action.target_discord_id, oldRank: action.target_rank, newRank: lowerRank.name }).catch(() => {});
          await enqueueAndDispatch('SYNC_PERMISSION_ROLES', { discordId: action.target_discord_id }).catch(() => {});
        }
      }
    }
  }

  db.prepare(`
    INSERT INTO employee_history (history_id, employee_id, change_type, new_value, reason, changed_by, source)
    VALUES (?, ?, 'DISCIPLINARY_ACTION', ?, ?, ?, ?)
  `).run(generateId('HIS'), action.employee_id, action.action_type, action.reason, approver.id, source);

  if (action.case_id) {
    db.prepare(`UPDATE oos_cases SET status = 'Completed', outcome = ?, closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(`${action.action_type} executed (${action.action_id})`, action.case_id);
  }

  logAudit({
    actionType: 'DISCIPLINARY_EXECUTED',
    actorId: approver.id,
    actorName: approver.display_name,
    targetEmployeeId: action.employee_id,
    targetDiscordId: action.target_discord_id,
    relatedRecordId: action.action_id,
    newValue: { actionType: action.action_type, stage, notes },
    reason: action.reason,
    source
  });

  createNotification({
    recipientEmployeeId: action.employee_id,
    recipientDiscordId: action.target_discord_id,
    category: 'disciplinary',
    title: `Disciplinary Notice: ${action.action_type}`,
    message: `OOS action ${action.action_id} (${action.action_type}) has been finalized. Reason: ${action.reason}`,
    link: '/portal/profile'
  });

  await enqueueAndDispatch('OOS_NOTIFICATION', {
    title: `Disciplinary Action Finalized (${action.action_id})`,
    message: `**${action.action_type}** executed for **${action.target_name}** by approval of ${approver.display_name}.`
  }).catch(() => {});

  broadcast('oos:updated', { action: 'disciplinary_executed', actionId: action.action_id });
  return res.json({ success: true, status: 'Executed' });
}

// OOS membership management (Phase 2A)
router.get('/members', (req, res) => {
  if (!req.permissions?.isOOSLead && !req.permissions?.isExecutive) return res.status(403).json({ error: 'Forbidden' });
  const rows = db.prepare(`
    SELECT e.id, e.employee_id, e.display_name, e.discord_id, e.rank, e.oos_role, e.status
    FROM employees e
    WHERE e.is_oos = 1 OR EXISTS (SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = e.id AND m.division_code = 'OOS')
  `).all();
  res.json({ members: rows });
});

router.post('/members', (req, res) => {
  if (!req.permissions?.isOOSLead && !req.permissions?.isExecutive) return res.status(403).json({ error: 'Forbidden' });
  const employeeId = req.body?.employee_id || req.body?.employeeId;
  const oosRole = req.body?.oos_role || 'Trainee Agent';
  const emp = db.prepare('SELECT id FROM employees WHERE employee_id = ? OR id = ?').get(employeeId, employeeId);
  if (!emp) return res.status(404).json({ error: 'Employee not found' });
  const existing = db.prepare("SELECT 1 FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'OOS'").get(emp.id);
  if (existing) return res.status(409).json({ error: 'Already an OOS member' });
  db.prepare("INSERT INTO employee_division_memberships (employee_id, division_code, role_in_division) VALUES (?, 'OOS', ?)").run(emp.id, oosRole);
  db.prepare('UPDATE employees SET is_oos = 1, oos_role = ? WHERE id = ?').run(oosRole, emp.id);
  logAudit({
    actionType: 'oos_member_added',
    actorId: req.employee?.id || null,
    actorName: req.employee?.display_name || 'OOS',
    targetEmployeeId: emp.id,
    newValue: { oosRole },
    source: req.authSource || 'website'
  });

  broadcast('oos:member_added', { employeeId: emp.id, employeeCode: emp.employee_id, oosRole }, { publicOnly: false });
  res.json({ success: true });
});

router.delete('/members/:employeeId', (req, res) => {
  if (!req.permissions?.isOOSLead && !req.permissions?.isExecutive) return res.status(403).json({ error: 'Forbidden' });
  const emp = db.prepare('SELECT id FROM employees WHERE employee_id = ? OR id = ?').get(req.params.employeeId, req.params.employeeId);
  if (!emp) return res.status(404).json({ error: 'Employee not found' });
  db.prepare("DELETE FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'OOS'").run(emp.id);
  db.prepare('UPDATE employees SET is_oos = 0, oos_role = NULL WHERE id = ?').run(emp.id);
  logAudit({
    actionType: 'oos_member_removed',
    actorId: req.employee?.id || null,
    actorName: req.employee?.display_name || 'OOS',
    targetEmployeeId: emp.id,
    newValue: {}, source: req.authSource || 'website'
  });

  broadcast('oos:member_removed', { employeeId: emp.id, employeeCode: emp.employee_id }, { publicOnly: false });
  res.json({ success: true });
});

// ============================================================================
// OOS Trainee Training Area (Phase 2B-4A)
// Access: OOS Trainees, Lead Agents, and Executive Board
// ============================================================================

// Trainee Training Area: onboarding, training records, progress, trainer info
router.get('/training-area', (req, res) => {
  try {
    const emp = req.employee;
    if (!emp) return res.status(403).json({ error: 'Employee profile required.' });

    const isTrainee = emp.oos_role === 'Trainee Agent';
    const isLeadOrExec = Boolean(req.permissions?.isOOSLead || req.permissions?.isExecutive);

    if (!isTrainee && !isLeadOrExec) {
      return res.status(403).json({ error: 'Trainee Training Area access requires OOS trainee, Lead Agent, or Executive Board authorization.' });
    }

    const targetId = (isLeadOrExec && req.query.employeeId) ? parseInt(req.query.employeeId, 10) : emp.id;
    const isOwnView = targetId === emp.id;

    const targetEmp = db.prepare('SELECT id, employee_id, display_name, rank, oos_role, status, training_status, division FROM employees WHERE id = ?').get(targetId);
    if (!targetEmp) return res.status(404).json({ error: 'Employee not found' });

    // Lead/executive can view any trainee; trainees can only view themselves
    if (isTrainee && targetId !== emp.id) {
      return res.status(403).json({ error: 'Trainees can only view their own training area.' });
    }

    const records = db.prepare(`
      SELECT tr.*, f.display_name as fto_name
      FROM training_records tr
      LEFT JOIN employees f ON tr.fto_employee_id = f.id
      WHERE tr.trainee_employee_id = ?
      ORDER BY tr.started_at DESC
    `).all(targetId);

    const sessions = db.prepare(`
      SELECT ts.*, ins.display_name as instructor_name
      FROM training_sessions ts
      LEFT JOIN employees ins ON ts.instructor_employee_id = ins.id
      WHERE ts.trainee_employee_id = ?
      ORDER BY ts.session_date DESC
    `).all(targetId);

    const certifications = db.prepare(`
      SELECT c.*, iss.display_name as issued_by_name
      FROM certifications c
      LEFT JOIN employees iss ON c.issued_by = iss.id
      WHERE c.employee_id = ?
      ORDER BY c.issued_at DESC
    `).all(targetId);

    const ftoAssignment = db.prepare(`
      SELECT fa.*, f.display_name as fto_name
      FROM fto_assignments fa
      LEFT JOIN employees f ON fa.fto_employee_id = f.id
      WHERE fa.trainee_employee_id = ? AND fa.status = 'Active'
      ORDER BY fa.assigned_at DESC
      LIMIT 1
    `).get(targetId);

    const announcements = db.prepare(`
      SELECT id, title, content, author_id, is_pinned, division_code, created_at
      FROM announcements
      WHERE (division_code = 'OOS' OR division_code IS NULL OR division_code = '')
      ORDER BY is_pinned DESC, created_at DESC
      LIMIT 10
    `).all();

    res.json({
      trainee: {
        id: targetEmp.id,
        employee_id: targetEmp.employee_id,
        display_name: targetEmp.display_name,
        rank: targetEmp.rank,
        oos_role: targetEmp.oos_role,
        status: targetEmp.status,
        training_status: targetEmp.training_status,
        division: targetEmp.division
      },
      isTrainee: targetEmp.oos_role === 'Trainee Agent',
      isOwnView: targetId === emp.id,
      records,
      sessions,
      certifications,
      fto_assignment: ftoAssignment || null,
      announcements,
      onboarding: {
        welcome_message: 'Welcome to the Office of Operator Standards (OOS) Trainee Training Area.',
        handbook_available: true,
        training_requirements: [
          'Complete Phase 1 field training sessions',
          'Pass all required evaluations',
          'Earn OOS Investigator certification',
          'Receive sponsorship from an OOS Lead Agent for promotion'
        ],
        progression_steps: [
          { step: 1, title: 'Enrollment', description: 'Enrolled in Field Training Program', completed: records.length > 0 },
          { step: 2, title: 'Training Sessions', description: 'Complete required training sessions', completed: sessions.length > 0 },
          { step: 3, title: 'Certification', description: 'Earn OOS Investigator certification', completed: certifications.some(c => c.certification_name === 'OOS Investigator') },
          { step: 4, title: 'Promotion Review', description: 'OOS Lead Agent reviews for promotion to active investigator', completed: false }
        ]
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// OOS Master Database (Phase 2B-4A)
// Access: Lead Agents and Executive Board only
// ============================================================================

// Master Database: Personnel roster with search and filter
router.get('/master-database/personnel', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const { search, status, oosRole, division, rank } = req.query;
    let sql = `
      SELECT e.id, e.employee_id, e.display_name, e.discord_id, e.rank, e.oos_role, e.status,
             e.division, e.training_status, e.is_oos, e.is_fto, e.is_management, e.is_executive,
             e.is_deputy, e.is_director, e.created_at, e.updated_at
      FROM employees e
      WHERE e.is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m
        WHERE m.employee_id = e.id AND m.division_code = 'OOS'
      )
    `;
    const params = [];
    if (search) {
      sql += ` AND (e.display_name LIKE ? OR e.employee_id LIKE ? OR e.discord_id LIKE ?)`;
      const term = `%${search}%`;
      params.push(term, term, term);
    }
    if (status) {
      sql += ` AND e.status = ?`;
      params.push(status);
    }
    if (oosRole) {
      sql += ` AND e.oos_role = ?`;
      params.push(oosRole);
    }
    if (division) {
      sql += ` AND e.division = ?`;
      params.push(division);
    }
    if (rank) {
      sql += ` AND e.rank = ?`;
      params.push(rank);
    }
    sql += ` ORDER BY e.display_name ASC`;
    const rows = db.prepare(sql).all(...params);
    res.json({ personnel: rows, count: rows.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Master Database: Permission overview for all OOS members
router.get('/master-database/permissions', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT e.id, e.employee_id, e.display_name, e.rank, e.oos_role, e.status, e.division,
             e.is_oos, e.is_fto, e.is_management, e.is_executive, e.is_deputy, e.is_director
      FROM employees e
      WHERE e.is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m
        WHERE m.employee_id = e.id AND m.division_code = 'OOS'
      )
      ORDER BY e.display_name ASC
    `).all();

    const permissionOverview = rows.map(emp => {
      const oosRole = emp.oos_role || 'Member';
      const isLead = ['Lead Agent', 'Department Oversight'].includes(oosRole);
      const isSupervisor = ['Supervisory Agent', 'Supervisor', 'Lead Agent', 'Department Oversight'].includes(oosRole) || isLead;
      return {
        id: emp.id,
        employee_id: emp.employee_id,
        display_name: emp.display_name,
        rank: emp.rank,
        oos_role: emp.oos_role,
        status: emp.status,
        division: emp.division,
        permissions: {
          isOOS: Boolean(emp.is_oos),
          isOOSLead: Boolean(emp.is_executive || isLead),
          canReviewOOS: Boolean(emp.is_executive || isSupervisor),
          canLeadOOS: Boolean(emp.is_executive || isLead),
          isExecutive: Boolean(emp.is_executive),
          isManagement: Boolean(emp.is_management),
          isFTO: Boolean(emp.is_fto)
        }
      };
    });
    res.json({ permissions: permissionOverview, count: permissionOverview.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Master Database: Membership overview
router.get('/master-database/membership', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const members = db.prepare(`
      SELECT e.id, e.employee_id, e.display_name, e.rank, e.oos_role, e.status, e.division,
             m.role_in_division, m.assigned_at, m.assigned_by,
             a.display_name as assigned_by_name
      FROM employees e
      LEFT JOIN employee_division_memberships m
        ON m.employee_id = e.id AND m.division_code = 'OOS'
      LEFT JOIN employees a ON m.assigned_by = a.id
      WHERE e.is_oos = 1 OR m.employee_id IS NOT NULL
      ORDER BY e.display_name ASC
    `).all();

    const total = members.length;
    const byRole = {};
    const byStatus = {};
    for (const m of members) {
      const role = m.oos_role || 'Unassigned';
      byRole[role] = (byRole[role] || 0) + 1;
      byStatus[m.status] = (byStatus[m.status] || 0) + 1;
    }
    res.json({ members, total, byRole, byStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Master Database: Access control overview
router.get('/master-database/access-control', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const sections = [
      { key: 'vault_dashboard', label: 'Vault Dashboard', required: 'isOOS || isExecutive' },
      { key: 'investigations', label: 'Investigations', required: 'isOOS || isExecutive' },
      { key: 'evidence_vault', label: 'Evidence Vault', required: 'isOOS || isExecutive' },
      { key: 'reports', label: 'Reports', required: 'isOOS || isExecutive' },
      { key: 'disciplinary', label: 'Disciplinary Reviews', required: 'canReviewOOS || isExecutive' },
      { key: 'directory', label: 'Personnel Directory', required: 'isOOSLead || isExecutive' },
      { key: 'training', label: 'Training Academy', required: 'isOOS || isExecutive || isFTO || isManagement' },
      { key: 'audit_logs', label: 'Audit Logs', required: 'canReviewOOS || isExecutive' },
      { key: 'settings', label: 'Settings', required: 'isOOS || isExecutive' },
      { key: 'master_database', label: 'Master Database', required: 'isOOSLead || isExecutive' }
    ];

    const rows = db.prepare(`
      SELECT e.id, e.employee_id, e.display_name, e.rank, e.oos_role, e.status, e.division,
             e.is_oos, e.is_fto, e.is_management, e.is_executive, e.is_deputy, e.is_director
      FROM employees e
      WHERE e.is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m
        WHERE m.employee_id = e.id AND m.division_code = 'OOS'
      )
      ORDER BY e.display_name ASC
    `).all();

    const accessMatrix = rows.map(emp => {
      const oosRole = emp.oos_role || 'Member';
      const isLead = ['Lead Agent', 'Department Oversight'].includes(oosRole);
      const isSupervisor = ['Supervisory Agent', 'Supervisor', 'Lead Agent', 'Department Oversight'].includes(oosRole) || isLead;
      const isExec = Boolean(emp.is_executive);
      const hasOOS = Boolean(emp.is_oos);

      return {
        id: emp.id,
        employee_id: emp.employee_id,
        display_name: emp.display_name,
        oos_role: emp.oos_role,
        status: emp.status,
        sections: {
          vault_dashboard: hasOOS || isExec,
          investigations: hasOOS || isExec,
          evidence_vault: hasOOS || isExec,
          reports: hasOOS || isExec,
          disciplinary: isSupervisor || isExec,
          directory: isLead || isExec,
          training: hasOOS || isExec || Boolean(emp.is_fto) || Boolean(emp.is_management),
          audit_logs: isSupervisor || isExec,
          settings: hasOOS || isExec,
          master_database: isLead || isExec
        }
      };
    });
    res.json({ sections, accessMatrix });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Master Database: Account status overview
router.get('/master-database/account-status', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT e.id, e.employee_id, e.display_name, e.rank, e.oos_role, e.status, e.division,
             e.training_status, e.is_on_duty, e.is_oos, e.is_management, e.is_executive
      FROM employees e
      WHERE e.is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m
        WHERE m.employee_id = e.id AND m.division_code = 'OOS'
      )
      ORDER BY e.status ASC, e.display_name ASC
    `).all();

    const statusCounts = {};
    for (const r of rows) {
      statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
    }
    res.json({ statuses: rows, statusCounts, total: rows.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Master Database: Audit history for OOS administrative changes
router.get('/master-database/audit-history', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const { limit = 200 } = req.query;
    const logs = db.prepare(`
      SELECT id, event_id, action_type, actor_id, actor_discord_id, actor_name,
             target_employee_id, target_discord_id, previous_value, new_value,
             reason, source, related_record_id, details, created_at
      FROM audit_logs
      WHERE action_type IN (
        'oos_member_added', 'oos_member_removed',
        'OOS_MEMBER_ROLE_CHANGED', 'OOS_MEMBER_STATUS_CHANGED',
        'OOS_MEMBER_RANK_CHANGED', 'OOS_MASTER_DB_ACCESS',
        'DISCIPLINARY_EXECUTIVE_OVERRIDE', 'DISCIPLINARY_PROPOSED',
        'DISCIPLINARY_SECONDARY_REVIEW', 'DISCIPLINARY_LEAD_REJECTED',
        'DISCIPLINARY_EXECUTED'
      )
      ORDER BY id DESC
      LIMIT ?
    `).all(Number(limit));
    res.json({ audit: logs, count: logs.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Master Database: Update member details (rank, oos_role, status)
router.patch('/master-database/members/:employeeId', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const { oos_role, rank, status, reason } = req.body;
    const emp = db.prepare('SELECT id, employee_id, display_name, oos_role, rank, status FROM employees WHERE employee_id = ? OR id = ?')
      .get(req.params.employeeId, req.params.employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    // Prevent self-demotion of executive status via this endpoint
    if (status && ['Terminated', 'Blacklisted'].includes(status) && !req.permissions?.isExecutive) {
      return res.status(403).json({ error: 'Executive Board authorization required for termination or blacklist.' });
    }

    const updates = [];
    const values = [];
    if (oos_role !== undefined) { updates.push('oos_role = ?'); values.push(sanitizeString(oos_role, 60)); }
    if (rank !== undefined) { updates.push('rank = ?'); values.push(sanitizeString(rank, 60)); }
    if (status !== undefined) { updates.push('status = ?'); values.push(sanitizeString(status, 40)); }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    const previous = { oos_role: emp.oos_role, rank: emp.rank, status: emp.status };
    db.prepare(`UPDATE employees SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(...values, emp.id);

    // Log each change separately for audit clarity
    const actorId = req.employee?.id || null;
    const actorName = req.employee?.display_name || 'OOS';
    const source = req.authSource || 'website';

    if (oos_role !== undefined && oos_role !== emp.oos_role) {
      logAudit({
        actionType: 'OOS_MEMBER_ROLE_CHANGED',
        actorId, actorName, targetEmployeeId: emp.id,
        previousValue: emp.oos_role, newValue: oos_role, reason, source,
        relatedRecordId: emp.employee_id
      });
    }
    if (rank !== undefined && rank !== emp.rank) {
      logAudit({
        actionType: 'OOS_MEMBER_RANK_CHANGED',
        actorId, actorName, targetEmployeeId: emp.id,
        previousValue: emp.rank, newValue: rank, reason, source,
        relatedRecordId: emp.employee_id
      });
    }
    if (status !== undefined && status !== emp.status) {
      logAudit({
        actionType: 'OOS_MEMBER_STATUS_CHANGED',
        actorId, actorName, targetEmployeeId: emp.id,
        previousValue: emp.status, newValue: status, reason, source,
        relatedRecordId: emp.employee_id
      });
    }

    // Also record in employee_history
    db.prepare(`
      INSERT INTO employee_history (history_id, employee_id, change_type, previous_value, new_value, reason, changed_by, source)
      VALUES (?, ?, 'OOS_MASTER_DB_UPDATE', ?, ?, ?, ?, ?)
    `).run(
      generateId('HIS'), emp.id,
      JSON.stringify(previous), JSON.stringify({ oos_role, rank, status }),
      reason || 'Master Database update', actorId, source
    );

    const changes = {};
    if (oos_role !== undefined && oos_role !== emp.oos_role) changes.oos_role = oos_role;
    if (rank !== undefined && rank !== emp.rank) changes.rank = rank;
    if (status !== undefined && status !== emp.status) changes.status = status;
    broadcast('oos:member_updated', { employeeId: emp.id, employeeCode: emp.employee_id, changes }, { publicOnly: false });

    res.json({ success: true, employee: emp.employee_id, changes: { oos_role, rank, status } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Master Database: Add OOS member (extended endpoint)
router.post('/master-database/members', requireOOSLeadOrExecutive, (req, res) => {
  const employeeId = req.body?.employee_id || req.body?.employeeId;
  const oosRole = req.body?.oos_role || 'Trainee Agent';
  const reason = req.body?.reason || null;
  const emp = db.prepare('SELECT id, employee_id, display_name, is_oos, oos_role FROM employees WHERE employee_id = ? OR id = ?').get(employeeId, employeeId);
  if (!emp) return res.status(404).json({ error: 'Employee not found' });
  if (emp.is_oos === 1) return res.status(409).json({ error: 'Already an OOS member' });

  db.prepare("INSERT INTO employee_division_memberships (employee_id, division_code, role_in_division, assigned_by) VALUES (?, 'OOS', ?, ?)")
    .run(emp.id, oosRole, req.employee?.id || null);
  db.prepare('UPDATE employees SET is_oos = 1, oos_role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(oosRole, emp.id);

  logAudit({
    actionType: 'oos_member_added',
    actorId: req.employee?.id || null,
    actorName: req.employee?.display_name || 'OOS',
    targetEmployeeId: emp.id,
    newValue: { oosRole }, reason, source: req.authSource || 'website',
    relatedRecordId: emp.employee_id
  });

  broadcast('oos:member_added', { employeeId: emp.id, employeeCode: emp.employee_id, oosRole }, { publicOnly: false });

  res.json({ success: true, employee: emp.employee_id, oos_role: oosRole });
});

// Master Database: Remove OOS member (extended endpoint)
router.delete('/master-database/members/:employeeId', requireOOSLeadOrExecutive, (req, res) => {
  const emp = db.prepare('SELECT id, employee_id, display_name, is_oos FROM employees WHERE employee_id = ? OR id = ?').get(req.params.employeeId, req.params.employeeId);
  if (!emp) return res.status(404).json({ error: 'Employee not found' });
  if (emp.is_oos !== 1) return res.status(409).json({ error: 'Not an OOS member' });

  db.prepare("DELETE FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'OOS'").run(emp.id);
  db.prepare('UPDATE employees SET is_oos = 0, oos_role = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(emp.id);

  logAudit({
    actionType: 'oos_member_removed',
    actorId: req.employee?.id || null,
    actorName: req.employee?.display_name || 'OOS',
    targetEmployeeId: emp.id,
    newValue: {}, source: req.authSource || 'website',
    relatedRecordId: emp.employee_id
  });

  broadcast('oos:member_removed', { employeeId: emp.id, employeeCode: emp.employee_id }, { publicOnly: false });

  res.json({ success: true, employee: emp.employee_id });
});

// ============================================================================
// Phase 2: Investigation Management - Case Notes
// ============================================================================

router.get('/cases/:caseId/notes', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const notes = db.prepare(`
      SELECT n.*, a.display_name as author_name
      FROM oos_case_notes n
      LEFT JOIN employees a ON n.author_id = a.id
      WHERE n.case_id = ?
      ORDER BY n.created_at DESC
    `).all(oosCase.id);
    res.json({ notes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cases/:caseId/notes', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { category = 'General', content, is_private } = req.body;
    if (!content) return res.status(400).json({ error: 'Note content is required' });

    const noteId = generateId('NOTE');
    db.prepare(`
      INSERT INTO oos_case_notes (note_id, case_id, author_id, category, content, is_private)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      noteId,
      oosCase.id,
      req.employee?.id || null,
      sanitizeString(category, 40),
      sanitizeString(content, 5000),
      is_private ? 1 : 0
    );

    logAudit({
      actionType: 'OOS_CASE_NOTE_ADDED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { noteId, category },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_note_added', { caseId: oosCase.case_id, noteId, category, author: req.employee?.display_name }, { publicOnly: false });
    res.status(201).json({ success: true, noteId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/cases/:caseId/notes/:noteId', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const note = db.prepare('SELECT * FROM oos_case_notes WHERE note_id = ? AND case_id = ?').get(req.params.noteId, oosCase.id);
    if (!note) return res.status(404).json({ error: 'Note not found' });

    const authorId = req.employee?.id;
    const canEdit = Boolean(canReviewAllCases(req)) || note.author_id === authorId;
    if (!canEdit) return res.status(403).json({ error: 'You can only edit your own notes unless you hold supervisory authority.' });

    const { category, content, is_private } = req.body;
    const updates = [];
    const values = [];
    if (category !== undefined) { updates.push('category = ?'); values.push(sanitizeString(category, 40)); }
    if (content !== undefined) { updates.push('content = ?'); values.push(sanitizeString(content, 5000)); }
    if (is_private !== undefined) { updates.push('is_private = ?'); values.push(is_private ? 1 : 0); }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    db.prepare(`UPDATE oos_case_notes SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE note_id = ?`)
      .run(...values, note.note_id);

    logAudit({
      actionType: 'OOS_CASE_NOTE_UPDATED',
      actorId: authorId,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { noteId: note.note_id },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_note_updated', { caseId: oosCase.case_id, noteId: note.note_id }, { publicOnly: false });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/cases/:caseId/notes/:noteId', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const note = db.prepare('SELECT * FROM oos_case_notes WHERE note_id = ? AND case_id = ?').get(req.params.noteId, oosCase.id);
    if (!note) return res.status(404).json({ error: 'Note not found' });

    const authorId = req.employee?.id;
    const canDelete = Boolean(canReviewAllCases(req)) || note.author_id === authorId;
    if (!canDelete) return res.status(403).json({ error: 'You can only delete your own notes unless you hold supervisory authority.' });

    db.prepare('DELETE FROM oos_case_notes WHERE note_id = ?').run(note.note_id);

    logAudit({
      actionType: 'OOS_CASE_NOTE_DELETED',
      actorId: authorId,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { noteId: note.note_id },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_note_deleted', { caseId: oosCase.case_id, noteId: note.note_id }, { publicOnly: false });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 2: Investigation Management - Case Leads
// ============================================================================

router.get('/cases/:caseId/leads', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const leads = db.prepare(`
      SELECT l.*, a.display_name as assigned_name
      FROM oos_case_leads l
      LEFT JOIN employees a ON l.assigned_to = a.id
      WHERE l.case_id = ?
      ORDER BY l.created_at DESC
    `).all(oosCase.id);
    res.json({ leads });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cases/:caseId/leads', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { title, description, assignedTo, linkedEvidenceId } = req.body;
    if (!title) return res.status(400).json({ error: 'Lead title is required' });

    const leadId = generateId('LEAD');
    db.prepare(`
      INSERT INTO oos_case_leads (lead_id, case_id, title, description, assigned_to, linked_evidence_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      leadId,
      oosCase.id,
      sanitizeString(title, 160),
      sanitizeString(description || '', 2000),
      assignedTo ? parseInt(assignedTo, 10) : null,
      linkedEvidenceId ? parseInt(linkedEvidenceId, 10) : null
    );

    logAudit({
      actionType: 'OOS_CASE_LEAD_CREATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { leadId, title },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_lead_created', { caseId: oosCase.case_id, leadId, title }, { publicOnly: false });
    res.status(201).json({ success: true, leadId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/cases/:caseId/leads/:leadId', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const lead = db.prepare('SELECT * FROM oos_case_leads WHERE lead_id = ? AND case_id = ?').get(req.params.leadId, oosCase.id);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const { status, description, assignedTo, linkedEvidenceId } = req.body;
    const updates = [];
    const values = [];
    if (status !== undefined) { updates.push('status = ?'); values.push(sanitizeString(status, 30)); }
    if (description !== undefined) { updates.push('description = ?'); values.push(sanitizeString(description || '', 2000)); }
    if (assignedTo !== undefined) { updates.push('assigned_to = ?'); values.push(parseInt(assignedTo, 10)); }
    if (linkedEvidenceId !== undefined) { updates.push('linked_evidence_id = ?'); values.push(linkedEvidenceId ? parseInt(linkedEvidenceId, 10) : null); }
    if (status === 'Resolved') { updates.push('resolved_at = CURRENT_TIMESTAMP'); }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    db.prepare(`UPDATE oos_case_leads SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE lead_id = ?`)
      .run(...values, lead.lead_id);

    logAudit({
      actionType: 'OOS_CASE_LEAD_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { leadId: lead.lead_id, status },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_lead_updated', { caseId: oosCase.case_id, leadId: lead.lead_id, status }, { publicOnly: false });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 2: Investigation Management - Case Findings
// ============================================================================

router.get('/cases/:caseId/findings', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const findings = db.prepare(`
      SELECT f.*, a.display_name as recorded_by_name
      FROM oos_case_findings f
      LEFT JOIN employees a ON f.recorded_by = a.id
      WHERE f.case_id = ?
      ORDER BY f.created_at DESC
    `).all(oosCase.id);
    res.json({ findings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cases/:caseId/findings', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { title, description, linkedEvidenceId } = req.body;
    if (!title || !description) return res.status(400).json({ error: 'Finding title and description are required' });

    const findingId = generateId('FND');
    db.prepare(`
      INSERT INTO oos_case_findings (finding_id, case_id, title, description, linked_evidence_id, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      findingId,
      oosCase.id,
      sanitizeString(title, 160),
      sanitizeString(description, 5000),
      linkedEvidenceId ? parseInt(linkedEvidenceId, 10) : null,
      req.employee?.id || null
    );

    logAudit({
      actionType: 'OOS_CASE_FINDING_RECORDED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { findingId, title },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_finding_recorded', { caseId: oosCase.case_id, findingId, title }, { publicOnly: false });
    res.status(201).json({ success: true, findingId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 2: Investigation Management - Involved Individuals
// ============================================================================

router.get('/cases/:caseId/involved', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const individuals = db.prepare(`
      SELECT *
      FROM oos_case_involved_individuals
      WHERE case_id = ?
      ORDER BY created_at ASC
    `).all(oosCase.id);
    res.json({ individuals });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cases/:caseId/involved', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { fullName, roleInCase, employeeId, contactInfo, notes } = req.body;
    if (!fullName) return res.status(400).json({ error: 'Full name is required' });

    const individualId = generateId('IND');
    db.prepare(`
      INSERT INTO oos_case_involved_individuals (individual_id, case_id, full_name, role_in_case, employee_id, contact_info, notes, added_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      individualId,
      oosCase.id,
      sanitizeString(fullName, 100),
      sanitizeString(roleInCase || '', 60),
      sanitizeString(employeeId || '', 50),
      sanitizeString(contactInfo || '', 200),
      sanitizeString(notes || '', 1000),
      req.employee?.id || null
    );

    logAudit({
      actionType: 'OOS_CASE_INDIVIDUAL_ADDED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { individualId, fullName },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_individual_added', { caseId: oosCase.case_id, individualId, fullName }, { publicOnly: false });
    res.status(201).json({ success: true, individualId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/cases/:caseId/involved/:individualId', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const individual = db.prepare('SELECT * FROM oos_case_involved_individuals WHERE individual_id = ? AND case_id = ?').get(req.params.individualId, oosCase.id);
    if (!individual) return res.status(404).json({ error: 'Individual not found' });

    db.prepare('DELETE FROM oos_case_involved_individuals WHERE individual_id = ?').run(individual.individual_id);

    logAudit({
      actionType: 'OOS_CASE_INDIVIDUAL_REMOVED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { individualId: individual.individual_id, fullName: individual.full_name },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_individual_removed', { caseId: oosCase.case_id, individualId: individual.individual_id }, { publicOnly: false });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 2: Investigation Management - Case Tasks
// ============================================================================

router.get('/cases/:caseId/tasks', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const tasks = db.prepare(`
      SELECT t.*, a.display_name as assigned_name, c.display_name as created_by_name
      FROM oos_case_tasks t
      LEFT JOIN employees a ON t.assigned_to = a.id
      LEFT JOIN employees c ON t.created_by = c.id
      WHERE t.case_id = ?
      ORDER BY t.created_at DESC
    `).all(oosCase.id);
    res.json({ tasks });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cases/:caseId/tasks', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { title, description, assignedTo, dueDate, priority = 'Normal' } = req.body;
    if (!title) return res.status(400).json({ error: 'Task title is required' });

    const taskId = generateId('TSK');
    db.prepare(`
      INSERT INTO oos_case_tasks (task_id, case_id, title, description, assigned_to, due_date, priority, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      taskId,
      oosCase.id,
      sanitizeString(title, 160),
      sanitizeString(description || '', 2000),
      assignedTo ? parseInt(assignedTo, 10) : null,
      dueDate || null,
      sanitizeString(priority, 20),
      req.employee?.id || null
    );

    logAudit({
      actionType: 'OOS_CASE_TASK_CREATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { taskId, title },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_task_created', { caseId: oosCase.case_id, taskId, title }, { publicOnly: false });
    res.status(201).json({ success: true, taskId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/cases/:caseId/tasks/:taskId', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const task = db.prepare('SELECT * FROM oos_case_tasks WHERE task_id = ? AND case_id = ?').get(req.params.taskId, oosCase.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    const { status, description, assignedTo, dueDate, priority } = req.body;
    const updates = [];
    const values = [];
    if (status !== undefined) { updates.push('status = ?'); values.push(sanitizeString(status, 30)); }
    if (description !== undefined) { updates.push('description = ?'); values.push(sanitizeString(description || '', 2000)); }
    if (assignedTo !== undefined) { updates.push('assigned_to = ?'); values.push(parseInt(assignedTo, 10)); }
    if (dueDate !== undefined) { updates.push('due_date = ?'); values.push(dueDate || null); }
    if (priority !== undefined) { updates.push('priority = ?'); values.push(sanitizeString(priority, 20)); }
    if (status === 'Completed' && !task.completed_at) { updates.push('completed_at = CURRENT_TIMESTAMP'); }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    db.prepare(`UPDATE oos_case_tasks SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE task_id = ?`)
      .run(...values, task.task_id);

    logAudit({
      actionType: 'OOS_CASE_TASK_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { taskId: task.task_id, status },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_task_updated', { caseId: oosCase.case_id, taskId: task.task_id, status }, { publicOnly: false });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 2: Investigation Management - Case Interviews
// ============================================================================

router.get('/cases/:caseId/interviews', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const interviews = db.prepare(`
      SELECT i.*, a.display_name as interviewer_name
      FROM oos_case_interviews i
      LEFT JOIN employees a ON i.interviewer_id = a.id
      WHERE i.case_id = ?
      ORDER BY i.created_at DESC
    `).all(oosCase.id);
    res.json({ interviews });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cases/:caseId/interviews', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { title, participantName, participantRole, interviewDate, location, method, interviewerId, notes, supportingEvidenceIds } = req.body;
    if (!title || !participantName) return res.status(400).json({ error: 'Interview title and participant name are required' });

    const interviewId = generateId('INT');
    db.prepare(`
      INSERT INTO oos_case_interviews (interview_id, case_id, title, participant_name, participant_role, interview_date, location, method, interviewer_id, notes, supporting_evidence_ids)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      interviewId,
      oosCase.id,
      sanitizeString(title, 160),
      sanitizeString(participantName, 100),
      sanitizeString(participantRole || '', 60),
      interviewDate || null,
      sanitizeString(location || '', 200),
      sanitizeString(method || '', 40),
      interviewerId ? parseInt(interviewerId, 10) : (req.employee?.id || null),
      sanitizeString(notes || '', 5000),
      supportingEvidenceIds ? JSON.stringify(supportingEvidenceIds) : '[]'
    );

    logAudit({
      actionType: 'OOS_CASE_INTERVIEW_SCHEDULED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { interviewId, title, participantName },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_interview_scheduled', { caseId: oosCase.case_id, interviewId, title }, { publicOnly: false });
    res.status(201).json({ success: true, interviewId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/cases/:caseId/interviews/:interviewId', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const interview = db.prepare('SELECT * FROM oos_case_interviews WHERE interview_id = ? AND case_id = ?').get(req.params.interviewId, oosCase.id);
    if (!interview) return res.status(404).json({ error: 'Interview not found' });

    const { status, notes, outcome, supportingEvidenceIds } = req.body;
    const updates = [];
    const values = [];
    if (status !== undefined) { updates.push('status = ?'); values.push(sanitizeString(status, 30)); }
    if (notes !== undefined) { updates.push('notes = ?'); values.push(sanitizeString(notes || '', 5000)); }
    if (outcome !== undefined) { updates.push('outcome = ?'); values.push(sanitizeString(outcome || '', 2000)); }
    if (supportingEvidenceIds !== undefined) { updates.push('supporting_evidence_ids = ?'); values.push(JSON.stringify(supportingEvidenceIds)); }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    db.prepare(`UPDATE oos_case_interviews SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE interview_id = ?`)
      .run(...values, interview.interview_id);

    logAudit({
      actionType: 'OOS_CASE_INTERVIEW_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { interviewId: interview.interview_id, status, outcome },
      source: req.authSource || 'website'
    });

    broadcast('oos:case_interview_updated', { caseId: oosCase.case_id, interviewId: interview.interview_id, status }, { publicOnly: false });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 2: Investigation Management - Case Handover
// ============================================================================

router.get('/cases/:caseId/handover', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const handovers = db.prepare(`
      SELECT h.*, f.display_name as from_name, t.display_name as to_name, s.display_name as supervisor_name, c.display_name as confirmed_by_name
      FROM oos_case_handovers h
      LEFT JOIN employees f ON h.from_agent_id = f.id
      LEFT JOIN employees t ON h.to_agent_id = t.id
      LEFT JOIN employees s ON h.to_supervisor_id = s.id
      LEFT JOIN employees c ON h.confirmed_by = c.id
      WHERE h.case_id = ?
      ORDER BY h.created_at DESC
    `).all(oosCase.id);
    res.json({ handovers });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cases/:caseId/handover', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { toAgentId, toSupervisorId, summary, outstandingTasks, outstandingLeads, pendingInterviews } = req.body;
    if (!toAgentId || !summary) return res.status(400).json({ error: 'Receiving investigator and handover summary are required' });

    const toAgent = db.prepare('SELECT id FROM employees WHERE id = ? AND status = \'Active\'').get(parseInt(toAgentId, 10));
    if (!toAgent) return res.status(404).json({ error: 'Active receiving investigator not found' });

    const handoverId = generateId('HVO');
    db.prepare(`
      INSERT INTO oos_case_handovers (handover_id, case_id, from_agent_id, to_agent_id, to_supervisor_id, summary, outstanding_tasks, outstanding_leads, pending_interviews)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      handoverId,
      oosCase.id,
      req.employee?.id || null,
      toAgent.id,
      toSupervisorId ? parseInt(toSupervisorId, 10) : null,
      sanitizeString(summary, 3000),
      outstandingTasks ? JSON.stringify(outstandingTasks) : '[]',
      outstandingLeads ? JSON.stringify(outstandingLeads) : '[]',
      pendingInterviews ? JSON.stringify(pendingInterviews) : '[]'
    );

    logAudit({
      actionType: 'OOS_CASE_HANDOVER_INITIATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      targetEmployeeId: toAgent.id,
      relatedRecordId: oosCase.case_id,
      newValue: { handoverId, toAgentId },
      source: req.authSource || 'website'
    });

    createNotification({
      recipientEmployeeId: toAgent.id,
      category: 'oos',
      title: `Case Handover Initiated: ${oosCase.case_id}`,
      message: `${req.employee?.display_name || 'Investigator'} has initiated a handover of case ${oosCase.case_id} to you.`,
      link: `/portal/oos?tab=investigations&case=${oosCase.case_id}`
    });

    broadcast('oos:case_handover_initiated', { caseId: oosCase.case_id, handoverId, toAgentId: toAgent.id }, { publicOnly: false });
    res.status(201).json({ success: true, handoverId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/cases/:caseId/handover/:handoverId/confirm', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const handover = db.prepare('SELECT * FROM oos_case_handovers WHERE handover_id = ? AND case_id = ?').get(req.params.handoverId, oosCase.id);
    if (!handover) return res.status(404).json({ error: 'Handover not found' });
    if (handover.status !== 'Pending') return res.status(400).json({ error: 'Handover is not pending confirmation' });

    const authorId = req.employee?.id;
    if (handover.to_agent_id !== authorId && !canReviewAllCases(req)) {
      return res.status(403).json({ error: 'Only the receiving investigator or a supervisor can confirm a handover.' });
    }

    db.prepare(`
      UPDATE oos_case_handovers
      SET status = 'Confirmed', confirmed_at = CURRENT_TIMESTAMP, confirmed_by = ?
      WHERE handover_id = ?
    `).run(authorId, handover.handover_id);

    // Transfer case assignment to receiving agent
    db.prepare(`
      UPDATE oos_cases
      SET assigned_agent_id = ?, lead_agent_id = COALESCE(?, lead_agent_id), status = 'Assigned', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(handover.to_agent_id, handover.to_supervisor_id || null, oosCase.id);

    logAudit({
      actionType: 'OOS_CASE_HANDOVER_CONFIRMED',
      actorId: authorId,
      actorName: req.employee?.display_name || 'OOS',
      targetEmployeeId: handover.to_agent_id,
      relatedRecordId: oosCase.case_id,
      newValue: { handoverId: handover.handover_id, newAgentId: handover.to_agent_id },
      source: req.authSource || 'website'
    });

    createNotification({
      recipientEmployeeId: handover.from_agent_id,
      category: 'oos',
      title: `Case Handover Confirmed: ${oosCase.case_id}`,
      message: `The handover of case ${oosCase.case_id} has been confirmed.`,
      link: `/portal/oos?tab=investigations&case=${oosCase.case_id}`
    });

    broadcast('oos:case_handover_confirmed', { caseId: oosCase.case_id, handoverId: handover.handoverId }, { publicOnly: false });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 2: Investigation Management - Case Closure
// ============================================================================

router.get('/cases/:caseId/closure', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const requests = db.prepare(`
      SELECT c.*, r.display_name as requested_by_name, rv.display_name as reviewer_name
      FROM oos_case_closure_requests c
      LEFT JOIN employees r ON c.requested_by = r.id
      LEFT JOIN employees rv ON c.reviewer_id = rv.id
      WHERE c.case_id = ?
      ORDER BY c.created_at DESC
    `).all(oosCase.id);
    res.json({ requests });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cases/:caseId/closure', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { closureSummary, outstandingItems } = req.body;
    if (!closureSummary) return res.status(400).json({ error: 'Closure summary is required' });

    const closureId = generateId('CLR');
    db.prepare(`
      INSERT INTO oos_case_closure_requests (closure_id, case_id, requested_by, closure_summary, outstanding_items)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      closureId,
      oosCase.id,
      req.employee?.id || null,
      sanitizeString(closureSummary, 5000),
      outstandingItems ? JSON.stringify(outstandingItems) : '[]'
    );

    logAudit({
      actionType: 'OOS_CASE_CLOSURE_REQUESTED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { closureId },
      source: req.authSource || 'website'
    });

    createNotification({
      targetRole: 'OOS',
      category: 'oos',
      title: `Case Closure Requested: ${oosCase.case_id}`,
      message: `${req.employee?.display_name || 'Investigator'} has requested closure of case ${oosCase.case_id}. Supervisor review required.`,
      link: `/portal/oos?tab=investigations&case=${oosCase.case_id}`
    });

    broadcast('oos:case_closure_requested', { caseId: oosCase.case_id, closureId }, { publicOnly: false });
    res.status(201).json({ success: true, closureId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/cases/:caseId/closure/:closureId/review', requireActiveOOSInvestigator, (req, res) => {
  try {
    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE case_id = ? OR id = ?').get(req.params.caseId, req.params.caseId);
    if (!oosCase) return res.status(404).json({ error: 'OOS case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const closure = db.prepare('SELECT * FROM oos_case_closure_requests WHERE closure_id = ? AND case_id = ?').get(req.params.closureId, oosCase.id);
    if (!closure) return res.status(404).json({ error: 'Closure request not found' });
    if (closure.status !== 'Pending Review') return res.status(400).json({ error: 'Closure request is not pending review.' });

    if (!canReviewAllCases(req)) {
      return res.status(403).json({ error: 'OOS supervisory authorization is required to review case closure.' });
    }

    const { decision, notes } = req.body;
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approve or reject' });
    }

    if (decision === 'reject') {
      if (!notes) return res.status(400).json({ error: 'Rejection reason is required' });
      db.prepare(`
        UPDATE oos_case_closure_requests
        SET status = 'Rejected', reviewer_id = ?, reviewer_decision = 'rejected', reviewer_notes = ?, rejection_reason = ?, reviewed_at = CURRENT_TIMESTAMP
        WHERE closure_id = ?
      `).run(req.employee?.id || null, sanitizeString(notes, 1000), sanitizeString(notes, 2000), closure.closure_id);

      logAudit({
        actionType: 'OOS_CASE_CLOSURE_REJECTED',
        actorId: req.employee?.id || null,
        actorName: req.employee?.display_name || 'OOS',
        relatedRecordId: oosCase.case_id,
        newValue: { closureId: closure.closure_id, decision: 'reject' },
        reason: notes,
        source: req.authSource || 'website'
      });

      broadcast('oos:case_closure_rejected', { caseId: oosCase.case_id, closureId: closure.closureId }, { publicOnly: false });
      res.json({ success: true, status: 'Rejected' });
      return;
    }

    // Approve closure
    db.prepare(`
      UPDATE oos_case_closure_requests
      SET status = 'Approved', reviewer_id = ?, reviewer_decision = 'approved', reviewer_notes = ?, reviewed_at = CURRENT_TIMESTAMP
      WHERE closure_id = ?
    `).run(req.employee?.id || null, sanitizeString(notes || '', 1000), closure.closure_id);

    db.prepare(`
      UPDATE oos_cases
      SET status = 'Completed', outcome = ?, closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(`Closure approved by ${req.employee?.display_name || 'Supervisor'}. ${sanitizeString(notes || '', 500)}`, oosCase.id);

    logAudit({
      actionType: 'OOS_CASE_CLOSURE_APPROVED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { closureId: closure.closure_id, decision: 'approve' },
      reason: notes || null,
      source: req.authSource || 'website'
    });

    broadcast('oos:case_closure_approved', { caseId: oosCase.case_id, closureId: closure.closureId }, { publicOnly: false });
    res.json({ success: true, status: 'Completed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 2: Investigation Management - Analytics
// ============================================================================

router.get('/analytics', (req, res) => {
  try {
    if (!req.permissions?.canReviewOOS && !req.permissions?.isExecutive) {
      return res.status(403).json({ error: 'OOS supervisory authorization required for analytics.' });
    }

    const totalCases = db.prepare('SELECT count(*) as c FROM oos_cases').get().c;
    const openCases = db.prepare("SELECT count(*) as c FROM oos_cases WHERE status NOT IN ('Completed', 'Dismissed')").get().c;
    const completedCases = db.prepare("SELECT count(*) as c FROM oos_cases WHERE status = 'Completed'").get().c;
    const dismissedCases = db.prepare("SELECT count(*) as c FROM oos_cases WHERE status = 'Dismissed'").get().c;
    const awaitingAssignment = db.prepare("SELECT count(*) as c FROM oos_cases WHERE status IN ('Submitted', 'Awaiting Review')").get().c;
    const underReview = db.prepare("SELECT count(*) as c FROM oos_cases WHERE status IN ('Awaiting Supervisor Review', 'Awaiting Lead Agent Approval')").get().c;
    const highPriority = db.prepare("SELECT count(*) as c FROM oos_cases WHERE priority IN ('High', 'Urgent') AND status NOT IN ('Completed', 'Dismissed')").get().c;

    const byStatus = db.prepare(`
      SELECT status, count(*) as c FROM oos_cases GROUP BY status
    `).all();
    const byPriority = db.prepare(`
      SELECT priority, count(*) as c FROM oos_cases GROUP BY priority
    `).all();

    const investigatorWorkload = db.prepare(`
      SELECT e.display_name, e.employee_id,
             COUNT(o.id) as case_count,
             SUM(CASE WHEN o.status NOT IN ('Completed', 'Dismissed') THEN 1 ELSE 0 END) as open_count
      FROM employees e
      LEFT JOIN oos_cases o ON o.assigned_agent_id = e.id
      WHERE (e.is_oos = 1 OR EXISTS (SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = e.id AND m.division_code = 'OOS'))
      GROUP BY e.id
      ORDER BY open_count DESC, case_count DESC
    `).all();

    const overdueTasks = db.prepare(`
      SELECT count(*) as c FROM oos_case_tasks
      WHERE status != 'Completed' AND due_date IS NOT NULL AND due_date < date('now')
    `).get().c;

    res.json({
      stats: {
        totalCases, openCases, completedCases, dismissedCases,
        awaitingAssignment, underReview, highPriority, overdueTasks
      },
      byStatus,
      byPriority,
      investigatorWorkload
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 3: Forensics & Evidence Intelligence Routes
// ============================================================================

// Evidence dashboard statistics
router.get('/evidence/stats/dashboard', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);

    // Get all cases user can access
    const allCases = db.prepare('SELECT * FROM oos_cases').all();
    const accessibleCaseIds = new Set();
    for (const c of allCases) {
      if (canReviewAll || !c.assigned_agent_id || c.assigned_agent_id === req.employee?.id) {
        accessibleCaseIds.add(c.id);
      }
    }

    // Base evidence query for accessible cases
    let evidenceQuery = 'SELECT * FROM oos_evidence WHERE case_id IN (' + [...accessibleCaseIds].map(() => '?').join(',') + ')';
    let allEvidence = [];
    if (accessibleCaseIds.size > 0) {
      allEvidence = db.prepare(evidenceQuery).all([...accessibleCaseIds]);
    } else {
      allEvidence = [];
    }

    // Count by category
    const byCategory = {};
    for (const ev of allEvidence) {
      const cat = ev.evidence_type || 'Other';
      byCategory[cat] = (byCategory[cat] || 0) + 1;
    }

    // Count by classification (is_restricted)
    const byClassification = { restricted: 0, unrestricted: 0 };
    for (const ev of allEvidence) {
      if (ev.is_restricted) byClassification.restricted++;
      else byClassification.unrestricted++;
    }

    // Recently uploaded (last 7 days)
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const recentUploads = allEvidence.filter(ev => ev.created_at && ev.created_at >= sevenDaysAgo).length;

    // Evidence awaiting review (no verification yet)
    const verifiedEvidenceIds = new Set(
      db.prepare('SELECT DISTINCT evidence_id FROM oos_evidence_verification').all().map(r => r.evidence_id)
    );
    const awaitingReview = allEvidence.filter(ev => !verifiedEvidenceIds.has(ev.id)).length;

    // Evidence linked to active investigations (cases not Completed/Dismissed)
    const activeCaseIds = new Set(
      allCases.filter(c => c.status !== 'Completed' && c.status !== 'Dismissed').map(c => c.id)
    );
    const linkedToActive = allEvidence.filter(ev => activeCaseIds.has(ev.case_id)).length;

    // Recently accessed (access_count > 0)
    const recentlyAccessed = allEvidence.filter(ev => (ev.access_count || 0) > 0).length;

    // Evidence requiring attention (has file but no hash, or restricted with no verification)
    const requiringAttention = allEvidence.filter(ev =>
      (ev.file_path && !ev.disk_hash) || (ev.is_restricted && !verifiedEvidenceIds.has(ev.id))
    ).length;

    res.json({
      totalEvidence: allEvidence.length,
      awaitingReview,
      recentUploads,
      byCategory,
      byClassification,
      linkedToActiveInvestigations: linkedToActive,
      recentlyAccessed,
      requiringAttention
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Evidence comparison workspace
router.post('/evidence/compare', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const { evidenceIds } = req.body;
    if (!Array.isArray(evidenceIds) || evidenceIds.length < 2) {
      return res.status(400).json({ error: 'At least two evidence IDs are required for comparison.' });
    }

    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);

    const results = [];
    for (const evidenceId of evidenceIds) {
      const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(evidenceId, evidenceId);
      if (!evidence) {
        results.push({ evidence_id: evidenceId, error: 'Not found' });
        continue;
      }

      const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
      if (!oosCase || (!canReviewAll && oosCase.assigned_agent_id && oosCase.assigned_agent_id !== req.employee?.id)) {
        results.push({ evidence_id: evidenceId, error: 'Access denied' });
        continue;
      }

      results.push({
        evidence_id: evidence.evidence_id,
        case_id: oosCase.case_id,
        case_title: oosCase.title,
        evidence_type: evidence.evidence_type,
        description: evidence.description,
        file_name: evidence.file_name,
        file_size: evidence.file_size,
        mime_type: evidence.mime_type,
        disk_hash: evidence.disk_hash,
        added_by: evidence.added_by,
        created_at: evidence.created_at,
        access_count: evidence.access_count,
        last_accessed_at: evidence.last_accessed_at,
        has_file: Boolean(evidence.file_path),
        is_restricted: evidence.is_restricted
      });
    }

    // Highlight identical hashes
    const hashGroups = {};
    for (const r of results) {
      if (r.disk_hash) {
        if (!hashGroups[r.disk_hash]) hashGroups[r.disk_hash] = [];
        hashGroups[r.disk_hash].push(r.evidence_id);
      }
    }
    const identicalHashes = Object.values(hashGroups).filter(ids => ids.length > 1);

    res.json({
      results,
      identicalHashes,
      comparedCount: results.length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Chain of custody - get history
router.get('/evidence/:evidenceId/custody', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const custodyRecords = db.prepare(`
      SELECT c.*, fromEmp.display_name as from_custodian_name, toEmp.display_name as to_custodian_name,
             confirmEmp.display_name as confirmed_by_name
      FROM oos_evidence_custody c
      LEFT JOIN employees fromEmp ON c.from_custodian_id = fromEmp.id
      LEFT JOIN employees toEmp ON c.to_custodian_id = toEmp.id
      LEFT JOIN employees confirmEmp ON c.confirmed_by = confirmEmp.id
      WHERE c.evidence_id = ?
      ORDER BY c.created_at DESC
    `).all(evidence.id);

    res.json({
      evidence_id: evidence.evidence_id,
      original_uploader: evidence.added_by,
      custody_history: custodyRecords
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Chain of custody - create transfer request
router.post('/evidence/:evidenceId/custody', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { to_custodian_id, transfer_type = 'Transfer', reason, notes } = req.body;
    if (!to_custodian_id || !reason) {
      return res.status(400).json({ error: 'Receiving custodian and reason are required.' });
    }

    const toCustodian = db.prepare('SELECT * FROM employees WHERE id = ? AND status = ?').get(to_custodian_id, 'Active');
    if (!toCustodian) return res.status(404).json({ error: 'Active receiving custodian not found' });

    const custodyId = generateId('CST');
    db.prepare(`
      INSERT INTO oos_evidence_custody (custody_id, evidence_id, from_custodian_id, to_custodian_id, transfer_type, reason, notes, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', CURRENT_TIMESTAMP)
    `).run(
      custodyId, evidence.id, req.employee?.id || null, toCustodian.id,
      sanitizeString(transfer_type, 40), sanitizeString(reason, 500), sanitizeString(notes || '', 1000)
    );

    logAudit({
      actionType: 'OOS_EVIDENCE_CUSTODY_TRANSFER_REQUESTED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: evidence.evidence_id,
      newValue: { custodyId, toCustodianId: toCustodian.id, toCustodianName: toCustodian.display_name, reason },
      source: req.authSource || 'website'
    });

    broadcast('oos:evidence_custody_transfer_requested', {
      evidenceId: evidence.evidence_id, caseId: oosCase.case_id, custodyId, toCustodianId: toCustodian.id
    }, { publicOnly: false });

    res.status(201).json({ success: true, custodyId, status: 'Pending' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Chain of custody - confirm transfer
router.patch('/evidence/:evidenceId/custody/:transferId/confirm', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const transfer = db.prepare('SELECT * FROM oos_evidence_custody WHERE custody_id = ? AND evidence_id = ?').get(req.params.transferId, evidence.id);
    if (!transfer) return res.status(404).json({ error: 'Custody transfer not found' });
    if (transfer.status !== 'Pending') return res.status(400).json({ error: 'Transfer is not pending.' });

    // Only the receiving custodian or a supervisor can confirm
    const p = req.permissions || {};
    const isReceiver = transfer.to_custodian_id === req.employee?.id;
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isOOSLead || p?.isExecutive);
    if (!isReceiver && !canReviewAll) {
      return res.status(403).json({ error: 'Only the receiving custodian or OOS supervisor may confirm this transfer.' });
    }

    db.prepare(`
      UPDATE oos_evidence_custody
      SET status = 'Confirmed', confirmed_at = CURRENT_TIMESTAMP, confirmed_by = ?
      WHERE custody_id = ?
    `).run(req.employee?.id || null, transfer.custody_id);

    logAudit({
      actionType: 'OOS_EVIDENCE_CUSTODY_TRANSFER_CONFIRMED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: evidence.evidence_id,
      newValue: { custodyId: transfer.custody_id, confirmedBy: req.employee?.id },
      source: req.authSource || 'website'
    });

    broadcast('oos:evidence_custody_transfer_confirmed', {
      evidenceId: evidence.evidence_id, caseId: oosCase.case_id, custodyId: transfer.custody_id, confirmedBy: req.employee?.id
    }, { publicOnly: false });

    res.json({ success: true, status: 'Confirmed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Forensic annotations - list
router.get('/evidence/:evidenceId/annotations', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const annotations = db.prepare(`
      SELECT a.*, emp.display_name as author_name, f.finding_id as linked_finding_id, r.report_id as linked_report_id
      FROM oos_evidence_annotations a
      LEFT JOIN employees emp ON a.author_id = emp.id
      LEFT JOIN oos_case_findings f ON a.linked_finding_id = f.id
      LEFT JOIN investigation_reports r ON a.linked_report_id = r.id
      WHERE a.evidence_id = ?
      ORDER BY a.created_at DESC
    `).all(evidence.id);

    res.json({ evidence_id: evidence.evidence_id, annotations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Forensic annotations - create
router.post('/evidence/:evidenceId/annotations', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { category = 'General', content, linkedFindingId, linkedReportId } = req.body;
    if (!content || !content.trim()) {
      return res.status(400).json({ error: 'Annotation content is required.' });
    }

    const annotationId = generateId('ANN');
    db.prepare(`
      INSERT INTO oos_evidence_annotations (annotation_id, evidence_id, category, content, author_id, linked_finding_id, linked_report_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run(
      annotationId, evidence.id, sanitizeString(category, 40),
      sanitizeString(content, 5000), req.employee?.id || null,
      linkedFindingId ? parseInt(linkedFindingId, 10) : null,
      linkedReportId ? parseInt(linkedReportId, 10) : null
    );

    logAudit({
      actionType: 'OOS_EVIDENCE_ANNOTATION_ADDED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: evidence.evidence_id,
      newValue: { annotationId, category, contentLength: content.length },
      source: req.authSource || 'website'
    });

    broadcast('oos:evidence_annotation_added', {
      evidenceId: evidence.evidence_id, caseId: oosCase.case_id, annotationId, category
    }, { publicOnly: false });

    res.status(201).json({ success: true, annotationId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Forensic annotations - edit
router.patch('/evidence/:evidenceId/annotations/:annotationId', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const annotation = db.prepare('SELECT * FROM oos_evidence_annotations WHERE annotation_id = ? AND evidence_id = ?').get(req.params.annotationId, evidence.id);
    if (!annotation) return res.status(404).json({ error: 'Annotation not found' });

    // Only author or supervisor can edit
    const p = req.permissions || {};
    const isAuthor = annotation.author_id === req.employee?.id;
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isOOSLead || p?.isExecutive);
    if (!isAuthor && !canReviewAll) {
      return res.status(403).json({ error: 'Only the annotation author or OOS supervisor may edit this annotation.' });
    }

    const { category, content } = req.body;
    const updates = [];
    const values = [];
    if (category !== undefined) { updates.push('category = ?'); values.push(sanitizeString(category, 40)); }
    if (content !== undefined) {
      if (!content.trim()) return res.status(400).json({ error: 'Annotation content cannot be empty.' });
      updates.push('content = ?');
      values.push(sanitizeString(content, 5000));
      values.push(annotation.annotation_id);
      db.prepare(`UPDATE oos_evidence_annotations SET previous_content = content WHERE annotation_id = ?`).run(annotation.annotation_id);
    }
    updates.push('updated_at = CURRENT_TIMESTAMP');
    values.push(annotation.annotation_id);

    if (updates.length > 1) {
      db.prepare(`UPDATE oos_evidence_annotations SET ${updates.join(', ')} WHERE annotation_id = ?`).run(...values);
    }

    logAudit({
      actionType: 'OOS_EVIDENCE_ANNOTATION_EDITED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: evidence.evidence_id,
      newValue: { annotationId: annotation.annotation_id, updatedFields: Object.keys(req.body) },
      source: req.authSource || 'website'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Forensic annotations - delete
router.delete('/evidence/:evidenceId/annotations/:annotationId', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const annotation = db.prepare('SELECT * FROM oos_evidence_annotations WHERE annotation_id = ? AND evidence_id = ?').get(req.params.annotationId, evidence.id);
    if (!annotation) return res.status(404).json({ error: 'Annotation not found' });

    // Only author or supervisor can delete
    const p = req.permissions || {};
    const isAuthor = annotation.author_id === req.employee?.id;
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isOOSLead || p?.isExecutive);
    if (!isAuthor && !canReviewAll) {
      return res.status(403).json({ error: 'Only the annotation author or OOS supervisor may delete this annotation.' });
    }

    db.prepare('DELETE FROM oos_evidence_annotations WHERE annotation_id = ?').run(annotation.annotation_id);

    logAudit({
      actionType: 'OOS_EVIDENCE_ANNOTATION_DELETED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: evidence.evidence_id,
      newValue: { annotationId: annotation.annotation_id },
      source: req.authSource || 'website'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Evidence relationships - list
router.get('/evidence/:evidenceId/relationships', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const relationships = db.prepare(`
      SELECT r.*, emp.display_name as added_by_name
      FROM oos_evidence_relationships r
      LEFT JOIN employees emp ON r.added_by = emp.id
      WHERE r.source_evidence_id = ?
      ORDER BY r.created_at DESC
    `).all(evidence.id);

    res.json({ evidence_id: evidence.evidence_id, relationships });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Evidence relationships - create
router.post('/evidence/:evidenceId/relationships', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const { target_type = 'case', target_id, relationship_type = 'Related', description } = req.body;
    if (!target_id) return res.status(400).json({ error: 'Target record ID is required.' });

    const relationshipId = generateId('REL');
    db.prepare(`
      INSERT INTO oos_evidence_relationships (relationship_id, source_evidence_id, target_type, target_id, target_case_id, relationship_type, description, added_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(
      relationshipId, evidence.id, sanitizeString(target_type, 30),
      parseInt(target_id, 10), oosCase.id, sanitizeString(relationship_type, 40),
      sanitizeString(description || '', 500), req.employee?.id || null
    );

    logAudit({
      actionType: 'OOS_EVIDENCE_RELATIONSHIP_ADDED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: evidence.evidence_id,
      newValue: { relationshipId, targetType: target_type, targetId: target_id, relationshipType: relationship_type },
      source: req.authSource || 'website'
    });

    res.status(201).json({ success: true, relationshipId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Evidence verification
router.get('/evidence/:evidenceId/verify', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const verificationHistory = db.prepare(`
      SELECT v.*, emp.display_name as verified_by_name
      FROM oos_evidence_verification v
      LEFT JOIN employees emp ON v.verified_by = emp.id
      WHERE v.evidence_id = ?
      ORDER BY v.verified_at DESC
    `).all(evidence.id);

    let currentStatus = 'not_verified';
    if (verificationHistory.length > 0) {
      const latest = verificationHistory[0];
      currentStatus = latest.match_result ? 'verified' : 'mismatch';
    }

    res.json({
      evidence_id: evidence.evidence_id,
      stored_hash: evidence.disk_hash || null,
      current_status: currentStatus,
      verification_history: verificationHistory
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/evidence/:evidenceId/verify', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    if (!evidence.file_path || !evidence.disk_hash) {
      return res.status(400).json({ error: 'This evidence record has no file or stored hash to verify.' });
    }

    const fullPath = path.join(__dirname, '..', 'uploads', evidence.file_path);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'Evidence file not found on disk.' });
    }

    const storedHash = evidence.disk_hash;
    const currentHash = crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
    const match = currentHash === storedHash;

    const verificationId = generateId('VER');
    const insertSql = 'INSERT INTO oos_evidence_verification (verification_id, evidence_id, stored_hash, calculated_hash, match_result, verified_by, notes) VALUES (?, ?, ?, ?, ?, ?, ?)';
    db.prepare(insertSql).run(
      verificationId, evidence.id, storedHash, currentHash, match ? 1 : 0,
      req.employee?.id || null,
      sanitizeString(req.body?.notes || '', 1000)
    );

    if (!match) {
      logAudit({
        actionType: 'OOS_EVIDENCE_HASH_MISMATCH',
        actorId: req.employee?.id || null,
        actorName: req.employee?.display_name || 'OOS',
        relatedRecordId: evidence.evidence_id,
        newValue: { storedHash, calculatedHash: currentHash },
        source: req.authSource || 'website'
      });
      broadcast('oos:evidence_hash_mismatch', {
        evidenceId: evidence.evidence_id, caseId: oosCase.case_id, verificationId
      }, { publicOnly: false });
      return res.status(409).json({
        success: false,
        match: false,
        verificationId,
        storedHash,
        calculatedHash: currentHash,
        message: 'Hash mismatch detected — file may have been altered. Stored hash was not modified.'
      });
    }

    logAudit({
      actionType: 'OOS_EVIDENCE_HASH_VERIFIED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: evidence.evidence_id,
      newValue: { verificationId, hash: currentHash },
      source: req.authSource || 'website'
    });

    broadcast('oos:evidence_verified', {
      evidenceId: evidence.evidence_id, caseId: oosCase.case_id, verificationId
    }, { publicOnly: false });

    res.json({
      success: true,
      match: true,
      verificationId,
      storedHash,
      calculatedHash: currentHash,
      message: 'File integrity verified. Hash matches stored record.'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Evidence manifests - generate
router.get('/evidence/manifest/:evidenceId', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const { format = 'csv' } = req.query;
    const evidence = db.prepare('SELECT * FROM oos_evidence WHERE evidence_id = ? OR id = ?').get(req.params.evidenceId, req.params.evidenceId);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const oosCase = db.prepare('SELECT * FROM oos_cases WHERE id = ?').get(evidence.case_id);
    if (!oosCase) return res.status(404).json({ error: 'Associated case not found' });
    if (!requireCaseAccess(req, res, oosCase)) return;

    const custody = db.prepare('SELECT * FROM oos_evidence_custody WHERE evidence_id = ? ORDER BY created_at DESC LIMIT 1').get(evidence.id);
    const currentCustodian = custody ? custody.to_custodian_id : evidence.added_by;
    const custodianName = custody
      ? (db.prepare('SELECT display_name FROM employees WHERE id = ?').get(custody.to_custodian_id)?.display_name || 'Unknown')
      : (db.prepare('SELECT display_name FROM employees WHERE id = ?').get(evidence.added_by)?.display_name || 'Unknown');

    const verification = db.prepare('SELECT * FROM oos_evidence_verification WHERE evidence_id = ? ORDER BY verified_at DESC LIMIT 1').get(evidence.id);
    const verificationStatus = verification ? (verification.match_result ? 'Verified' : 'Mismatch') : 'Not Verified';

    const manifestId = generateId('MAN');
    const manifestData = [
      ['Evidence ID', 'Evidence Name', 'Case', 'Category', 'File Format', 'File Size', 'SHA-256 Hash', 'Upload Date', 'Original Uploader', 'Current Custodian', 'Verification Status'],
      [evidence.evidence_id, evidence.file_name || 'link-based', oosCase.case_id, evidence.evidence_type, evidence.mime_type || 'link', evidence.file_size || 0, evidence.disk_hash || '—', evidence.created_at, evidence.added_by, currentCustodian, verificationStatus]
    ];

    let filePath = null;
    if (format === 'csv') {
      const csvContent = manifestData.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
      const fileName = `manifest-${manifestId}.csv`;
      filePath = path.join(__dirname, '..', 'uploads', 'evidence', fileName);
      fs.writeFileSync(filePath, csvContent);
    } else {
      return res.status(400).json({ error: 'Unsupported export format. Only CSV is supported.' });
    }

    db.prepare(`
      INSERT INTO oos_evidence_manifests (manifest_id, case_id, generated_by, export_format, record_count, file_path, created_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(manifestId, oosCase.id, req.employee?.id || null, format, 1, path.relative(path.join(__dirname, '..', 'uploads'), filePath));

    logAudit({
      actionType: 'OOS_EVIDENCE_MANIFEST_GENERATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: evidence.evidence_id,
      newValue: { manifestId, format, evidenceId: evidence.evidence_id },
      source: req.authSource || 'website'
    });

    res.json({
      success: true,
      manifestId,
      format,
      downloadUrl: `/api/oos/evidence/manifest/${manifestId}/download`,
      recordCount: 1
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Evidence manifest download
router.get('/evidence/manifest/:manifestId/download', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const manifest = db.prepare('SELECT * FROM oos_evidence_manifests WHERE manifest_id = ?').get(req.params.manifestId);
    if (!manifest) return res.status(404).json({ error: 'Manifest not found' });

    const fullPath = path.join(__dirname, '..', 'uploads', manifest.file_path);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'Manifest file not found on disk.' });
    }

    res.setHeader('Content-Disposition', `attachment; filename="${manifest.manifest_id}.${manifest.export_format}"`);
    res.setHeader('Content-Type', manifest.export_format === 'csv' ? 'text/csv' : 'application/octet-stream');
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Evidence access history (standalone endpoint)
router.get('/evidence/access-history', verifyBotOrToken, requireOOS, requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);

    const allCases = db.prepare('SELECT * FROM oos_cases').all();
    const accessibleCaseIds = new Set();
    for (const c of allCases) {
      if (canReviewAll || !c.assigned_agent_id || c.assigned_agent_id === req.employee?.id) {
        accessibleCaseIds.add(c.id);
      }
    }

    let evidenceIdList = [];
    if (accessibleCaseIds.size > 0) {
      evidenceIdList = db.prepare(
        'SELECT id FROM oos_evidence WHERE case_id IN (' + [...accessibleCaseIds].map(() => '?').join(',') + ')'
      ).all([...accessibleCaseIds]).map(r => r.id);
    }

    let logs = [];
    if (evidenceIdList.length > 0) {
      logs = db.prepare(`
        SELECT al.*, e.evidence_id, e.file_name, c.case_id as case_code,
               emp.display_name as accessed_by_name
        FROM oos_evidence_access_log al
        LEFT JOIN oos_evidence e ON al.evidence_id = e.id
        LEFT JOIN oos_cases c ON e.case_id = c.id
        LEFT JOIN employees emp ON al.accessed_by = emp.id
        WHERE al.evidence_id IN (" + evidenceIdList.map(() => '?').join(',') + ")
        ORDER BY al.created_at DESC
        LIMIT 200
      `).all(evidenceIdList);
    }

    res.json({ access_history: logs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Phase 4: Personnel Intelligence & Management
// Access: requireActiveOOSInvestigator for reads (rejects trainees),
// requireOOSLeadOrExecutive for management actions
// ============================================================================

// Personnel Intelligence Dashboard
router.get('/personnel/dashboard', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);

    const totalPersonnel = db.prepare(`
      SELECT count(*) as c FROM employees
      WHERE is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      )
    `).get().c;

    const activeInvestigators = db.prepare(`
      SELECT count(*) as c FROM employees
      WHERE (is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      )) AND status = 'Active'
    `).get().c;

    const trainees = db.prepare(`
      SELECT count(*) as c FROM employees
      WHERE (is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      )) AND oos_role = 'Trainee Agent'
    `).get().c;

    const inactivePersonnel = db.prepare(`
      SELECT count(*) as c FROM employees
      WHERE (is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      )) AND status IN ('Terminated', 'Blacklisted', 'Archived', 'Inactive')
    `).get().c;

    const onLeave = db.prepare(`
      SELECT count(*) as c FROM employees
      WHERE (is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      )) AND status = 'LOA'
    `).get().c;

    const byRank = db.prepare(`
      SELECT rank as label, count(*) as value FROM employees
      WHERE (is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      ))
      GROUP BY rank ORDER BY value DESC
    `).all();

    const byDivision = db.prepare(`
      SELECT division as label, count(*) as value FROM employees
      WHERE (is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      ))
      GROUP BY division ORDER BY value DESC
    `).all();

    const recentlyAdded = db.prepare(`
      SELECT id, employee_id, display_name, rank, oos_role, status, division, created_at
      FROM employees
      WHERE (is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      ))
      ORDER BY created_at DESC LIMIT 5
    `).all();

    const recentRankChanges = db.prepare(`
      SELECT er.*, e.display_name, e.employee_id
      FROM employee_ranks er
      JOIN employees e ON er.employee_id = e.id
      WHERE e.is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = e.id AND m.division_code = 'OOS'
      )
      ORDER BY er.created_at DESC LIMIT 5
    `).all();

    const pendingActions = db.prepare(`
      SELECT count(*) as c FROM disciplinary_actions WHERE status = 'Pending Secondary Review'
    `).get().c;

    const trainingCompletion = db.prepare(`
      SELECT
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) as in_progress,
        SUM(CASE WHEN pass_fail = 'Fail' THEN 1 ELSE 0 END) as failed,
        count(*) as total
      FROM training_records
      WHERE trainee_employee_id IN (
        SELECT id FROM employees
        WHERE is_oos = 1 OR EXISTS (
          SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
        )
      )
    `).get();

    res.json({
      stats: {
        totalPersonnel,
        activeInvestigators,
        trainees,
        inactivePersonnel,
        onLeave,
        pendingActions,
        trainingCompletion: {
          completed: trainingCompletion?.completed || 0,
          inProgress: trainingCompletion?.in_progress || 0,
          failed: trainingCompletion?.failed || 0,
          total: trainingCompletion?.total || 0
        }
      },
      charts: {
        byRank,
        byDivision
      },
      recentlyAdded,
      recentRankChanges
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Personnel Directory - enhanced search/filter/sort/pagination
router.get('/personnel/directory', requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead);
    const { q, rank, division, status, oosRole, sort, dir, page, limit } = req.query;

    let sql = `
      SELECT e.id, e.employee_id, e.display_name, e.discord_id, e.roblox_username, e.callsign,
             e.rank, e.division, e.status, e.oos_role, e.training_status, e.join_date,
             e.is_oos, e.is_fto, e.is_management, e.is_executive, e.supervisor_id,
             sup.display_name as supervisor_name
      FROM employees e
      LEFT JOIN employees sup ON e.supervisor_id = sup.id
      WHERE (e.is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = e.id AND m.division_code = 'OOS'
      ))
    `;
    const params = [];

    if (q) {
      sql += ` AND (e.display_name LIKE ? OR e.employee_id LIKE ? OR e.discord_id LIKE ?)`;
      const term = `%${q}%`;
      params.push(term, term, term);
    }
    if (rank) { sql += ` AND e.rank = ?`; params.push(rank); }
    if (division) { sql += ` AND e.division = ?`; params.push(division); }
    if (status) { sql += ` AND e.status = ?`; params.push(status); }
    if (oosRole) { sql += ` AND e.oos_role = ?`; params.push(oosRole); }

    const sortCol = sort === 'join_date' ? 'e.join_date' : sort === 'rank' ? 'e.rank' : 'e.display_name';
    const sortDir = dir === 'desc' ? 'DESC' : 'ASC';
    sql += ` ORDER BY ${sortCol} ${sortDir}`;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
    const offset = (pageNum - 1) * limitNum;
    sql += ` LIMIT ? OFFSET ?`;
    params.push(limitNum, offset);

    const rows = db.prepare(sql).all(...params);

    const countSql = `
      SELECT count(*) as c FROM employees e
      WHERE (e.is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = e.id AND m.division_code = 'OOS'
      ))${q ? ` AND (e.display_name LIKE ? OR e.employee_id LIKE ? OR e.discord_id LIKE ?)` : ''}${rank ? ` AND e.rank = ?` : ''}${division ? ` AND e.division = ?` : ''}${status ? ` AND e.status = ?` : ''}${oosRole ? ` AND e.oos_role = ?` : ''}
    `;
    const countParams = [];
    if (q) { const term = `%${q}%`; countParams.push(term, term, term); }
    if (rank) countParams.push(rank);
    if (division) countParams.push(division);
    if (status) countParams.push(status);
    if (oosRole) countParams.push(oosRole);
    const total = db.prepare(countSql).get(...countParams).c;

    res.json({
      personnel: rows,
      pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Investigator Profile - comprehensive personnel record
router.get('/personnel/:employeeId/profile', requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead);
    const targetId = parseInt(req.params.employeeId, 10);
    const actorId = req.employee?.id;

    const emp = db.prepare(`
      SELECT e.*, sup.display_name as supervisor_name, sup.rank as supervisor_rank,
             sup.oos_role as supervisor_oos_role
      FROM employees e
      LEFT JOIN employees sup ON e.supervisor_id = sup.id
      WHERE (e.employee_id = ? OR e.id = ?)
    `).get(req.params.employeeId, req.params.employeeId);

    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const isOOSMember = Boolean(emp.is_oos === 1 || emp.division === 'OOS');
    if (!canReviewAll && isOOSMember && actorId !== emp.id) {
      return res.status(403).json({ error: 'Restricted personnel record.' });
    }

    const divisions = db.prepare(`
      SELECT m.division_code, m.role_in_division, m.assigned_at, m.assigned_by,
             a.display_name as assigned_by_name
      FROM employee_division_memberships m
      LEFT JOIN employees a ON m.assigned_by = a.id
      WHERE m.employee_id = ?
    `).all(emp.id);

    const certifications = db.prepare(`
      SELECT c.*, iss.display_name as issued_by_name
      FROM certifications c
      LEFT JOIN employees iss ON c.issued_by = iss.id
      WHERE c.employee_id = ?
      ORDER BY c.issued_at DESC
    `).all(emp.id);

    const trainingRecords = db.prepare(`
      SELECT tr.*, f.display_name as fto_name
      FROM training_records tr
      LEFT JOIN employees f ON tr.fto_employee_id = f.id
      WHERE tr.trainee_employee_id = ?
      ORDER BY tr.started_at DESC
    `).all(emp.id);

    const trainingSessions = db.prepare(`
      SELECT ts.*, ins.display_name as instructor_name
      FROM training_sessions ts
      LEFT JOIN employees ins ON ts.instructor_employee_id = ins.id
      WHERE ts.trainee_employee_id = ?
      ORDER BY ts.session_date DESC
    `).all(emp.id);

    const rankHistory = db.prepare(`
      SELECT er.*, cb.display_name as changed_by_name
      FROM employee_ranks er
      LEFT JOIN employees cb ON er.changed_by = cb.id
      WHERE er.employee_id = ?
      ORDER BY er.created_at DESC
    `).all(emp.id);

    const divisionHistory = db.prepare(`
      SELECT dh.*, cb.display_name as changed_by_name
      FROM employee_divisions dh
      LEFT JOIN employees cb ON dh.changed_by = cb.id
      WHERE dh.employee_id = ?
      ORDER BY dh.created_at DESC
    `).all(emp.id);

    const caseAssignments = db.prepare(`
      SELECT c.id, c.case_id, c.title, c.status, c.priority, c.created_at, c.updated_at
      FROM oos_cases c
      WHERE c.assigned_agent_id = ?
      ORDER BY c.updated_at DESC LIMIT 10
    `).all(emp.id);

    const taskStats = db.prepare(`
      SELECT status, count(*) as c FROM oos_case_tasks
      WHERE assigned_to = ?
      GROUP BY status
    `).all(emp.id);

    const notes = db.prepare(`
      SELECT pn.*, a.display_name as author_name
      FROM oos_personnel_notes pn
      LEFT JOIN employees a ON pn.author_id = a.id
      WHERE pn.employee_id = ? AND (pn.is_private = 0 OR pn.author_id = ? OR pn.employee_id = ? OR ?)
      ORDER BY pn.created_at DESC
    `).all(emp.id, actorId, emp.id, canReviewAll ? 1 : 0);

    res.json({
      employee: {
        id: emp.id,
        employee_id: emp.employee_id,
        display_name: emp.display_name,
        discord_id: emp.discord_id,
        discord_username: emp.discord_username,
        roblox_username: emp.roblox_username,
        callsign: emp.callsign,
        rank: emp.rank,
        division: emp.division,
        status: emp.status,
        oos_role: emp.oos_role,
        training_status: emp.training_status,
        join_date: emp.join_date,
        is_oos: Boolean(emp.is_oos),
        is_fto: Boolean(emp.is_fto),
        is_management: Boolean(emp.is_management),
        is_executive: Boolean(emp.is_executive),
        supervisor_id: emp.supervisor_id,
        supervisor_name: emp.supervisor_name,
        supervisor_rank: emp.supervisor_rank,
        supervisor_oos_role: emp.supervisor_oos_role
      },
      divisions,
      certifications,
      training_records: trainingRecords,
      training_sessions: trainingSessions,
      rank_history: rankHistory,
      division_history: divisionHistory,
      case_assignments: caseAssignments,
      task_stats: taskStats,
      notes
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Digital ID Card
router.get('/personnel/:employeeId/id-card', requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead);
    const targetId = parseInt(req.params.employeeId, 10);
    const actorId = req.employee?.id;

    const emp = db.prepare(`
      SELECT e.*, sup.display_name as supervisor_name
      FROM employees e
      LEFT JOIN employees sup ON e.supervisor_id = sup.id
      WHERE (e.employee_id = ? OR e.id = ?)
    `).get(req.params.employeeId, req.params.employeeId);

    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const isOOSMember = Boolean(emp.is_oos === 1 || emp.division === 'OOS');
    if (!canReviewAll && isOOSMember && actorId !== emp.id) {
      return res.status(403).json({ error: 'Restricted personnel record.' });
    }

    const divisions = db.prepare(`
      SELECT division_code, role_in_division FROM employee_division_memberships
      WHERE employee_id = ?
    `).all(emp.id);

    res.json({
      id_card: {
        employee_id: emp.employee_id,
        display_name: emp.display_name,
        rank: emp.rank,
        division: emp.division,
        divisions: divisions.map(d => d.division_code),
        division_role: divisions.find(d => d.division_code === 'OOS')?.role_in_division || 'Member',
        oos_role: emp.oos_role,
        status: emp.status,
        join_date: emp.join_date,
        issue_date: new Date().toISOString(),
        department: 'Lakeview City Department of Transportation',
        office: 'Office of Standards'
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Personnel History (rank, division, qualification changes)
router.get('/personnel/:employeeId/history', requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead);
    const actorId = req.employee?.id;

    const emp = db.prepare('SELECT id, employee_id, display_name, is_oos, division FROM employees WHERE employee_id = ? OR id = ?').get(req.params.employeeId, req.params.employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const isOOSMember = Boolean(emp.is_oos === 1 || emp.division === 'OOS');
    if (!canReviewAll && isOOSMember && actorId !== emp.id) {
      return res.status(403).json({ error: 'Restricted personnel record.' });
    }

    const rankHistory = db.prepare(`
      SELECT er.*, cb.display_name as changed_by_name
      FROM employee_ranks er
      LEFT JOIN employees cb ON er.changed_by = cb.id
      WHERE er.employee_id = ?
      ORDER BY er.created_at DESC
    `).all(emp.id);

    const divisionHistory = db.prepare(`
      SELECT dh.*, cb.display_name as changed_by_name
      FROM employee_divisions dh
      LEFT JOIN employees cb ON dh.changed_by = cb.id
      WHERE dh.employee_id = ?
      ORDER BY dh.created_at DESC
    `).all(emp.id);

    const generalHistory = db.prepare(`
      SELECT eh.*, cb.display_name as changed_by_name
      FROM employee_history eh
      LEFT JOIN employees cb ON eh.changed_by = cb.id
      WHERE eh.employee_id = ?
      ORDER BY eh.created_at DESC
    `).all(emp.id);

    const timeline = [
      ...rankHistory.map(h => ({ ...h, type: 'rank_change', date: h.created_at })),
      ...divisionHistory.map(h => ({ ...h, type: 'division_change', date: h.created_at })),
      ...generalHistory.map(h => ({ ...h, type: h.change_type.toLowerCase(), date: h.created_at }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    res.json({
      employee: { id: emp.id, employee_id: emp.employee_id, display_name: emp.display_name },
      timeline,
      rank_history: rankHistory,
      division_history: divisionHistory,
      general_history: generalHistory
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Training and Certification Records
router.get('/personnel/:employeeId/training', requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead);
    const actorId = req.employee?.id;

    const emp = db.prepare('SELECT id, employee_id, display_name, oos_role, division FROM employees WHERE employee_id = ? OR id = ?').get(req.params.employeeId, req.params.employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const isTrainee = emp.oos_role === 'Trainee Agent';
    const isOOSMember = Boolean(emp.is_oos === 1 || emp.division === 'OOS');
    if (!canReviewAll && isOOSMember && actorId !== emp.id) {
      return res.status(403).json({ error: 'Restricted personnel record.' });
    }

    const records = db.prepare(`
      SELECT tr.*, f.display_name as fto_name
      FROM training_records tr
      LEFT JOIN employees f ON tr.fto_employee_id = f.id
      WHERE tr.trainee_employee_id = ?
      ORDER BY tr.started_at DESC
    `).all(emp.id);

    const sessions = db.prepare(`
      SELECT ts.*, ins.display_name as instructor_name
      FROM training_sessions ts
      LEFT JOIN employees ins ON ts.instructor_employee_id = ins.id
      WHERE ts.trainee_employee_id = ?
      ORDER BY ts.session_date DESC
    `).all(emp.id);

    const certs = db.prepare(`
      SELECT c.*, iss.display_name as issued_by_name
      FROM certifications c
      LEFT JOIN employees iss ON c.issued_by = iss.id
      WHERE c.employee_id = ?
      ORDER BY c.issued_at DESC
    `).all(emp.id);

    const completed = records.filter(r => r.status === 'Completed').length;
    const total = records.length;

    res.json({
      employee: { id: emp.id, employee_id: emp.employee_id, display_name: emp.display_name, oos_role: emp.oos_role },
      training_records: records,
      training_sessions: sessions,
      certifications: certs,
      summary: {
        total_records: total,
        completed,
        in_progress: records.filter(r => r.status === 'In Progress').length,
        failed: records.filter(r => r.pass_fail === 'Fail').length,
        completion_rate: total > 0 ? Math.round((completed / total) * 100) : 0,
        active_certifications: certs.filter(c => c.status === 'Active').length,
        expired_certifications: certs.filter(c => c.status === 'Expired').length
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Workload and Activity Intelligence
router.get('/personnel/:employeeId/workload', requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead);
    const actorId = req.employee?.id;

    const emp = db.prepare('SELECT id, employee_id, display_name, oos_role, division, status FROM employees WHERE employee_id = ? OR id = ?').get(req.params.employeeId, req.params.employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const isOOSMember = Boolean(emp.is_oos === 1 || emp.division === 'OOS');
    if (!canReviewAll && isOOSMember && actorId !== emp.id) {
      return res.status(403).json({ error: 'Restricted personnel record.' });
    }

    const assignedCases = db.prepare(`
      SELECT c.id, c.case_id, c.title, c.status, c.priority, c.created_at, c.updated_at
      FROM oos_cases c
      WHERE c.assigned_agent_id = ?
      ORDER BY c.updated_at DESC
    `).all(emp.id);

    const openCases = assignedCases.filter(c => c.status !== 'Completed' && c.status !== 'Dismissed').length;
    const completedCases = assignedCases.filter(c => c.status === 'Completed').length;

    const overdueTasks = db.prepare(`
      SELECT t.*, c.case_id, c.title as case_title
      FROM oos_case_tasks t
      JOIN oos_cases c ON t.case_id = c.id
      WHERE t.assigned_to = ? AND t.status != 'Completed' AND c.status NOT IN ('Completed', 'Dismissed')
      ORDER BY t.created_at ASC
    `).all(emp.id);

    const recentActivity = db.prepare(`
      SELECT 'case_update' as type, c.case_id, c.title, c.updated_at as date
      FROM oos_cases c
      WHERE c.assigned_agent_id = ?
      UNION ALL
      SELECT 'task_update' as type, t.id, c.title, t.updated_at as date
      FROM oos_case_tasks t
      JOIN oos_cases c ON t.case_id = c.id
      WHERE t.assigned_to = ?
      ORDER BY date DESC LIMIT 10
    `).all(emp.id, emp.id);

    res.json({
      employee: { id: emp.id, employee_id: emp.employee_id, display_name: emp.display_name, oos_role: emp.oos_role, status: emp.status },
      assigned_cases: assignedCases,
      open_assignments: openCases,
      completed_assignments: completedCases,
      overdue_tasks: overdueTasks,
      recent_activity: recentActivity,
      workload_score: openCases + overdueTasks.length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Personnel Analytics
router.get('/personnel/analytics', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const byRank = db.prepare(`
      SELECT rank as label, count(*) as value FROM employees
      WHERE is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      )
      GROUP BY rank ORDER BY value DESC
    `).all();

    const byDivision = db.prepare(`
      SELECT division as label, count(*) as value FROM employees
      WHERE is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      )
      GROUP BY division ORDER BY value DESC
    `).all();

    const byStatus = db.prepare(`
      SELECT status as label, count(*) as value FROM employees
      WHERE is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      )
      GROUP BY status ORDER BY value DESC
    `).all();

    const byOOSRole = db.prepare(`
      SELECT oos_role as label, count(*) as value FROM employees
      WHERE is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      ) AND oos_role IS NOT NULL
      GROUP BY oos_role ORDER BY value DESC
    `).all();

    const membershipGrowth = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month, count(*) as value FROM employees
      WHERE is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
      )
      GROUP BY month ORDER BY month ASC LIMIT 12
    `).all();

    const trainingCompletion = db.prepare(`
      SELECT
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed,
        count(*) as total
      FROM training_records
      WHERE trainee_employee_id IN (
        SELECT id FROM employees WHERE is_oos = 1 OR EXISTS (
          SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
        )
      )
    `).get();

    const certificationDistribution = db.prepare(`
      SELECT certification_name as label, count(*) as value FROM certifications
      WHERE employee_id IN (
        SELECT id FROM employees WHERE is_oos = 1 OR EXISTS (
          SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
        )
      ) AND status = 'Active'
      GROUP BY certification_name ORDER BY value DESC
    `).all();

    const promotionHistory = db.prepare(`
      SELECT new_rank as label, count(*) as value FROM employee_ranks
      WHERE employee_id IN (
        SELECT id FROM employees WHERE is_oos = 1 OR EXISTS (
          SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = employees.id AND m.division_code = 'OOS'
        )
      )
      GROUP BY new_rank ORDER BY value DESC
    `).all();

    res.json({
      distribution: { byRank, byDivision, byStatus, byOOSRole },
      membershipGrowth,
      trainingCompletion: {
        completed: trainingCompletion?.completed || 0,
        total: trainingCompletion?.total || 0,
        rate: trainingCompletion?.total > 0 ? Math.round((trainingCompletion.completed / trainingCompletion.total) * 100) : 0
      },
      certificationDistribution,
      promotionHistory
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Organizational Chart
router.get('/personnel/org-chart', requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead);
    const actorId = req.employee?.id;

    const members = db.prepare(`
      SELECT e.id, e.employee_id, e.display_name, e.rank, e.oos_role, e.status, e.division,
             e.supervisor_id, sup.display_name as supervisor_name
      FROM employees e
      LEFT JOIN employees sup ON e.supervisor_id = sup.id
      WHERE e.is_oos = 1 OR EXISTS (
        SELECT 1 FROM employee_division_memberships m WHERE m.employee_id = e.id AND m.division_code = 'OOS'
      )
    `).all();

    const isTrainee = req.employee?.oos_role === 'Trainee Agent';
    const filtered = canReviewAll || !isTrainee
      ? members
      : members.filter(m => m.id === actorId || m.supervisor_id === actorId);

    const nodes = filtered.map(m => ({
      id: m.id,
      employee_id: m.employee_id,
      name: m.display_name,
      rank: m.rank,
      oos_role: m.oos_role,
      status: m.status,
      division: m.division,
      supervisor_id: m.supervisor_id,
      supervisor_name: m.supervisor_name,
      is_lead: ['Lead Agent', 'Department Oversight'].includes(m.oos_role || ''),
      is_supervisor: ['Supervisory Agent', 'Supervisor', 'Lead Agent', 'Department Oversight'].includes(m.oos_role || ''),
      is_trainee: m.oos_role === 'Trainee Agent'
    }));

    const roots = nodes.filter(n => !n.supervisor_id || !nodes.find(x => x.id === n.supervisor_id));
    const childrenMap = {};
    nodes.forEach(n => {
      if (n.supervisor_id) {
        if (!childrenMap[n.supervisor_id]) childrenMap[n.supervisor_id] = [];
        childrenMap[n.supervisor_id].push(n);
      }
    });

    function buildTree(node) {
      return {
        ...node,
        children: (childrenMap[node.id] || []).map(buildTree)
      };
    }

    res.json({
      org_chart: roots.map(buildTree),
      total_nodes: nodes.length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Personnel Notes - list
router.get('/personnel/:employeeId/notes', requireActiveOOSInvestigator, (req, res) => {
  try {
    const p = req.permissions || {};
    const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead);
    const actorId = req.employee?.id;

    const emp = db.prepare('SELECT id, employee_id, display_name, is_oos, division FROM employees WHERE employee_id = ? OR id = ?').get(req.params.employeeId, req.params.employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const isOOSMember = Boolean(emp.is_oos === 1 || emp.division === 'OOS');
    if (!canReviewAll && isOOSMember && actorId !== emp.id) {
      return res.status(403).json({ error: 'Restricted personnel record.' });
    }

    const notes = db.prepare(`
      SELECT pn.*, a.display_name as author_name
      FROM oos_personnel_notes pn
      LEFT JOIN employees a ON pn.author_id = a.id
      WHERE pn.employee_id = ? AND (pn.is_private = 0 OR pn.author_id = ? OR pn.employee_id = ? OR ?)
      ORDER BY pn.created_at DESC
    `).all(emp.id, actorId, emp.id, canReviewAll ? 1 : 0);

    res.json({ notes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Personnel Notes - create
router.post('/personnel/:employeeId/notes', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const { category, content, is_private } = req.body;
    const actorId = req.employee?.id;
    const actorName = req.employee?.display_name || 'OOS';

    if (!content || typeof content !== 'string') {
      return res.status(400).json({ error: 'Note content is required.' });
    }

    const emp = db.prepare('SELECT id, employee_id, display_name FROM employees WHERE employee_id = ? OR id = ?').get(req.params.employeeId, req.params.employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const targetId = emp.id;
    const noteId = generateId('PN');
    db.prepare(`
      INSERT INTO oos_personnel_notes (note_id, employee_id, category, content, is_private, author_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      noteId, targetId, sanitizeString(category || 'General', 40),
      sanitizeString(content, 5000), is_private ? 1 : 0, actorId
    );

    logAudit({
      actionType: 'OOS_PERSONNEL_NOTE_CREATED',
      actorId, actorName, targetEmployeeId: targetId,
      newValue: { category, is_private: Boolean(is_private), content_length: content.length },
      source: req.authSource || 'website',
      relatedRecordId: noteId
    });

    broadcast('oos:personnel_note_created', { employeeId: targetId, noteId, authorId: actorId }, { publicOnly: false });

    res.json({ success: true, note_id: noteId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Personnel Notes - update
router.patch('/personnel/:employeeId/notes/:noteId', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const { category, content, is_private } = req.body;
    const actorId = req.employee?.id;
    const actorName = req.employee?.display_name || 'OOS';

    const emp = db.prepare('SELECT id FROM employees WHERE employee_id = ? OR id = ?').get(req.params.employeeId, req.params.employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const note = db.prepare('SELECT * FROM oos_personnel_notes WHERE note_id = ? AND employee_id = ?').get(req.params.noteId, emp.id);
    if (!note) return res.status(404).json({ error: 'Note not found' });

    const updates = [];
    const values = [];
    if (category !== undefined) { updates.push('category = ?'); values.push(sanitizeString(category, 40)); }
    if (content !== undefined) { updates.push('content = ?'); values.push(sanitizeString(content, 5000)); }
    if (is_private !== undefined) { updates.push('is_private = ?'); values.push(is_private ? 1 : 0); }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    const previous = { category: note.category, content: note.content, is_private: Boolean(note.is_private) };
    updates.push('updated_at = CURRENT_TIMESTAMP');
    values.push(req.params.noteId);

    db.prepare(`UPDATE oos_personnel_notes SET ${updates.join(', ')} WHERE note_id = ?`).run(...values);

    logAudit({
      actionType: 'OOS_PERSONNEL_NOTE_UPDATED',
      actorId, actorName, targetEmployeeId: note.employee_id,
      previousValue: previous,
      newValue: { category, content, is_private: Boolean(is_private) },
      source: req.authSource || 'website',
      relatedRecordId: req.params.noteId
    });

    broadcast('oos:personnel_note_updated', { employeeId: note.employee_id, noteId: req.params.noteId, authorId: actorId }, { publicOnly: false });

    res.json({ success: true, note_id: req.params.noteId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Personnel Notes - delete
router.delete('/personnel/:employeeId/notes/:noteId', requireOOSLeadOrExecutive, (req, res) => {
  try {
    const actorId = req.employee?.id;
    const actorName = req.employee?.display_name || 'OOS';

    const emp = db.prepare('SELECT id FROM employees WHERE employee_id = ? OR id = ?').get(req.params.employeeId, req.params.employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const note = db.prepare('SELECT * FROM oos_personnel_notes WHERE note_id = ? AND employee_id = ?').get(req.params.noteId, emp.id);
    if (!note) return res.status(404).json({ error: 'Note not found' });

    db.prepare('DELETE FROM oos_personnel_notes WHERE note_id = ?').run(req.params.noteId);

    logAudit({
      actionType: 'OOS_PERSONNEL_NOTE_DELETED',
      actorId, actorName, targetEmployeeId: note.employee_id,
      previousValue: { category: note.category, content_length: (note.content || '').length },
      source: req.authSource || 'website',
      relatedRecordId: req.params.noteId
    });

    broadcast('oos:personnel_note_deleted', { employeeId: note.employee_id, noteId: req.params.noteId, authorId: actorId }, { publicOnly: false });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
