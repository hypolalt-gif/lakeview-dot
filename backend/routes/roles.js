const express = require('express');
const db = require('../database');
const {
  DIVISION_CODES,
  computePermissions,
  verifyBotOrToken,
  requireInternalKey,
  requireInternalOrManagement
} = require('../middleware/auth');
const router = express.Router();
const DISCORD_ID_PATTERN = /^\d{15,22}$/;
const RANK_ROLE_NAMES = {
  'Crew Supervisor': 'Crew',
  'Field Supervisor': 'Field',
  'Trial Management': 'Management',
  Management: 'Management',
  Executive: 'Executive',
  'Chief of Operations': 'Executive',
  'Deputy Director': 'Executive',
  Director: 'Executive'
};

function getRoleSyncState(employee) {
  const user = employee.user_id
    ? db.prepare('SELECT id, discord_id, is_admin, is_director, is_executive, is_active FROM users WHERE id = ?').get(employee.user_id)
    : employee.discord_id
      ? db.prepare('SELECT id, discord_id, is_admin, is_director, is_executive, is_active FROM users WHERE discord_id = ?').get(employee.discord_id)
      : null;
  const permissions = computePermissions(user, employee);
  const mappings = db.prepare('SELECT name, role_id, category FROM discord_role_mappings').all();
  const mainGuildId = db.prepare(`SELECT value FROM system_settings WHERE key = 'discord_guild_id'`).get()?.value || process.env.DISCORD_GUILD_ID || null;
  const oosGuildId = db.prepare(`SELECT value FROM system_settings WHERE key = 'oos_guild_id'`).get()?.value || process.env.OOS_GUILD_ID || null;
  const guildGroups = new Map();
  const missingRoleMappings = [];
  const groupFor = (name) => {
    const isOOS = name === 'OOS';
    const guildId = isOOS ? oosGuildId : mainGuildId;
    const key = guildId || (isOOS ? 'oos-unconfigured' : 'main-unconfigured');
    if (!guildGroups.has(key)) {
      guildGroups.set(key, { guildId, desiredRoleIds: new Set(), managedRoleIds: new Set() });
    }
    return guildGroups.get(key);
  };
  const mappingByName = new Map(mappings.map((mapping) => [mapping.name, mapping]));
  const roleNames = new Set(mappings.map((mapping) => mapping.name));
  const roleIdFor = (name) => {
    const mapping = mappingByName.get(name);
    const roleId = String(mapping?.role_id || '').trim();
    if (!DISCORD_ID_PATTERN.test(roleId)) {
      if (roleNames.has(name)) missingRoleMappings.push(name);
      return null;
    }
    return roleId;
  };

  for (const mapping of mappings) {
    if (!['rank', 'status', 'division'].includes(String(mapping.category || '').toLowerCase())) continue;
    const id = roleIdFor(mapping.name);
    if (id) groupFor(mapping.name).managedRoleIds.add(id);
  }

  const active = !['Terminated', 'Blacklisted', 'Archived', 'Inactive'].includes(employee.status);
  if (active) {
    const rankMappingName = RANK_ROLE_NAMES[employee.rank] || employee.rank;
    const rankId = roleIdFor(rankMappingName);
    if (rankId) groupFor(rankMappingName).desiredRoleIds.add(rankId);
    if (employee.status === 'LOA') {
      const loaId = roleIdFor('LOA');
      if (loaId) groupFor('LOA').desiredRoleIds.add(loaId);
    }
    if (employee.status === 'Active' && employee.is_on_duty) {
      const dutyId = roleIdFor('On Duty');
      if (dutyId) groupFor('On Duty').desiredRoleIds.add(dutyId);
    }
    for (const code of DIVISION_CODES) {
      if (!permissions.divisionRoles[code]) continue;
      const divisionId = roleIdFor(code);
      if (divisionId) groupFor(code).desiredRoleIds.add(divisionId);
    }
  }

  return {
    discordId: employee.discord_id,
    rolesByGuild: Array.from(guildGroups.values()).map((group) => ({
      guildId: group.guildId,
      desiredRoleIds: Array.from(group.desiredRoleIds),
      managedRoleIds: Array.from(group.managedRoleIds)
    })),
    missingRoleMappings: Array.from(new Set(missingRoleMappings))
  };
}

// Get all role counts
router.get('/', (req, res) => {
  try {
    const counts = db.prepare('SELECT * FROM role_counts').all();
    res.json(counts);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Internal, database-derived role state. Discord roles never grant website permissions.
router.get('/reconciliation', requireInternalKey, (req, res) => {
  try {
    const employees = db.prepare(`
      SELECT e.* FROM employees e
      WHERE e.employee_id != 'SYS' AND e.discord_id IS NOT NULL AND e.discord_id != ''
      ORDER BY e.id
    `).all();
    const members = employees.map(getRoleSyncState);
    const missingRoleMappings = Array.from(new Set(members.flatMap((member) => member.missingRoleMappings)));
    res.json({
      members: members.map(({ missingRoleMappings: ignored, ...member }) => member),
      missingRoleMappings
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/reconciliation/:discordId', requireInternalKey, (req, res) => {
  try {
    if (!DISCORD_ID_PATTERN.test(req.params.discordId)) {
      return res.status(400).json({ error: 'Invalid Discord user ID.' });
    }
    const employee = db.prepare(`
      SELECT * FROM employees
      WHERE discord_id = ? AND employee_id != 'SYS'
    `).get(req.params.discordId);
    if (!employee) {
      return res.status(404).json({ error: 'No linked employee record was found.' });
    }
    res.json(getRoleSyncState(employee));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Endpoint for the bot to update counts
router.post('/sync', verifyBotOrToken, requireInternalOrManagement, (req, res) => {
  const { counts } = req.body; // Array of { role_name, count }
  if (!Array.isArray(counts) || counts.length > 100) {
    return res.status(400).json({ error: 'counts must be an array with no more than 100 entries.' });
  }
  const seen = new Set();
  for (const item of counts) {
    if (
      !item ||
      typeof item.role_name !== 'string' ||
      !item.role_name.trim() ||
      item.role_name.length > 80 ||
      !Number.isInteger(item.count) ||
      item.count < 0 ||
      item.count > 1000000 ||
      seen.has(item.role_name)
    ) {
      return res.status(400).json({ error: 'Each count requires a unique role_name and a non-negative integer count.' });
    }
    seen.add(item.role_name);
  }

  try {
    const stmt = db.prepare(`
      INSERT INTO role_counts (role_name, count, updated_at) 
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(role_name) DO UPDATE SET 
        count = excluded.count, 
        updated_at = CURRENT_TIMESTAMP
    `);
    
    const transaction = db.transaction((data) => {
      for (const item of data) {
        stmt.run(item.role_name, item.count);
      }
    });
    
    transaction(counts);
    res.json({ success: true });
  } catch (err) {
    console.error('Role sync error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;