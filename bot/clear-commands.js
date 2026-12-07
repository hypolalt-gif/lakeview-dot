require('dotenv').config();
const { REST, Routes } = require('discord.js');

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

(async () => {
  try {
    console.log('🧹 Clearing old commands from Discord...');
    
    // Clear Guild (Server) commands
    await rest.put(
      Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, process.env.DISCORD_GUILD_ID),
      { body: [] }
    );
    console.log('✅ Cleared server commands!');

    if (process.env.OOS_GUILD_ID && process.env.OOS_GUILD_ID !== process.env.DISCORD_GUILD_ID) {
      await rest.put(
        Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, process.env.OOS_GUILD_ID),
        { body: [] }
      );
      console.log('✅ Cleared OOS guild commands!');
    }

    // Clear Global commands (just in case)
    await rest.put(
      Routes.applicationCommands(process.env.DISCORD_CLIENT_ID),
      { body: [] }
    );
    console.log('✅ Cleared global commands!');
    
    console.log('🎉 All clean! You can close this file and run your bot again.');
  } catch (error) {
    console.error(error);
  }
})();