const jwt = require('jsonwebtoken');
const db = require('../database');
const { computeOOSPermissions } = require('../utils/oosPermissions');
const { isConfiguredInternalApiKey, matchesAnyBotSecret } = require('../utils/internalApiKey');

function getValidInternalSecrets() {
  return [
    process.env.INTERNAL_API_KEY,
    process.env.INTERNAL_API_KEY_PREVIOUS,
    process.env.BOT_API_SECRET,
    process.env.BOT_API_SECRET_PREVIOUS
  ].filter(Boolean);
}

function getValidBotBearerSecrets() {
  return [
    process.env.BOT_API_SECRET,
    process.env.BOT_API_SECRET_PREVIOUS
  ].filter(Boolean);
}

function logFailedBotAuth(req, reason) {
  try {
    const { logAudit } = require('../utils/audit');
    logAudit({
      actionType: 'AUTH_FAILED',
      actorName: 'Unauthenticated Caller',
      reason,
      source: 'api',
      details: { path: req.originalUrl, method: req.method, ip: req.ip }
    });
  } catch {}
}

const INTERNAL_KEY = process.env.INTERNAL_API_KEY;
const DIVISION_CODES = ['HOD', 'FTO', 'OOS', 'COD', 'DCC', 'CCD'];
const DIVISION_ROLE_LEVEL = { Member: 1, Supervisor: 2, Director: 3 };

function getEffectiveDivisionMemberships(employee, isManagement, isExecutive) {
  const activeEmployee = employee &&
    !['Terminated', 'Blacklisted', 'Archived', 'Inactive'].includes(employee.status);
  if (employee && !activeEmployee && !isExecutive) return {};
  const memberships = employee
    ? db.prepare('SELECT division_code, role_in_division FROM employee_division_memberships WHERE employee_id = ?').all(employee.id)
    : [];
  const levels = new Map();
  const addMembership = (code, role = 'Member') => {
    const divisionCode = String(code || '').toUpperCase();
    if (!DIVISION_CODES.includes(divisionCode)) return;
    const normalizedRole = Object.prototype.hasOwnProperty.call(DIVISION_ROLE_LEVEL, role) ? role : 'Member';
    const currentRole = levels.get(divisionCode) || 'Member';
    if (DIVISION_ROLE_LEVEL[normalizedRole] > DIVISION_ROLE_LEVEL[currentRole]) {
      levels.set(divisionCode, normalizedRole);
    } else if (!levels.has(divisionCode)) {
      levels.set(divisionCode, normalizedRole);
    }
  };

  for (const membership of memberships) {
    addMembership(membership.division_code, membership.role_in_division);
  }
  if (employee?.division && !isManagement) addMembership(employee.division);
  if (employee?.is_oos) addMembership('OOS');
  if (employee?.is_fto) addMembership('FTO');
  if (isExecutive) {
    for (const code of DIVISION_CODES) {
      if (code !== 'OOS') addMembership(code);
    }
  }

  return Object.fromEntries(levels);
}

