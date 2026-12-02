const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { getSetting } = require('../services/settingsService');
const { broadcast } = require('../services/realtime');
const { optionalAuth, verifyToken, verifyBotOrToken, requireManagement } = require('../middleware/auth');

const router = express.Router();
const APP_STATUSES = ['Draft', 'Submitted', 'Under Review', 'Interview Required', 'Accepted', 'Denied', 'Withdrawn'];

// Public: list active application categories / form schemas
router.get('/categories', (req, res) => {
  try {
    const cats = db.prepare('SELECT * FROM application_categories WHERE is_active = 1 ORDER BY id ASC').all();
    res.json(cats.map(c => ({ ...c, fields: JSON.parse(c.fields_json || '[]') })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public / Discord Bot: submit application
router.post('/', optionalAuth, async (req, res) => {
  try {
    const {
      discordId,
      discordUsername,
      robloxUsername,
      categoryId,
      applicationType,
      answers,
      isDraft = false
    } = req.body;

    const finalDiscordId = sanitizeString(discordId || req.user?.discord_id || '', 32) || null;
    const finalUsername = sanitizeString(discordUsername || req.user?.discord_username || '', 80);
    if (!finalUsername) {
      return res.status(400).json({ error: 'Discord username is required.' });
    }

    const cat = categoryId
      ? db.prepare('SELECT * FROM application_categories WHERE id = ? OR code = ?').get(categoryId, categoryId)
      : db.prepare('SELECT * FROM application_categories WHERE name = ? OR is_active = 1 ORDER BY id ASC LIMIT 1').get(applicationType || '');

    const applicationId = generateId('APP');
    const status = isDraft ? 'Draft' : 'Submitted';

    db.prepare(`
      INSERT INTO applications (
        application_id, discord_id, discord_username, roblox_username,
        category_id, type, answers, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      applicationId,
      finalDiscordId,
      finalUsername,
      sanitizeString(robloxUsername || answers?.robloxUsername || '', 80),
      cat?.id || null,
      sanitizeString(applicationType || cat?.name || 'Department Operator Application', 120),
      JSON.stringify(answers || {}),
      status
    );

    logAudit({
      actionType: 'APPLICATION_SUBMITTED',
      actorDiscordId: finalDiscordId,
      actorName: finalUsername,
      relatedRecordId: applicationId,
      newValue: { type: applicationType || cat?.name, status },
      source: req.body.source || 'website'
    });

    if (!isDraft) {
      createNotification({
        targetRole: 'Management',
        category: 'application',
        title: `New Application (${applicationId})`,
        message: `${finalUsername} submitted a ${applicationType || cat?.name || 'Department'} application.`,
        link: '/portal/applications'
      });

      await enqueueAndDispatch('POST_APPLICATION_ALERT', {
        applicationId,
        discordId: finalDiscordId,
        username: finalUsername,
        type: applicationType || cat?.name || 'Department Operator Application'
      }, { actorName: finalUsername }).catch(() => {});
    }

    broadcast('applications:updated', { action: 'submitted', applicationId });
    res.status(201).json({ success: true, applicationId, status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public / Employee: track own application status
router.get('/track/:applicationId', (req, res) => {
  try {
    const app = db.prepare(`
      SELECT a.application_id, a.discord_username, a.type, a.status, a.interview_date, a.review_notes, a.submitted_at, a.updated_at
      FROM applications a
      WHERE a.application_id = ?
    `).get(req.params.applicationId);
    if (!app) return res.status(404).json({ error: 'Application not found' });
    res.json(app);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Logged-in user's own applications
router.get('/my', verifyToken, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT application_id, type, status, interview_date, review_notes, submitted_at, updated_at
      FROM applications
      WHERE (discord_id IS NOT NULL AND discord_id = ?) OR lower(discord_username) = lower(?)
      ORDER BY submitted_at DESC
    `).all(req.user.discord_id || '', req.user.discord_username || req.user.username || '');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Management: list all applications
router.get('/', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { status } = req.query;
    let sql = `
      SELECT a.*, r.display_name as reviewer_name
      FROM applications a
      LEFT JOIN employees r ON a.reviewer_id = r.id
      WHERE 1=1
    `;
    const params = [];
    if (status) {
      sql += ` AND a.status = ?`;
      params.push(status);
    }
    sql += ` ORDER BY a.submitted_at DESC`;
    const rows = db.prepare(sql).all(...params);
    res.json(rows.map(r => ({
      ...r,
      answersObj: (() => { try { return JSON.parse(r.answers || '{}'); } catch { return {}; } })()
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Management: review, assign reviewer, schedule interview, accept (auto-create employee + probationary role) or deny
router.post('/:applicationId/review', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const { status, notes, reviewerId, interviewDate } = req.body;
    if (status && !APP_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Allowed: ${APP_STATUSES.join(', ')}` });
    }

    const app = db.prepare('SELECT * FROM applications WHERE application_id = ? OR id = ?')
      .get(req.params.applicationId, req.params.applicationId);
    if (!app) return res.status(404).json({ error: 'Application not found' });

    const actingEmpId = req.employee?.id || null;
    const nextReviewerId = reviewerId || actingEmpId || app.reviewer_id;
    const nextStatus = status || app.status;

    db.prepare(`
      UPDATE applications
      SET status = ?,
          reviewer_id = ?,
          review_notes = COALESCE(?, review_notes),
          interview_date = COALESCE(?, interview_date),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      nextStatus,
      nextReviewerId,
      notes ? sanitizeString(notes, 2000) : null,
      interviewDate || null,
      app.id
    );

    db.prepare(`INSERT INTO application_reviews (application_id, reviewer_id, decision, notes) VALUES (?, ?, ?, ?)`)
      .run(app.id, actingEmpId, nextStatus, sanitizeString(notes || '', 1000));

    let createdEmployee = null;
    if (nextStatus === 'Accepted') {
      const cat = app.category_id ? db.prepare('SELECT * FROM application_categories WHERE id = ?').get(app.category_id) : null;
      const targetRank = cat?.auto_assign_rank || 'Probationary';
      const targetDiv = cat?.auto_assign_division || 'HOD';

      // Auto-create employee if not already existing
      let existingEmp = app.discord_id
        ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(app.discord_id)
        : null;

      if (!existingEmp) {
        const prefix = getSetting('employee_id_prefix', 'LVDOT');
        const callsignPrefix = getSetting('callsign_prefix', 'LV');
        const cnt = db.prepare('SELECT count(*) as c FROM employees').get().c + 1;
        let empCode = `${prefix}-${String(cnt).padStart(4, '0')}`;
        while (db.prepare('SELECT id FROM employees WHERE employee_id = ?').get(empCode)) {
          empCode = generateId(prefix);
        }
        const callsign = `${callsignPrefix}-${targetDiv}-${String(cnt + 100)}`;

        const user = app.discord_id ? db.prepare('SELECT id FROM users WHERE discord_id = ?').get(app.discord_id) : null;

        const ins = db.prepare(`
          INSERT INTO employees (
            employee_id, user_id, discord_id, discord_username, roblox_username,
            display_name, callsign, rank, division, status, training_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', 'In Progress')
        `).run(
          empCode,
          user?.id || null,
          app.discord_id || null,
          app.discord_username,
          app.roblox_username || null,
          app.discord_username,
          callsign,
          targetRank,
          targetDiv
        );
        createdEmployee = db.prepare('SELECT * FROM employees WHERE id = ?').get(ins.lastInsertRowid);

        db.prepare(`INSERT INTO employee_history (history_id, employee_id, change_type, new_value, reason, changed_by, source) VALUES (?, ?, 'HIRED_FROM_APP', ?, ?, ?, ?)`)
          .run(generateId('HIS'), createdEmployee.id, JSON.stringify({ applicationId: app.application_id, rank: targetRank, division: targetDiv }), 'Accepted application', actingEmpId, req.authSource || 'website');
      } else {
        createdEmployee = existingEmp;
      }

      if (app.discord_id) {
        await enqueueAndDispatch('SYNC_APPLICATION_RESULT', {
          applicationId: app.application_id,
          discordId: app.discord_id,
          username: app.discord_username,
          decision: 'Accepted',
          assignRank: targetRank,
          notes: notes || ''
        }, { actorName: req.employee?.display_name || 'Management' }).catch(() => {});
      }
    } else if (['Denied', 'Interview Required'].includes(nextStatus) && app.discord_id) {
      await enqueueAndDispatch('SYNC_APPLICATION_RESULT', {
        applicationId: app.application_id,
        discordId: app.discord_id,
        username: app.discord_username,
        decision: nextStatus,
        interviewDate: interviewDate || null,
        notes: notes || ''
      }, { actorName: req.employee?.display_name || 'Management' }).catch(() => {});
    }

    logAudit({
      actionType: 'APPLICATION_REVIEWED',
      actorId: actingEmpId,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: createdEmployee?.id || null,
      targetDiscordId: app.discord_id,
      relatedRecordId: app.application_id,
      previousValue: app.status,
      newValue: nextStatus,
      reason: notes || null,
      source: req.authSource || 'website'
    });

    broadcast('applications:updated', { action: 'reviewed', applicationId: app.application_id, status: nextStatus });
    res.json({ success: true, status: nextStatus, createdEmployee });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
