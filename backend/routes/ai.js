const express = require('express');
const db = require('../database');
const { verifyBotOrToken, requireManagement } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');

const router = express.Router();

// GET /api/ai/knowledge - fetch recent AI knowledge entries (bot/internal or management)
router.get('/knowledge', verifyBotOrToken, (req, res) => {
  try {
    const { limit = '20' } = req.query;
    const rows = db.prepare(
      `SELECT id, knowledge_text, added_by, created_at FROM ai_knowledge
       ORDER BY created_at DESC LIMIT ?`
    ).all(parseInt(limit, 10) || 20);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai/knowledge - save AI knowledge entry (Management only)
router.post('/knowledge', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { knowledge_text, added_by } = req.body || {};
    if (!knowledge_text || typeof knowledge_text !== 'string') {
      return res.status(400).json({ error: 'knowledge_text is required.' });
    }
    const info = db.prepare(
      `INSERT INTO ai_knowledge (knowledge_text, added_by) VALUES (?, ?)`
    ).run(knowledge_text.trim(), added_by || null);
    const row = db.prepare(
      `SELECT id, knowledge_text, added_by, created_at FROM ai_knowledge WHERE id = ?`
    ).get(info.lastInsertRowid);
    logAudit({
      actionType: 'AI_KNOWLEDGE_ADDED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || req.user?.discord_username || 'Bot Service',
      relatedRecordId: String(row.id),
      source: req.authSource || 'discord',
      details: { knowledge_text: knowledge_text.slice(0, 200) }
    });
    res.status(201).json(row);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/ai/knowledge/:id - remove a rule (Management only)
router.delete('/knowledge/:id', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { id } = req.params;
    const row = db.prepare('SELECT id, knowledge_text FROM ai_knowledge WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ error: 'Knowledge entry not found.' });
    }
    db.prepare('DELETE FROM ai_knowledge WHERE id = ?').run(id);
    logAudit({
      actionType: 'AI_KNOWLEDGE_REMOVED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || req.user?.discord_username || 'Bot Service',
      relatedRecordId: String(id),
      source: req.authSource || 'discord',
      details: { removed_text: row.knowledge_text.slice(0, 200) }
    });
    res.json({ success: true, message: `Knowledge entry ${id} removed.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
