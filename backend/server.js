const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const { isConfiguredInternalApiKey } = require('./utils/internalApiKey');

if (require.main === module) {
  if (!isConfiguredInternalApiKey(process.env.INTERNAL_API_KEY)) {
    console.error('Configuration error: set the same strong INTERNAL_API_KEY (at least 32 characters) in backend/.env and bot/.env.');
    process.exit(1);
  }
  if (process.env.NODE_ENV === 'production' && !process.env.CORS_ORIGIN) {
    console.error('Configuration error: CORS_ORIGIN must list the allowed website origins in production.');
    process.exit(1);
  }
  if (process.env.NODE_ENV === 'production' && !process.env.BOT_API_URL) {
    console.error('Configuration error: BOT_API_URL must point to the deployed bot sync service in production.');
    process.exit(1);
  }
}

const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const session = require('express-session');
const jwt = require('jsonwebtoken');

const db = require('./database');
const { initWebSocket } = require('./services/realtime');
const { processDueSyncTasks } = require('./services/syncService');
const { closeAbandonedSessions } = require('./routes/attendance');

const app = express();
const PORT = process.env.PORT || 3001;

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : ['http://localhost:5173'];

app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.includes(origin));
  },
  credentials: true
}));
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '2mb' }));

// Rate limiting
const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 1200, standardHeaders: true, legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
app.use('/api/', apiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/exchange-code', authLimiter);
app.use('/api/auth/setup-director', authLimiter);

// Session support for Director Vault
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-session-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

// Bridge: verify JWT and populate req.session.user for Director Vault routes
app.use('/api/director-vault', (req, res, next) => {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    try {
      const token = auth.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = db.prepare('SELECT id, discord_id, discord_username FROM users WHERE id = ?').get(decoded.userId);
      if (user) {
        req.session.user = { discordId: user.discord_id, username: user.discord_username };
      }
    } catch {}
  }
  next();
});

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/employees', require('./routes/employees'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/shifts', require('./routes/shifts'));
app.use('/api/divisions', require('./routes/divisions'));
app.use('/api/loa', require('./routes/loa'));
app.use('/api/complaints', require('./routes/complaints'));
app.use('/api/oos', require('./routes/oos'));
app.use('/api/fto', require('./routes/fto'));
app.use('/api/simulation', require('./routes/simulation'));
app.use('/api/roadwork', require('./routes/roadwork'));
app.use('/api/applications', require('./routes/applications'));
app.use('/api/fleet', require('./routes/fleet'));
app.use('/api/operations', require('./routes/operations'));
app.use('/api/executive', require('./routes/executive'));
app.use('/api/announcements', require('./routes/announcements'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/roles', require('./routes/roles'));
app.use('/api/tickets', require('./routes/tickets'));
app.use('/api/voice', require('./routes/voice'));
app.use('/api/bot', require('./routes/botControl'));
app.use('/api/director-vault', require('./directorVault')(db));

// Public department overview endpoint (non-sensitive aggregated info only)
app.get('/api/public/overview', (req, res) => {
  try {
    const activeEmployees = db.prepare(`SELECT count(*) as c FROM employees WHERE employee_id != 'SYS' AND status = 'Active'`).get().c;
    const onDutyNow = db.prepare(`SELECT count(*) as c FROM employees WHERE is_on_duty = 1`).get().c;
    const activeRoadwork = db.prepare(`SELECT count(*) as c FROM roadwork_requests WHERE is_public = 1 AND status IN ('Approved', 'Scheduled', 'In Progress')`).get().c;
    const totalHours = db.prepare(`SELECT ROUND(COALESCE(SUM(total_hours), 0), 1) as h FROM employees WHERE employee_id != 'SYS'`).get().h;
    const divisions = db.prepare(`SELECT code, name, description, leadership_text, logo_path FROM divisions WHERE is_active = 1 AND code != 'OOS' ORDER BY code ASC`).all();
    const ranks = db.prepare(`SELECT name, level, color, description FROM rank_definitions ORDER BY level DESC`).all();
    const roleCounts = db.prepare(`SELECT role_name, count FROM role_counts WHERE upper(role_name) != 'OOS'`).all();
    const fleetCount = db.prepare(`SELECT count(*) as c FROM vehicles WHERE status != 'Out of Service'`).get().c;

    res.json({
      stats: { activeEmployees, onDutyNow, activeRoadwork, totalHours, fleetCount },
      divisions,
      ranks,
      roleCounts
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public website content endpoint (no auth, published content only)
app.get('/api/public/cms/content/:key', (req, res) => {
  try {
    const content = db.prepare(`SELECT content_key, content_value, content_type, section, is_published FROM website_content WHERE content_key = ? AND is_published = 1`).get(req.params.key);
    if (!content) return res.status(404).json({ error: 'Content not found or not published' });
    res.json(content);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public CMS bundle (published homepage/about/leadership/FAQs/resources)
app.get('/api/public/cms/bundle', (req, res) => {
  try {
    const rows = db.prepare(`SELECT content_key, content_value, section FROM website_content WHERE is_published = 1`).all();
    const content = {};
    for (const r of rows) content[r.content_key] = r.content_value;
    const leadership = db.prepare(`SELECT card_id, name, position, division_code, tier, discord_handle, avatar_url, bio FROM leadership_cards WHERE is_published = 1 ORDER BY sort_order ASC, id ASC`).all();
    const faqs = db.prepare(`SELECT faq_id, question, answer, category FROM faq_items WHERE is_published = 1 ORDER BY sort_order ASC, id ASC`).all();
    const resources = db.prepare(`SELECT resource_id, title, category, description, content, external_url FROM public_resources WHERE is_published = 1 ORDER BY id ASC`).all();
    res.json({ content, leadership, faqs, resources });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bot panel persistence endpoints (so Discord panels survive restarts)
const { verifyBotOrToken } = require('./middleware/auth');
app.get('/api/bot/panels', verifyBotOrToken, (req, res) => {
  if (!req.isBotRequest && !req.permissions?.isExecutive) return res.status(403).json({ error: 'Forbidden' });
  res.json(db.prepare('SELECT * FROM discord_panels').all());
});
app.post('/api/bot/panels', verifyBotOrToken, (req, res) => {
  if (!req.isBotRequest && !req.permissions?.isExecutive) return res.status(403).json({ error: 'Forbidden' });
  const { panelKey, panelType, channelId, messageId, guildId, config } = req.body;
  db.prepare(`
    INSERT INTO discord_panels (panel_key, panel_type, channel_id, message_id, guild_id, config_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(panel_key) DO UPDATE SET
      channel_id = excluded.channel_id,
      message_id = excluded.message_id,
      guild_id = excluded.guild_id,
      config_json = excluded.config_json,
      updated_at = CURRENT_TIMESTAMP
  `).run(panelKey, panelType, channelId, messageId, guildId, JSON.stringify(config || {}));
  res.json({ success: true });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), uptime: Math.floor(process.uptime()) });
});

const server = http.createServer(app);
initWebSocket(server);

// Periodic maintenance jobs
setTimeout(() => {
  try { closeAbandonedSessions(); } catch (e) { console.error('Abandoned session cleanup error:', e.message); }
}, 3000);

const abandonedTimer = setInterval(() => {
  try { closeAbandonedSessions(); } catch {}
}, 10 * 60 * 1000);

const syncTimer = setInterval(() => {
  processDueSyncTasks().catch(() => {});
}, 30 * 1000);

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`✅ Lakeview DOT Backend & WebSocket running on http://localhost:${PORT}`);
  });
}

module.exports = { app, server, abandonedTimer, syncTimer };
