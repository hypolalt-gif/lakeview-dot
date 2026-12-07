require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });
const path = require('path');
const { REST, Routes } = require('discord.js');
const { buildMainCommands } = require('./commands/registry');

const TEST_GUILD_ID = process.env.TEST_GUILD_ID;
const PROD_GUILD_ID = process.env.DISCORD_GUILD_ID;
const OOS_GUILD_ID = process.env.OOS_GUILD_ID;
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const TOKEN = process.env.DISCORD_TOKEN;

function safetyCheck() {
  if (!TEST_GUILD_ID) throw new Error('TEST_GUILD_ID is required.');
  if (TEST_GUILD_ID === PROD_GUILD_ID) throw new Error('TEST_GUILD_ID must not equal DISCORD_GUILD_ID.');
  if (OOS_GUILD_ID && TEST_GUILD_ID === OOS_GUILD_ID) throw new Error('TEST_GUILD_ID must not equal OOS_GUILD_ID.');
  if (!CLIENT_ID || !TOKEN) throw new Error('DISCORD_CLIENT_ID and DISCORD_TOKEN are required.');
  if (!process.argv.includes('--confirm-test-guild')) throw new Error('Pass --confirm-test-guild to proceed.');
}

async function main() {
  safetyCheck();
  const commands = buildMainCommands().map(c => c.toJSON()).filter(c => c.name !== 'oos');
  console.log(`Target guild: ${TEST_GUILD_ID}`);
  console.log(`Commands to register: ${commands.length}`);
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, TEST_GUILD_ID), { body: commands });
  console.log('Registration complete.');
}

if (require.main === module) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}

module.exports = { safetyCheck };
