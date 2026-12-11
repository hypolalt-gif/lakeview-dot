const express = require('express');
const axios = require('axios');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { getSetting, setSetting } = require('../services/settingsService');
const { broadcast } = require('../services/realtime');
const { verifyBotOrToken, requireManagement, requireExecutive } = require('../middleware/auth');

const router = express.Router();
const BOT_API_URL = process.env.BOT_API_URL || 'http://localhost:3002';

function getBotHeaders() {
  const headers = {};
  if (process.env.INTERNAL_API_KEY) headers['x-internal-key'] = process.env.INTERNAL_API_KEY;
  if (process.env.BOT_API_SECRET) headers.Authorization = `Bearer ${process.env.BOT_API_SECRET}`;
  return headers;
}

function getDefaultVoiceConfig() {
  return getSetting('voice_automation_config', {
    enabled: false,
    defaultGuildId: process.env.DISCORD_GUILD_ID || '',
    defaultVoiceChannelId: '',
    ttsProvider: 'auto',
    defaultVoice: '',
    speechRate: 0,
    volume: 100,
    maxTextLength: 500,
    idleDisconnectMinutes: 10,
    speakCategories: {
      department: true,
      emergency: true,
      training: true,
      recruitment: false,
      management: true,
      oos: false
    }
  });
}

// GET /api/voice/status - Voice Automation Dashboard data
router.get('/status', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const config = getDefaultVoiceConfig();
    const heartbeat = db.prepare('SELECT * FROM bot_heartbeat ORDER BY last_heartbeat_at DESC LIMIT 1').get() || null;
    const announcements = db.prepare('SELECT * FROM voice_announcements ORDER BY created_at DESC LIMIT 50').all();
    const logs = db.prepare('SELECT * FROM voice_logs ORDER BY created_at DESC LIMIT 50').all();

    let liveVoiceState = null;
    try {
      liveVoiceState = heartbeat?.voice_state_json ? JSON.parse(heartbeat.voice_state_json) : null;
      const botRes = await axios.get(`${BOT_API_URL}/internal/voice/status`, { headers: getBotHeaders(), timeout: 2500 });
      liveVoiceState = botRes.data;
    } catch {}

    res.json({ config, liveVoiceState, announcements, logs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/voice/config - Update voice automation settings
router.put('/config', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const current = getDefaultVoiceConfig();
    const next = { ...current, ...(req.body || {}) };
    setSetting('voice_automation_config', next, req.employee?.display_name || 'Executive', 'Voice & TTS automation configuration', 'voice');

    logAudit({
      actionType: 'VOICE_CONFIG_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Executive',
      newValue: next,
      source: req.authSource || 'website'
    });
    res.json({ success: true, config: next });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/voice/speak - Immediate voice announcement via bot
router.post('/speak', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const { text, channelId, guildId, priority = 'normal', voiceName, speechRate = 0, volume = 100 } = req.body || {};
    const cfg = getDefaultVoiceConfig();
    const cleanText = sanitizeString(text || '', cfg.maxTextLength || 500);
    if (!cleanText) return res.status(400).json({ error: 'Announcement text is required.' });

    const targetGuild = guildId || cfg.defaultGuildId || process.env.DISCORD_GUILD_ID;
    const targetChannel = channelId || cfg.defaultVoiceChannelId;
    if (!targetChannel) {
      return res.status(400).json({ error: 'No target or default voice channel ID is configured.' });
    }

    const botRes = await axios.post(`${BOT_API_URL}/internal/voice/speak`, {
      text: cleanText,
      guildId: targetGuild,
      channelId: targetChannel,
      priority,
      voiceName: voiceName || cfg.defaultVoice,
      speechRate,
      volume,
      requestedBy: req.employee?.display_name || 'Website'
    }, { headers: getBotHeaders(), timeout: 8000 });

    logAudit({
      actionType: 'VOICE_ANNOUNCEMENT_QUEUED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      newValue: { channelId: targetChannel, priority, text: cleanText },
      source: 'website'
    });

    broadcast('voice:updated', { action: 'queued' });
    res.json(botRes.data);
  } catch (err) {
    res.status(502).json({ error: err.response?.data?.error || 'Bot voice service is unreachable or failed to queue speech.' });
  }
});

// POST /api/voice/control - join, leave, stop, pause, resume, clear-queue
router.post('/control', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const { action, channelId, guildId } = req.body || {};
    const cfg = getDefaultVoiceConfig();
    const botRes = await axios.post(`${BOT_API_URL}/internal/voice/control`, {
      action,
      guildId: guildId || cfg.defaultGuildId || process.env.DISCORD_GUILD_ID,
      channelId: channelId || cfg.defaultVoiceChannelId
    }, { headers: getBotHeaders(), timeout: 5000 });

    broadcast('voice:updated', { action });
    res.json(botRes.data);
  } catch (err) {
    res.status(502).json({ error: err.response?.data?.error || 'Bot voice control failed.' });
  }
});

