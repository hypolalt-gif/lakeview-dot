const express = require('express');
const db = require('../database');
const router = express.Router();

// Get all role counts
router.get('/', (req, res) => {
  try {
    const counts = db.prepare('SELECT * FROM role_counts').all();
    res.json(counts);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Endpoint for the bot to update counts
router.post('/sync', (req, res) => {
  const { counts } = req.body; // Array of { role_name, count }
  try {
    const stmt = db.prepare(`
      INSERT INTO role_counts (role_name, count, updated_at) 
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(role_name) DO UPDATE SET 
        count = excluded.count, 
        updated_at = CURRENT_TIMESTAMP
    `);
    
    const transaction = db.transaction((data) => {
      for (const item of data) {
        stmt.run(item.role_name, item.count);
      }
    });
    
    transaction(counts);
    res.json({ success: true });
  } catch (err) {
    console.error('Role sync error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;