const express = require('express');
const jwt = require('jsonwebtoken');
const db = require('../database');
const router = express.Router();

// Middleware to verify JWT
function verifyToken(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }
  try {
    const token = auth.split(' ')[1];
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// Discord OAuth callback
router.post('/discord-callback', async (req, res) => {
  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ error: 'Missing code' });

    // Ensure FRONTEND_URL ends with exactly one slash, and no more.
    let baseUrl = process.env.FRONTEND_URL || 'https://lakeview-dot-sage.vercel.app';
    if (baseUrl.endsWith('/')) {
      baseUrl = baseUrl.slice(0, -1); // Remove trailing slash
    }
    const finalRedirectUri = `${baseUrl}/`;

    // Exchange code for token
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.DISCORD_CLIENT_ID,
        client_secret: process.env.DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code: code,
        redirect_uri: finalRedirectUri
      })
    });
    
    const tokenData = await tokenRes.json();
    
    if (!tokenData.access_token) {
      console.error('❌ Discord Token Exchange Failed:', tokenData);
      return res.status(400).json({ error: 'Failed to get Discord token', details: tokenData });
    }

    // Get user info
    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    const userData = await userRes.json();

    // Find or create user in our database
    let user = db.prepare('SELECT * FROM users WHERE discord_id = ?').get(userData.id);
    if (!user) {
      const insert = db.prepare(`INSERT INTO users (discord_id, discord_username, discord_avatar) VALUES (?, ?, ?)`);
      const result = insert.run(userData.id, userData.username, userData.avatar);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
    } else {
      db.prepare('UPDATE users SET discord_username = ?, discord_avatar = ?, last_login = CURRENT_TIMESTAMP WHERE id = ?')
        .run(userData.username, userData.avatar, user.id);
    }

    // Find linked employee
    const employee = db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(userData.id);

    // Generate JWT Login Token
    const token = jwt.sign(
      { userId: user.id, discordId: userData.id, employeeId: employee?.id, isAdmin: user.is_admin },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({ token, user, employee });
  } catch (err) {
    console.error('Auth error:', err);
    res.status(500).json({ error: 'Authentication failed' });
  }
});

// Get current logged-in user details
router.get('/me', verifyToken, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.userId);
  const employee = db.prepare('SELECT * FROM employees WHERE discord_id = ?').get(req.user.discordId);
  res.json({ user, employee });
});

module.exports = router;
module.exports.verifyToken = verifyToken;