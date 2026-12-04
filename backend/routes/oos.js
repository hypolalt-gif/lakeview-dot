const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { getSetting } = require('../services/settingsService');
const { broadcast } = require('../services/realtime');
const { verifyBotOrToken, requireOOS } = require('../middleware/auth');

const router = express.Router();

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
router.get('/dashboard', (req, res) => {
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
router.get('/cases', (req, res) => {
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
router.post('/cases', (req, res) => {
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
router.get('/cases/:caseId', (req, res) => {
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
      SELECT ev.*, e.display_name as added_by_name
      FROM oos_evidence ev
      LEFT JOIN employees e ON ev.added_by = e.id
      WHERE ev.case_id = ?
      ORDER BY ev.created_at DESC
    `).all(oosCase.id);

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
router.post('/cases/:caseId/assign', (req, res) => {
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
router.patch('/cases/:caseId', (req, res) => {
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
router.post('/cases/:caseId/evidence', (req, res) => {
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
      INSERT INTO oos_evidence (evidence_id, case_id, evidence_type, description, url, content, discord_message_link, is_restricted, added_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      evidenceId,
      oosCase.id,
      sanitizeString(evidenceType, 40),
      sanitizeString(description || '', 500),
      sanitizeString(url || '', 1000),
      sanitizeString(content || '', 4000),
      sanitizeString(discordMessageLink || '', 500),
      req.employee?.id || null
    );

    logAudit({
      actionType: 'OOS_EVIDENCE_ADDED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'OOS',
      relatedRecordId: oosCase.case_id,
      newValue: { evidenceId, evidenceType },
      source: req.authSource || 'website'
    });

    res.status(201).json({ success: true, evidenceId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Submit Investigation Report
router.post('/cases/:caseId/reports', async (req, res) => {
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
    db.prepare(`
      INSERT INTO disciplinary_actions (
        action_id, case_id, employee_id, action_type, reason, evidence,
        status, proposed_by, is_severe
      ) VALUES (?, ?, ?, ?, ?, ?, 'Pending Secondary Review', ?, ?)
    `).run(
      actionId,
      oosCase?.id || null,
      target.id,
      sanitizeString(actionType, 60),
      sanitizeString(reason, 2000),
      sanitizeString(evidence || '', 2000),
      req.employee.id,
      isSevere
    );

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

module.exports = router;
