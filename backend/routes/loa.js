const express = require('express');
const db = require('../database');
const axios = require('axios');
const router = express.Router();

// Submit an LOA Request
router.post('/request', async (req, res) => {
  const { discordId, reason, startDate, expectedReturn } = req.body;
  
  try {
    const emp = db.prepare('SELECT id, display_name FROM employees WHERE discord_id = ?').get(discordId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const requestId = `LOA-${Date.now().toString().slice(-6)}`;
    db.prepare(`
      INSERT INTO loa_requests (request_id, employee_id, reason, start_date, expected_return, status)
      VALUES (?, ?, ?, ?, ?, 'Pending')
    `).run(requestId, emp.id, reason, startDate, expectedReturn);

    // Send to Discord Bot
    try {
      await axios.post('http://localhost:3002/send-loa-request', {
        requestId, discordId, displayName: emp.display_name, reason, startDate, expectedReturn
      });
    } catch (err) {
      console.error('⚠️ Bot could not post LOA:', err.message);
    }

    res.json({ success: true, requestId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Check for expired LOAs (Called by Bot)
router.get('/check-expired', (req, res) => {
  try {
    // Find approved LOAs where the expected return date is today or in the past
    const expired = db.prepare(`
      SELECT l.id, l.request_id, e.discord_id, e.display_name 
      FROM loa_requests l
      JOIN employees e ON l.employee_id = e.id
      WHERE l.status = 'Approved' AND date(l.expected_return) <= date('now')
    `).all();

    // Mark them as Completed
    const updateStmt = db.prepare(`UPDATE loa_requests SET status = 'Completed', actual_return = CURRENT_TIMESTAMP WHERE id = ?`);
    expired.forEach(loa => updateStmt.run(loa.id));

    res.json(expired);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update LOA Status (Called by Bot buttons)
router.post('/action', (req, res) => {
  const { requestId, action } = req.body;
  try {
    if (action === 'approve') {
      db.prepare(`UPDATE loa_requests SET status = 'Approved', approved_at = CURRENT_TIMESTAMP WHERE request_id = ?`).run(requestId);
    } else if (action === 'decline') {
      db.prepare(`UPDATE loa_requests SET status = 'Declined', approved_at = CURRENT_TIMESTAMP WHERE request_id = ?`).run(requestId);
    } else if (action === 'force-end') {
      db.prepare(`UPDATE loa_requests SET status = 'Completed', actual_return = CURRENT_TIMESTAMP WHERE request_id = ?`).run(requestId);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;