// Scheduled Voice Announcements CRUD
router.get('/announcements', verifyBotOrToken, requireManagement, (req, res) => {
  res.json(db.prepare('SELECT * FROM voice_announcements ORDER BY created_at DESC').all());
});

router.post('/announcements', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { title, message, category = 'department', priority = 'normal', voiceChannelId, guildId, scheduledFor } = req.body || {};
    if (!title || !message) return res.status(400).json({ error: 'title and message are required.' });

    const announcementId = generateId('VANN');
    const cfg = getDefaultVoiceConfig();
    db.prepare(`
      INSERT INTO voice_announcements (
        announcement_id, title, message, category, priority, voice_channel_id, guild_id, scheduled_for, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(
      announcementId,
      sanitizeString(title, 150),
      sanitizeString(message, 500),
      category,
      priority,
      voiceChannelId || cfg.defaultVoiceChannelId || null,
      guildId || cfg.defaultGuildId || null,
      scheduledFor || new Date().toISOString(),
      req.employee?.display_name || 'Management'
    );

    res.status(201).json({ success: true, announcementId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/announcements/:id', verifyBotOrToken, requireManagement, (req, res) => {
  db.prepare('DELETE FROM voice_announcements WHERE announcement_id = ? OR id = ?').run(req.params.id, req.params.id);
  res.json({ success: true });
});

// Bot internal endpoints: fetch due scheduled voice announcements & log playback
router.get('/due', verifyBotOrToken, (req, res) => {
  if (!req.isBotRequest && !req.permissions?.isExecutive) return res.status(403).json({ error: 'Forbidden' });
  const cfg = getDefaultVoiceConfig();
  if (!cfg.enabled) return res.json([]);

  const due = db.prepare(`
    SELECT * FROM voice_announcements
    WHERE enabled = 1 AND status = 'pending' AND datetime(scheduled_for) <= datetime('now')
    ORDER BY CASE priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, id ASC
    LIMIT 5
  `).all();
  res.json(due);
});

router.post('/log', verifyBotOrToken, (req, res) => {
  if (!req.isBotRequest && !req.permissions?.isExecutive) return res.status(403).json({ error: 'Forbidden' });
  const { announcementId, guildId, channelId, channelName, textSpoken, provider, priority, requestedBy, status, errorMessage } = req.body || {};

  db.prepare(`
    INSERT INTO voice_logs (log_id, guild_id, channel_id, channel_name, text_spoken, provider, priority, requested_by, status, error_message)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId('VLOG'),
    guildId || null,
    channelId || null,
    channelName || null,
    sanitizeString(textSpoken || '', 500),
    provider || 'local',
    priority || 'normal',
    requestedBy || 'System',
    status || 'completed',
    errorMessage || null
  );

  if (announcementId) {
    db.prepare(`
      UPDATE voice_announcements
      SET status = ?, last_spoken_at = CURRENT_TIMESTAMP, error_message = ?
      WHERE announcement_id = ?
    `).run(status === 'failed' ? 'failed' : 'completed', errorMessage || null, announcementId);
  }

  broadcast('voice:updated', { action: 'logged' });
  res.json({ success: true });
});

module.exports = router;
