const axios = require('axios');
const db = require('../database');
const { generateId } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { getRoleMappingMap, getChannelMappingMap, getSetting } = require('./settingsService');
const { isConfiguredInternalApiKey } = require('../utils/internalApiKey');

const BOT_API_URL = process.env.BOT_API_URL || 'http://localhost:3002';
const INTERNAL_KEY = process.env.INTERNAL_API_KEY;

function buildSyncContext() {
  return {
    guildId: getSetting('discord_guild_id', process.env.DISCORD_GUILD_ID),
    oosGuildId: getSetting('oos_guild_id', process.env.OOS_GUILD_ID),
    roles: getRoleMappingMap(),
    channels: getChannelMappingMap()
  };
}

async function dispatchToBot(taskType, payload) {
  if (!isConfiguredInternalApiKey(INTERNAL_KEY)) {
    throw new Error('A strong INTERNAL_API_KEY must be configured in backend/.env and bot/.env for Discord synchronization.');
  }

  const context = buildSyncContext();
  const res = await axios.post(`${BOT_API_URL}/internal/sync`, {
    taskType,
    payload,
    context
  }, {
    headers: { 'x-internal-key': INTERNAL_KEY },
    timeout: 6000
  });
  return res.data;
}

async function enqueueAndDispatch(taskType, payload, actorInfo = {}) {
  const taskId = generateId('SYNC');
  const payloadStr = JSON.stringify(payload);

  const info = db.prepare(`
    INSERT INTO pending_sync_tasks (task_id, task_type, payload, status, attempts, max_attempts)
    VALUES (?, ?, ?, 'pending', 0, 5)
  `).run(taskId, taskType, payloadStr);

  const rowId = info.lastInsertRowid;

  try {
    await dispatchToBot(taskType, payload);
    db.prepare(`
      UPDATE pending_sync_tasks
      SET status = 'completed', attempts = attempts + 1, completed_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(rowId);
    return { ok: true, taskId };
  } catch (err) {
    const errMsg = err.response?.data?.error || err.message || 'Bot unreachable';
    db.prepare(`
      UPDATE pending_sync_tasks
      SET status = 'failed', attempts = 1, last_error = ?, next_retry_at = datetime('now', '+30 seconds')
      WHERE id = ?
    `).run(errMsg, rowId);

    logAudit({
      actionType: 'DISCORD_SYNC_FAILED',
      actorId: actorInfo.actorId || null,
      actorDiscordId: actorInfo.actorDiscordId || null,
      actorName: actorInfo.actorName || 'System',
      relatedRecordId: taskId,
      details: { taskType, payload, error: errMsg },
      source: 'system'
    });

    createNotification({
      targetRole: 'Executive',
      category: 'sync_error',
      title: 'Discord Sync Task Queued for Retry',
      message: `Sync "${taskType}" failed (${errMsg}) and was queued as ${taskId}.`,
      link: '/executive/config'
    });

    return { ok: false, taskId, error: errMsg };
  }
}

async function retrySyncTask(idOrTaskId) {
  const task = db.prepare('SELECT * FROM pending_sync_tasks WHERE id = ? OR task_id = ?').get(idOrTaskId, idOrTaskId);
  if (!task) return { ok: false, error: 'Sync task not found' };
  const payload = JSON.parse(task.payload);

  try {
    await dispatchToBot(task.task_type, payload);
    db.prepare(`
      UPDATE pending_sync_tasks
      SET status = 'completed', attempts = attempts + 1, last_error = NULL, completed_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(task.id);
    return { ok: true, taskId: task.task_id };
  } catch (err) {
    const errMsg = err.response?.data?.error || err.message || 'Bot unreachable';
    const nextAttempts = (task.attempts || 0) + 1;
    const delayMins = Math.min(30, Math.pow(2, nextAttempts));
    const newStatus = nextAttempts >= (task.max_attempts || 5) ? 'exhausted' : 'failed';

    db.prepare(`
      UPDATE pending_sync_tasks
      SET status = ?, attempts = ?, last_error = ?, next_retry_at = datetime('now', '+' || ? || ' minutes')
      WHERE id = ?
    `).run(newStatus, nextAttempts, errMsg, delayMins, task.id);

    return { ok: false, taskId: task.task_id, error: errMsg, status: newStatus };
  }
}

async function processDueSyncTasks() {
  const due = db.prepare(`
    SELECT * FROM pending_sync_tasks
    WHERE status IN ('pending', 'failed')
      AND attempts < max_attempts
      AND datetime(next_retry_at) <= datetime('now')
    ORDER BY id ASC
    LIMIT 10
  `).all();

  const results = [];
  for (const t of due) {
    results.push(await retrySyncTask(t.id));
  }
  return results;
}

module.exports = {
  buildSyncContext,
  enqueueAndDispatch,
  retrySyncTask,
  processDueSyncTasks
};
