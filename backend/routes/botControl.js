const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { processDueSyncTasks } = require('../services/syncService');
const { broadcast } = require('../services/realtime');
const { verifyBotOrToken, requireManagement, requireExecutive } = require('../middleware/auth');

const router = express.Router();

// Bot heartbeat endpoint (called by Discord bot every 30s)
router.post('/heartbeat', verifyBotOrToken, (req, res) => {
  if (!req.isBotRequest) return res.status(403).json({ error: 'Bot authentication required' });
  try {
    const {
      botId = 'lkdot-management',
      botTag,
      uptimeSeconds = 0,
      guildCount = 0,
      guilds = [],
      commandsCount = 0,
      registrationMode = 'test',
      voiceState = {}
    } = req.body || {};

    db.prepare(`
      INSERT INTO bot_heartbeat (bot_id, bot_tag, status, uptime_seconds, guild_count, guilds_json, commands_count, registration_mode, voice_state_json, last_heartbeat_at)
      VALUES (?, ?, 'online', ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(bot_id) DO UPDATE SET
        bot_tag = excluded.bot_tag,
        status = 'online',
        uptime_seconds = excluded.uptime_seconds,
        guild_count = excluded.guild_count,
        guilds_json = excluded.guilds_json,
        commands_count = excluded.commands_count,
        registration_mode = excluded.registration_mode,
        voice_state_json = excluded.voice_state_json,
        last_heartbeat_at = CURRENT_TIMESTAMP
    `).run(
      botId,
      botTag || 'LKDOT Management#5252',
      Number(uptimeSeconds) || 0,
      Number(guildCount) || 0,
      JSON.stringify(guilds),
      Number(commandsCount) || 0,
      registrationMode,
      JSON.stringify(voiceState)
    );

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Sync command directory from bot on startup
router.post('/commands/sync', verifyBotOrToken, (req, res) => {
  if (!req.isBotRequest) return res.status(403).json({ error: 'Bot authentication required' });
  try {
    const commands = Array.isArray(req.body?.commands) ? req.body.commands : [];
    const stmt = db.prepare(`
      INSERT INTO bot_command_configs (command_name, category, description, invocation_types, min_role, registered, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(command_name) DO UPDATE SET
        category = excluded.category,
        description = excluded.description,
        invocation_types = excluded.invocation_types,
        registered = 1,
        updated_at = CURRENT_TIMESTAMP
    `);
    const tx = db.transaction((list) => {
      for (const c of list) {
        stmt.run(c.name, c.category || 'general', c.description || '', JSON.stringify(c.types || ['slash']), c.minRole || 'everyone');
      }
    });
    tx(commands);
    res.json({ success: true, synced: commands.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bot logs ingestion
router.post('/logs', verifyBotOrToken, (req, res) => {
  if (!req.isBotRequest && !req.permissions?.isExecutive) return res.status(403).json({ error: 'Forbidden' });
  try {
    const { category = 'bot', level = 'info', actorDiscordId, guildId, message, metadata } = req.body || {};
    db.prepare(`
      INSERT INTO bot_logs (log_id, category, level, actor_discord_id, guild_id, message, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('BLG'),
      sanitizeString(category, 40),
      sanitizeString(level, 20),
      actorDiscordId || null,
      guildId || null,
      sanitizeString(message || '', 1500),
      JSON.stringify(metadata || {})
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Website Bot Control Center Overview
router.get('/status', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const hb = db.prepare('SELECT * FROM bot_heartbeat ORDER BY last_heartbeat_at DESC LIMIT 1').get() || null;
    let isOnline = false;
    if (hb?.last_heartbeat_at) {
      const ts = new Date(hb.last_heartbeat_at.endsWith('Z') ? hb.last_heartbeat_at : hb.last_heartbeat_at.replace(' ', 'T') + 'Z').getTime();
      isOnline = (Date.now() - ts) < 90 * 1000;
    }

    const automations = db.prepare('SELECT * FROM automation_jobs ORDER BY category, job_key').all();
    const recentRuns = db.prepare('SELECT * FROM automation_runs ORDER BY started_at DESC LIMIT 30').all();
    const commands = db.prepare('SELECT * FROM bot_command_configs ORDER BY category, command_name').all();
    const logs = db.prepare('SELECT * FROM bot_logs ORDER BY created_at DESC LIMIT 80').all();
    const syncTasks = db.prepare('SELECT * FROM pending_sync_tasks ORDER BY id DESC LIMIT 40').all();

    res.json({
      heartbeat: hb ? {
        ...hb,
        status: isOnline ? 'online' : 'offline',
        guilds: JSON.parse(hb.guilds_json || '[]'),
        voiceState: JSON.parse(hb.voice_state_json || '{}')
      } : { status: 'offline', bot_tag: 'LKDOT Management#5252', uptime_seconds: 0, guild_count: 0, commands_count: 0 },
      automations,
      recentRuns,
      commands,
      logs,
      syncTasks
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Toggle / update automation job
router.post('/automations/:jobKey/toggle', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const job = db.prepare('SELECT * FROM automation_jobs WHERE job_key = ?').get(req.params.jobKey);
    if (!job) return res.status(404).json({ error: 'Automation job not found' });

    const nextEnabled = typeof req.body?.enabled !== 'undefined' ? (req.body.enabled ? 1 : 0) : (job.enabled ? 0 : 1);
    db.prepare(`
      UPDATE automation_jobs
      SET enabled = ?,
          destination_channel_id = COALESCE(?, destination_channel_id),
          interval_minutes = COALESCE(?, interval_minutes),
          updated_at = CURRENT_TIMESTAMP
      WHERE job_key = ?
    `).run(nextEnabled, req.body?.destinationChannelId ?? null, req.body?.intervalMinutes ?? null, job.job_key);

    logAudit({
      actionType: 'AUTOMATION_TOGGLED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Executive',
      relatedRecordId: job.job_key,
      newValue: { enabled: Boolean(nextEnabled) },
      source: req.authSource || 'website'
    });
    res.json({ success: true, enabled: Boolean(nextEnabled) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Trigger manual run of an automation job
router.post('/automations/:jobKey/run', verifyBotOrToken, requireManagement, async (req, res) => {
  try {
    const job = db.prepare('SELECT * FROM automation_jobs WHERE job_key = ?').get(req.params.jobKey);
    if (!job) return res.status(404).json({ error: 'Automation job not found' });

    const runId = generateId('RUN');
    let summary = 'Completed';
    let status = 'completed';
    let errMsg = null;

    try {
      if (job.job_key === 'sync_retry_queue') {
        const retried = await processDueSyncTasks();
        summary = `Processed ${retried.length} due sync task(s).`;
      } else if (job.job_key === 'ticket_stale_check') {
        const stale = db.prepare(`
          SELECT ticket_id FROM tickets
          WHERE status IN ('open', 'claimed')
            AND datetime(COALESCE(last_activity_at, created_at)) <= datetime('now', '-24 hours')
            AND stale_notified_at IS NULL
        `).all();
        for (const t of stale) {
          db.prepare('UPDATE tickets SET stale_notified_at = CURRENT_TIMESTAMP WHERE ticket_id = ?').run(t.ticket_id);
        }
        summary = `Flagged ${stale.length} stale ticket(s) inactive >24h.`;
      } else {
        summary = `Executed ${job.name} check.`;
      }
    } catch (e) {
      status = 'failed';
      errMsg = e.message;
      summary = 'Execution failed';
    }

    db.prepare(`
      INSERT INTO automation_runs (run_id, job_key, status, summary, error_message, finished_at)
      VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(runId, job.job_key, status, summary, errMsg);

    db.prepare(`
      UPDATE automation_jobs SET last_run_at = CURRENT_TIMESTAMP, last_status = ?, last_error = ? WHERE job_key = ?
    `).run(status, errMsg, job.job_key);

    broadcast('bot:updated', { action: 'automation_run', jobKey: job.job_key });
    res.json({ runId, status, summary, error: errMsg });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Toggle command enabled status
router.patch('/commands/:commandName', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const cmd = db.prepare('SELECT * FROM bot_command_configs WHERE command_name = ?').get(req.params.commandName);
    if (!cmd) return res.status(404).json({ error: 'Command not found' });

    const enabled = typeof req.body?.enabled !== 'undefined' ? (req.body.enabled ? 1 : 0) : (cmd.enabled ? 0 : 1);
    db.prepare(`
      UPDATE bot_command_configs
      SET enabled = ?, min_role = COALESCE(?, min_role), updated_at = CURRENT_TIMESTAMP
      WHERE command_name = ?
    `).run(enabled, req.body?.minRole ?? null, cmd.command_name);

    res.json({ success: true, enabled: Boolean(enabled) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
