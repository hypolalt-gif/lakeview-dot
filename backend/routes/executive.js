const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');
const db = require('../database');
const { sanitizeString } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { getAllSettings, setSetting } = require('../services/settingsService');
const { retrySyncTask, processDueSyncTasks } = require('../services/syncService');
const { verifyToken, verifyBotOrToken, requireManagement, requireExecutive, requireDirector } = require('../middleware/auth');

const router = express.Router();

// ==================== ANALYTICS & STATISTICS (Real DB Data) ====================
router.get('/analytics', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { division, rank, startDate, endDate } = req.query;

    let empFilter = `WHERE employee_id != 'SYS'`;
    const empParams = [];
    if (division) { empFilter += ` AND division = ?`; empParams.push(division); }
    if (rank) { empFilter += ` AND rank = ?`; empParams.push(rank); }

    const employees = db.prepare(`SELECT * FROM employees ${empFilter}`).all(...empParams);
    const totalEmployees = employees.length;
    const activeEmployees = employees.filter(e => e.status === 'Active').length;
    const inactiveEmployees = employees.filter(e => ['Inactive', 'Archived', 'Terminated', 'Blacklisted', 'Suspended'].includes(e.status)).length;
    const loaEmployees = employees.filter(e => e.status === 'LOA').length;
    const onDutyEmployees = employees.filter(e => e.is_on_duty === 1).length;
    const totalHours = Number(employees.reduce((s, e) => s + (e.total_hours || 0), 0).toFixed(2));

    // Attendance trend (last 14 days)
    let attWhere = `WHERE a.is_active = 0`;
    const attParams = [];
    if (startDate) { attWhere += ` AND date(a.clock_in) >= date(?)`; attParams.push(startDate); }
    if (endDate) { attWhere += ` AND date(a.clock_in) <= date(?)`; attParams.push(endDate); }
    if (division) { attWhere += ` AND e.division = ?`; attParams.push(division); }
    if (rank) { attWhere += ` AND e.rank = ?`; attParams.push(rank); }

    const attendanceByDay = db.prepare(`
      SELECT date(a.clock_in) as day,
             COUNT(*) as sessions,
             ROUND(SUM(COALESCE(a.duration_minutes, 0)) / 60.0, 2) as hours
      FROM attendance_sessions a
      JOIN employees e ON a.employee_id = e.id
      ${attWhere}
      GROUP BY date(a.clock_in)
      ORDER BY day DESC
      LIMIT 14
    `).all(...attParams).reverse();

    const avgShiftMinutes = db.prepare(`
      SELECT ROUND(AVG(COALESCE(a.duration_minutes, 0)), 1) as avg
      FROM attendance_sessions a
      JOIN employees e ON a.employee_id = e.id
      ${attWhere}
    `).get(...attParams).avg || 0;

    // Division breakdown
    const divisionStats = db.prepare(`
      SELECT division,
             COUNT(*) as count,
             SUM(CASE WHEN is_on_duty = 1 THEN 1 ELSE 0 END) as on_duty,
             ROUND(SUM(COALESCE(total_hours, 0)), 2) as hours
      FROM employees
      WHERE employee_id != 'SYS'
      GROUP BY division
    `).all();

    // Training stats
    const totalTrainees = db.prepare(`SELECT count(*) as c FROM training_records`).get().c;
    const trainingSessions = db.prepare(`SELECT count(*) as c FROM training_sessions`).get().c;
    const trainingPassed = db.prepare(`SELECT count(*) as c FROM training_records WHERE pass_fail = 'Pass'`).get().c;
    const trainingFailed = db.prepare(`SELECT count(*) as c FROM training_records WHERE pass_fail = 'Fail'`).get().c;
    const totalCertifications = db.prepare(`SELECT count(*) as c FROM certifications`).get().c;

    // Roadwork stats
    const rwStats = {
      submitted: db.prepare(`SELECT count(*) as c FROM roadwork_requests`).get().c,
      approved: db.prepare(`SELECT count(*) as c FROM roadwork_requests WHERE status IN ('Approved', 'Scheduled', 'In Progress', 'Completed')`).get().c,
      completed: db.prepare(`SELECT count(*) as c FROM roadwork_requests WHERE status = 'Completed'`).get().c,
      pending: db.prepare(`SELECT count(*) as c FROM roadwork_requests WHERE status IN ('Submitted', 'Pending Approval')`).get().c
    };

    // Application stats
    const appStats = {
      total: db.prepare(`SELECT count(*) as c FROM applications`).get().c,
      pending: db.prepare(`SELECT count(*) as c FROM applications WHERE status IN ('Submitted', 'Under Review', 'Interview Required')`).get().c,
      accepted: db.prepare(`SELECT count(*) as c FROM applications WHERE status = 'Accepted'`).get().c,
      denied: db.prepare(`SELECT count(*) as c FROM applications WHERE status = 'Denied'`).get().c
    };

    // OOS aggregate counts ONLY (never expose restricted case contents to non-OOS management!)
    const oosStats = {
      openCases: db.prepare(`SELECT count(*) as c FROM oos_cases WHERE status NOT IN ('Completed', 'Dismissed')`).get().c,
      completedCases: db.prepare(`SELECT count(*) as c FROM oos_cases WHERE status = 'Completed'`).get().c,
      totalDisciplinary: db.prepare(`SELECT count(*) as c FROM disciplinary_actions WHERE status IN ('Approved', 'Executed')`).get().c,
      pendingApprovals: db.prepare(`SELECT count(*) as c FROM disciplinary_actions WHERE status IN ('Pending Secondary Review', 'Pending Lead Agent Approval')`).get().c,
      casesByCategory: db.prepare(`SELECT category, COUNT(*) as count FROM complaints GROUP BY category`).all()
    };

    res.json({
      department: { totalEmployees, activeEmployees, inactiveEmployees, loaEmployees, onDutyEmployees, totalHours },
      attendance: { byDay: attendanceByDay, avgShiftMinutes },
      divisions: divisionStats,
      training: { totalTrainees, trainingSessions, passed: trainingPassed, failed: trainingFailed, totalCertifications },
      roadwork: rwStats,
      applications: appStats,
      oos: oosStats
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== EXECUTIVE DASHBOARD & MANAGEMENT ACTIVITY ====================
router.get('/overview', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const managementActivity = db.prepare(`
      SELECT actor_name, action_type, COUNT(*) as count, MAX(created_at) as last_action
      FROM audit_logs
      WHERE action_type NOT IN ('USER_LOGIN')
      GROUP BY actor_name, action_type
      ORDER BY last_action DESC
      LIMIT 30
    `).all();

    const syncStats = {
      pending: db.prepare(`SELECT count(*) as c FROM pending_sync_tasks WHERE status = 'pending'`).get().c,
      failed: db.prepare(`SELECT count(*) as c FROM pending_sync_tasks WHERE status IN ('failed', 'exhausted')`).get().c,
      completed: db.prepare(`SELECT count(*) as c FROM pending_sync_tasks WHERE status = 'completed'`).get().c
    };

    const dbPath = db.getDbPath();
    const dbSizeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;

    res.json({
      managementActivity,
      syncStats,
      systemHealth: {
        uptimeSeconds: Math.floor(process.uptime()),
        dbSizeKb: Math.round(dbSizeBytes / 1024),
        nodeVersion: process.version,
        timestamp: new Date().toISOString()
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== AUDIT LOGS (Immutable, Searchable) ====================
router.get('/audit-logs', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const { actionType, source, q, limit = 150 } = req.query;
    let sql = `SELECT * FROM audit_logs WHERE 1=1`;
    const params = [];

    if (actionType) { sql += ` AND action_type = ?`; params.push(actionType); }
    if (source) { sql += ` AND source = ?`; params.push(source); }
    if (q) {
      sql += ` AND (lower(COALESCE(actor_name,'')) LIKE ? OR lower(action_type) LIKE ? OR lower(COALESCE(related_record_id,'')) LIKE ? OR lower(COALESCE(details,'')) LIKE ?)`;
      const like = `%${String(q).toLowerCase()}%`;
      params.push(like, like, like, like);
    }

    sql += ` ORDER BY id DESC LIMIT ?`;
    params.push(Math.min(500, Number(limit) || 150));

    res.json(db.prepare(sql).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SYSTEM CONFIGURATION ====================
router.get('/config', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const settings = getAllSettings();
    const roles = db.prepare('SELECT * FROM discord_role_mappings ORDER BY rank_level DESC, name ASC').all();
    const channels = db.prepare('SELECT * FROM discord_channel_mappings ORDER BY name ASC').all();
    const ranks = db.prepare('SELECT * FROM rank_definitions ORDER BY level ASC').all();
    const appCategories = db.prepare('SELECT * FROM application_categories ORDER BY id ASC').all();
    const syncTasks = db.prepare('SELECT * FROM pending_sync_tasks ORDER BY id DESC LIMIT 50').all();

    res.json({
      settings,
      roles,
      channels,
      ranks,
      appCategories,
      syncTasks,
      botEnvConfigured: Boolean(process.env.DISCORD_TOKEN && process.env.DISCORD_CLIENT_ID)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/config/setting', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const { key, value, description, category } = req.body;
    if (!key) return res.status(400).json({ error: 'key is required' });

    const prev = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key)?.value || null;
    setSetting(key, value, req.employee?.display_name || 'Executive', description, category || 'general');

    logAudit({
      actionType: 'SYSTEM_SETTING_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Executive',
      relatedRecordId: key,
      previousValue: prev,
      newValue: typeof value === 'string' ? value : JSON.stringify(value),
      source: req.authSource || 'website'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/config/role-mapping', verifyToken, requireExecutive, (req, res) => {
  try {
    const { name, roleId, category, rankLevel, description } = req.body;
    if (!name) return res.status(400).json({ error: 'Role name is required' });

    db.prepare(`
      INSERT INTO discord_role_mappings (name, role_id, category, rank_level, description, updated_at)
      VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(name) DO UPDATE SET
        role_id = excluded.role_id,
        category = COALESCE(excluded.category, discord_role_mappings.category),
        rank_level = COALESCE(excluded.rank_level, discord_role_mappings.rank_level),
        description = COALESCE(excluded.description, discord_role_mappings.description),
        updated_at = CURRENT_TIMESTAMP
    `).run(sanitizeString(name, 80), sanitizeString(roleId || '', 40), category || 'rank', Number(rankLevel || 0), description || null);

    logAudit({
      actionType: 'DISCORD_ROLE_MAPPING_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Executive',
      relatedRecordId: name,
      newValue: roleId,
      source: 'website'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/config/channel-mapping', verifyToken, requireExecutive, (req, res) => {
  try {
    const { name, channelId, guildId, description } = req.body;
    if (!name) return res.status(400).json({ error: 'Channel key name is required' });

    db.prepare(`
      INSERT INTO discord_channel_mappings (name, channel_id, guild_id, description, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(name) DO UPDATE SET
        channel_id = excluded.channel_id,
        guild_id = COALESCE(excluded.guild_id, discord_channel_mappings.guild_id),
        description = COALESCE(excluded.description, discord_channel_mappings.description),
        updated_at = CURRENT_TIMESTAMP
    `).run(sanitizeString(name, 80), sanitizeString(channelId || '', 40), sanitizeString(guildId || '', 40), description || null);

    logAudit({
      actionType: 'DISCORD_CHANNEL_MAPPING_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Executive',
      relatedRecordId: name,
      newValue: { channelId, guildId },
      source: 'website'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Retry failed Discord sync task
router.post('/sync-tasks/:id/retry', verifyToken, requireExecutive, async (req, res) => {
  try {
    const result = await retrySyncTask(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sync-tasks/retry-all', verifyToken, requireExecutive, async (req, res) => {
  try {
    const results = await processDueSyncTasks();
    res.json({ retried: results.length, results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== REPORTS & CSV EXPORT ====================
router.get('/reports/export', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const { type = 'employees', format = 'json' } = req.query;
    let rows = [];
    if (type === 'employees') {
      rows = db.prepare(`SELECT employee_id, display_name, discord_username, roblox_username, callsign, rank, division, status, total_hours, weekly_hours, monthly_hours, join_date FROM employees WHERE employee_id != 'SYS'`).all();
    } else if (type === 'attendance') {
      rows = db.prepare(`SELECT a.session_id, e.employee_id, e.display_name, a.shift_type, a.clock_in, a.clock_out, a.duration_minutes, a.status, a.source FROM attendance_sessions a JOIN employees e ON a.employee_id = e.id ORDER BY a.id DESC LIMIT 1000`).all();
    } else if (type === 'audit') {
      rows = db.prepare(`SELECT event_id, action_type, actor_name, related_record_id, previous_value, new_value, reason, source, created_at FROM audit_logs ORDER BY id DESC LIMIT 1000`).all();
    } else if (type === 'roadwork') {
      rows = db.prepare(`SELECT request_id, location, work_type, status, proposed_start, proposed_end, created_at FROM roadwork_requests ORDER BY created_at DESC`).all();
    } else if (type === 'applications') {
      rows = db.prepare(`SELECT application_id, discord_username, type, status, submitted_at FROM applications ORDER BY submitted_at DESC`).all();
    }

    if (format === 'csv') {
      if (rows.length === 0) {
        res.setHeader('Content-Type', 'text/csv');
        return res.send('');
      }
      const headers = Object.keys(rows[0]);
      const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [headers.join(','), ...rows.map(r => headers.map(h => escapeCsv(r[h])).join(','))].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="lkdot-${type}-report.csv"`);
      return res.send(csv);
    }

    res.json({ type, count: rows.length, generatedAt: new Date().toISOString(), rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SAFE ONLINE SQLITE BACKUP ====================
router.get('/backup', verifyToken, requireDirector, async (req, res) => {
  try {
    const tmpFile = path.join(os.tmpdir(), `lkdot-backup-${Date.now()}.sqlite`);
    await db.backup(tmpFile);

    logAudit({
      actionType: 'DATABASE_BACKUP_DOWNLOADED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Director',
      source: 'website'
    });

    res.download(tmpFile, `lakeview-dot-backup-${new Date().toISOString().slice(0, 10)}.sqlite`, (err) => {
      try { fs.unlinkSync(tmpFile); } catch {}
      if (err) console.error('Backup download cleanup error:', err.message);
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
