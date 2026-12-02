const express = require('express');
const db = require('../database');
const { logAudit } = require('../utils/audit');
const { broadcast } = require('../services/realtime');
const { verifyBotOrToken } = require('../middleware/auth');

const router = express.Router();

// Public announcements for the website
router.get('/', (req, res) => {
  try {
    const announcements = db.prepare(`
      SELECT a.*, e.display_name as author_name
      FROM announcements a
      LEFT JOIN employees e ON a.author_id = e.id
      WHERE a.is_public = 1
      ORDER BY a.is_pinned DESC, a.created_at DESC
      LIMIT 15
    `).all();
    res.json(announcements);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Sync an announcement posted in Discord
router.post('/sync', verifyBotOrToken, (req, res) => {
  const { title, content, discord_message_id, author_name, division_code } = req.body;
  try {
    if (!title || !content) return res.status(400).json({ error: 'title and content required' });

    const existing = discord_message_id
      ? db.prepare('SELECT id FROM announcements WHERE discord_message_id = ?').get(discord_message_id)
      : null;
    if (existing) return res.json({ success: true, duplicate: true });

    const formattedContent = author_name ? `${content}\n\n— Posted by ${author_name}` : content;
    db.prepare(`
      INSERT INTO announcements (title, content, is_public, discord_message_id, division_code)
      VALUES (?, ?, 1, ?, ?)
    `).run(title, formattedContent, discord_message_id || null, division_code || null);

    logAudit({
      actionType: 'ANNOUNCEMENT_SYNCED_FROM_DISCORD',
      actorName: author_name || 'Discord',
      relatedRecordId: discord_message_id || title,
      source: 'discord'
    });

    broadcast('announcements:updated', { action: 'synced' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
