const { EmbedBuilder } = require('discord.js');

const DISCORD_ID_PATTERN = /^\d{15,22}$/;

function getChannelMention(config, key, guild, fallbackName) {
  const channelId = config[key];
  if (DISCORD_ID_PATTERN.test(String(channelId || ''))) return `<#${channelId}>`;

  const channels = guild?.channels?.cache
    ? Array.from(guild.channels.cache.values()).filter(channel =>
      channel.name === fallbackName && channel.isTextBased?.()
    )
    : [];
  return channels.length === 1 ? `<#${channels[0].id}>` : null;
}

function buildDivisionsEmbed(config = process.env, guild) {
  const divisionChannel = getChannelMention(config, 'CHANNEL_DIVISIONAL_INFORMATION', guild, 'divisional-information');
  if (!divisionChannel) return null;

  return new EmbedBuilder()
    .setTitle('🏛️ Department Divisions')
    .setDescription(`Are you looking to join a specialized division?\n\nPlease make sure to submit your application in the divisional information channel: ${divisionChannel}`)
    .setColor(0x3498DB)
    .setFooter({ text: 'Lakeview City Roleplay — Department of Transportation' });
}

function buildTrainingEmbed(config = process.env, guild) {
  const channels = {
    applyHere: getChannelMention(config, 'CHANNEL_APPLY_HERE', guild, 'apply-here'),
    cadetNotices: getChannelMention(config, 'CHANNEL_CADET_NOTICES', guild, 'cadet-notices'),
    robloxGroup: getChannelMention(config, 'CHANNEL_ROBLOX_GROUP', guild, 'roblox-group'),
    probationaryRequest: getChannelMention(config, 'CHANNEL_PROBATIONARY_REQUEST', guild, 'probationary-request')
  };
  if (Object.values(channels).some(channel => !channel)) return null;

  return new EmbedBuilder()
    .setTitle('🎓 Path to Junior Operator')
    .setDescription([
      'Interested in joining the Department of Transportation? Follow the steps below to begin your journey.',
      '',
      '1️⃣ Take the Cadet Quiz',
      '',
      `Pass the quiz in ${channels.applyHere} to become a Cadet.`,
      '',
      'Note: All answers can be found in the department handbook.',
      '',
      '2️⃣ Attend Orientation',
      '',
      `Attend and pass an orientation hosted in ${channels.cadetNotices}.`,
      '',
      '3️⃣ Request Group Access',
      '',
      `Once you have passed your quiz and orientation, request access in ${channels.robloxGroup}.`,
      '',
      '4️⃣ Complete Ride-Along',
      '',
      `Finish your required ride-along in ${channels.probationaryRequest}. Upon successful completion, you will be promoted to Junior Operator.`
    ].join('\n'))
    .setFooter({ text: 'Lakeview City Roleplay — Department of Transportation' });
}

function hasManagementPlus(member, config = process.env) {
  const roleIds = [config.ROLE_MANAGEMENT, config.ROLE_EXECUTIVE]
    .filter(roleId => DISCORD_ID_PATTERN.test(String(roleId || '')));

  return roleIds.some(roleId => member?.roles?.cache?.has(roleId));
}

async function handleAutomaticCommand(message, commandName, args = [], config = process.env) {
  if (args.length > 0) return false;

  if (commandName === 'divisions') {
    const embed = buildDivisionsEmbed(config, message.guild);
    if (!embed) {
      await message.reply('I could not find a unique #divisional-information channel. Set CHANNEL_DIVISIONAL_INFORMATION in bot/.env or create that channel.');
      return true;
    }

    await message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    return true;
  }

  if (commandName === 'infotraining') {
    const roleIds = [config.ROLE_MANAGEMENT, config.ROLE_EXECUTIVE]
      .filter(roleId => DISCORD_ID_PATTERN.test(String(roleId || '')));
    if (roleIds.length === 0) {
      await message.reply('I could not verify management permissions. Set ROLE_MANAGEMENT or ROLE_EXECUTIVE in bot/.env.');
      return true;
    }
    if (!hasManagementPlus(message.member, config)) {
      await message.reply('You do not have permission to use this command.');
      return true;
    }

    const embed = buildTrainingEmbed(config, message.guild);
    if (!embed) {
      await message.reply('I could not find all recruitment channels. Set their CHANNEL_* IDs in bot/.env or ensure the matching channels exist.');
      return true;
    }

    await message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    return true;
  }

  return false;
}

module.exports = {
  buildDivisionsEmbed,
  buildTrainingEmbed,
  hasManagementPlus,
  handleAutomaticCommand
};
