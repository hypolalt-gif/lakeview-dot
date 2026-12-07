const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('../database');
const { hashPassword, verifyPassword, generateId, sanitizeString } = require('../utils/security');
const { logAudit } = require('../utils/audit');
const { verifyToken, verifyBotOrToken, computePermissions, loadActorByUserId } = require('../middleware/auth');
const { serializeEmployee } = require('../utils/employeeVisibility');
const { isConfiguredInternalApiKey, internalApiKeyMatches } = require('../utils/internalApiKey');

const router = express.Router();

function validateDiscordOAuthConfig(env = process.env) {
  const clientId = typeof env.DISCORD_CLIENT_ID === 'string' ? env.DISCORD_CLIENT_ID.trim() : '';
  const clientSecret = typeof env.DISCORD_CLIENT_SECRET === 'string' ? env.DISCORD_CLIENT_SECRET.trim() : '';
  const redirectValue = typeof env.DISCORD_REDIRECT_URI === 'string' ? env.DISCORD_REDIRECT_URI.trim() : '';
  if (!clientId || !clientSecret || !redirectValue) {
    return { ok: false, error: 'Discord OAuth requires DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, and DISCORD_REDIRECT_URI.' };
  }
  if (!/^\d{15,22}$/.test(clientId)) {
    return { ok: false, error: 'DISCORD_CLIENT_ID must be a Discord application ID.' };
  }

  try {
    const redirect = new URL(redirectValue);
    const isLocalHttp = redirect.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname);
    if (
      (!isLocalHttp && redirect.protocol !== 'https:') ||
      redirect.username ||
      redirect.password ||
      redirect.hash
    ) {
      return { ok: false, error: 'DISCORD_REDIRECT_URI must be an HTTPS URL (or localhost HTTP during development), without credentials or a fragment.' };
    }
    return { ok: true, clientId, clientSecret, redirectUri: redirect.toString() };
  } catch {
    return { ok: false, error: 'DISCORD_REDIRECT_URI must be a valid absolute URL.' };
  }
}

