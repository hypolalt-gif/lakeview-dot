const express = require('express');
const db = require('../database');
const { evaluateClockInEligibility, recalculateEmployeeHours } = require('./attendance');
const { generateId } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { broadcast } = require('../services/realtime');
const { verifyBotOrToken } = require('../middleware/auth');

const router = express.Router();
const DISCORD_ID_PATTERN = /^\d{15,22}$/;
const SHIFT_ACTIONS = new Set(['start', 'pause', 'resume', 'end']);

function actorDiscordId(req) {
  if (req.isBotRequest) return req.botActorDiscordId || null;
  return req.user?.discord_id || req.employee?.discord_id || null;
}

function canAccessShift(req, targetDiscordId) {
  if (req.isBotRequest && !req.botActorDiscordId) return false;
  const isSelf = actorDiscordId(req) === targetDiscordId;
  const isAdministrator = Boolean(
    req.permissions?.isManagement ||
    req.permissions?.isExecutive ||
    req.permissions?.isAdmin
  );
  return isSelf || isAdministrator;
}

// Leaderboard
router.get('/leaderboard/top', (req, res) => {
  try {
    const top = db.prepare(`
      SELECT e.discord_id, e.display_name, e.rank, CAST(ROUND(e.total_hours * 3600) AS INTEGER) as total_seconds
      FROM employees e
      WHERE e.employee_id != 'SYS' AND e.total_hours > 0
      ORDER BY e.total_hours DESC
      LIMIT 10
    `).all();
    res.json(top);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get user stats (keeps compatibility with bot /shift-manage & /leaderboard)
router.get('/:discordId/:shiftType', verifyBotOrToken, (req, res) => {
  const { discordId, shiftType } = req.params;
  if (!DISCORD_ID_PATTERN.test(discordId) || !shiftType || shiftType.length > 80) {
    return res.status(400).json({ error: 'A valid Discord ID and shift type are required.' });
  }
  if (!canAccessShift(req, discordId)) {
    return res.status(403).json({ error: 'You may only view your own shift data unless you have management authorization.' });
  }

  try {
    const emp = db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(discordId);
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });
    const allShifts = db.prepare(`SELECT * FROM shifts WHERE discord_id = ? AND shift_type = ? AND status = 'ended'`).all(discordId, shiftType);
    const currentShift = db.prepare(`SELECT * FROM shifts WHERE discord_id = ? AND shift_type = ? AND status IN ('active', 'paused') ORDER BY id DESC LIMIT 1`).get(discordId, shiftType);

    let totalSeconds = 0;
    allShifts.forEach((shift) => {
      const start = new Date(shift.start_time + 'Z');
      const end = new Date(shift.end_time + 'Z');
      totalSeconds += Math.max(0, Math.floor((end - start) / 1000) - (shift.total_break_seconds || 0));
    });

    res.json({
      shiftCount: allShifts.length,
      totalSeconds,
      averageSeconds: allShifts.length ? Math.floor(totalSeconds / allShifts.length) : 0,
      currentShift: currentShift || null,
      employee: emp
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Handle Shift Actions (Start, Pause, Resume, End) synchronized with attendance_sessions
router.post('/action', verifyBotOrToken, (req, res) => {
  const { discordId, shiftType, action } = req.body || {};
  if (
    typeof discordId !== 'string' ||
    !DISCORD_ID_PATTERN.test(discordId) ||
    typeof shiftType !== 'string' ||
    !shiftType.trim() ||
    shiftType.length > 80 ||
    !SHIFT_ACTIONS.has(action)
  ) {
    return res.status(400).json({ error: 'A valid Discord ID, shift type, and shift action are required.' });
  }
  if (!actorDiscordId(req)) {
    return res.status(403).json({ error: 'An authenticated employee identity is required for shift actions.' });
  }
  if (!canAccessShift(req, discordId)) {
    return res.status(403).json({ error: 'Employees may only modify their own shifts.' });
  }

  try {
    const emp = db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(discordId);
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });

    const result = db.transaction(() => {
      const activeShifts = db.prepare(`
        SELECT * FROM shifts
        WHERE discord_id = ? AND shift_type = ? AND status IN ('active', 'paused')
        ORDER BY id DESC
      `).all(discordId, shiftType);
      const activeSessions = db.prepare(`
        SELECT * FROM attendance_sessions
        WHERE employee_id = ? AND shift_type = ? AND is_active = 1
        ORDER BY id DESC
      `).all(emp.id, shiftType);

      if (action === 'start') {
        const anyActiveShift = db.prepare(`
          SELECT id FROM shifts
          WHERE discord_id = ? AND status IN ('active', 'paused')
          LIMIT 1
        `).get(discordId);
        const anyActiveSession = db.prepare(`
          SELECT id FROM attendance_sessions
          WHERE employee_id = ? AND is_active = 1
          LIMIT 1
        `).get(emp.id);
        if (anyActiveShift || anyActiveSession) {
          return { status: 409, error: 'An active shift or attendance session already exists.' };
        }

        const eligibility = evaluateClockInEligibility(emp);
        if (!eligibility.eligible) return { status: 403, error: eligibility.reason };

        const sessionId = generateId('ATT');
        db.prepare(`INSERT INTO shifts (discord_id, shift_type, start_time, status) VALUES (?, ?, CURRENT_TIMESTAMP, 'active')`)
          .run(discordId, shiftType);
        db.prepare(`
          INSERT INTO attendance_sessions (session_id, employee_id, shift_type, clock_in, status, source, is_active)
          VALUES (?, ?, ?, CURRENT_TIMESTAMP, 'active', 'discord', 1)
        `).run(sessionId, emp.id, shiftType);
        db.prepare(`UPDATE employees SET is_on_duty = 1, last_clock_in = CURRENT_TIMESTAMP WHERE id = ?`).run(emp.id);
        return { sessionId };
      }

      if (activeShifts.length !== 1 || activeSessions.length !== 1) {
        return { status: 409, error: 'A matching active shift and attendance session are required.' };
      }

      const active = activeShifts[0];
      const attendance = activeSessions[0];
      if (action === 'pause') {
        if (active.status !== 'active') return { status: 409, error: 'The shift is not active.' };
        db.prepare(`UPDATE shifts SET status = 'paused', break_start_time = CURRENT_TIMESTAMP WHERE id = ?`).run(active.id);
        db.prepare(`UPDATE attendance_sessions SET status = 'paused', break_start_time = CURRENT_TIMESTAMP WHERE id = ?`).run(attendance.id);
        return {};
      }

      if (action === 'resume') {
        if (active.status !== 'paused' || !active.break_start_time) {
          return { status: 409, error: 'The shift is not paused.' };
        }
        const breakStart = new Date(active.break_start_time + 'Z');
        const breakSeconds = Math.max(0, Math.floor((Date.now() - breakStart) / 1000));
        db.prepare(`UPDATE shifts SET status = 'active', break_start_time = NULL, total_break_seconds = total_break_seconds + ? WHERE id = ?`)
          .run(breakSeconds, active.id);
        db.prepare(`
          UPDATE attendance_sessions
          SET status = 'active', break_start_time = NULL, break_seconds = COALESCE(break_seconds, 0) + ?
          WHERE id = ?
        `).run(breakSeconds, attendance.id);
        return {};
      }

      let breakSeconds = active.total_break_seconds || 0;
      if (active.status === 'paused' && active.break_start_time) {
        const breakStart = new Date(active.break_start_time + 'Z');
        breakSeconds += Math.max(0, Math.floor((Date.now() - breakStart) / 1000));
      }
      const startMs = new Date(
        attendance.clock_in.endsWith('Z') ? attendance.clock_in : attendance.clock_in + 'Z'
      ).getTime();
      const netSeconds = Math.max(0, Math.floor((Date.now() - startMs) / 1000) - breakSeconds);
      const minutes = Math.max(1, Math.round(netSeconds / 60));

      db.prepare(`UPDATE shifts SET status = 'ended', end_time = CURRENT_TIMESTAMP, total_break_seconds = ? WHERE id = ?`)
        .run(breakSeconds, active.id);
      db.prepare(`
        UPDATE attendance_sessions
        SET clock_out = CURRENT_TIMESTAMP, break_seconds = ?, duration_minutes = ?, status = 'completed', is_active = 0
        WHERE id = ?
      `).run(breakSeconds, minutes, attendance.id);
      db.prepare(`UPDATE employees SET is_on_duty = 0, last_clock_out = CURRENT_TIMESTAMP WHERE id = ?`).run(emp.id);
      recalculateEmployeeHours(emp.id);
      return {};
    }).immediate();

    if (result.error) return res.status(result.status).json({ error: result.error });

    const actor = req.employee;
    const isAdministrativeAction = actor?.discord_id !== discordId;
    const actionType = isAdministrativeAction
      ? `SHIFT_ADMIN_${action.toUpperCase()}`
      : action === 'start' ? 'CLOCK_IN' : action === 'end' ? 'CLOCK_OUT' : `SHIFT_${action.toUpperCase()}`;
    logAudit({
      actionType,
      actorId: actor?.id || null,
      actorDiscordId: actor?.discord_id || actorDiscordId(req),
      actorName: actor?.display_name || req.user?.username || 'Shift Administrator',
      targetEmployeeId: emp.id,
      targetDiscordId: discordId,
      relatedRecordId: result.sessionId || null,
      details: { action, shiftType },
      source: req.authSource || 'website'
    });

    broadcast('attendance:updated', { action, employeeId: emp.employee_id, shiftType });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
