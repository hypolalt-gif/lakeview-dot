const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

process.env.INTERNAL_API_KEY = 'phase2-test-internal-key-not-for-production-123456789';

const { createSyncServer, validateSyncTask, validSyncContext } = require('./syncServer');
const { isConfiguredInternalApiKey, internalApiKeyMatches } = require('../apiClient');

async function postJson(baseUrl, route, { key, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers['x-internal-key'] = key;
  return fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body || {})
  });
}

test('Discord sync endpoints require internal authentication and validate task data', async (t) => {
  let discordCalls = 0;
  const client = {
    guilds: { cache: { get: () => null }, fetch: async () => null },
    channels: { fetch: async () => { discordCalls++; return null; } },
    users: { fetch: async () => { discordCalls++; return null; } },
    isReady: () => true,
    user: null
  };
  const app = createSyncServer(client);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    if (server.closeAllConnections) server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  for (const route of ['/internal/sync', '/send-oos-report', '/send-loa-request']) {
    const anonymous = await postJson(baseUrl, route);
    assert.equal(anonymous.status, 401, `${route} rejects anonymous callers`);
    const wrongKey = await postJson(baseUrl, route, { key: 'wrong-internal-key' });
    assert.equal(wrongKey.status, 401, `${route} rejects invalid keys`);
  }
  assert.equal(discordCalls, 0);

  const malformedInternal = await postJson(baseUrl, '/internal/sync', {
    key: process.env.INTERNAL_API_KEY,
    body: { taskType: 'UNKNOWN_TASK', payload: {} }
  });
  assert.equal(malformedInternal.status, 400);

  const malformedOOS = await postJson(baseUrl, '/send-oos-report', {
    key: process.env.INTERNAL_API_KEY,
    body: { complaintId: 'CMP-1' }
  });
  assert.equal(malformedOOS.status, 400);

  const malformedLOA = await postJson(baseUrl, '/send-loa-request', {
    key: process.env.INTERNAL_API_KEY,
    body: { requestId: 'LOA-1', discordId: 'bad-id' }
  });
  assert.equal(malformedLOA.status, 400);
  assert.equal(discordCalls, 0);

  const validInternal = await postJson(baseUrl, '/internal/sync', {
    key: process.env.INTERNAL_API_KEY,
    body: {
      taskType: 'OOS_NOTIFICATION',
      payload: { title: 'Security test', message: 'Valid authenticated task' },
      context: { channels: {}, roles: {} }
    }
  });
  assert.equal(validInternal.status, 200);
  assert.deepEqual(await validInternal.json(), { success: true });

  assert.equal(isConfiguredInternalApiKey('REPLACE_ME_WITH_A_RANDOM_INTERNAL_API_KEY'), false);
  assert.equal(isConfiguredInternalApiKey(process.env.INTERNAL_API_KEY), true);
  assert.equal(internalApiKeyMatches(process.env.INTERNAL_API_KEY), true);
  assert.equal(internalApiKeyMatches('invalid-value'), false);
  assert.equal(validateSyncTask('SYNC_DUTY_ROLE', { discordId: '111111111111111111', onDuty: true }), true);
  assert.equal(validateSyncTask('SYNC_DUTY_ROLE', { discordId: 'not-a-discord-id', onDuty: true }), false);
  assert.equal(validSyncContext({ guildId: '111111111111111111', roles: {}, channels: {} }), true);
  assert.equal(validSyncContext({ guildId: 'invalid' }), false);
});
