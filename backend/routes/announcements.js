const express = require('express');
const db = require('../database');
const router = express.Router();

// Get all public announcements for the website
router.get('/', (req, res) => {
  try {
    const announcements = db.prepare(`
      SELECT * FROM announcements 
      WHERE is_public = 1 
      ORDER BY created_at DESC 
      LIMIT 5
    `).all();
    res.json(announcements);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Endpoint for the Discord bot to sync a new announcement
router.post('/sync', (req, res) => {
  const { title, content, discord_message_id, author_name } = req.body;
  try {
    const stmt = db.prepare(`
      INSERT INTO announcements (title, content, is_public, discord_message_id)
      VALUES (?, ?, 1, ?)
    `);
    
    // Add the Discord author's name to the content
    const formattedContent = `${content}\n\n— Posted by ${author_name}`;
    
    stmt.run(title, formattedContent, discord_message_id);
    console.log(`📢 Synced announcement from Discord: ${title}`);
    res.json({ success: true });
  } catch (err) {
    console.error('Sync error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;