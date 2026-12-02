const db = require('../database');

function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

function setSetting(key, value, updatedBy = 'System', description = null, category = 'general') {
  const strVal = typeof value === 'string' ? value : JSON.stringify(value);
  db.prepare(`
    INSERT INTO system_settings (key, value, category, description, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_by = excluded.updated_by,
      updated_at = CURRENT_TIMESTAMP
  `).run(key, strVal, category, description, updatedBy);
}

function getAllSettings() {
  const rows = db.prepare('SELECT * FROM system_settings ORDER BY category, key').all();
  return rows.map(r => {
    let parsed = r.value;
    try { parsed = JSON.parse(r.value); } catch {}
    return { ...r, parsedValue: parsed };
  });
}

function getRoleMappingMap() {
  const rows = db.prepare('SELECT * FROM discord_role_mappings').all();
  const map = {};
  for (const r of rows) {
    map[r.name] = r.role_id;
  }
  return map;
}

function getChannelMappingMap() {
  const rows = db.prepare('SELECT * FROM discord_channel_mappings').all();
  const map = {};
  for (const r of rows) {
    map[r.name] = { channelId: r.channel_id, guildId: r.guild_id };
  }
  return map;
}

function getRankInfo(rankName) {
  return db.prepare('SELECT * FROM rank_definitions WHERE name = ?').get(rankName) || null;
}

module.exports = {
  getSetting,
  setSetting,
  getAllSettings,
  getRoleMappingMap,
  getChannelMappingMap,
  getRankInfo
};
