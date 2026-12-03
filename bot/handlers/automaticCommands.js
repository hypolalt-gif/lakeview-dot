const { EmbedBuilder } = require('discord.js');

const DISCORD_ID_PATTERN = /^\d{17,20}$/;

function getChannelMention(config, key) {
  const channelId = config[key];
  if (!DISCORD_ID_PATTERN.test(String(channelId || ''))) return null;
  return `<#${channelId}>`;
}

function buildDivisionsEmbed(config = process.env) {
  const divisionChannel = getChannelMention(config, 'CHANNEL_DIVISIONAL_INFORMATION');
  if (!divisionChannel) return null;

  return new EmbedBuilder()
    .setTitle('🏛️ Department Divisions')
    .setDescription(`Are you looking to join a specialized division?\n\nPlease make sure to submit your application in the divisional information channel: ${divisionChannel}`)
    .setColor(0x3498DB)
    .setFooter({ text: 'Lakeview City Roleplay — Department of Transportation' });
}

function buildTrainingEmbed(config = process.env) {
  const channels = {
    applyHere: getChannelMention(config, 'CHANNEL_APPLY_HERE'),
    cadetNotices: getChannelMention(config, 'CHANNEL_CADET_NOTICES'),
    robloxGroup: getChannelMention(config, 'CHANNEL_ROBLOX_GROUP'),
    probationaryRequest: getChannelMention(config, 'CHANNEL_PROBATIONARY_REQUEST')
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
    const embed = buildDivisionsEmbed(config);
    if (!embed) {
      await message.reply('This command is not configured. Set a valid CHANNEL_DIVISIONAL_INFORMATION Discord channel ID.');
      return true;
    }

    await message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    return true;
  }

  if (commandName === 'infotraining') {
    const roleIds = [config.ROLE_MANAGEMENT, config.ROLE_EXECUTIVE]
      .filter(roleId => DISCORD_ID_PATTERN.test(String(roleId || '')));
    if (roleIds.length === 0 || !hasManagementPlus(message.member, config)) return true;

    const embed = buildTrainingEmbed(config);
    if (!embed) {
      await message.reply('This command is not configured. Set valid Discord channel IDs for CHANNEL_APPLY_HERE, CHANNEL_CADET_NOTICES, CHANNEL_ROBLOX_GROUP, and CHANNEL_PROBATIONARY_REQUEST.');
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
