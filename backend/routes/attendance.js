const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { enqueueAndDispatch } = require('../services/syncService');
const { getSetting } = require('../services/settingsService');
const { broadcast } = require('../services/realtime');
const {
  verifyToken,
  verifyBotOrToken,
  requireEmployee,
  requireManagement
} = require('../middleware/auth');

const router = express.Router();

function evaluateClockInEligibility(emp) {
  if (!emp) return { eligible: false, reason: 'No employee profile linked to your account.' };

  const cfg = getSetting('clock_in_eligibility', {
    allowedRanks: ['Junior Operator', 'Operator', 'Senior Operator', 'Specialist', 'Crew Supervisor', 'Field Supervisor', 'Trial Management', 'Management', 'Executive', 'Chief of Operations', 'Deputy Director', 'Director'],
    allowedDivisions: ['HOD', 'OOS', 'FTO', 'CCD', 'COD'],
    allowTrainees: false,
    blockOnLoa: true,
    blockSuspended: true,
    requireCertification: false,
    requiredCertificationName: '',
    requireApprovedAssignment: false,
    abandonedSessionMaxHours: 12
  });

  const minRankSetting = getSetting('clock_in_min_rank', null);
  const allowTraineesSetting = getSetting('clock_in_allow_trainees', null);
  const allowLoaSetting = getSetting('clock_in_allow_loa', null);

  const allowTrainees = allowTraineesSetting !== null ? String(allowTraineesSetting) === 'true' : Boolean(cfg.allowTrainees);
  const blockOnLoa = allowLoaSetting !== null ? String(allowLoaSetting) !== 'true' : (cfg.blockOnLoa !== false);

  if (['Terminated', 'Blacklisted', 'Archived', 'Inactive'].includes(emp.status)) {
    return { eligible: false, reason: `Clock-in denied: employment status is ${emp.status}.` };
  }
  if (emp.status === 'Suspended' && cfg.blockSuspended !== false) {
    return { eligible: false, reason: 'Clock-in denied: your account is currently suspended.' };
  }
  if (emp.status === 'LOA' && blockOnLoa) {
    return { eligible: false, reason: 'Clock-in denied: you are currently on an approved Leave of Absence (LOA).' };
  }

  // Check active LOA date range too
  const activeLoa = db.prepare(`
    SELECT request_id FROM loa_requests
    WHERE employee_id = ? AND status = 'Approved' AND date(start_date) <= date('now') AND date(expected_return) >= date('now')
  `).get(emp.id);
  if (activeLoa && blockOnLoa) {
    return { eligible: false, reason: `Clock-in denied: active LOA (${activeLoa.request_id}).` };
  }

  // Check rank eligibility
  const empRank = db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(emp.rank);
  if (minRankSetting) {
    const minRankRow = db.prepare('SELECT level FROM rank_definitions WHERE name = ?').get(minRankSetting);
    if (minRankRow && empRank && empRank.level < minRankRow.level && !allowTrainees) {
      return { eligible: false, reason: `Clock-in requires at least ${minRankSetting} rank (current: ${emp.rank}).` };
    }
  }
  if (Array.isArray(cfg.allowedRanks) && cfg.allowedRanks.length > 0 && !cfg.allowedRanks.includes(emp.rank)) {
    if (!(emp.rank === 'Probationary' && allowTrainees)) {
      return { eligible: false, reason: `Rank "${emp.rank}" is not currently eligible to clock in.` };
    }
  }

  // Check division eligibility
  if (Array.isArray(cfg.allowedDivisions) && cfg.allowedDivisions.length > 0 && emp.division && !cfg.allowedDivisions.includes(emp.division)) {
    return { eligible: false, reason: `Division "${emp.division}" is not enabled for clock-in.` };
  }
  const divRow = emp.division ? db.prepare('SELECT can_clock_in FROM divisions WHERE code = ?').get(emp.division) : null;
  if (divRow && divRow.can_clock_in === 0) {
    return { eligible: false, reason: `Division "${emp.division}" currently restricts duty clock-ins.` };
  }

  // Check trainee status
  if (!allowTrainees && (emp.training_status === 'In Progress' || emp.rank === 'Probationary')) {
    return { eligible: false, reason: 'Clock-in denied: trainees cannot clock in under current department settings.' };
  }

  // Check required certification
  if (cfg.requireCertification && cfg.requiredCertificationName) {
    const hasCert = db.prepare(`
      SELECT id FROM certifications
      WHERE employee_id = ? AND certification_name = ? AND (status IS NULL OR status = 'Active')
    `).get(emp.id, cfg.requiredCertificationName);
    if (!hasCert) {
      return { eligible: false, reason: `Clock-in requires certification: ${cfg.requiredCertificationName}.` };
    }
  }

  // Check approved assignment requirement
  if (cfg.requireApprovedAssignment) {
    const hasAssign = db.prepare(`
      SELECT id FROM assignments
      WHERE assigned_to = ? AND status IN ('Assigned', 'In Progress')
    `).get(emp.id);
    if (!hasAssign) {
      return { eligible: false, reason: 'Clock-in requires an active approved assignment.' };
    }
  }

  // Check double clock-in
  const activeSession = db.prepare(`SELECT id FROM attendance_sessions WHERE employee_id = ? AND is_active = 1`).get(emp.id);
  if (activeSession) {
    return { eligible: false, reason: 'You are already clocked in with an active session.' };
  }

  return { eligible: true };
}

