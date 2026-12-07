const express = require('express');
const db = require('../database');
const { logAudit } = require('../utils/audit');
const { broadcast } = require('../services/realtime');
const { verifyBotOrToken } = require('../middleware/auth');

const router = express.Router();
const DISCORD_ID_PATTERN = /^\d{15,22}$/;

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

// Bot callback: store the Discord message ID after a website-originated announcement is posted
router.patch('/:id/discord-message-id', verifyBotOrToken, (req, res) => {
  try {
    const { discordMessageId } = req.body;
    if (!discordMessageId || !DISCORD_ID_PATTERN.test(String(discordMessageId))) {
      return res.status(400).json({ error: 'A valid discordMessageId is required.' });
    }

    const announcement = db.prepare('SELECT id, discord_message_id FROM announcements WHERE id = ?').get(req.params.id);
    if (!announcement) return res.status(404).json({ error: 'Announcement not found' });

    // Idempotent: already has a message ID, do not overwrite
    if (announcement.discord_message_id) {
      return res.json({ success: true, alreadySet: true, discordMessageId: announcement.discord_message_id });
    }

    db.prepare('UPDATE announcements SET discord_message_id = ? WHERE id = ?').run(discordMessageId, req.params.id);

    broadcast('announcements:updated', { action: 'discord_message_stored', id: Number(req.params.id), discordMessageId });
    res.json({ success: true, discordMessageId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
