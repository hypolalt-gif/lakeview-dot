const test = require('node:test');
const assert = require('node:assert');
const { getRegistrationPlan } = require('./registrationMode');

test('production mode registers main and oos separately', () => {
  const plan = getRegistrationPlan({ BOT_REGISTRATION_MODE: 'production', DISCORD_CLIENT_ID: 'x', DISCORD_GUILD_ID: '1', OOS_GUILD_ID: '2', TEST_GUILD_ID: '' });
  assert.strictEqual(plan.length, 2);
});

test('test mode only test guild', () => {
  const plan = getRegistrationPlan({ BOT_REGISTRATION_MODE: 'test', DISCORD_CLIENT_ID: 'x', DISCORD_GUILD_ID: '1', OOS_GUILD_ID: '2', TEST_GUILD_ID: '3' });
  assert.strictEqual(plan.length, 1);
  assert.strictEqual(plan[0].guildId, '3');
  assert.strictEqual(plan[0].includeOos, false);
});

test('test mode rejects prod match', () => {
  assert.throws(() => getRegistrationPlan({ BOT_REGISTRATION_MODE: 'test', DISCORD_CLIENT_ID: 'x', DISCORD_GUILD_ID: '1', OOS_GUILD_ID: '2', TEST_GUILD_ID: '1' }));
});
