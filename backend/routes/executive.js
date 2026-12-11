const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');
const db = require('../database');
const { sanitizeString, sanitizeHtml } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { getAllSettings, setSetting } = require('../services/settingsService');
const { enqueueAndDispatch, retrySyncTask, processDueSyncTasks } = require('../services/syncService');
const {
  DIVISION_CODES,
  verifyToken,
  verifyBotOrToken,
  requireManagement,
  requireExecutive,
  requireDirector
} = require('../middleware/auth');

const router = express.Router();

function getOOSExclusion(req, alias = 'e') {
  if (req.permissions?.isOOS) return '';
  return `
    AND COALESCE(${alias}.is_oos, 0) = 0
    AND COALESCE(${alias}.division, '') != 'OOS'
    AND NOT EXISTS (
      SELECT 1 FROM employee_division_memberships oos_membership
      WHERE oos_membership.employee_id = ${alias}.id
        AND oos_membership.division_code = 'OOS'
    )
  `;
}

// ==================== ANALYTICS & STATISTICS (Real DB Data) ====================
router.get('/analytics', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { division, rank, startDate, endDate } = req.query;

    const oosExclusion = getOOSExclusion(req);
    let empFilter = `WHERE e.employee_id != 'SYS' ${oosExclusion}`;
    const empParams = [];
    if (division) { empFilter += ` AND division = ?`; empParams.push(division); }
    if (rank) { empFilter += ` AND rank = ?`; empParams.push(rank); }

    const employees = db.prepare(`SELECT e.* FROM employees e ${empFilter}`).all(...empParams);
    const totalEmployees = employees.length;
    const activeEmployees = employees.filter(e => e.status === 'Active').length;
    const inactiveEmployees = employees.filter(e => ['Inactive', 'Archived', 'Terminated', 'Blacklisted', 'Suspended'].includes(e.status)).length;
    const loaEmployees = employees.filter(e => e.status === 'LOA').length;
    const onDutyEmployees = employees.filter(e => e.is_on_duty === 1).length;
    const totalHours = Number(employees.reduce((s, e) => s + (e.total_hours || 0), 0).toFixed(2));

    // Attendance trend (last 14 days)
    let attWhere = `WHERE a.is_active = 0 ${oosExclusion}`;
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
      FROM employees e
      WHERE e.employee_id != 'SYS' ${oosExclusion}
      GROUP BY e.division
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
    const oosStats = req.permissions?.isOOS ? {
      openCases: db.prepare(`SELECT count(*) as c FROM oos_cases WHERE status NOT IN ('Completed', 'Dismissed')`).get().c,
      completedCases: db.prepare(`SELECT count(*) as c FROM oos_cases WHERE status = 'Completed'`).get().c,
      totalDisciplinary: db.prepare(`SELECT count(*) as c FROM disciplinary_actions WHERE status IN ('Approved', 'Executed')`).get().c,
      pendingApprovals: db.prepare(`SELECT count(*) as c FROM disciplinary_actions WHERE status IN ('Pending Secondary Review', 'Pending Lead Agent Approval')`).get().c,
      casesByCategory: db.prepare(`SELECT category, COUNT(*) as count FROM complaints GROUP BY category`).all()
    } : null;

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
    const oosAuditFilter = req.permissions?.isOOS
      ? ''
      : `AND action_type NOT LIKE 'OOS%'
         AND action_type NOT LIKE 'DISCIPLINARY%'
         AND action_type != 'COMPLAINT_SUBMITTED'`;
    const managementActivity = db.prepare(`
      SELECT actor_name, action_type, COUNT(*) as count, MAX(created_at) as last_action
      FROM audit_logs
      WHERE action_type NOT IN ('USER_LOGIN')
        ${oosAuditFilter}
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
    if (!req.permissions?.isOOS) {
      sql += ` AND action_type NOT LIKE 'OOS%'
               AND action_type NOT LIKE 'DISCIPLINARY%'
               AND action_type != 'COMPLAINT_SUBMITTED'`;
    }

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
    if (key === 'clock_in_eligibility') {
      const config = typeof value === 'string' ? JSON.parse(value) : value;
      const rankNames = new Set(db.prepare('SELECT name FROM rank_definitions').all().map((row) => row.name));
      const valid = config && typeof config === 'object' && !Array.isArray(config) &&
        Array.isArray(config.allowedRanks) && config.allowedRanks.every((rank) => rankNames.has(rank)) &&
        Array.isArray(config.allowedDivisions) && config.allowedDivisions.every((code) => DIVISION_CODES.includes(code)) &&
        ['allowTrainees', 'blockOnLoa', 'blockSuspended', 'requireCertification', 'requireApprovedAssignment']
          .every((flag) => typeof config[flag] === 'boolean') &&
        Number.isInteger(config.abandonedSessionMaxHours) &&
        config.abandonedSessionMaxHours >= 1 && config.abandonedSessionMaxHours <= 72 &&
        typeof config.requiredCertificationName === 'string' &&
        config.requiredCertificationName.length <= 120;
      if (!valid) {
        return res.status(400).json({ error: 'Invalid clock_in_eligibility settings.' });
      }
    }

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
    const mappingName = sanitizeString(name, 80);
    const normalizedCategory = String(category || 'rank').toLowerCase();
    const normalizedRoleId = String(roleId || '').trim();
    if (!mappingName) return res.status(400).json({ error: 'Role name is required' });
    if (!['rank', 'status', 'division'].includes(normalizedCategory)) {
      return res.status(400).json({ error: 'category must be rank, status, or division.' });
    }
    if (normalizedRoleId && !/^\d{15,22}$/.test(normalizedRoleId)) {
      return res.status(400).json({ error: 'roleId must be a Discord role ID or an empty string.' });
    }
    if (normalizedCategory === 'division' && !DIVISION_CODES.includes(mappingName)) {
      return res.status(400).json({ error: 'Unknown division role mapping.' });
    }
    if (normalizedCategory === 'rank' && !db.prepare('SELECT 1 FROM rank_definitions WHERE name = ?').get(mappingName)) {
      const aliases = new Set(['Crew', 'Field', 'Management', 'Executive']);
      if (!aliases.has(mappingName)) return res.status(400).json({ error: 'Unknown rank role mapping.' });
    }
    if (rankLevel !== undefined && (!Number.isInteger(Number(rankLevel)) || Number(rankLevel) < 0)) {
      return res.status(400).json({ error: 'rankLevel must be a non-negative integer.' });
    }

    db.prepare(`
      INSERT INTO discord_role_mappings (name, role_id, category, rank_level, description, updated_at)
      VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(name) DO UPDATE SET
        role_id = excluded.role_id,
        category = COALESCE(excluded.category, discord_role_mappings.category),
        rank_level = COALESCE(excluded.rank_level, discord_role_mappings.rank_level),
        description = COALESCE(excluded.description, discord_role_mappings.description),
        updated_at = CURRENT_TIMESTAMP
    `).run(mappingName, normalizedRoleId, normalizedCategory, Number(rankLevel || 0), sanitizeString(description || '', 200));

    logAudit({
      actionType: 'DISCORD_ROLE_MAPPING_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Executive',
      relatedRecordId: mappingName,
      newValue: normalizedRoleId || '[unconfigured]',
      source: 'website'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/config/rank-permissions', verifyToken, requireExecutive, (req, res) => {
  try {
    const { rank, isManagement, isExecutive, canClockIn } = req.body;
    const rankRow = db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(rank);
    if (!rankRow) return res.status(404).json({ error: 'Rank not found.' });
    if ([isManagement, isExecutive, canClockIn].some((value) => typeof value !== 'boolean')) {
      return res.status(400).json({ error: 'isManagement, isExecutive, and canClockIn must be booleans.' });
    }
    if (rank === 'Field Supervisor' && isManagement) {
      return res.status(400).json({ error: 'Field Supervisor is a supervisor rank and cannot receive Management permissions.' });
    }
    if (['Director', 'Deputy Director'].includes(rank) && !isExecutive) {
      return res.status(400).json({ error: `${rank} must retain Executive permissions.` });
    }

    const nextManagement = isExecutive || isManagement;
    db.prepare(`
      UPDATE rank_definitions
      SET is_management = ?, is_executive = ?, can_clock_in = ?
      WHERE name = ?
    `).run(Number(nextManagement), Number(isExecutive), Number(canClockIn), rank);
    db.prepare(`
      UPDATE employees
      SET is_management = ?, is_executive = ?, is_director = ?, is_deputy = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE rank = ?
    `).run(Number(nextManagement), Number(isExecutive), Number(rank === 'Director'), Number(rank === 'Deputy Director'), rank);
    db.prepare(`
      UPDATE users
      SET is_executive = ?
      WHERE is_admin = 0 AND is_director = 0
        AND id IN (SELECT user_id FROM employees WHERE rank = ? AND user_id IS NOT NULL)
    `).run(Number(isExecutive), rank);

    const linkedEmployees = db.prepare('SELECT discord_id FROM employees WHERE rank = ? AND discord_id IS NOT NULL').all(rank);
    for (const employee of linkedEmployees) {
      enqueueAndDispatch('SYNC_PERMISSION_ROLES', { discordId: employee.discord_id }, {
        actorId: req.employee?.id,
        actorName: req.employee?.display_name || 'Executive Board'
      }).catch((err) => console.error('Rank permission role sync enqueue failed:', err.message));
    }

    logAudit({
      actionType: 'RANK_PERMISSIONS_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Executive Board',
      relatedRecordId: rank,
      previousValue: {
        isManagement: Boolean(rankRow.is_management),
        isExecutive: Boolean(rankRow.is_executive),
        canClockIn: Boolean(rankRow.can_clock_in)
      },
      newValue: { isManagement: nextManagement, isExecutive, canClockIn },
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
      rows = db.prepare(`
        SELECT e.employee_id, e.display_name, e.discord_username, e.roblox_username, e.callsign,
               e.rank, e.division, e.status, e.total_hours, e.weekly_hours, e.monthly_hours, e.join_date
        FROM employees e
        WHERE e.employee_id != 'SYS' ${getOOSExclusion(req)}
      `).all();
    } else if (type === 'attendance') {
      rows = db.prepare(`
        SELECT a.session_id, e.employee_id, e.display_name, a.shift_type, a.clock_in,
               a.clock_out, a.duration_minutes, a.status, a.source
        FROM attendance_sessions a
        JOIN employees e ON a.employee_id = e.id
        WHERE 1=1 ${getOOSExclusion(req)}
        ORDER BY a.id DESC LIMIT 1000
      `).all();
    } else if (type === 'audit') {
      const oosAuditFilter = req.permissions?.isOOS
        ? ''
        : `WHERE action_type NOT LIKE 'OOS%'
           AND action_type NOT LIKE 'DISCIPLINARY%'
           AND action_type != 'COMPLAINT_SUBMITTED'`;
      rows = db.prepare(`
        SELECT event_id, action_type, actor_name, related_record_id, previous_value, new_value, reason, source, created_at
        FROM audit_logs ${oosAuditFilter}
        ORDER BY id DESC LIMIT 1000
      `).all();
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

    res.set('Cache-Control', 'no-store');
    res.download(tmpFile, `lakeview-dot-backup-${new Date().toISOString().slice(0, 10)}.sqlite`, (err) => {
      try { fs.unlinkSync(tmpFile); } catch {}
      if (err) console.error('Backup download cleanup error:', err.message);
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== CONTENT MANAGEMENT SYSTEM (CMS) ====================

// List all website content (Executive only)
router.get('/cms/content', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const { section, published } = req.query;
    let sql = `SELECT id, content_key, content_value, content_type, section, is_published, version, updated_by_name, created_at, updated_at FROM website_content WHERE 1=1`;
    const params = [];
    if (section) { sql += ` AND section = ?`; params.push(section); }
    if (published !== undefined) { sql += ` AND is_published = ?`; params.push(published === 'true' ? 1 : 0); }
    sql += ` ORDER BY section ASC, content_key ASC`;
    res.json(db.prepare(sql).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get specific content with version history (Executive only)
router.get('/cms/content/:key', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const content = db.prepare(`SELECT * FROM website_content WHERE content_key = ?`).get(req.params.key);
    if (!content) return res.status(404).json({ error: 'Content not found' });
    const versions = db.prepare(`SELECT * FROM website_content_versions WHERE content_key = ? ORDER BY version DESC`).all(req.params.key);
    res.json({ content, versions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create or update website content (Executive only)
router.put('/cms/content/:key', verifyToken, requireExecutive, (req, res) => {
  try {
    const { content_value, content_type, section, is_published, reason } = req.body;
    if (content_value === undefined) return res.status(400).json({ error: 'content_value is required' });

    const normalizedType = content_type || 'text';
    const normalizedSection = section || 'general';
    const isPublished = is_published !== false ? 1 : 0;
    const actorName = req.employee?.display_name || 'Executive Board';
    const actorId = req.employee?.id || null;

    let sanitizedValue = content_value;
    if (normalizedType === 'html') {
      sanitizedValue = sanitizeHtml(String(content_value));
    }

    const existing = db.prepare(`SELECT * FROM website_content WHERE content_key = ?`).get(req.params.key);

    if (existing) {
      db.prepare(`INSERT INTO website_content_versions (content_key, content_value, version, updated_by, updated_by_name)
        VALUES (?, ?, ?, ?, ?)`).run(
        req.params.key, existing.content_value, existing.version, existing.updated_by, existing.updated_by_name
      );

      db.prepare(`
        UPDATE website_content
        SET content_value = ?, content_type = ?, section = ?, is_published = ?,
            version = version + 1, updated_by = ?, updated_by_name = ?, updated_at = CURRENT_TIMESTAMP
        WHERE content_key = ?
      `).run(sanitizedValue, normalizedType, normalizedSection, isPublished, actorId, actorName, req.params.key);
    } else {
      db.prepare(`
        INSERT INTO website_content (content_key, content_value, content_type, section, is_published, version, updated_by, updated_by_name)
        VALUES (?, ?, ?, ?, ?, 1, ?, ?)
      `).run(req.params.key, sanitizedValue, normalizedType, normalizedSection, isPublished, actorId, actorName);
    }

    logAudit({
      actionType: 'WEBSITE_CONTENT_UPDATED',
      actorId,
      actorName,
      relatedRecordId: req.params.key,
      previousValue: existing ? { content_value: existing.content_value, is_published: Boolean(existing.is_published) } : null,
      newValue: { content_value: sanitizedValue, content_type: normalizedType, section: normalizedSection, is_published: Boolean(isPublished) },
      reason,
      source: 'website'
    });

    res.json({ success: true, key: req.params.key });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Publish/unpublish website content (Executive only)
router.post('/cms/content/:key/publish', verifyToken, requireExecutive, (req, res) => {
  try {
    const { is_published, reason } = req.body;
    if (is_published === undefined) return res.status(400).json({ error: 'is_published is required' });

    const existing = db.prepare(`SELECT * FROM website_content WHERE content_key = ?`).get(req.params.key);
    if (!existing) return res.status(404).json({ error: 'Content not found' });

    const actorName = req.employee?.display_name || 'Executive Board';
    const actorId = req.employee?.id || null;

    db.prepare(`UPDATE website_content SET is_published = ?, updated_by = ?, updated_by_name = ?, updated_at = CURRENT_TIMESTAMP WHERE content_key = ?`)
      .run(is_published ? 1 : 0, actorId, actorName, req.params.key);

    logAudit({
      actionType: 'WEBSITE_CONTENT_PUBLISHED',
      actorId,
      actorName,
      relatedRecordId: req.params.key,
      previousValue: { is_published: Boolean(existing.is_published) },
      newValue: { is_published: Boolean(is_published) },
      reason,
      source: 'website'
    });

    res.json({ success: true, key: req.params.key, is_published: Boolean(is_published) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Restore content to a previous version (Executive only)
router.post('/cms/content/:key/restore', verifyToken, requireExecutive, (req, res) => {
  try {
    const { version, reason } = req.body;
    if (version === undefined) return res.status(400).json({ error: 'version is required' });

    const existing = db.prepare(`SELECT * FROM website_content WHERE content_key = ?`).get(req.params.key);
    if (!existing) return res.status(404).json({ error: 'Content not found' });

    const targetVersion = db.prepare(`SELECT * FROM website_content_versions WHERE content_key = ? AND version = ?`).get(req.params.key, version);
    if (!targetVersion) return res.status(404).json({ error: 'Version not found' });

    const actorName = req.employee?.display_name || 'Executive Board';
    const actorId = req.employee?.id || null;

    db.prepare(`INSERT INTO website_content_versions (content_key, content_value, version, updated_by, updated_by_name)
      VALUES (?, ?, ?, ?, ?)`).run(
      req.params.key, existing.content_value, existing.version, existing.updated_by, existing.updated_by_name
    );

    db.prepare(`
      UPDATE website_content
      SET content_value = ?, version = version + 1, updated_by = ?, updated_by_name = ?, updated_at = CURRENT_TIMESTAMP
      WHERE content_key = ?
    `).run(targetVersion.content_value, actorId, actorName, req.params.key);

    logAudit({
      actionType: 'WEBSITE_CONTENT_RESTORED',
      actorId,
      actorName,
      relatedRecordId: req.params.key,
      previousValue: { version: existing.version },
      newValue: { version: existing.version + 1, restored_from: version },
      reason,
      source: 'website'
    });

    res.json({ success: true, key: req.params.key, restored_from: version });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get version history for content (Executive only)
router.get('/cms/content/:key/versions', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const versions = db.prepare(`SELECT * FROM website_content_versions WHERE content_key = ? ORDER BY version DESC`).all(req.params.key);
    res.json({ versions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== LEADERSHIP DIRECTORY CMS ====================
router.get('/cms/leadership', verifyBotOrToken, requireExecutive, (req, res) => {
  res.json(db.prepare('SELECT * FROM leadership_cards ORDER BY sort_order ASC, id ASC').all());
});

router.post('/cms/leadership', verifyToken, requireExecutive, (req, res) => {
  try {
    const { name, position, divisionCode = 'HOD', tier = 'Executive', discordHandle, avatarUrl, bio, sortOrder = 10, isPublished = true } = req.body || {};
    if (!name || !position) return res.status(400).json({ error: 'name and position are required.' });
    const cardId = `LDR-${Date.now().toString(36).toUpperCase()}`;
    db.prepare(`
      INSERT INTO leadership_cards (card_id, name, position, division_code, tier, discord_handle, avatar_url, bio, sort_order, is_published)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(cardId, sanitizeString(name, 80), sanitizeString(position, 80), divisionCode, tier, sanitizeString(discordHandle || '', 80), sanitizeString(avatarUrl || '', 300), sanitizeString(bio || '', 1000), Number(sortOrder) || 0, isPublished ? 1 : 0);

    logAudit({ actionType: 'CMS_LEADERSHIP_CREATED', actorId: req.employee?.id, actorName: req.employee?.display_name || 'Executive', relatedRecordId: cardId, source: 'website' });
    res.status(201).json({ success: true, cardId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/cms/leadership/:cardId', verifyToken, requireExecutive, (req, res) => {
  try {
    const { name, position, divisionCode, tier, discordHandle, avatarUrl, bio, sortOrder, isPublished } = req.body || {};
    db.prepare(`
      UPDATE leadership_cards SET
        name = COALESCE(?, name), position = COALESCE(?, position), division_code = COALESCE(?, division_code),
        tier = COALESCE(?, tier), discord_handle = COALESCE(?, discord_handle), avatar_url = COALESCE(?, avatar_url),
        bio = COALESCE(?, bio), sort_order = COALESCE(?, sort_order), is_published = COALESCE(?, is_published),
        updated_at = CURRENT_TIMESTAMP
      WHERE card_id = ?
    `).run(name ?? null, position ?? null, divisionCode ?? null, tier ?? null, discordHandle ?? null, avatarUrl ?? null, bio ?? null, sortOrder !== undefined ? Number(sortOrder) : null, isPublished !== undefined ? (isPublished ? 1 : 0) : null, req.params.cardId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/cms/leadership/:cardId', verifyToken, requireExecutive, (req, res) => {
  db.prepare('DELETE FROM leadership_cards WHERE card_id = ?').run(req.params.cardId);
  res.json({ success: true });
});

// ==================== FAQ & PUBLIC RESOURCES CMS ====================
router.get('/cms/faqs', verifyBotOrToken, requireExecutive, (req, res) => {
  res.json(db.prepare('SELECT * FROM faq_items ORDER BY sort_order ASC, id ASC').all());
});

router.post('/cms/faqs', verifyToken, requireExecutive, (req, res) => {
  const { question, answer, category = 'General', sortOrder = 10, isPublished = true } = req.body || {};
  if (!question || !answer) return res.status(400).json({ error: 'question and answer required' });
  const faqId = `FAQ-${Date.now().toString(36).toUpperCase()}`;
  db.prepare(`INSERT INTO faq_items (faq_id, question, answer, category, sort_order, is_published) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(faqId, sanitizeString(question, 300), sanitizeString(answer, 2000), category, Number(sortOrder) || 0, isPublished ? 1 : 0);
  res.status(201).json({ success: true, faqId });
});

router.delete('/cms/faqs/:faqId', verifyToken, requireExecutive, (req, res) => {
  db.prepare('DELETE FROM faq_items WHERE faq_id = ?').run(req.params.faqId);
  res.json({ success: true });
});

router.get('/cms/resources', verifyBotOrToken, requireExecutive, (req, res) => {
  res.json(db.prepare('SELECT * FROM public_resources ORDER BY id ASC').all());
});

router.post('/cms/resources', verifyToken, requireExecutive, (req, res) => {
  const { title, category = 'Handbook', description, content, externalUrl, isPublished = true } = req.body || {};
  if (!title) return res.status(400).json({ error: 'title required' });
  const resourceId = `RES-${Date.now().toString(36).toUpperCase()}`;
  db.prepare(`INSERT INTO public_resources (resource_id, title, category, description, content, external_url, is_published) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(resourceId, sanitizeString(title, 180), category, sanitizeString(description || '', 500), sanitizeString(content || '', 10000), sanitizeString(externalUrl || '', 500), isPublished ? 1 : 0);
  res.status(201).json({ success: true, resourceId });
});

router.delete('/cms/resources/:resourceId', verifyToken, requireExecutive, (req, res) => {
  db.prepare('DELETE FROM public_resources WHERE resource_id = ?').run(req.params.resourceId);
  res.json({ success: true });
});

// ==================== GRANULAR PERMISSIONS ENGINE (SECTION 9) ====================
router.get('/permissions', verifyBotOrToken, requireExecutive, (req, res) => {
  try {
    const definitions = db.prepare('SELECT * FROM permission_definitions ORDER BY category, perm_key').all();
    const roleGrants = db.prepare('SELECT * FROM role_permission_grants').all();
    const userGrants = db.prepare(`
      SELECT u.*, e.display_name, e.employee_id as emp_code
      FROM user_permission_grants u
      JOIN employees e ON u.employee_id = e.id
    `).all();
    res.json({ definitions, roleGrants, userGrants });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/permissions/role', verifyToken, requireExecutive, (req, res) => {
  const { roleName, permKey, granted } = req.body || {};
  if (!roleName || !permKey) return res.status(400).json({ error: 'roleName and permKey required' });
  db.prepare(`
    INSERT INTO role_permission_grants (role_name, perm_key, granted) VALUES (?, ?, ?)
    ON CONFLICT(role_name, perm_key) DO UPDATE SET granted = excluded.granted
  `).run(roleName, permKey, granted ? 1 : 0);
  logAudit({ actionType: 'ROLE_PERMISSION_UPDATED', actorId: req.employee?.id, actorName: req.employee?.display_name || 'Executive', relatedRecordId: `${roleName}:${permKey}`, newValue: Boolean(granted), source: 'website' });
  res.json({ success: true });
});

router.put('/permissions/user', verifyToken, requireExecutive, (req, res) => {
  const { employeeId, permKey, granted } = req.body || {};
  if (!employeeId || !permKey) return res.status(400).json({ error: 'employeeId and permKey required' });
  db.prepare(`
    INSERT INTO user_permission_grants (employee_id, perm_key, granted) VALUES (?, ?, ?)
    ON CONFLICT(employee_id, perm_key) DO UPDATE SET granted = excluded.granted
  `).run(Number(employeeId), permKey, granted ? 1 : 0);
  logAudit({ actionType: 'USER_PERMISSION_UPDATED', actorId: req.employee?.id, actorName: req.employee?.display_name || 'Executive', targetEmployeeId: Number(employeeId), relatedRecordId: permKey, newValue: Boolean(granted), source: 'website' });
  res.json({ success: true });
});

module.exports = router;
