const express = require('express');
const db = require('../database');
const { sanitizeString, generateId } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { broadcast } = require('../services/realtime');
const {
  verifyBotOrToken,
  requireManagement,
  requireInternalOrManagement
} = require('../middleware/auth');

const router = express.Router();
const PRIORITY_LEVELS = ['Low', 'Normal', 'High', 'Urgent'];

function generateTicketId() {
  return `TKT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function getActorDiscordId(req) {
  return req.botActorDiscordId || req.user?.discord_id || req.employee?.discord_id || null;
}

function getActorName(req) {
  return req.employee?.display_name || req.user?.discord_username || req.user?.username || 'Bot Service';
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function canViewTicket(req, ticket) {
  if (req.isBotRequest || req.permissions?.isExecutive) return true;
  if (String(ticket.type).toLowerCase() === 'oos') {
    return Boolean(req.permissions?.isOOS);
  }
  if (req.permissions?.isManagement) return true;
  const actorDiscord = getActorDiscordId(req);
  return Boolean(actorDiscord && ticket.discord_id === actorDiscord);
}

function canManageTicket(req, ticket) {
  if (req.isBotRequest || req.permissions?.isExecutive) return true;
  if (String(ticket.type).toLowerCase() === 'oos') {
    return Boolean(req.permissions?.isOOS);
  }
  return Boolean(req.permissions?.isManagement);
}

// GET /api/tickets/categories - list configurable ticket categories
router.get('/categories', verifyBotOrToken, (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM ticket_categories ORDER BY sort_order ASC, code ASC').all();
    res.json(rows.map(r => ({
      ...r,
      assignedRoles: JSON.parse(r.assigned_roles_json || '[]'),
      formFields: JSON.parse(r.form_fields_json || '[]')
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/tickets/categories/:code - configure ticket category
router.put('/categories/:code', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const code = sanitizeString(req.params.code, 40).toLowerCase();
    const { name, description, embedColor, defaultPriority, assignedRoles, categoryChannelId, isActive, restrictedToOos } = req.body || {};
    const existing = db.prepare('SELECT * FROM ticket_categories WHERE code = ?').get(code);
    if (!existing) return res.status(404).json({ error: 'Ticket category not found' });

    db.prepare(`
      UPDATE ticket_categories SET
        name = COALESCE(?, name),
        description = COALESCE(?, description),
        embed_color = COALESCE(?, embed_color),
        default_priority = COALESCE(?, default_priority),
        assigned_roles_json = COALESCE(?, assigned_roles_json),
        category_channel_id = COALESCE(?, category_channel_id),
        restricted_to_oos = COALESCE(?, restricted_to_oos),
        is_active = COALESCE(?, is_active),
        updated_at = CURRENT_TIMESTAMP
      WHERE code = ?
    `).run(
      name ?? null,
      description ?? null,
      embedColor ?? null,
      defaultPriority ?? null,
      assignedRoles ? JSON.stringify(assignedRoles) : null,
      categoryChannelId ?? null,
      typeof restrictedToOos !== 'undefined' ? (restrictedToOos ? 1 : 0) : null,
      typeof isActive !== 'undefined' ? (isActive ? 1 : 0) : null,
      code
    );

    logAudit({
      actionType: 'TICKET_CATEGORY_UPDATED',
      actorId: req.employee?.id || null,
      actorName: getActorName(req),
      relatedRecordId: code,
      source: req.authSource || 'website'
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/tickets/analytics - ticket analytics dashboard
router.get('/analytics', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  try {
    const { startDate, endDate, category, priority, status, staff } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    if (startDate) { where += ' AND date(created_at) >= date(?)'; params.push(startDate); }
    if (endDate) { where += ' AND date(created_at) <= date(?)'; params.push(endDate); }
    if (category) { where += ' AND type = ?'; params.push(category); }
    if (priority) { where += ' AND priority = ?'; params.push(priority); }
    if (status) { where += ' AND status = ?'; params.push(status); }
    if (staff) { where += ' AND claimed_by = ?'; params.push(staff); }

    if (!req.isBotRequest && !req.permissions?.isOOS && !req.permissions?.isExecutive) {
      where += ` AND lower(type) != 'oos'`;
    }

    const rows = db.prepare(`SELECT * FROM tickets ${where}`).all(...params);
    const total = rows.length;
    const open = rows.filter(r => r.status !== 'closed').length;
    const closed = rows.filter(r => r.status === 'closed').length;
    const urgent = rows.filter(r => r.priority === 'Urgent').length;
    const high = rows.filter(r => r.priority === 'High').length;
    const unclaimed = rows.filter(r => r.status === 'open' && !r.claimed_by).length;
    const escalated = rows.filter(r => r.escalated === 1).length;
    const reopened = rows.filter(r => (r.reopened_count || 0) > 0).length;

    const byCategoryMap = new Map();
    const byStaffMap = new Map();
    let totalResMins = 0;
    let resCount = 0;

    for (const r of rows) {
      byCategoryMap.set(r.type, (byCategoryMap.get(r.type) || 0) + 1);
      if (r.claimed_by) byStaffMap.set(r.claimed_by, (byStaffMap.get(r.claimed_by) || 0) + 1);
      if (r.closed_at && r.created_at) {
        const cMs = new Date(r.created_at.endsWith('Z') ? r.created_at : r.created_at + 'Z').getTime();
        const eMs = new Date(r.closed_at.endsWith('Z') ? r.closed_at : r.closed_at + 'Z').getTime();
        if (!Number.isNaN(cMs) && !Number.isNaN(eMs) && eMs >= cMs) {
          totalResMins += Math.round((eMs - cMs) / 60000);
          resCount++;
        }
      }
    }

    res.json({
      totals: {
        total,
        open,
        closed,
        urgent,
        high,
        unclaimed,
        escalated,
        reopened,
        avgResolutionMinutes: resCount ? Math.round(totalResMins / resCount) : 0
      },
      byCategory: Array.from(byCategoryMap.entries()).map(([name, count]) => ({ name, count })),
      byStaff: Array.from(byStaffMap.entries()).map(([discordId, count]) => ({ discordId, count }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/tickets - list tickets (bot or website)
router.get('/', verifyBotOrToken, (req, res) => {
  try {
    const { status, type, priority, discordId, q, limit = '100', offset = '0' } = req.query;
    let sql = 'SELECT * FROM tickets';
    const params = [];
    const clauses = [];

    if (!req.isBotRequest && !req.permissions?.isManagement && !req.permissions?.isExecutive) {
      const selfId = getActorDiscordId(req);
      if (!selfId) return res.status(403).json({ error: 'Authentication required' });
      clauses.push('discord_id = ?');
      params.push(selfId);
    } else if (!req.isBotRequest && !req.permissions?.isOOS && !req.permissions?.isExecutive) {
      clauses.push(`lower(type) != 'oos'`);
    }

    if (status) { clauses.push('status = ?'); params.push(status); }
    if (type) { clauses.push('type = ?'); params.push(type); }
    if (priority) { clauses.push('priority = ?'); params.push(priority); }
    if (discordId) { clauses.push('discord_id = ?'); params.push(discordId); }
    if (q) {
      clauses.push('(lower(ticket_id) LIKE ? OR lower(subject) LIKE ? OR lower(discord_username) LIKE ? OR lower(COALESCE(issue_desc, \'\')) LIKE ?)');
      const like = `%${String(q).toLowerCase()}%`;
      params.push(like, like, like, like);
    }

    if (clauses.length) sql += ' WHERE ' + clauses.join(' AND ');
    sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit, 10) || 100, parseInt(offset, 10) || 0);
    const rows = db.prepare(sql).all(...params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/tickets/:ticketId
router.get('/:ticketId', verifyBotOrToken, (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId);
    if (!row) return res.status(404).json({ error: 'Ticket not found' });
    if (!canViewTicket(req, row)) return res.status(403).json({ error: 'Unauthorized to view this ticket' });

    const notes = canManageTicket(req, row)
      ? db.prepare('SELECT * FROM ticket_notes WHERE ticket_id = ? ORDER BY created_at ASC').all(row.ticket_id)
      : [];
    const transcripts = db.prepare('SELECT transcript_id, ticket_id, generated_by, format, message_count, created_at FROM ticket_transcripts WHERE ticket_id = ? ORDER BY created_at DESC').all(row.ticket_id);

    res.json({ ...row, notes, transcripts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/tickets - create a ticket (with duplicate prevention)
router.post('/', verifyBotOrToken, (req, res) => {
  try {
    const {
      discordId, discordUsername, subject, type = 'general', priority = 'Normal',
      robloxUser, robloxId, dotBadge, issueDesc, aiSummary,
      triageReason, triageIndicators, channelId, messageId, guildId, allowDuplicate = false, category
    } = req.body || {};

    if (!discordId || !subject) {
      return res.status(400).json({ error: 'discordId and subject are required.' });
    }

    // Check duplicate active ticket in same category
    if (!allowDuplicate) {
      const dup = db.prepare(`
        SELECT ticket_id, channel_id FROM tickets
        WHERE discord_id = ? AND type = ? AND status IN ('open', 'claimed')
        ORDER BY created_at DESC LIMIT 1
      `).get(String(discordId), String(type));
      if (dup) {
        return res.status(409).json({
          error: `You already have an active ${type} ticket (${dup.ticket_id}). Please use or close that ticket first.`,
          existingTicketId: dup.ticket_id,
          channelId: dup.channel_id
        });
      }
    }

    const ticketId = generateTicketId();
    const actorDiscordId = getActorDiscordId(req);
    const validPriority = PRIORITY_LEVELS.includes(priority) ? priority : 'Normal';

    db.prepare(`
      INSERT INTO tickets (
        ticket_id, discord_id, discord_username, subject, type, priority,
        roblox_user, roblox_id, dot_badge, issue_desc, ai_summary,
        triage_reason, triage_indicators, triage_classified_at,
        channel_id, message_id, guild_id, last_activity_at, created_at, category
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?)
    `).run(
      ticketId,
      String(discordId),
      sanitizeString(discordUsername || req.user?.username || 'Unknown', 80),
      sanitizeString(subject, 200),
      sanitizeString(type, 40),
      validPriority,
      robloxUser ? sanitizeString(robloxUser, 80) : null,
      robloxId ? sanitizeString(robloxId, 120) : null,
      dotBadge ? sanitizeString(dotBadge, 60) : null,
      issueDesc ? sanitizeString(issueDesc, 4000) : null,
      aiSummary ? sanitizeString(aiSummary, 500) : null,
      triageReason ? sanitizeString(triageReason, 500) : null,
      JSON.stringify(Array.isArray(triageIndicators) ? triageIndicators : []),
      channelId || null,
      messageId || null,
      guildId || null,
      category ? sanitizeString(category, 50) : null
    );

    logAudit({
      actionType: 'TICKET_CREATE',
      actorId: req.employee?.id || null,
      actorDiscordId: actorDiscordId,
      actorName: getActorName(req),
      relatedRecordId: ticketId,
      newValue: { type, priority: validPriority, discordId },
      source: req.authSource || 'discord'
    });

    createNotification({
      targetRole: String(type).toLowerCase() === 'oos' ? 'OOS' : 'Management',
      category: 'ticket',
      title: `New ${validPriority} Ticket (${ticketId})`,
      message: `${discordUsername || discordId}: ${subject}`,
      link: '/portal/tickets'
    });

    broadcast('tickets:updated', { action: 'created', ticketId, priority: validPriority, type });
    res.status(201).json({
      ticketId,
      ticket_id: ticketId,
      status: 'open',
      discord_id: String(discordId),
      type,
      priority: validPriority,
      category: category || null,
      aiSummary: aiSummary || null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/tickets/:ticketId/claim
router.patch('/:ticketId/claim', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  try {
    const ticket = db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    if (!canManageTicket(req, ticket)) return res.status(403).json({ error: 'Unauthorized' });
    if (ticket.status !== 'open') return res.status(400).json({ error: `Ticket is already ${ticket.status}.` });

    const actorDiscordId = getActorDiscordId(req) || 'staff';
    db.prepare(`
      UPDATE tickets
      SET status = 'claimed', claimed_by = ?, first_response_at = COALESCE(first_response_at, CURRENT_TIMESTAMP), last_activity_at = CURRENT_TIMESTAMP
      WHERE ticket_id = ?
    `).run(actorDiscordId, req.params.ticketId);

    logAudit({
      actionType: 'TICKET_CLAIM',
      actorId: req.employee?.id || null,
      actorDiscordId,
      actorName: getActorName(req),
      relatedRecordId: req.params.ticketId,
      source: req.authSource || 'discord'
    });

    broadcast('tickets:updated', { action: 'claimed', ticketId: req.params.ticketId });
    res.json({ ticketId: req.params.ticketId, status: 'claimed', claimedBy: actorDiscordId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/tickets/:ticketId/unclaim
router.patch('/:ticketId/unclaim', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  try {
    const ticket = db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    if (!canManageTicket(req, ticket)) return res.status(403).json({ error: 'Unauthorized' });
    if (ticket.status === 'closed') return res.status(400).json({ error: 'Cannot unclaim a closed ticket.' });

    db.prepare(`UPDATE tickets SET status = 'open', claimed_by = NULL, last_activity_at = CURRENT_TIMESTAMP WHERE ticket_id = ?`).run(req.params.ticketId);

    logAudit({
      actionType: 'TICKET_UNCLAIM',
      actorId: req.employee?.id || null,
      actorDiscordId: getActorDiscordId(req),
      actorName: getActorName(req),
      relatedRecordId: req.params.ticketId,
      source: req.authSource || 'discord'
    });

    broadcast('tickets:updated', { action: 'unclaimed', ticketId: req.params.ticketId });
    res.json({ ticketId: req.params.ticketId, status: 'open', claimedBy: null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/tickets/:ticketId/close
router.patch('/:ticketId/close', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  try {
    const ticket = db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    if (!canManageTicket(req, ticket)) return res.status(403).json({ error: 'Unauthorized' });
    if (ticket.status === 'closed') return res.status(400).json({ error: 'Ticket is already closed.' });

    const actorDiscordId = getActorDiscordId(req);
    const reason = sanitizeString(req.body?.reason || 'Resolved by staff', 500);

    db.prepare(`
      UPDATE tickets SET status = 'closed', closed_by = ?, close_reason = ?, closed_at = CURRENT_TIMESTAMP, last_activity_at = CURRENT_TIMESTAMP
      WHERE ticket_id = ?
    `).run(actorDiscordId, reason, req.params.ticketId);

    logAudit({
      actionType: 'TICKET_CLOSE',
      actorId: req.employee?.id || null,
      actorDiscordId,
      actorName: getActorName(req),
      relatedRecordId: req.params.ticketId,
      reason,
      source: req.authSource || 'discord'
    });

    broadcast('tickets:updated', { action: 'closed', ticketId: req.params.ticketId });
    res.json({ ticketId: req.params.ticketId, status: 'closed', closedBy: actorDiscordId, reason });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/tickets/:ticketId/reopen
router.patch('/:ticketId/reopen', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  try {
    const ticket = db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    if (!canManageTicket(req, ticket)) return res.status(403).json({ error: 'Unauthorized' });
    if (ticket.status !== 'closed') return res.status(400).json({ error: 'Ticket is not closed.' });

    const nextStatus = ticket.claimed_by ? 'claimed' : 'open';
    db.prepare(`
      UPDATE tickets
      SET status = ?, closed_at = NULL, reopened_count = COALESCE(reopened_count, 0) + 1, last_activity_at = CURRENT_TIMESTAMP
      WHERE ticket_id = ?
    `).run(nextStatus, req.params.ticketId);

    logAudit({
      actionType: 'TICKET_REOPEN',
      actorId: req.employee?.id || null,
      actorDiscordId: getActorDiscordId(req),
      actorName: getActorName(req),
      relatedRecordId: req.params.ticketId,
      source: req.authSource || 'discord'
    });

    broadcast('tickets:updated', { action: 'reopened', ticketId: req.params.ticketId });
    res.json({ ticketId: req.params.ticketId, status: nextStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/tickets/:ticketId/notes - internal staff notes
router.post('/:ticketId/notes', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  try {
    const ticket = db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    if (!canManageTicket(req, ticket)) return res.status(403).json({ error: 'Unauthorized' });

    const content = sanitizeString(req.body?.content || '', 2000);
    if (!content) return res.status(400).json({ error: 'Note content is required.' });

    const noteId = generateId('TKN');
    db.prepare(`
      INSERT INTO ticket_notes (note_id, ticket_id, author_discord_id, author_name, content, is_internal)
      VALUES (?, ?, ?, ?, ?, 1)
    `).run(noteId, ticket.ticket_id, getActorDiscordId(req), getActorName(req), content);

    db.prepare(`UPDATE tickets SET last_activity_at = CURRENT_TIMESTAMP WHERE ticket_id = ?`).run(ticket.ticket_id);

    logAudit({
      actionType: 'TICKET_NOTE_ADDED',
      actorId: req.employee?.id || null,
      actorDiscordId: getActorDiscordId(req),
      actorName: getActorName(req),
      relatedRecordId: ticket.ticket_id,
      source: req.authSource || 'website'
    });

    res.status(201).json({ noteId, ticketId: ticket.ticket_id, authorName: getActorName(req), content });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/tickets/:ticketId/transcript - generate & store HTML + TXT transcript
router.post('/:ticketId/transcript', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  try {
    const ticket = db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    if (!canManageTicket(req, ticket)) return res.status(403).json({ error: 'Unauthorized' });

    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const notes = db.prepare('SELECT * FROM ticket_notes WHERE ticket_id = ? ORDER BY created_at ASC').all(ticket.ticket_id);
    const transcriptId = generateId('TRN');

    const lines = [
      `LAKEVIEW CITY DEPARTMENT OF TRANSPORTATION — TICKET TRANSCRIPT`,
      `Ticket ID: ${ticket.ticket_id}`,
      `Category: ${ticket.type} | Priority: ${ticket.priority} | Status: ${ticket.status}`,
      `Opened By: ${ticket.discord_username} (${ticket.discord_id})`,
      `Roblox: ${ticket.roblox_user || 'N/A'} (${ticket.roblox_id || 'N/A'}) | Badge/CDL: ${ticket.dot_badge || 'N/A'}`,
      `Claimed By: ${ticket.claimed_by || 'Unclaimed'}`,
      `Opened: ${ticket.created_at} | Closed: ${ticket.closed_at || 'Still Open'}`,
      `Close Reason: ${ticket.close_reason || 'N/A'}`,
      `Issue: ${ticket.issue_desc || 'N/A'}`,
      `------------------------------------------------------------`,
      `MESSAGES (${messages.length}):`,
      ...messages.map(m => `[${m.timestamp || ''}] ${m.author || 'User'}: ${m.content || ''}${m.attachments?.length ? ` [Attachments: ${m.attachments.join(', ')}]` : ''}`),
      `------------------------------------------------------------`,
      `INTERNAL STAFF NOTES (${notes.length}):`,
      ...notes.map(n => `[${n.created_at}] ${n.author_name}: ${n.content}`)
    ];
    const textContent = lines.join('\n');

    const htmlContent = `<!doctype html><html><head><meta charset="utf-8"><title>Transcript ${escapeHtml(ticket.ticket_id)}</title>
<style>body{font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;max-width:900px;margin:auto}
.hdr{background:#0f2744;color:#fff;padding:18px 24px;border-bottom:4px solid #d97706;border-radius:8px 8px 0 0}
.box{background:#fff;border:1px solid #e2e8f0;padding:18px;border-radius:0 0 8px 8px}
.msg{padding:8px 12px;border-bottom:1px solid #f1f5f9}.note{background:#fef3c7;padding:8px 12px;margin-top:8px;border-radius:4px}</style></head>
<body><div class="hdr"><h2>Lakeview DOT — Support Ticket Transcript (${escapeHtml(ticket.ticket_id)})</h2>
<p>Category: ${escapeHtml(ticket.type)} | Priority: ${escapeHtml(ticket.priority)} | Status: ${escapeHtml(ticket.status)}</p></div>
<div class="box"><p><strong>Creator:</strong> ${escapeHtml(ticket.discord_username)} (${escapeHtml(ticket.discord_id)})</p>
<p><strong>Roblox:</strong> ${escapeHtml(ticket.roblox_user || 'N/A')} (${escapeHtml(ticket.roblox_id || 'N/A')}) | <strong>DOT Badge:</strong> ${escapeHtml(ticket.dot_badge || 'N/A')}</p>
<p><strong>Issue:</strong> ${escapeHtml(ticket.issue_desc || '')}</p><hr/>
<h3>Messages (${messages.length})</h3>
${messages.map(m => `<div class="msg"><strong>${escapeHtml(m.author || 'User')}</strong> <small>${escapeHtml(m.timestamp || '')}</small><div>${escapeHtml(m.content || '')}</div></div>`).join('')}
<h3>Internal Staff Notes (${notes.length})</h3>
${notes.map(n => `<div class="note"><strong>${escapeHtml(n.author_name)}</strong> <small>${escapeHtml(n.created_at)}</small><div>${escapeHtml(n.content)}</div></div>`).join('')}
</div></body></html>`;

    db.prepare(`
      INSERT INTO ticket_transcripts (transcript_id, ticket_id, generated_by, format, text_content, html_content, message_count)
      VALUES (?, ?, ?, 'html', ?, ?, ?)
    `).run(transcriptId, ticket.ticket_id, getActorName(req), textContent, htmlContent, messages.length);

    logAudit({
      actionType: 'TICKET_TRANSCRIPT_CREATED',
      actorId: req.employee?.id || null,
      actorDiscordId: getActorDiscordId(req),
      actorName: getActorName(req),
      relatedRecordId: ticket.ticket_id,
      source: req.authSource || 'discord'
    });

    res.status(201).json({ transcriptId, ticketId: ticket.ticket_id, messageCount: messages.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/tickets/:ticketId/transcript - retrieve latest transcript (sanitized for non-staff)
router.get('/:ticketId/transcript', verifyBotOrToken, (req, res) => {
  try {
    const ticket = db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    if (!canViewTicket(req, ticket)) return res.status(403).json({ error: 'Unauthorized' });

    const row = db.prepare('SELECT * FROM ticket_transcripts WHERE ticket_id = ? ORDER BY created_at DESC LIMIT 1').get(ticket.ticket_id);
    if (!row) return res.status(404).json({ error: 'No transcript generated yet for this ticket.' });

    const isStaff = canManageTicket(req, ticket);
    let textOut = row.text_content;
    let htmlOut = row.html_content;
    if (!isStaff) {
      // Never expose internal staff notes to ordinary ticket openers
      textOut = textOut.split('INTERNAL STAFF NOTES')[0];
      htmlOut = htmlOut.replace(/<h3>Internal Staff Notes[\s\S]*<\/div><\/body>/, '</div></body>');
    }

    const fmt = req.query.format || 'json';
    if (fmt === 'html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(htmlOut);
    }
    if (fmt === 'txt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.send(textOut);
    }
    res.json({ ...row, text_content: textOut, html_content: htmlOut });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/tickets/:ticketId - update ticket fields (priority, escalation, channelId, etc.)
router.patch('/:ticketId', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  try {
    const ticket = db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    if (!canManageTicket(req, ticket)) return res.status(403).json({ error: 'Unauthorized' });

    const { subject, type, priority, robloxUser, robloxId, dotBadge, issueDesc, aiSummary, status, escalated, assignedStaff, channelId, messageId, guildId, claimedBy } = req.body || {};
    const updates = [];
    const params = [];

    if (subject !== undefined) { updates.push('subject = ?'); params.push(subject); }
    if (type !== undefined) { updates.push('type = ?'); params.push(type); }
    if (priority !== undefined) {
      if (!PRIORITY_LEVELS.includes(priority)) return res.status(400).json({ error: 'Invalid priority level.' });
      updates.push('priority = ?', 'triage_human_modified = 1');
      params.push(priority);
    }
    if (robloxUser !== undefined) { updates.push('roblox_user = ?'); params.push(robloxUser); }
    if (robloxId !== undefined) { updates.push('roblox_id = ?'); params.push(robloxId); }
    if (dotBadge !== undefined) { updates.push('dot_badge = ?'); params.push(dotBadge); }
    if (issueDesc !== undefined) { updates.push('issue_desc = ?'); params.push(issueDesc); }
    if (aiSummary !== undefined) { updates.push('ai_summary = ?'); params.push(aiSummary); }
    if (escalated !== undefined) { updates.push('escalated = ?'); params.push(escalated ? 1 : 0); }
    if (assignedStaff !== undefined) { updates.push('assigned_staff_json = ?'); params.push(JSON.stringify(assignedStaff)); }
    if (channelId !== undefined) { updates.push('channel_id = ?'); params.push(channelId); }
    if (messageId !== undefined) { updates.push('message_id = ?'); params.push(messageId); }
    if (guildId !== undefined) { updates.push('guild_id = ?'); params.push(guildId); }
    if (claimedBy !== undefined) { updates.push('claimed_by = ?'); params.push(claimedBy); }
    if (status !== undefined) {
      if (!['open', 'claimed', 'closed'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
      updates.push('status = ?');
      params.push(status);
      if (status === 'closed') updates.push('closed_at = CURRENT_TIMESTAMP');
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update.' });

    updates.push('last_activity_at = CURRENT_TIMESTAMP');
    params.push(req.params.ticketId);
    db.prepare(`UPDATE tickets SET ${updates.join(', ')} WHERE ticket_id = ?`).run(...params);

    broadcast('tickets:updated', { action: 'updated', ticketId: req.params.ticketId });
    res.json(db.prepare('SELECT * FROM tickets WHERE ticket_id = ?').get(req.params.ticketId));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
