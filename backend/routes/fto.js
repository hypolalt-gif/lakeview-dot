const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { broadcast } = require('../services/realtime');
const { verifyToken, verifyBotOrToken, requireEmployee } = require('../middleware/auth');

const router = express.Router();

function requireFTOManagement(req, res, next) {
  const role = req.permissions?.divisionRoles?.FTO;
  if (!req.permissions?.isExecutive && !['Supervisor', 'Director'].includes(role)) {
    return res.status(403).json({ error: 'FTO Supervisor or Director authorization required.' });
  }
  next();
}

function requireFTOMembership(req, res, next) {
  if (!req.permissions?.isFTO) {
    return res.status(403).json({ error: 'Field Training Officer (FTO) membership required.' });
  }
  next();
}

// Employee self-service: view own training & certifications
router.get('/my', verifyToken, requireEmployee, (req, res) => {
  try {
    const records = db.prepare(`
      SELECT tr.*, f.display_name as fto_name
      FROM training_records tr
      LEFT JOIN employees f ON tr.fto_employee_id = f.id
      WHERE tr.trainee_employee_id = ?
      ORDER BY tr.started_at DESC
    `).all(req.employee.id);

    const sessions = db.prepare(`
      SELECT ts.*, ins.display_name as instructor_name
      FROM training_sessions ts
      LEFT JOIN employees ins ON ts.instructor_employee_id = ins.id
      WHERE ts.trainee_employee_id = ?
      ORDER BY ts.session_date DESC
    `).all(req.employee.id);

    const certifications = db.prepare(`
      SELECT c.*, iss.display_name as issued_by_name
      FROM certifications c
      LEFT JOIN employees iss ON c.issued_by = iss.id
      WHERE c.employee_id = ?
      ORDER BY c.issued_at DESC
    `).all(req.employee.id);

    res.json({ records, sessions, certifications });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// FTO Dashboard & Statistics
router.get('/dashboard', verifyBotOrToken, requireFTOMembership, (req, res) => {
  try {
    const trainees = db.prepare(`
      SELECT tr.*, e.employee_id as emp_code, e.display_name as trainee_name, e.rank as trainee_rank,
             e.discord_id as trainee_discord_id, f.display_name as fto_name
      FROM training_records tr
      JOIN employees e ON tr.trainee_employee_id = e.id
      LEFT JOIN employees f ON tr.fto_employee_id = f.id
      ORDER BY tr.started_at DESC
    `).all();

    const sessions = db.prepare(`
      SELECT ts.*, t.display_name as trainee_name, ins.display_name as instructor_name
      FROM training_sessions ts
      JOIN employees t ON ts.trainee_employee_id = t.id
      LEFT JOIN employees ins ON ts.instructor_employee_id = ins.id
      ORDER BY ts.created_at DESC LIMIT 100
    `).all();

    const certDefs = db.prepare('SELECT * FROM certification_definitions ORDER BY name ASC').all();
    const awardedCerts = db.prepare(`
      SELECT c.*, e.display_name as employee_name, e.employee_id as emp_code, iss.display_name as issued_by_name
      FROM certifications c
      JOIN employees e ON c.employee_id = e.id
      LEFT JOIN employees iss ON c.issued_by = iss.id
      ORDER BY c.issued_at DESC LIMIT 100
    `).all();

    const totalTrainees = trainees.length;
    const passed = trainees.filter(t => t.pass_fail === 'Pass').length;
    const failed = trainees.filter(t => t.pass_fail === 'Fail').length;
    const active = trainees.filter(t => t.status === 'In Progress').length;

    res.json({
      trainees,
      sessions,
      certDefs,
      awardedCerts,
      statistics: {
        totalTrainees,
        activeTrainees: active,
        totalSessions: sessions.length,
        passedCount: passed,
        failedCount: failed,
        passRate: (passed + failed) > 0 ? Math.round((passed / (passed + failed)) * 100) : 0,
        totalCertifications: awardedCerts.length
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create / Enroll Trainee
router.post('/trainees', verifyBotOrToken, requireFTOManagement, (req, res) => {
  try {
    const { employeeId, ftoEmployeeId, stage = 'Phase 1', notes } = req.body;
    const trainee = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(employeeId, employeeId, employeeId);
    if (!trainee) return res.status(404).json({ error: 'Trainee employee not found' });

    const fto = ftoEmployeeId
      ? db.prepare('SELECT id, display_name FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(ftoEmployeeId, ftoEmployeeId, ftoEmployeeId)
      : req.employee;

    const recordId = generateId('TRN');
    db.prepare(`
      INSERT INTO training_records (record_id, trainee_employee_id, fto_employee_id, stage, status, pass_fail, notes)
      VALUES (?, ?, ?, ?, 'In Progress', 'Pending', ?)
    `).run(recordId, trainee.id, fto?.id || null, sanitizeString(stage, 40), sanitizeString(notes || '', 1000));

    db.prepare(`UPDATE employees SET training_status = 'In Progress', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(trainee.id);

    if (fto) {
      db.prepare(`INSERT INTO fto_assignments (assignment_id, trainee_employee_id, fto_employee_id, assigned_by, status) VALUES (?, ?, ?, ?, 'Active')`)
        .run(generateId('FTA'), trainee.id, fto.id, req.employee?.id || null);
    }

    logAudit({
      actionType: 'FTO_TRAINEE_CREATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'FTO',
      targetEmployeeId: trainee.id,
      relatedRecordId: recordId,
      source: req.authSource || 'website'
    });

    createNotification({
      recipientEmployeeId: trainee.id,
      recipientDiscordId: trainee.discord_id,
      category: 'training',
      title: 'Enrolled in Field Training',
      message: `You have been enrolled in Field Training (${stage}) with FTO ${fto?.display_name || 'TBD'}.`,
      link: '/portal/training'
    });

    broadcast('fto:updated', { action: 'trainee_created', recordId });
    res.status(201).json({ success: true, recordId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Assign / Reassign FTO to Trainee
router.post('/assign', verifyBotOrToken, requireFTOManagement, (req, res) => {
  try {
    const { recordId, traineeId, ftoId, notes } = req.body;
    const rec = recordId
      ? db.prepare('SELECT * FROM training_records WHERE record_id = ? OR id = ?').get(recordId, recordId)
      : db.prepare('SELECT * FROM training_records WHERE trainee_employee_id = ? ORDER BY id DESC LIMIT 1').get(traineeId);
    if (!rec) return res.status(404).json({ error: 'Training record not found' });

    const fto = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(ftoId, ftoId, ftoId);
    if (!fto) return res.status(404).json({ error: 'FTO employee not found' });

    db.prepare(`UPDATE training_records SET fto_employee_id = ? WHERE id = ?`).run(fto.id, rec.id);
    db.prepare(`INSERT INTO fto_assignments (assignment_id, trainee_employee_id, fto_employee_id, assigned_by, status, notes) VALUES (?, ?, ?, ?, 'Active', ?)`)
      .run(generateId('FTA'), rec.trainee_employee_id, fto.id, req.employee?.id || null, sanitizeString(notes || '', 500));

    createNotification({
      recipientEmployeeId: fto.id,
      recipientDiscordId: fto.discord_id,
      category: 'training',
      title: 'New Trainee Assigned',
      message: `You have been assigned to training record ${rec.record_id}.`,
      link: '/portal/fto'
    });

    broadcast('fto:updated', { action: 'fto_assigned', recordId: rec.record_id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Log Training Session & Evaluation
router.post('/sessions', verifyBotOrToken, requireFTOManagement, (req, res) => {
  try {
    const { traineeEmployeeId, trainingRecordId, sessionDate, topic, durationMinutes = 30, score, evaluationNotes, result = 'Pass' } = req.body;
    const trainee = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?')
      .get(traineeEmployeeId, traineeEmployeeId, traineeEmployeeId);
    if (!trainee) return res.status(404).json({ error: 'Trainee not found' });
    if (!topic) return res.status(400).json({ error: 'Session topic is required' });

    let rec = trainingRecordId
      ? db.prepare('SELECT * FROM training_records WHERE id = ? OR record_id = ?').get(trainingRecordId, trainingRecordId)
      : db.prepare(`SELECT * FROM training_records WHERE trainee_employee_id = ? AND status = 'In Progress' ORDER BY id DESC LIMIT 1`).get(trainee.id);

    const sessionId = generateId('TSN');
    db.prepare(`
      INSERT INTO training_sessions (
        session_id, training_record_id, trainee_employee_id, instructor_employee_id,
        session_date, topic, duration_minutes, score, evaluation_notes, result
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      sessionId,
      rec?.id || null,
      trainee.id,
      req.employee?.id || null,
      sessionDate || new Date().toISOString().slice(0, 10),
      sanitizeString(topic, 160),
      Number(durationMinutes) || 30,
      score !== undefined && score !== '' ? Number(score) : null,
      sanitizeString(evaluationNotes || '', 2000),
      sanitizeString(result, 40)
    );

    logAudit({
      actionType: 'FTO_SESSION_LOGGED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'FTO',
      targetEmployeeId: trainee.id,
      relatedRecordId: sessionId,
      newValue: { topic, score, result },
      source: req.authSource || 'website'
    });

    createNotification({
      recipientEmployeeId: trainee.id,
      recipientDiscordId: trainee.discord_id,
      category: 'training',
      title: `Training Session Logged (${result})`,
      message: `Topic: ${topic}${score !== undefined ? ` | Score: ${score}%` : ''}`,
      link: '/portal/training'
    });

    broadcast('fto:updated', { action: 'session_logged', sessionId });
    res.status(201).json({ success: true, sessionId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Award Certification
router.post('/certifications', verifyBotOrToken, requireFTOManagement, (req, res) => {
  try {
    const { employeeId, certificationName, expiresAt, notes } = req.body;
    const emp = db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(employeeId, employeeId, employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    if (!certificationName) return res.status(400).json({ error: 'certificationName is required' });

    db.prepare(`
      INSERT INTO certifications (employee_id, certification_name, issued_by, expires_at, status, notes)
      VALUES (?, ?, ?, ?, 'Active', ?)
    `).run(emp.id, sanitizeString(certificationName, 120), req.employee?.id || null, expiresAt || null, sanitizeString(notes || '', 500));

    logAudit({
      actionType: 'CERTIFICATION_AWARDED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'FTO',
      targetEmployeeId: emp.id,
      newValue: certificationName,
      source: req.authSource || 'website'
    });

    createNotification({
      recipientEmployeeId: emp.id,
      recipientDiscordId: emp.discord_id,
      category: 'training',
      title: `Certification Earned: ${certificationName}`,
      message: `You were awarded the ${certificationName} certification by ${req.employee?.display_name || 'FTO'}.`,
      link: '/portal/training'
    });

    broadcast('fto:updated', { action: 'certification_awarded', employeeId: emp.employee_id });
    res.status(201).json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Complete / Pass or Fail Training Record
router.post('/complete', verifyBotOrToken, requireFTOManagement, async (req, res) => {
  try {
    const { recordId, traineeId, decision, promoteToJunior = true, notes } = req.body;
    if (!['Pass', 'Fail'].includes(decision)) {
      return res.status(400).json({ error: 'decision must be Pass or Fail' });
    }

    const rec = recordId
      ? db.prepare('SELECT * FROM training_records WHERE record_id = ? OR id = ?').get(recordId, recordId)
      : db.prepare(`SELECT * FROM training_records WHERE trainee_employee_id = ? ORDER BY id DESC LIMIT 1`).get(traineeId);
    if (!rec) return res.status(404).json({ error: 'Training record not found' });

    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(rec.trainee_employee_id);
    const nextStatus = decision === 'Pass' ? 'Completed' : 'Failed';

    db.prepare(`
      UPDATE training_records
      SET status = ?, pass_fail = ?, notes = COALESCE(?, notes), completed_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextStatus, decision, notes ? sanitizeString(notes, 1000) : null, rec.id);

    db.prepare(`UPDATE employees SET training_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(nextStatus, emp.id);

    if (decision === 'Pass' && promoteToJunior && emp.rank === 'Probationary') {
      db.prepare(`UPDATE employees SET rank = 'Junior Operator', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(emp.id);
      db.prepare(`INSERT INTO employee_ranks (employee_id, old_rank, new_rank, changed_by, reason) VALUES (?, 'Probationary', 'Junior Operator', ?, 'Completed Field Training')`)
        .run(emp.id, req.employee?.id || null);

      if (emp.discord_id) {
        await enqueueAndDispatch('SYNC_RANK_ROLE', {
          discordId: emp.discord_id,
          oldRank: 'Probationary',
          newRank: 'Junior Operator',
          displayName: emp.display_name,
          reason: 'Completed Field Training'
        }, { actorName: req.employee?.display_name || 'FTO' }).catch(() => {});
      }
    }

    logAudit({
      actionType: 'FTO_TRAINING_COMPLETED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'FTO',
      targetEmployeeId: emp.id,
      relatedRecordId: rec.record_id,
      newValue: { decision, promoteToJunior },
      source: req.authSource || 'website'
    });

    createNotification({
      recipientEmployeeId: emp.id,
      recipientDiscordId: emp.discord_id,
      category: 'training',
      title: `Field Training ${decision === 'Pass' ? 'Passed' : 'Not Passed'}`,
      message: `Your Field Training (${rec.record_id}) has been marked ${decision}.${notes ? ` Notes: ${notes}` : ''}`,
      link: '/portal/training'
    });

    broadcast('fto:updated', { action: 'completed', recordId: rec.record_id, decision });
    res.json({ success: true, decision });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
