const express = require('express');
const db = require('../database');
const router = express.Router();

// Get all active/public roadwork
router.get('/public', (req, res) => {
  try {
    const roadwork = db.prepare(`
      SELECT location, road_affected, work_type, description, proposed_start, proposed_end, status
      FROM roadwork_requests
      WHERE status IN ('Approved', 'Scheduled', 'In Progress')
      ORDER BY proposed_start ASC
    `).all();
    res.json(roadwork);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;