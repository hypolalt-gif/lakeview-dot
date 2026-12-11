const express = require("express");
const crypto = require("crypto");
const rateLimit = require("express-rate-limit");

// Assumes: `db` is your better-sqlite3 instance and your Discord OAuth login
// sets req.session.user = { discordId, username }.
module.exports = function directorVault(db) {
  const router = express.Router();

  db.exec(`
    CREATE TABLE IF NOT EXISTS director_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      director_discord_id TEXT,
      linked_at TEXT
    );
    INSERT OR IGNORE INTO director_state (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS director_settings (
      key TEXT PRIMARY KEY,
      value_enc TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS director_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT, action TEXT, detail TEXT, at TEXT
    );
  `);

  const FIELDS = [
    { key: "DISCORD_BOT_TOKEN", label: "Bot token", secret: true, group: "Discord Bot" },
    { key: "DISCORD_CLIENT_ID", label: "Application / Client ID", group: "Discord Bot" },
    { key: "DISCORD_CLIENT_SECRET", label: "OAuth client secret", secret: true, group: "Discord Bot" },
    { key: "BOT_REGISTRATION_MODE", label: "Registration mode (test or production)", group: "Discord Bot" },
    { key: "TEST_GUILD_ID", label: "Test guild ID", group: "Servers" },
    { key: "DISCORD_GUILD_ID", label: "Main DOT guild ID", group: "Servers" },
    { key: "OOS_GUILD_ID", label: "OOS guild ID", group: "Servers" },
    { key: "DIRECTOR_ROLE_ID", label: "Director role ID", group: "Roles" },
    { key: "EXEC_BOARD_ROLE_ID", label: "Executive Board role ID", group: "Roles" },
    { key: "MANAGEMENT_ROLE_ID", label: "Management role ID", group: "Roles" },
    { key: "WELCOME_CHANNEL_ID", label: "Welcome channel ID", group: "Channels" },
    { key: "LEAVE_CHANNEL_ID", label: "Departure channel ID", group: "Channels" },
    { key: "ANNOUNCEMENT_CHANNEL_ID", label: "Announcements channel ID", group: "Channels" },
    { key: "TICKET_CATEGORY_ID", label: "Tickets category ID", group: "Channels" },
    { key: "SPEAK_VOICE_CHANNEL_ID", label: "Speaking voice channel ID", group: "Channels" },
    { key: "BOT_API_URL", label: "Bot sync API URL", group: "Integration" },
  ];
  const FIELD_MAP = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

  const KEY = Buffer.from(process.env.VAULT_ENCRYPTION_KEY || "", "hex");
  if (KEY.length !== 32) throw new Error("VAULT_ENCRYPTION_KEY must be 64 hex chars");
  const enc = (text) => {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", KEY, iv);
    const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
  };
  const dec = (blob) => {
    const [iv, tag, data] = blob.split(".").map((p) => Buffer.from(p, "base64"));
    const d = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  };

  const getSetting = (key) => {
    const row = db.prepare("SELECT value_enc FROM director_settings WHERE key=?").get(key);
    return row ? dec(row.value_enc) : null;
  };
  const audit = (actor, action, detail = "") =>
    db.prepare("INSERT INTO director_audit (actor,action,detail,at) VALUES (?,?,?,?)")
      .run(actor || "unknown", action, detail, new Date().toISOString());
  const state = () => db.prepare("SELECT * FROM director_state WHERE id=1").get();
  const safeEq = (a, b) => {
    const A = crypto.createHash("sha256").update(String(a)).digest();
    const B = crypto.createHash("sha256").update(String(b)).digest();
    return crypto.timingSafeEqual(A, B);
  };

  const roleCache = new Map();
  async function hasDirectorRole(discordId) {
    const roleId = getSetting("DIRECTOR_ROLE_ID");
    const guildId = getSetting("DISCORD_GUILD_ID");
    const token = getSetting("DISCORD_BOT_TOKEN");
    if (!roleId || !guildId || !token) return true;
    const hit = roleCache.get(discordId);
    if (hit && Date.now() - hit.t < 60000) return hit.ok;
    let ok = false;
    try {
      const r = await fetch(`https://discord.com/api/v10/guilds/${guildId}/members/${discordId}`, {
        headers: { Authorization: `Bot ${token}` },
      });
      if (r.ok) ok = (await r.json()).roles.includes(roleId);
    } catch (_) {}
    roleCache.set(discordId, { ok, t: Date.now() });
    return ok;
  }

  async function requireDirector(req, res, next) {
    const user = req.session && req.session.user;
    const s = state();
    if (!user || !s.director_discord_id || user.discordId !== s.director_discord_id) {
      audit(user && user.discordId, "DENIED", req.path);
      return res.status(403).json({ error: "Director access only" });
    }
    if (!(await hasDirectorRole(user.discordId))) {
      audit(user.discordId, "DENIED_ROLE", req.path);
      return res.status(403).json({ error: "Director role required" });
    }
    next();
  }

  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5 });

  router.get("/status", (req, res) => {
    const user = req.session && req.session.user;
    const s = state();
    res.json({
      loggedIn: !!user,
      linked: !!s.director_discord_id,
      isLinkedDirector: !!user && user.discordId === s.director_discord_id,
    });
  });

  router.post("/link", limiter, (req, res) => {
    const user = req.session && req.session.user;
    if (!user) return res.status(401).json({ error: "Log in with Discord first" });
    if (state().director_discord_id) return res.status(409).json({ error: "Already linked" });
    const expected = process.env.DIRECTOR_FIRST_PASSWORD;
    if (!expected || !safeEq(req.body.password || "", expected)) {
      audit(user.discordId, "LINK_FAILED");
      return res.status(403).json({ error: "Wrong password" });
    }
    db.prepare("UPDATE director_state SET director_discord_id=?, linked_at=? WHERE id=1")
      .run(user.discordId, new Date().toISOString());
    audit(user.discordId, "DIRECTOR_LINKED");
    res.json({ ok: true });
  });

  router.get("/settings", requireDirector, (req, res) => {
    const out = FIELDS.map((f) => {
      const v = getSetting(f.key);
      return {
        key: f.key, label: f.label, group: f.group, secret: !!f.secret,
        isSet: v !== null,
        display: v === null ? "" : f.secret ? "••••" + v.slice(-4) : v,
      };
    });
    res.json(out);
  });

  router.put("/settings", requireDirector, (req, res) => {
    const { key, value } = req.body;
    if (!FIELD_MAP[key] || typeof value !== "string" || value.length > 2000)
      return res.status(400).json({ error: "Invalid field" });
    db.prepare(`INSERT INTO director_settings (key,value_enc,updated_at) VALUES (?,?,?)
      ON CONFLICT(key) DO UPDATE SET value_enc=excluded.value_enc, updated_at=excluded.updated_at`)
      .run(key, enc(value.trim()), new Date().toISOString());
    audit(req.session.user.discordId, "SETTING_UPDATED", key);
    res.json({ ok: true });
  });

  router.get("/audit", requireDirector, (req, res) => {
    res.json(db.prepare("SELECT * FROM director_audit ORDER BY id DESC LIMIT 100").all());
  });

  router.get("/internal/bot-config", (req, res) => {
    const auth = req.get("authorization") || "";
    if (!process.env.BOT_SERVICE_KEY || !safeEq(auth, `Bearer ${process.env.BOT_SERVICE_KEY}`))
      return res.status(401).json({ error: "Unauthorized" });
    const cfg = {};
    for (const f of FIELDS) { const v = getSetting(f.key); if (v !== null) cfg[f.key] = v; }
    audit("bot", "CONFIG_FETCHED");
    res.json(cfg);
  });

  return router;
};