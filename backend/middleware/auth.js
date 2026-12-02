const jwt = require('jsonwebtoken');
const db = require('../database');

const INTERNAL_KEY = process.env.INTERNAL_API_KEY || process.env.JWT_SECRET || 'lakeview-dot-internal';

function computePermissions(user, employee) {
  const rankName = employee?.rank || '';
  const rankRow = rankName ? db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(rankName) : null;
  const rankLevel = rankRow?.level || 0;

  const memberships = employee
    ? db.prepare('SELECT division_code, role_in_division FROM employee_division_memberships WHERE employee_id = ?').all(employee.id)
    : [];
  const divSet = new Set(memberships.map(m => m.division_code));
  if (employee?.division) divSet.add(employee.division);

  const isDirector = Boolean(user?.is_director || employee?.is_director || rankName === 'Director');
  const isDeputy = Boolean(employee?.is_deputy || rankName === 'Deputy Director');
  const isExecutive = Boolean(user?.is_executive || user?.is_admin || employee?.is_executive || rankRow?.is_executive || isDeputy || isDirector);
  const isManagement = Boolean(employee?.is_management || rankRow?.is_management || isExecutive);
  const isOOS = Boolean(employee?.is_oos || divSet.has('OOS') || isDeputy || isDirector || user?.is_admin);
  const isFTO = Boolean(employee?.is_fto || divSet.has('FTO') || isManagement);
  const isOOSLead = Boolean(employee?.oos_role === 'Lead Agent' || isDeputy || isDirector || user?.is_admin);
  const isOOSSupervisor = Boolean(employee?.oos_role === 'Supervisor' || employee?.oos_role === 'Lead Agent' || isOOSLead);

  return {
    rankLevel,
    divisions: Array.from(divSet),
    isEmployee: Boolean(employee && !['Terminated', 'Blacklisted'].includes(employee.status)),
    isManagement,
    isExecutive,
    isDeputy,
    isDirector,
    isAdmin: Boolean(user?.is_admin || isDirector),
    isOOS,
    isOOSSupervisor,
    isOOSLead,
    isFTO
  };
}

function loadActorByUserId(userId) {
  const user = db.prepare('SELECT id, discord_id, discord_username, discord_avatar, username, email, is_admin, is_director, is_executive, is_active, last_login, created_at FROM users WHERE id = ?').get(userId);
  if (!user || !user.is_active) return null;
  const employee = db.prepare('SELECT * FROM employees WHERE user_id = ? OR (discord_id IS NOT NULL AND discord_id = ?)').get(user.id, user.discord_id || '') || null;
  const permissions = computePermissions(user, employee);
  return { user, employee, permissions };
}

function loadActorByDiscordId(discordId) {
  if (!discordId) return null;
  const user = db.prepare('SELECT id, discord_id, discord_username, discord_avatar, username, email, is_admin, is_director, is_executive, is_active, last_login, created_at FROM users WHERE discord_id = ?').get(discordId) || null;
  const employee = db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(discordId) || null;
  if (!user && !employee) return null;
  const permissions = computePermissions(user, employee);
  return { user, employee, permissions };
}

function verifyToken(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    const token = auth.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const actor = loadActorByUserId(decoded.userId);
    if (!actor) return res.status(401).json({ error: 'Account inactive or not found' });
    req.user = actor.user;
    req.employee = actor.employee;
    req.permissions = actor.permissions;
    req.authSource = 'website';
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function optionalAuth(req, res, next) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    try {
      const token = auth.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const actor = loadActorByUserId(decoded.userId);
      if (actor) {
        req.user = actor.user;
        req.employee = actor.employee;
        req.permissions = actor.permissions;
      }
    } catch {}
  }
  next();
}

function verifyBotOrToken(req, res, next) {
  const internalKey = req.headers['x-internal-key'];
  if (internalKey && internalKey === INTERNAL_KEY) {
    const actorDiscordId = req.headers['x-actor-discord-id'] || req.body?.actorDiscordId || req.body?.discordId;
    const actor = actorDiscordId ? loadActorByDiscordId(actorDiscordId) : null;
    req.isBotRequest = true;
    req.user = actor?.user || null;
    req.employee = actor?.employee || null;
    req.permissions = actor?.permissions || computePermissions(null, null);
    req.authSource = 'discord';
    return next();
  }
  return verifyToken(req, res, next);
}

function requireEmployee(req, res, next) {
  if (!req.employee) {
    return res.status(403).json({ error: 'Active employee profile required' });
  }
  if (['Terminated', 'Blacklisted'].includes(req.employee.status)) {
    return res.status(403).json({ error: `Access denied: employee status is ${req.employee.status}` });
  }
  next();
}

function requireManagement(req, res, next) {
  if (!req.permissions?.isManagement) {
    return res.status(403).json({ error: 'Management authorization required' });
  }
  next();
}

function requireFTO(req, res, next) {
  if (!req.permissions?.isFTO) {
    return res.status(403).json({ error: 'Field Training Officer (FTO) authorization required' });
  }
  next();
}

function requireOOS(req, res, next) {
  if (!req.permissions?.isOOS) {
    return res.status(403).json({ error: 'Office of Standards (OOS) authorization required. Management does not automatically grant OOS access.' });
  }
  next();
}

function requireExecutive(req, res, next) {
  if (!req.permissions?.isExecutive) {
    return res.status(403).json({ error: 'Executive Command authorization required' });
  }
  next();
}

function requireDirector(req, res, next) {
  if (!req.permissions?.isDirector && !req.permissions?.isAdmin) {
    return res.status(403).json({ error: 'Director authorization required' });
  }
  next();
}

module.exports = {
  INTERNAL_KEY,
  computePermissions,
  loadActorByUserId,
  loadActorByDiscordId,
  verifyToken,
  optionalAuth,
  verifyBotOrToken,
  requireEmployee,
  requireManagement,
  requireFTO,
  requireOOS,
  requireExecutive,
  requireDirector
};