function issueToken(user, employee) {
  return jwt.sign(
    {
      userId: user.id,
      discordId: user.discord_id || null,
      employeeId: employee?.id || null,
      isAdmin: Boolean(user.is_admin)
    },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

// Check whether initial Director setup is still needed
router.get('/setup-status', (req, res) => {
  const directorCount = db.prepare(`
    SELECT count(*) as c FROM users WHERE is_director = 1 AND password_hash IS NOT NULL
  `).get().c;
  const totalUsers = db.prepare(`SELECT count(*) as c FROM users`).get().c;
  res.json({
    needsInitialSetup: directorCount === 0,
    totalUsers,
    discordOAuthConfigured: validateDiscordOAuthConfig().ok
  });
});

// One-time initial Director account creation (only works when no passworded Director exists yet)
router.post('/setup-director', (req, res) => {
  try {
    const setupKey = process.env.INITIAL_DIRECTOR_SETUP_KEY;
    if (!isConfiguredInternalApiKey(setupKey)) {
      return res.status(503).json({ error: 'Initial Director setup is not securely configured on the backend.' });
    }
    if (!internalApiKeyMatches(req.body?.setupKey, setupKey)) {
      return res.status(403).json({ error: 'A valid one-time Director setup key is required.' });
    }

    const username = sanitizeString(req.body.username || 'hypol17', 64);
    const displayName = sanitizeString(req.body.displayName || 'hypol17', 80);
    const password = String(req.body.password || '');
    const discordId = sanitizeString(req.body.discordId || '', 32) || null;

    if (!username || password.length < 8) {
      return res.status(400).json({ error: 'Username and a password of at least 8 characters are required.' });
    }

    const passwordHash = hashPassword(password);

    const tx = db.transaction(() => {
      const existingDirector = db.prepare(`
        SELECT id FROM users WHERE is_director = 1 AND password_hash IS NOT NULL
      `).get();
      if (existingDirector) {
        const error = new Error('Initial Director account has already been configured.');
        error.statusCode = 403;
        throw error;
      }

      const userInsert = db.prepare(`
        INSERT INTO users (discord_id, discord_username, username, password_hash, is_admin, is_director, is_executive, is_active, last_login)
        VALUES (?, ?, ?, ?, 1, 1, 1, 1, CURRENT_TIMESTAMP)
      `).run(discordId, username, username.toLowerCase(), passwordHash);

      const userId = userInsert.lastInsertRowid;
      let employee = discordId ? db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(discordId) : null;

      if (!employee) {
        const empId = 'LVDOT-0001';
        const finalEmpId = db.prepare('SELECT id FROM employees WHERE employee_id = ?').get(empId)
          ? generateId('LVDOT')
          : empId;

        const empRes = db.prepare(`
          INSERT INTO employees (
            employee_id, user_id, discord_id, discord_username, display_name, callsign,
            rank, division, status, training_status, is_fto,
            is_management, is_executive, is_deputy, is_director
          ) VALUES (?, ?, ?, ?, ?, 'LV-01', 'Director', 'HOD', 'Active', 'Completed', 1, 1, 1, 0, 1)
        `).run(finalEmpId, userId, discordId, username, displayName);
        employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(empRes.lastInsertRowid);
      } else {
        db.prepare(`
          UPDATE employees SET user_id = ?, rank = 'Director', is_director = 1, is_executive = 1, is_management = 1
          WHERE id = ?
        `).run(userId, employee.id);
        employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(employee.id);
      }

      const user = db.prepare('SELECT id, discord_id, discord_username, discord_avatar, username, email, is_admin, is_director, is_executive, is_active FROM users WHERE id = ?').get(userId);
      return { user, employee };
    });

    const { user, employee } = tx();
    logAudit({
      actionType: 'DIRECTOR_INITIAL_SETUP',
      actorId: employee.id,
      actorDiscordId: user.discord_id,
      actorName: employee.display_name,
      targetEmployeeId: employee.id,
      source: 'website',
      details: { username: user.username }
    });

    const token = issueToken(user, employee);
    const permissions = computePermissions(user, employee);
    res.json({ token, user, employee: serializeEmployee(employee, 'executive'), permissions });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Standard Username / Password Login
router.post('/login', (req, res) => {
  try {
    const username = sanitizeString(req.body.username, 64).toLowerCase();
    const password = String(req.body.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const userRow = db.prepare('SELECT * FROM users WHERE lower(username) = ? OR lower(discord_username) = ?').get(username, username);
    if (!userRow || !userRow.password_hash || !verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }
    if (!userRow.is_active) {
      return res.status(403).json({ error: 'Account is disabled.' });
    }

    db.prepare('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?').run(userRow.id);
    const actor = loadActorByUserId(userRow.id);
    const token = issueToken(actor.user, actor.employee);

    logAudit({
      actionType: 'USER_LOGIN',
      actorId: actor.employee?.id || null,
      actorDiscordId: actor.user.discord_id,
      actorName: actor.employee?.display_name || actor.user.username || actor.user.discord_username,
      source: 'website',
      details: { method: 'password' }
    });

    res.json({
      token,
      user: actor.user,
      employee: serializeEmployee(actor.employee, actor.permissions.isExecutive ? 'executive' : 'self'),
      permissions: actor.permissions
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bot issues a short-lived one-time code for `/login` in Discord
router.post('/bot-login-code', verifyBotOrToken, (req, res) => {
  if (!req.isBotRequest) {
    return res.status(403).json({ error: 'Internal bot endpoint only' });
  }
  const { discordId, discordUsername, discordAvatar, roles } = req.body;
  if (!discordId) return res.status(400).json({ error: 'discordId required' });

  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  db.prepare(`
    INSERT INTO login_codes (code, discord_id, discord_username, discord_avatar, roles_json, expires_at, used)
    VALUES (?, ?, ?, ?, ?, datetime('now', '+10 minutes'), 0)
  `).run(code, discordId, discordUsername || 'DiscordUser', discordAvatar || null, JSON.stringify(roles || []));

  res.json({ code, expiresInMinutes: 10 });
});

// Exchange Discord Bot one-time login code for JWT
router.post('/exchange-code', (req, res) => {
  try {
    const code = sanitizeString(req.body.code, 16).toUpperCase();
    if (!code) return res.status(400).json({ error: 'Login code is required' });

    const row = db.prepare(`
      SELECT * FROM login_codes
      WHERE code = ? AND used = 0 AND datetime(expires_at) > datetime('now')
    `).get(code);

    if (!row) {
      return res.status(400).json({ error: 'Invalid or expired login code. Run /login in Discord to get a fresh one.' });
    }

    db.prepare('UPDATE login_codes SET used = 1 WHERE code = ?').run(code);

    let roleNames = [];
    try { roleNames = JSON.parse(row.roles_json || '[]'); } catch {}

    let user = db.prepare('SELECT * FROM users WHERE discord_id = ?').get(row.discord_id);
    const hasExec = roleNames.some(r => ['Executive', 'Director', 'Deputy Director', 'Chief of Operations'].includes(r));

    if (!user) {
      const insert = db.prepare(`
        INSERT INTO users (discord_id, discord_username, discord_avatar, username, is_executive, is_active, last_login)
        VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
      `).run(row.discord_id, row.discord_username, row.discord_avatar, row.discord_username?.toLowerCase(), hasExec ? 1 : 0);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(insert.lastInsertRowid);
    } else {
      db.prepare('UPDATE users SET discord_username = ?, discord_avatar = ?, last_login = CURRENT_TIMESTAMP WHERE id = ?')
        .run(row.discord_username, row.discord_avatar, user.id);
    }

    // Link existing employee if matching discord_id
    const emp = db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(row.discord_id);
    if (emp && !emp.user_id) {
      db.prepare('UPDATE employees SET user_id = ?, discord_username = ? WHERE id = ?').run(user.id, row.discord_username, emp.id);
    }

    const actor = loadActorByUserId(user.id);
    const token = issueToken(actor.user, actor.employee);

    logAudit({
      actionType: 'USER_LOGIN',
      actorId: actor.employee?.id || null,
      actorDiscordId: actor.user.discord_id,
      actorName: actor.employee?.display_name || actor.user.discord_username,
      source: 'discord',
      details: { method: 'bot-code' }
    });

    res.json({
      token,
      user: actor.user,
      employee: serializeEmployee(actor.employee, actor.permissions.isExecutive ? 'executive' : 'self'),
      permissions: actor.permissions
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Discord OAuth2 callback
router.post('/discord-callback', async (req, res) => {
  try {
    const { code, redirectUri } = req.body;
    const oauthConfig = validateDiscordOAuthConfig();
    if (!oauthConfig.ok) {
      return res.status(503).json({ error: 'Discord OAuth is not fully configured on the backend.' });
    }
    if (typeof code !== 'string' || !code.trim() || code.length > 2048) {
      return res.status(400).json({ error: 'A valid Discord OAuth code is required.' });
    }
    let requestedRedirectUri;
    try {
      requestedRedirectUri = new URL(redirectUri).toString();
    } catch {
      return res.status(400).json({ error: 'The Discord redirect URI is invalid.' });
    }
    if (requestedRedirectUri !== oauthConfig.redirectUri) {
      return res.status(400).json({ error: 'The Discord redirect URI does not match the backend configuration.' });
    }

    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: oauthConfig.clientId,
        client_secret: oauthConfig.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: oauthConfig.redirectUri
      })
    });

    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.status(401).json({ error: 'Discord rejected the OAuth code.' });
    }

    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    const userData = await userRes.json().catch(() => ({}));
    if (!userRes.ok || !/^\d{15,22}$/.test(String(userData.id || '')) || !userData.username) {
      return res.status(401).json({ error: 'Discord user authentication failed.' });
    }

    let user = db.prepare('SELECT * FROM users WHERE discord_id = ?').get(userData.id);
    if (!user) {
      const insert = db.prepare(`
        INSERT INTO users (discord_id, discord_username, discord_avatar, username, is_active, last_login)
        VALUES (?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
      `).run(userData.id, userData.username, userData.avatar, userData.username?.toLowerCase());
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(insert.lastInsertRowid);
    } else {
      db.prepare('UPDATE users SET discord_username = ?, discord_avatar = ?, last_login = CURRENT_TIMESTAMP WHERE id = ?')
        .run(userData.username, userData.avatar, user.id);
    }

    const emp = db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(userData.id);
    if (emp && !emp.user_id) {
      db.prepare('UPDATE employees SET user_id = ?, discord_username = ? WHERE id = ?').run(user.id, userData.username, emp.id);
    }

    const actor = loadActorByUserId(user.id);
    const token = issueToken(actor.user, actor.employee);

    logAudit({
      actionType: 'USER_LOGIN',
      actorId: actor.employee?.id || null,
      actorDiscordId: actor.user.discord_id,
      actorName: actor.employee?.display_name || actor.user.discord_username,
      source: 'website',
      details: { method: 'discord-oauth2' }
    });

    res.json({
      token,
      user: actor.user,
      employee: serializeEmployee(actor.employee, actor.permissions.isExecutive ? 'executive' : 'self'),
      permissions: actor.permissions
    });
  } catch (err) {
    console.error('Auth error:', err);
    res.status(500).json({ error: 'Authentication failed' });
  }
});

// Link current logged-in account to a Discord ID using a /login code
router.post('/link-discord', verifyToken, (req, res) => {
  try {
    const code = sanitizeString(req.body.code, 16).toUpperCase();
    const row = db.prepare(`
      SELECT * FROM login_codes
      WHERE code = ? AND used = 0 AND datetime(expires_at) > datetime('now')
    `).get(code);
    if (!row) return res.status(400).json({ error: 'Invalid or expired Discord verification code.' });

    const conflict = db.prepare('SELECT id FROM users WHERE discord_id = ? AND id != ?').get(row.discord_id, req.user.id);
    if (conflict) return res.status(409).json({ error: 'This Discord account is already linked to another user.' });

    db.prepare('UPDATE login_codes SET used = 1 WHERE code = ?').run(code);
    db.prepare('UPDATE users SET discord_id = ?, discord_username = ?, discord_avatar = ? WHERE id = ?')
      .run(row.discord_id, row.discord_username, row.discord_avatar, req.user.id);

    if (req.employee) {
      db.prepare('UPDATE employees SET discord_id = ?, discord_username = ? WHERE id = ?')
        .run(row.discord_id, row.discord_username, req.employee.id);
    }

    const actor = loadActorByUserId(req.user.id);
    logAudit({
      actionType: 'DISCORD_ACCOUNT_LINKED',
      actorId: actor.employee?.id || null,
      actorDiscordId: row.discord_id,
      actorName: actor.employee?.display_name || actor.user.username,
      source: 'website'
    });

    res.json({
      success: true,
      user: actor.user,
      employee: serializeEmployee(actor.employee, actor.permissions.isExecutive ? 'executive' : 'self'),
      permissions: actor.permissions
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Set or update local username/password for currently authenticated user
router.post('/set-credentials', verifyToken, (req, res) => {
  try {
    const username = sanitizeString(req.body.username, 64).toLowerCase();
    const password = String(req.body.password || '');
    if (!username || password.length < 8) {
      return res.status(400).json({ error: 'Username and password (8+ chars) are required.' });
    }
    const taken = db.prepare('SELECT id FROM users WHERE lower(username) = ? AND id != ?').get(username, req.user.id);
    if (taken) return res.status(409).json({ error: 'Username is already taken.' });

    const passwordHash = hashPassword(password);
    db.prepare('UPDATE users SET username = ?, password_hash = ? WHERE id = ?').run(username, passwordHash, req.user.id);

    logAudit({
      actionType: 'CREDENTIALS_UPDATED',
      actorId: req.employee?.id || null,
      actorDiscordId: req.user.discord_id,
      actorName: req.employee?.display_name || username,
      source: 'website'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Current authenticated actor
router.get('/me', verifyToken, (req, res) => {
  res.json({
    user: req.user,
    employee: serializeEmployee(req.employee, req.permissions?.isExecutive ? 'executive' : 'self'),
    permissions: req.permissions
  });
});

module.exports = router;
module.exports.validateDiscordOAuthConfig = validateDiscordOAuthConfig;
