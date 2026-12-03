const express = require('express');
const db = require('../database');
const { sanitizeString } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { verifyToken, optionalAuth, requireManagement, requireExecutive } = require('../middleware/auth');

const router = express.Router();

// List all active divisions (public overview + members/stats if authenticated)
router.get('/', optionalAuth, (req, res) => {
  try {
    const divisions = req.permissions?.isOOS
      ? db.prepare('SELECT * FROM divisions WHERE is_active = 1 ORDER BY code ASC').all()
      : db.prepare("SELECT * FROM divisions WHERE is_active = 1 AND code != 'OOS' ORDER BY code ASC").all();
    const enriched = divisions.map(d => {
      let config = {};
      try { config = JSON.parse(d.config_json || '{}'); } catch {}
      const memberCount = db.prepare(`
        SELECT count(*) as c FROM employees
        WHERE division = ? AND status = 'Active' AND employee_id != 'SYS'
      `).get(d.code).c;
      const onDutyCount = db.prepare(`
        SELECT count(*) as c FROM employees
        WHERE division = ? AND is_on_duty = 1
      `).get(d.code).c;
      return { ...d, config, memberCount, onDutyCount };
    });
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get single division details, members, announcements, documents, and stats
router.get('/:code', verifyToken, (req, res) => {
  try {
    const code = req.params.code.toUpperCase();
    const div = db.prepare('SELECT * FROM divisions WHERE code = ?').get(code);
    if (!div) return res.status(404).json({ error: 'Division not found' });

    if (code === 'OOS' && !req.permissions?.isOOS) {
      return res.status(403).json({ error: 'OOS division internal page requires OOS authorization.' });
    }

    let config = {};
    try { config = JSON.parse(div.config_json || '{}'); } catch {}

    const members = db.prepare(`
      SELECT id, employee_id, display_name, rank, callsign, status, is_on_duty, total_hours, weekly_hours
      FROM employees
      WHERE division = ? AND employee_id != 'SYS'
      ORDER BY is_on_duty DESC, display_name ASC
    `).all(code);

    const announcements = db.prepare(`
      SELECT * FROM announcements WHERE division_code = ? ORDER BY created_at DESC LIMIT 20
    `).all(code);

    const documents = db.prepare(`
      SELECT * FROM documents WHERE division_code = ? ORDER BY created_at DESC
    `).all(code);

    const activity = db.prepare(`
      SELECT a.* FROM audit_logs a
      JOIN employees e ON a.target_employee_id = e.id OR a.actor_id = e.id
      WHERE e.division = ?
      ORDER BY a.created_at DESC LIMIT 25
    `).all(code);

    res.json({
      division: { ...div, config },
      members,
      announcements,
      documents,
      activity,
      stats: {
        totalMembers: members.length,
        activeMembers: members.filter(m => m.status === 'Active').length,
        onDutyMembers: members.filter(m => m.is_on_duty).length,
        totalHours: Number(members.reduce((sum, m) => sum + (m.total_hours || 0), 0).toFixed(2))
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update configurable division settings/forms/procedures (Management/Executive)
router.patch('/:code', verifyToken, requireManagement, (req, res) => {
  try {
    const code = req.params.code.toUpperCase();
    const div = db.prepare('SELECT * FROM divisions WHERE code = ?').get(code);
    if (!div) return res.status(404).json({ error: 'Division not found' });

    if (code === 'OOS' && !req.permissions?.isOOSLead) {
      return res.status(403).json({ error: 'Only OOS Lead Agent or Department Oversight can edit OOS division settings.' });
    }

    const { description, leadership_text, can_clock_in, config } = req.body;
    const nextConfig = config ? JSON.stringify(config) : div.config_json;

    db.prepare(`
      UPDATE divisions
      SET description = COALESCE(?, description),
          leadership_text = COALESCE(?, leadership_text),
          can_clock_in = COALESCE(?, can_clock_in),
          config_json = ?
      WHERE code = ?
    `).run(
      description ? sanitizeString(description, 2000) : null,
      leadership_text ? sanitizeString(leadership_text, 500) : null,
      typeof can_clock_in !== 'undefined' ? (can_clock_in ? 1 : 0) : null,
      nextConfig,
      code
    );

    logAudit({
      actionType: 'DIVISION_CONFIG_UPDATED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user?.discord_id,
      actorName: req.employee?.display_name || 'Management',
      relatedRecordId: code,
      newValue: { description, leadership_text, can_clock_in },
      source: 'website'
    });

    res.json({ division: db.prepare('SELECT * FROM divisions WHERE code = ?').get(code) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