function recalculateEmployeeHours(employeeId) {
  const sessions = db.prepare(`
    SELECT clock_in, duration_minutes
    FROM attendance_sessions
    WHERE employee_id = ? AND is_active = 0
  `).all(employeeId);

  let totalMins = 0;
  let weeklyMins = 0;
  let monthlyMins = 0;

  const now = Date.now();
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

  for (const s of sessions) {
    const mins = Math.max(0, Number(s.duration_minutes || 0));
    totalMins += mins;
    const t = new Date(s.clock_in.endsWith('Z') ? s.clock_in : s.clock_in + 'Z').getTime();
    if (!Number.isNaN(t)) {
      if (t >= weekAgo) weeklyMins += mins;
      if (t >= monthAgo) monthlyMins += mins;
    }
  }

  const totalHours = Number((totalMins / 60).toFixed(2));
  const weeklyHours = Number((weeklyMins / 60).toFixed(2));
  const monthlyHours = Number((monthlyMins / 60).toFixed(2));

  db.prepare(`
    UPDATE employees
    SET total_hours = ?, weekly_hours = ?, monthly_hours = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(totalHours, weeklyHours, monthlyHours, employeeId);

  return { totalHours, weeklyHours, monthlyHours };
}

function closeAbandonedSessions() {
  const cfg = getSetting('clock_in_eligibility', { abandonedSessionMaxHours: 12 });
  const maxHours = Number(cfg.abandonedSessionMaxHours || 12);
  const abandoned = db.prepare(`
    SELECT a.*, e.discord_id, e.display_name
    FROM attendance_sessions a
    JOIN employees e ON a.employee_id = e.id
    WHERE a.is_active = 1 AND datetime(a.clock_in, '+' || ? || ' hours') <= datetime('now')
  `).all(maxHours);

  for (const s of abandoned) {
    const mins = maxHours * 60;
    db.prepare(`
      UPDATE attendance_sessions
      SET clock_out = datetime(clock_in, '+' || ? || ' hours'),
          duration_minutes = ?,
          status = 'auto_closed',
          is_active = 0,
          notes = COALESCE(notes, '') || ' [Auto-closed after exceeding max shift hours]'
      WHERE id = ?
    `).run(maxHours, mins, s.id);

    db.prepare(`UPDATE employees SET is_on_duty = 0, last_clock_out = CURRENT_TIMESTAMP WHERE id = ?`).run(s.employee_id);
    recalculateEmployeeHours(s.employee_id);

    logAudit({
      actionType: 'ATTENDANCE_AUTO_CLOSED',
      actorName: 'System',
      targetEmployeeId: s.employee_id,
      targetDiscordId: s.discord_id,
      relatedRecordId: s.session_id || String(s.id),
      reason: `Exceeded ${maxHours}h abandoned shift threshold`,
      source: 'system'
    });

    if (s.discord_id) {
      enqueueAndDispatch('SYNC_DUTY_ROLE', { discordId: s.discord_id, onDuty: false }).catch(() => {});
    }
  }
  return abandoned.length;
}

// Check current eligibility & active session for logged-in employee (or Discord ID via bot)
router.get('/status', verifyBotOrToken, (req, res) => {
  try {
    const targetDiscord = req.query.discordId;
    const emp = (req.isBotRequest && targetDiscord)
      ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(targetDiscord)
      : req.employee;

    if (!emp) return res.status(404).json({ error: 'Employee record not found' });

    const activeSession = db.prepare(`
      SELECT * FROM attendance_sessions WHERE employee_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1
    `).get(emp.id) || null;

    const eligibility = activeSession ? { eligible: false, reason: 'Already clocked in' } : evaluateClockInEligibility(emp);

    res.json({
      employee: {
        id: emp.id,
        employee_id: emp.employee_id,
        display_name: emp.display_name,
        rank: emp.rank,
        division: emp.division,
        status: emp.status,
        is_on_duty: emp.is_on_duty,
        total_hours: emp.total_hours,
        weekly_hours: emp.weekly_hours,
        monthly_hours: emp.monthly_hours
      },
      activeSession,
      eligibility
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Clock In (Website or Discord)
router.post('/clock-in', verifyBotOrToken, async (req, res) => {
  try {
    const targetDiscordId = req.isBotRequest ? (req.body.discordId || req.headers['x-actor-discord-id']) : null;
    const emp = targetDiscordId
      ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(targetDiscordId)
      : req.employee;

    if (!emp) return res.status(404).json({ error: 'No employee profile found. Contact management to create your DOT profile.' });

    const eligibility = evaluateClockInEligibility(emp);
    if (!eligibility.eligible) {
      return res.status(403).json({ error: eligibility.reason });
    }

    const shiftType = sanitizeString(req.body.shiftType || 'On Duty', 40);
    const notes = sanitizeString(req.body.notes || '', 500) || null;
    const sessionId = generateId('ATT');
    const source = req.isBotRequest ? 'discord' : 'website';

    db.prepare(`
      INSERT INTO attendance_sessions (session_id, employee_id, shift_type, clock_in, status, source, notes, is_active)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP, 'active', ?, ?, 1)
    `).run(sessionId, emp.id, shiftType, source, notes);

    db.prepare(`UPDATE employees SET is_on_duty = 1, last_clock_in = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(emp.id);

    const session = db.prepare('SELECT * FROM attendance_sessions WHERE session_id = ?').get(sessionId);

    logAudit({
      actionType: 'CLOCK_IN',
      actorId: emp.id,
      actorDiscordId: emp.discord_id,
      actorName: emp.display_name,
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      newValue: { sessionId, shiftType },
      source,
      relatedRecordId: sessionId
    });

    if (emp.discord_id) {
      await enqueueAndDispatch('SYNC_DUTY_ROLE', {
        discordId: emp.discord_id,
        onDuty: true,
        displayName: emp.display_name,
        shiftType
      }, { actorId: emp.id, actorName: emp.display_name });
    }

    broadcast('attendance:updated', { action: 'clock_in', employeeId: emp.employee_id, displayName: emp.display_name, isOnDuty: true });
    res.json({ success: true, session });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Pause / Resume / Clock Out (Self only — employees cannot clock out someone else)
router.post('/pause', verifyBotOrToken, (req, res) => {
  try {
    const emp = (req.isBotRequest && req.body.discordId)
      ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(req.body.discordId)
      : req.employee;
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const active = db.prepare(`SELECT * FROM attendance_sessions WHERE employee_id = ? AND is_active = 1`).get(emp.id);
    if (!active) return res.status(400).json({ error: 'No active shift found' });
    if (active.status === 'paused') return res.status(400).json({ error: 'Shift is already paused' });

    db.prepare(`UPDATE attendance_sessions SET status = 'paused', break_start_time = CURRENT_TIMESTAMP WHERE id = ?`).run(active.id);
    broadcast('attendance:updated', { action: 'pause', employeeId: emp.employee_id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/resume', verifyBotOrToken, (req, res) => {
  try {
    const emp = (req.isBotRequest && req.body.discordId)
      ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(req.body.discordId)
      : req.employee;
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const active = db.prepare(`SELECT * FROM attendance_sessions WHERE employee_id = ? AND is_active = 1`).get(emp.id);
    if (!active || active.status !== 'paused') return res.status(400).json({ error: 'No paused shift found' });

    const breakStart = new Date(active.break_start_time.endsWith('Z') ? active.break_start_time : active.break_start_time + 'Z').getTime();
    const extraBreak = Math.max(0, Math.floor((Date.now() - breakStart) / 1000));

    db.prepare(`
      UPDATE attendance_sessions
      SET status = 'active', break_start_time = NULL, break_seconds = COALESCE(break_seconds, 0) + ?
      WHERE id = ?
    `).run(extraBreak, active.id);

    broadcast('attendance:updated', { action: 'resume', employeeId: emp.employee_id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/clock-out', verifyBotOrToken, async (req, res) => {
  try {
    const targetDiscordId = req.isBotRequest ? (req.body.discordId || req.headers['x-actor-discord-id']) : null;
    const emp = targetDiscordId
      ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(targetDiscordId)
      : req.employee;

    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const active = db.prepare(`SELECT * FROM attendance_sessions WHERE employee_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1`).get(emp.id);
    if (!active) return res.status(400).json({ error: 'You do not have an active clock-in session.' });

    let totalBreakSec = Number(active.break_seconds || 0);
    if (active.status === 'paused' && active.break_start_time) {
      const breakStart = new Date(active.break_start_time.endsWith('Z') ? active.break_start_time : active.break_start_time + 'Z').getTime();
      totalBreakSec += Math.max(0, Math.floor((Date.now() - breakStart) / 1000));
    }

    const startMs = new Date(active.clock_in.endsWith('Z') ? active.clock_in : active.clock_in + 'Z').getTime();
    const rawElapsedSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
    const netSec = Math.max(0, rawElapsedSec - totalBreakSec);
    const durationMinutes = Math.max(1, Math.round(netSec / 60));

    db.prepare(`
      UPDATE attendance_sessions
      SET clock_out = CURRENT_TIMESTAMP,
          break_start_time = NULL,
          break_seconds = ?,
          duration_minutes = ?,
          status = 'completed',
          is_active = 0
      WHERE id = ?
    `).run(totalBreakSec, durationMinutes, active.id);

    db.prepare(`UPDATE employees SET is_on_duty = 0, last_clock_out = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(emp.id);
    const totals = recalculateEmployeeHours(emp.id);

    const source = req.isBotRequest ? 'discord' : 'website';
    logAudit({
      actionType: 'CLOCK_OUT',
      actorId: emp.id,
      actorDiscordId: emp.discord_id,
      actorName: emp.display_name,
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      newValue: { sessionId: active.session_id, durationMinutes, totalHours: totals.totalHours },
      source,
      relatedRecordId: active.session_id || String(active.id)
    });

    if (emp.discord_id) {
      await enqueueAndDispatch('SYNC_DUTY_ROLE', {
        discordId: emp.discord_id,
        onDuty: false,
        displayName: emp.display_name,
        durationMinutes
      }, { actorId: emp.id, actorName: emp.display_name });
    }

    broadcast('attendance:updated', { action: 'clock_out', employeeId: emp.employee_id, displayName: emp.display_name, isOnDuty: false, totals });
    res.json({ success: true, durationMinutes, totals });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Own Attendance History + Corrections
router.get('/my', verifyToken, requireEmployee, (req, res) => {
  try {
    const sessions = db.prepare(`
      SELECT * FROM attendance_sessions WHERE employee_id = ? ORDER BY id DESC LIMIT 100
    `).all(req.employee.id);
    const corrections = db.prepare(`
      SELECT c.*, a.display_name as admin_name
      FROM attendance_corrections c
      LEFT JOIN employees a ON c.created_by = a.id
      WHERE c.employee_id = ?
      ORDER BY c.created_at DESC
    `).all(req.employee.id);

    res.json({ sessions, corrections, summary: {
      total_hours: req.employee.total_hours,
      weekly_hours: req.employee.weekly_hours,
      monthly_hours: req.employee.monthly_hours
    }});
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Management: All sessions & live on-duty roster
router.get('/all', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { employeeId, activeOnly } = req.query;
    let sql = `
      SELECT a.*, e.employee_id as emp_code, e.display_name, e.rank, e.division, e.callsign, e.discord_id
      FROM attendance_sessions a
      JOIN employees e ON a.employee_id = e.id
      WHERE 1=1
    `;
    const params = [];
    if (employeeId) {
      sql += ` AND (e.id = ? OR e.employee_id = ? OR e.discord_id = ?)`;
      params.push(employeeId, employeeId, employeeId);
    }
    if (activeOnly === '1' || activeOnly === 'true') {
      sql += ` AND a.is_active = 1`;
    }
    sql += ` ORDER BY a.id DESC LIMIT 200`;

    const sessions = db.prepare(sql).all(...params);
    const onDuty = db.prepare(`SELECT id, employee_id, display_name, rank, division, callsign, last_clock_in FROM employees WHERE is_on_duty = 1`).all();
    const corrections = db.prepare(`
      SELECT c.*, e.display_name as employee_name, e.employee_id as emp_code, adm.display_name as admin_name
      FROM attendance_corrections c
      LEFT JOIN employees e ON c.employee_id = e.id
      LEFT JOIN employees adm ON c.created_by = adm.id
      ORDER BY c.created_at DESC LIMIT 100
    `).all();

    res.json({ sessions, onDuty, corrections });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Management: Force clock-out or immutable attendance correction (never silently overwrites)
router.post('/corrections', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const { sessionId, employeeId, correctedMinutes, reason, forceClockOut } = req.body;
    if (!reason || !sanitizeString(reason, 500)) {
      return res.status(400).json({ error: 'A correction reason is mandatory.' });
    }

    let session = null;
    if (sessionId) {
      session = db.prepare('SELECT * FROM attendance_sessions WHERE id = ? OR session_id = ?').get(sessionId, sessionId);
    }
    const emp = session
      ? db.prepare('SELECT * FROM employees WHERE id = ?').get(session.employee_id)
      : db.prepare('SELECT * FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?').get(employeeId, employeeId, employeeId);

    if (!emp) return res.status(404).json({ error: 'Target employee not found' });

    const correctionId = generateId('COR');
    const origVal = session
      ? JSON.stringify({ sessionId: session.session_id, durationMinutes: session.duration_minutes, isActive: session.is_active })
      : JSON.stringify({ totalHours: emp.total_hours });

    const newMinutes = Number(correctedMinutes ?? session?.duration_minutes ?? 0);
    if (Number.isNaN(newMinutes) || newMinutes < 0) {
      return res.status(400).json({ error: 'correctedMinutes must be a non-negative number.' });
    }

    if (session) {
      if (forceClockOut && session.is_active) {
        db.prepare(`UPDATE attendance_sessions SET clock_out = CURRENT_TIMESTAMP, is_active = 0, status = 'corrected', duration_minutes = ? WHERE id = ?`)
          .run(newMinutes, session.id);
        db.prepare(`UPDATE employees SET is_on_duty = 0, last_clock_out = CURRENT_TIMESTAMP WHERE id = ?`).run(emp.id);
        if (emp.discord_id) {
          await enqueueAndDispatch('SYNC_DUTY_ROLE', { discordId: emp.discord_id, onDuty: false }).catch(() => {});
        }
      } else {
        db.prepare(`UPDATE attendance_sessions SET duration_minutes = ?, status = 'corrected' WHERE id = ?`)
          .run(newMinutes, session.id);
      }
    } else {
      // Create an immutable manual adjustment session
      const adjSessionId = generateId('ADJ');
      db.prepare(`
        INSERT INTO attendance_sessions (session_id, employee_id, shift_type, clock_in, clock_out, duration_minutes, status, source, notes, is_active)
        VALUES (?, ?, 'Adjustment', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?, 'corrected', 'management', ?, 0)
      `).run(adjSessionId, emp.id, newMinutes, sanitizeString(reason, 500));
    }

    const corrVal = JSON.stringify({ durationMinutes: newMinutes, forceClockOut: Boolean(forceClockOut) });
    db.prepare(`
      INSERT INTO attendance_corrections (correction_id, session_id, employee_id, original_value, corrected_value, reason, created_by, approved_by, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Applied')
    `).run(
      correctionId,
      session?.id || null,
      emp.id,
      origVal,
      corrVal,
      sanitizeString(reason, 500),
      req.employee?.id || null,
      req.employee?.id || null
    );

    const totals = recalculateEmployeeHours(emp.id);

    logAudit({
      actionType: 'ATTENDANCE_CORRECTION',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id || null,
      actorName: req.employee?.display_name || 'Management',
      targetEmployeeId: emp.id,
      targetDiscordId: emp.discord_id,
      previousValue: origVal,
      newValue: corrVal,
      reason: sanitizeString(reason, 500),
      source: req.authSource || 'website',
      relatedRecordId: correctionId
    });

    createNotification({
      recipientEmployeeId: emp.id,
      recipientDiscordId: emp.discord_id,
      category: 'attendance',
      title: 'Attendance Record Correction',
      message: `An attendance correction (${correctionId}) was recorded by ${req.employee?.display_name || 'Management'}: ${reason}`,
      link: '/portal/attendance'
    });

    broadcast('attendance:updated', { action: 'correction', employeeId: emp.employee_id, totals });
    res.json({ success: true, correctionId, totals });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.evaluateClockInEligibility = evaluateClockInEligibility;
module.exports.recalculateEmployeeHours = recalculateEmployeeHours;
module.exports.closeAbandonedSessions = closeAbandonedSessions;