function computePermissions(user, employee) {
  const rankName = employee?.rank || '';
  const rankRow = rankName ? db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(rankName) : null;
  const rankLevel = rankRow?.level || 0;
  const activeEmployee = employee &&
    !['Terminated', 'Blacklisted', 'Archived', 'Inactive'].includes(employee.status);

  const isDirector = Boolean(user?.is_admin || (activeEmployee && (
    user?.is_director || employee?.is_director || rankName === 'Director'
  )) || (!employee && user?.is_director));
  const isDeputy = Boolean(activeEmployee && (employee?.is_deputy || rankName === 'Deputy Director'));
  const isExecutive = Boolean(user?.is_admin || (activeEmployee && (
    user?.is_executive || user?.is_director || employee?.is_executive ||
    rankRow?.is_executive || isDeputy || isDirector
  )) || (!employee && (user?.is_executive || user?.is_director)));
  const isManagement = Boolean(user?.is_admin || (rankName === 'Field Supervisor'
    ? isExecutive
    : Boolean(activeEmployee && (employee?.is_management || rankRow?.is_management || isExecutive))));
  const divisionRoles = getEffectiveDivisionMemberships(employee, isManagement, isExecutive);
  const oosPermissions = computeOOSPermissions(employee, divisionRoles, isExecutive);

  return {
    rankLevel,
    divisions: Object.keys(divisionRoles),
    divisionRoles,
    isEmployee: Boolean(activeEmployee),
    isManagement,
    isExecutive,
    isExecutiveBoard: isExecutive,
    isDeputy,
    isDirector,
    isAdmin: Boolean(user?.is_admin || isDirector),
    ...oosPermissions,
    isFTO: Boolean(divisionRoles.FTO)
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
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  const isBotKeyValid = Boolean(internalKey && matchesAnyBotSecret(internalKey, getValidInternalSecrets()));
  const isBotBearerValid = Boolean(bearerToken && matchesAnyBotSecret(bearerToken, getValidBotBearerSecrets()));

  if (isBotKeyValid || isBotBearerValid) {
    const actorDiscordId = req.headers['x-actor-discord-id'] || req.body?.actorDiscordId || req.body?.discordId;
    const actor = actorDiscordId ? loadActorByDiscordId(actorDiscordId) : null;
    req.isBotRequest = true;
    req.botActorDiscordId = req.headers['x-actor-discord-id'] || null;
    req.user = actor?.user || null;
    req.employee = actor?.employee || null;
    req.permissions = actor?.permissions || computePermissions(null, null);
    req.authSource = 'discord';
    return next();
  }

  if (internalKey) {
    logFailedBotAuth(req, 'Invalid internal API key');
    return res.status(401).json({ error: 'Invalid internal API key' });
  }

  return verifyToken(req, res, next);
}

function requireInternalKey(req, res, next) {
  const secrets = getValidInternalSecrets();
  if (!secrets.some(isConfiguredInternalApiKey)) {
    return res.status(503).json({ error: 'Internal API authentication is not configured.' });
  }
  const internalKey = req.headers['x-internal-key'];
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (!matchesAnyBotSecret(internalKey, secrets) && !matchesAnyBotSecret(bearerToken, getValidBotBearerSecrets())) {
    logFailedBotAuth(req, 'Internal service authentication failed');
    return res.status(401).json({ error: 'Internal service authentication required.' });
  }
  req.isBotRequest = true;
  req.authSource = 'internal';
  next();
}

function requireInternalOrManagement(req, res, next) {
  if (req.isBotRequest || req.permissions?.isManagement || req.permissions?.isExecutive || req.permissions?.isAdmin) {
    return next();
  }
  return res.status(403).json({ error: 'Internal service or management authorization required.' });
}

function requireManagementOrOOSMembership(req, res, next) {
  if (req.permissions?.isManagement) return next();
  const membershipFields = new Set(['is_oos', 'oos_role']);
  const fields = Object.keys(req.body || {});
  if (
    req.permissions?.isOOSLead &&
    fields.length > 0 &&
    fields.every((field) => membershipFields.has(field))
  ) {
    return next();
  }
  return res.status(403).json({ error: 'Management or authorized OOS leadership required.' });
}

function requireManagementOrOOSMemberCreate(req, res, next) {
  if (req.permissions?.isManagement) return next();
  const allowedFields = new Set(['displayName', 'discordId', 'discordUsername', 'division', 'isOos']);
  const fields = Object.keys(req.body || {});
  if (
    req.permissions?.isOOSLead &&
    req.body?.isOos === true &&
    String(req.body?.division || '').toUpperCase() === 'OOS' &&
    fields.length > 0 &&
    fields.every((field) => allowedFields.has(field))
  ) {
    return next();
  }
  return res.status(403).json({ error: 'Management or authorized OOS leadership creating an OOS-only membership is required.' });
}

function requireEmployee(req, res, next) {
  if (!req.employee) {
    return res.status(403).json({ error: 'Active employee profile required' });
  }
  if (['Terminated', 'Blacklisted', 'Archived', 'Inactive'].includes(req.employee.status)) {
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
  if (!req.permissions?.isOOS && !req.permissions?.isExecutive) {
    return res.status(403).json({ error: 'Office of Standards (OOS) authorization required. Management does not automatically grant OOS access.' });
  }
  next();
}

function requireOOSLead(req, res, next) {
  if (!req.permissions?.isOOSLead) {
    return res.status(403).json({ error: 'OOS Lead Agent or Department Oversight authorization required.' });
  }
  next();
}

function requireOOSLeadOrExecutive(req, res, next) {
  if (!req.permissions?.isOOSLead && !req.permissions?.isExecutive) {
    return res.status(403).json({ error: 'OOS Lead Agent or Executive Board authorization required.' });
  }
  next();
}

function requireActiveOOSInvestigator(req, res, next) {
  if (!req.permissions?.isOOS && !req.permissions?.isExecutive) {
    return res.status(403).json({ error: 'Office of Standards (OOS) authorization required.' });
  }
  const emp = req.employee;
  if (emp && emp.oos_role === 'Trainee Agent') {
    return res.status(403).json({ error: 'OOS Trainees are not authorized to access the main OOS investigator systems. Use the OOS Trainee Training Area.' });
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

function canAccessDivision(permissions, divisionCode) {
  return Boolean(permissions?.divisionRoles?.[String(divisionCode || '').toUpperCase()]);
}

function canManageDivision(permissions, divisionCode) {
  const code = String(divisionCode || '').toUpperCase();
  if (code === 'OOS') {
    return Boolean(permissions?.isOOS && (
      permissions?.isExecutive || permissions?.isOOSLead || permissions?.divisionRoles?.OOS === 'Director'
    ));
  }
  return Boolean(permissions?.isExecutive || permissions?.divisionRoles?.[code] === 'Director');
}

function requireDivision(divisionCode) {
  return (req, res, next) => {
    if (!canAccessDivision(req.permissions, divisionCode)) {
      return res.status(403).json({ error: `${divisionCode} division membership required.` });
    }
    next();
  };
}

function requireDivisionSupervisor(divisionCode) {
  return (req, res, next) => {
    const role = req.permissions?.divisionRoles?.[String(divisionCode || '').toUpperCase()];
    if (!['Supervisor', 'Director'].includes(role)) {
      return res.status(403).json({ error: `${divisionCode} supervisor authorization required.` });
    }
    next();
  };
}

function requireDivisionDirector(divisionCode) {
  return (req, res, next) => {
    if (!canManageDivision(req.permissions, divisionCode)) {
      return res.status(403).json({ error: `${divisionCode} director or Executive Board authorization required.` });
    }
    next();
  };
}

module.exports = {
  INTERNAL_KEY,
  DIVISION_CODES,
  computePermissions,
  getEffectiveDivisionMemberships,
  canAccessDivision,
  canManageDivision,
  loadActorByUserId,
  loadActorByDiscordId,
  verifyToken,
  optionalAuth,
  verifyBotOrToken,
  requireInternalKey,
  requireInternalOrManagement,
  requireManagementOrOOSMembership,
  requireManagementOrOOSMemberCreate,
  requireEmployee,
  requireManagement,
  requireFTO,
  requireOOS,
  requireOOSLead,
  requireOOSLeadOrExecutive,
  requireActiveOOSInvestigator,
  requireExecutive,
  requireDirector,
  requireDivision,
  requireDivisionSupervisor,
  requireDivisionDirector
};
