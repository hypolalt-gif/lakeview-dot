const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

test('permission reconciliation adds desired Discord roles and removes stale managed roles', async (t) => {
  const internalKey = 'permission-reconciliation-test-key-not-a-secret-123456';
  const roleState = {
    discordId: '111111111111111111',
    missingRoleMappings: [],
    rolesByGuild: [{
      guildId: '222222222222222222',
      managedRoleIds: ['rank-id', 'old-division-id', 'loa-id', 'duty-id'],
      desiredRoleIds: ['rank-id', 'new-division-id', 'duty-id']
    }]
  };
  const backend = http.createServer((req, res) => {
    assert.equal(req.headers['x-internal-key'], internalKey);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(roleState));
  });
  await new Promise((resolve) => backend.listen(0, '127.0.0.1', resolve));
  const originalApiUrl = process.env.API_URL;
  const originalInternalKey = process.env.INTERNAL_API_KEY;
  process.env.API_URL = `http://127.0.0.1:${backend.address().port}`;
  process.env.INTERNAL_API_KEY = internalKey;
  delete require.cache[require.resolve('../apiClient')];
  delete require.cache[require.resolve('./syncServer')];

  t.after(async () => {
    if (backend.closeAllConnections) backend.closeAllConnections();
    await new Promise((resolve) => backend.close(resolve));
    if (originalApiUrl === undefined) delete process.env.API_URL;
    else process.env.API_URL = originalApiUrl;
    if (originalInternalKey === undefined) delete process.env.INTERNAL_API_KEY;
    else process.env.INTERNAL_API_KEY = originalInternalKey;
  });

  const { reconcileDiscordMember } = require('./syncServer');
  const presentRoles = new Set(['rank-id', 'old-division-id', 'loa-id', 'duty-id']);
  const added = [];
  const removed = [];
  const member = {
    roles: {
      cache: { has: (roleId) => presentRoles.has(roleId) },
      add: async (roleIds) => {
        const ids = Array.isArray(roleIds) ? roleIds : [roleIds];
        ids.forEach((roleId) => { presentRoles.add(roleId); added.push(roleId); });
      },
      remove: async (roleIds) => {
        const ids = Array.isArray(roleIds) ? roleIds : [roleIds];
        ids.forEach((roleId) => { presentRoles.delete(roleId); removed.push(roleId); });
      }
    }
  };
  const guild = {
    roles: { cache: { has: () => true } },
    members: {
      cache: { get: () => member },
      fetch: async () => member
    }
  };
  const client = {
    guilds: {
      cache: { get: () => guild },
      fetch: async () => guild
    }
  };

  await reconcileDiscordMember(client, roleState.discordId);

  assert.deepEqual(added, ['new-division-id']);
  assert.deepEqual(removed, ['old-division-id', 'loa-id']);
  assert.deepEqual([...presentRoles].sort(), ['duty-id', 'new-division-id', 'rank-id']);
});
