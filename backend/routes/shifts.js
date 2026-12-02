const express = require('express');
const db = require('../database');
const { evaluateClockInEligibility, recalculateEmployeeHours } = require('./attendance');
const { generateId } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { broadcast } = require('../services/realtime');
const { verifyBotOrToken } = require('../middleware/auth');

const router = express.Router();

// Get user stats (keeps compatibility with bot /shift-manage & /leaderboard)
router.get('/:discordId/:shiftType', (req, res) => {
  const { discordId, shiftType } = req.params;

  try {
    const emp = db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(discordId);
    const allShifts = db.prepare(`SELECT * FROM shifts WHERE discord_id = ? AND shift_type = ? AND status = 'ended'`).all(discordId, shiftType);
    const currentShift = db.prepare(`SELECT * FROM shifts WHERE discord_id = ? AND shift_type = ? AND status IN ('active', 'paused') ORDER BY id DESC LIMIT 1`).get(discordId, shiftType);

    let totalSeconds = 0;
    allShifts.forEach(s => {
      const start = new Date(s.start_time + 'Z');
      const end = new Date(s.end_time + 'Z');
      totalSeconds += Math.max(0, Math.floor((end - start) / 1000) - (s.total_break_seconds || 0));
    });

    res.json({
      shiftCount: allShifts.length,
      totalSeconds,
      averageSeconds: allShifts.length ? Math.floor(totalSeconds / allShifts.length) : 0,
      currentShift: currentShift || null,
      employee: emp || null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Handle Shift Actions (Start, Pause, Resume, End) synchronized with attendance_sessions
router.post('/action', verifyBotOrToken, (req, res) => {
  const { discordId, shiftType, action } = req.body;

  try {
    const emp = db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(discordId);
    const active = db.prepare(`SELECT * FROM shifts WHERE discord_id = ? AND shift_type = ? AND status IN ('active', 'paused') ORDER BY id DESC LIMIT 1`).get(discordId, shiftType);

    if (action === 'start') {
      if (emp) {
        const elig = evaluateClockInEligibility(emp);
        if (!elig.eligible) return res.status(403).json({ error: elig.reason });
      }
      if (active) return res.status(400).json({ error: 'Shift already active.' });

      db.prepare(`INSERT INTO shifts (discord_id, shift_type, start_time, status) VALUES (?, ?, CURRENT_TIMESTAMP, 'active')`).run(discordId, shiftType);
      if (emp) {
        const sessionId = generateId('ATT');
        db.prepare(`INSERT INTO attendance_sessions (session_id, employee_id, shift_type, clock_in, status, source, is_active) VALUES (?, ?, ?, CURRENT_TIMESTAMP, 'active', 'discord', 1)`)
          .run(sessionId, emp.id, shiftType);
        db.prepare(`UPDATE employees SET is_on_duty = 1, last_clock_in = CURRENT_TIMESTAMP WHERE id = ?`).run(emp.id);
        logAudit({ actionType: 'CLOCK_IN', actorId: emp.id, actorDiscordId: discordId, actorName: emp.display_name, targetEmployeeId: emp.id, targetDiscordId: discordId, source: 'discord', relatedRecordId: sessionId });
      }
    } else if (action === 'pause') {
      if (!active || active.status === 'paused') return res.status(400).json({ error: 'No active shift to pause.' });
      db.prepare(`UPDATE shifts SET status = 'paused', break_start_time = CURRENT_TIMESTAMP WHERE id = ?`).run(active.id);
      if (emp) {
        db.prepare(`UPDATE attendance_sessions SET status = 'paused', break_start_time = CURRENT_TIMESTAMP WHERE employee_id = ? AND is_active = 1`).run(emp.id);
      }
    } else if (action === 'resume') {
      if (!active || active.status === 'active') return res.status(400).json({ error: 'No paused shift to resume.' });
      const breakStart = new Date(active.break_start_time + 'Z');
      const breakSeconds = Math.max(0, Math.floor((Date.now() - breakStart) / 1000));
      db.prepare(`UPDATE shifts SET status = 'active', break_start_time = NULL, total_break_seconds = total_break_seconds + ? WHERE id = ?`).run(breakSeconds, active.id);
      if (emp) {
        db.prepare(`UPDATE attendance_sessions SET status = 'active', break_start_time = NULL, break_seconds = COALESCE(break_seconds,0) + ? WHERE employee_id = ? AND is_active = 1`).run(breakSeconds, emp.id);
      }
    } else if (action === 'end') {
      if (!active) return res.status(400).json({ error: 'No active shift to end.' });
      let breakSeconds = active.total_break_seconds || 0;
      if (active.status === 'paused' && active.break_start_time) {
        const breakStart = new Date(active.break_start_time + 'Z');
        breakSeconds += Math.max(0, Math.floor((Date.now() - breakStart) / 1000));
      }
      db.prepare(`UPDATE shifts SET status = 'ended', end_time = CURRENT_TIMESTAMP, total_break_seconds = ? WHERE id = ?`).run(breakSeconds, active.id);

      if (emp) {
        const att = db.prepare(`SELECT * FROM attendance_sessions WHERE employee_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1`).get(emp.id);
        if (att) {
          const startMs = new Date(att.clock_in.endsWith('Z') ? att.clock_in : att.clock_in + 'Z').getTime();
          const netSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000) - breakSeconds);
          const mins = Math.max(1, Math.round(netSec / 60));
          db.prepare(`UPDATE attendance_sessions SET clock_out = CURRENT_TIMESTAMP, break_seconds = ?, duration_minutes = ?, status = 'completed', is_active = 0 WHERE id = ?`)
            .run(breakSeconds, mins, att.id);
        }
        db.prepare(`UPDATE employees SET is_on_duty = 0, last_clock_out = CURRENT_TIMESTAMP WHERE id = ?`).run(emp.id);
        recalculateEmployeeHours(emp.id);
        logAudit({ actionType: 'CLOCK_OUT', actorId: emp.id, actorDiscordId: discordId, actorName: emp.display_name, targetEmployeeId: emp.id, targetDiscordId: discordId, source: 'discord' });
      }
    }

    broadcast('attendance:updated', { action, discordId, shiftType });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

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

module.exports = router;
