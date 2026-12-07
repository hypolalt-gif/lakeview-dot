function getRegistrationPlan(env = process.env) {
  const mode = env.BOT_REGISTRATION_MODE || 'production';
  const clientId = env.DISCORD_CLIENT_ID;
  const prodGuild = env.DISCORD_GUILD_ID;
  const oosGuild = env.OOS_GUILD_ID;
  const testGuild = env.TEST_GUILD_ID;

  if (mode === 'test') {
    if (!testGuild) throw new Error('TEST_GUILD_ID required in test mode.');
    if (testGuild === prodGuild) throw new Error('TEST_GUILD_ID must not equal DISCORD_GUILD_ID.');
    if (oosGuild && testGuild === oosGuild) throw new Error('TEST_GUILD_ID must not equal OOS_GUILD_ID.');
    return [{ guildId: testGuild, includeOos: false, testMode: true }];
  }
  const targets = [];
  if (clientId && prodGuild) targets.push({ guildId: prodGuild, includeOos: false, testMode: false });
  if (clientId && oosGuild && oosGuild !== prodGuild) targets.push({ guildId: oosGuild, includeOos: true, testMode: false });
  return targets;
}

module.exports = { getRegistrationPlan };
