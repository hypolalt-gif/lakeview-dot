const express = require('express');
const db = require('../database');
const router = express.Router();

// Get user stats
router.get('/:discordId/:shiftType', (req, res) => {
  const { discordId, shiftType } = req.params;
  
  try {
    const allShifts = db.prepare(`SELECT * FROM shifts WHERE discord_id = ? AND shift_type = ? AND status = 'ended'`).all(discordId, shiftType);
    const currentShift = db.prepare(`SELECT * FROM shifts WHERE discord_id = ? AND shift_type = ? AND status IN ('active', 'paused') ORDER BY id DESC LIMIT 1`).get(discordId, shiftType);
    
    let totalSeconds = 0;
    allShifts.forEach(s => {
      const start = new Date(s.start_time + 'Z');
      const end = new Date(s.end_time + 'Z');
      totalSeconds += Math.floor((end - start) / 1000) - s.total_break_seconds;
    });

    res.json({
      shiftCount: allShifts.length,
      totalSeconds,
      averageSeconds: allShifts.length ? Math.floor(totalSeconds / allShifts.length) : 0,
      currentShift: currentShift || null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Handle Shift Actions (Start, Pause, Resume, End)
router.post('/action', (req, res) => {
  const { discordId, shiftType, action } = req.body;

  try {
    const active = db.prepare(`SELECT * FROM shifts WHERE discord_id = ? AND shift_type = ? AND status IN ('active', 'paused') ORDER BY id DESC LIMIT 1`).get(discordId, shiftType);

    if (action === 'start') {
      if (active) return res.status(400).json({ error: 'Shift already active.' });
      db.prepare(`INSERT INTO shifts (discord_id, shift_type, start_time, status) VALUES (?, ?, CURRENT_TIMESTAMP, 'active')`).run(discordId, shiftType);
    } 
    else if (action === 'pause') {
      if (!active || active.status === 'paused') return res.status(400).json({ error: 'No active shift to pause.' });
      db.prepare(`UPDATE shifts SET status = 'paused', break_start_time = CURRENT_TIMESTAMP WHERE id = ?`).run(active.id);
    } 
    else if (action === 'resume') {
      if (!active || active.status === 'active') return res.status(400).json({ error: 'No paused shift to resume.' });
      const breakStart = new Date(active.break_start_time + 'Z');
      const breakSeconds = Math.floor((Date.now() - breakStart) / 1000);
      db.prepare(`UPDATE shifts SET status = 'active', break_start_time = NULL, total_break_seconds = total_break_seconds + ? WHERE id = ?`).run(breakSeconds, active.id);
    } 
    else if (action === 'end') {
      if (!active) return res.status(400).json({ error: 'No active shift to end.' });
      let breakSeconds = active.total_break_seconds;
      if (active.status === 'paused') {
        const breakStart = new Date(active.break_start_time + 'Z');
        breakSeconds += Math.floor((Date.now() - breakStart) / 1000);
      }
      db.prepare(`UPDATE shifts SET status = 'ended', end_time = CURRENT_TIMESTAMP, total_break_seconds = ? WHERE id = ?`).run(breakSeconds, active.id);
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Leaderboard
router.get('/leaderboard/top', (req, res) => {
  try {
    const top = db.prepare(`
      SELECT discord_id, SUM((strftime('%s', end_time) - strftime('%s', start_time)) - total_break_seconds) as total_seconds
      FROM shifts 
      WHERE status = 'ended' 
      GROUP BY discord_id 
      ORDER BY total_seconds DESC 
      LIMIT 10
    `).all();
    res.json(top);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;