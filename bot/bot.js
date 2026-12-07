const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const { Client, GatewayIntentBits, REST, Routes, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, SlashCommandBuilder } = require('discord.js');
const { apiFor, API_URL, isConfiguredInternalApiKey } = require('./apiClient');
const { buildMainCommands, buildOosCommand } = require('./commands/registry');
const { getRegistrationPlan } = require('./registrationMode');
const { dispatchCommand } = require('./handlers/commandDispatcher');
const { isAllowed } = require('./commands/invocationRegistry');
const { handleAutomaticCommand } = require('./handlers/automaticCommands');
const { handlePanelButton, handleModalSubmit } = require('./handlers/panels');
const {
  createSyncServer,
  reconcileDiscordMember,
  reconcileAllRoleAssignments
} = require('./handlers/syncServer');
const { speakInChannel, playWelcome, leaveChannel } = require('./handlers/voiceHandler');

if (require.main === module) {
  if (!isConfiguredInternalApiKey()) {
    console.error('Configuration error: set the same strong INTERNAL_API_KEY (at least 32 characters) in bot/.env and backend/.env.');
    process.exit(1);
  }
  if (!process.env.DISCORD_TOKEN) {
    console.error('Configuration error: DISCORD_TOKEN must be set in bot/.env.');
    process.exit(1);
  }
  if (process.env.NODE_ENV === 'production' && !process.env.API_URL) {
    console.error('Configuration error: API_URL must point to the deployed backend in production.');
    process.exit(1);
  }
}

let welcomeEnabled = true;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const BOT_PORT = process.env.BOT_PORT || 3002;
const syncApp = createSyncServer(client);
if (require.main === module) {
  syncApp.listen(BOT_PORT, () => console.log(`🤖 Bot Sync API listening on port ${BOT_PORT} (Backend: ${API_URL})`));
}

const roleReconciliationQueue = new Set();

function queueRoleReconciliation(discordId) {
  if (roleReconciliationQueue.has(discordId)) return;
  roleReconciliationQueue.add(discordId);
  setTimeout(() => {
    reconcileDiscordMember(client, discordId)
      .catch((error) => console.error('Discord permission reconciliation failed:', error.message))
      .finally(() => roleReconciliationQueue.delete(discordId));
  }, 750);
}

function rolesChanged(previous, next) {
  if (previous.roles.cache.size !== next.roles.cache.size) return true;
  for (const roleId of previous.roles.cache.keys()) {
    if (!next.roles.cache.has(roleId)) return true;
  }
  return false;
}

client.on('guildMemberUpdate', (previous, next) => {
  const managedGuildIds = new Set([process.env.DISCORD_GUILD_ID, process.env.OOS_GUILD_ID].filter(Boolean));
  if (managedGuildIds.has(next.guild.id) && rolesChanged(previous, next)) {
    queueRoleReconciliation(next.id);
  }
});

client.on('guildMemberAdd', (member) => {
  const managedGuildIds = new Set([process.env.DISCORD_GUILD_ID, process.env.OOS_GUILD_ID].filter(Boolean));
  if (managedGuildIds.has(member.guild.id)) queueRoleReconciliation(member.id);
});

client.once('ready', async () => {
  console.log(`✅ Discord Bot logged in as ${client.user.tag}!`);

  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  const mainCommands = buildMainCommands().map(c => c.toJSON());
  const oosOnlyCommands = [buildOosCommand().toJSON()];

  mainCommands.push(
    new SlashCommandBuilder().setName('speak').setDescription('Make the bot speak').addStringOption(option => option.setName('text').setDescription('What to say').setRequired(true)).toJSON()
  );

  try {
    const plan = getRegistrationPlan(process.env);
    for (const target of plan) {
      const body = target.includeOos ? oosOnlyCommands : mainCommands.filter(c => c.name !== 'oos');
      await rest.put(Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, target.guildId), { body });
      console.log(`✅ Registered ${body.length} slash commands to guild ${target.guildId}!`);
    }
  } catch (error) {
    console.error('❌ Failed to register slash commands:', error.message);
  }

  // VOICE CHANNEL WELCOME TRIGGER (Stays in channel)
  client.on('voiceStateUpdate', async (oldState, newState) => {
    if (!welcomeEnabled) return;
    
    // Check if user joined a channel and is not a bot
    if (oldState.channelId !== newState.channelId && newState.channelId && !newState.member.user.bot) {
      // Small delay so Discord registers the join completely
      setTimeout(() => {
        if (newState.channel && newState.channel.members.has(newState.id)) {
          playWelcome(newState.channel);
        }
      }, 1000);
    }
  });

  client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;

    if (process.env.CHANNEL_ANNOUNCEMENTS && message.channel.id === process.env.CHANNEL_ANNOUNCEMENTS && message.content.length > 5) {
      const lines = message.content.split('\n');
      const title = lines[0].replace(/^#+\s*/, '').slice(0, 120) || 'Department Announcement';
      const content = lines.slice(1).join('\n').trim() || message.content;
      apiFor(message.author.id).post('/api/announcements/sync', { title, content, discord_message_id: message.id, author_name: message.member?.displayName || message.author.username }).catch(() => {});
    }

    const prefix = message.content.startsWith('.') ? '.' : null;
    if (!prefix) return;

    const rawBody = message.content.slice(1).trim();
    if (!rawBody) return;

    const tokens = rawBody.match(/"[^"]+"|\S+/g)?.map(t => t.replace(/^"|"$/g, '')) || [];
    const commandName = (tokens[0] || '').toLowerCase();
    const args = tokens.slice(1);
    const invocationType = 'dot';

    if (!isAllowed(commandName, invocationType)) {
      return message.reply(`❌ \`${commandName}\` is not available via the \`${prefix}\` prefix.`);
    }

    if (prefix === '.' && await handleAutomaticCommand(message, commandName, args)) return;

    if (commandName === 'speak') {
      const textToSpeak = args.join(' ');
      if (!textToSpeak) return message.reply('❌ Please provide text for me to speak.');
      return speakInChannel(message, textToSpeak);
    }

    if (commandName === 'welcome') {
      const state = args[0]?.toLowerCase();
      if (state === 'on') {
        welcomeEnabled = true;
        return message.reply('✅ Auto-Welcome message is now **ENABLED**.');
      } else if (state === 'off') {
        welcomeEnabled = false;
        return message.reply('❌ Auto-Welcome message is now **DISABLED**.');
      } else {
        return message.reply('Usage: `.welcome on` or `.welcome off`');
      }
    }

    if (commandName === 'leave') {
      const left = leaveChannel(message.guild.id);
      if (left) return message.reply('👋 Disconnected from the voice channel.');
      else return message.reply('❌ I am not in a voice channel.');
    }

    const knownCommands = new Set(['ping', 'help', 'login', 'profile', 'hours', 'attendance', 'clockin', 'clockout', 'status', 'assignments', 'training', 'certifications', 'announcements', 'loa', 'complaint', 'roadwork', 'shift-manage', 'leaderboard', 'employee-search', 'employee-create', 'employee-edit', 'employee-rank', 'employee-transfer', 'employee-status', 'employee-notes', 'assign', 'assignment-remove', 'loa-review', 'application-review', 'roadwork-review', 'announcement-create', 'attendance-review', 'department-stats', 'management-dashboard', 'shift-admin', 'panel-deploy', 'oos', 'fto', 'executive']);

    if (!knownCommands.has(commandName)) return;

    await dispatchCommand({
      commandName, subcommand: null, actor: message.author, member: message.member, guild: message.guild, channel: message.channel, args, restText: args.join(' '),
      getOptionUser: () => null, getOptionString: () => null, getOptionInt: () => null,
      reply: async (payload) => {
        if (typeof payload === 'string') return message.reply(payload);
        const { ephemeral, ...clean } = payload;
        if (ephemeral) {
          try {
            await message.author.send(clean);
            return message.reply('🔐 I sent your login code in a private message.');
          } catch {
            return message.reply('❌ I could not send a private message. Enable DMs and run `.login` again.');
          }
        }
        return message.reply(clean);
      },
      renderShiftPanel: (targetId, shiftType, targetName) => renderShiftPanelMessage(message, targetId, shiftType, targetName)
    });
  });

  const updateRoleCounts = async () => {
    try {
      const guild = client.guilds.cache.get(process.env.DISCORD_GUILD_ID);
      if (!guild) return;
      await guild.members.fetch();
      const rolesToCount = [
        { name: 'Specialist', id: process.env.ROLE_SPECIALIST }, { name: 'Senior Operator', id: process.env.ROLE_SENIOR_OPERATOR },
        { name: 'Operator', id: process.env.ROLE_OPERATOR }, { name: 'Junior Operator', id: process.env.ROLE_JUNIOR_OPERATOR },
        { name: 'Probationary', id: process.env.ROLE_PROBATIONARY }, { name: 'Field Supervisor', id: process.env.ROLE_FIELD },
        { name: 'Crew Supervisor', id: process.env.ROLE_CREW }, { name: 'Management', id: process.env.ROLE_MANAGEMENT }, { name: 'Executive', id: process.env.ROLE_EXECUTIVE }
      ];
      const counts = [];
      for (const role of rolesToCount) {
        const roleObj = guild.roles.cache.get(role.id);
        if (roleObj) counts.push({ role_name: role.name, count: roleObj.members.filter(m => !m.user.bot).size });
      }
      if (counts.length) await apiFor().post('/api/roles/sync', { counts });
    } catch (err) { console.error('❌ Role count sync error:', err.message); }
  };

  updateRoleCounts();
  setInterval(updateRoleCounts, 5 * 60 * 1000);
  reconcileAllRoleAssignments(client).catch((err) => {
    console.error('Initial Discord permission reconciliation failed:', err.message);
  });
  setInterval(() => {
    reconcileAllRoleAssignments(client).catch((err) => {
      console.error('Scheduled Discord permission reconciliation failed:', err.message);
    });
  }, 30 * 60 * 1000);

  setInterval(async () => {
    try {
      const res = await apiFor().get('/api/loa/check-expired');
      const guild = client.guilds.cache.get(process.env.DISCORD_GUILD_ID);
      for (const loa of res.data) {
        try { const user = await client.users.fetch(loa.discord_id); await user.send(`👋 Hello ${loa.display_name},\nYour LOA (${loa.request_id}) has ended today. Your LOA role has been removed.`); } catch {}
        try { if (guild && process.env.ROLE_LOA) { const member = await guild.members.fetch(loa.discord_id); await member.roles.remove(process.env.ROLE_LOA); } } catch {}
      }
    } catch (err) { console.error('Auto-end LOA check failed:', err.message); }
  }, 30 * 60 * 1000);
});

client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'speak') {
        await interaction.deferReply();
        return speakInChannel(interaction, interaction.options.getString('text'));
      }
      const subcommand = interaction.options.getSubcommand(false);
      await interaction.deferReply({ ephemeral: ['oos', 'executive', 'login', 'complaint', 'panel-deploy'].includes(interaction.commandName) });

      return dispatchCommand({
        commandName: interaction.commandName, subcommand, actor: interaction.user, member: interaction.member, guild: interaction.guild, channel: interaction.channel, args: [], restText: '',
        getOptionUser: (n) => interaction.options.getUser(n), getOptionString: (n) => interaction.options.getString(n), getOptionInt: (n) => interaction.options.getInteger(n), getOptionAttachment: (n) => interaction.options.getAttachment(n),
        reply: async (payload) => {
          if (typeof payload === 'string') return interaction.editReply(payload);
          const { ephemeral, ...clean } = payload;
          return interaction.editReply(clean);
        },
        renderShiftPanel: (targetId, shiftType, targetName) => renderShiftPanelInteraction(interaction, targetId, shiftType, targetName, false)
      });
    }

    if (interaction.isModalSubmit()) return handleModalSubmit(interaction);

    if (interaction.isButton()) {
      const parts = interaction.customId.split('|');
      if (parts[0] === 'panel') return handlePanelButton(interaction, parts[1]);
      if (parts[0] === 'shift') {
        const [, action, targetId, shiftType] = parts;
        if (interaction.user.id !== targetId && !interaction.member.roles.cache.has(process.env.ROLE_MANAGEMENT)) return interaction.reply({ content: '❌ This is not your shift panel.', ephemeral: true });
        try {
          const member = await interaction.guild.members.fetch(targetId);
          if ((action === 'start' || action === 'resume') && process.env.ROLE_ON_DUTY) await member.roles.add(process.env.ROLE_ON_DUTY).catch(() => {});
          if (action === 'end' && process.env.ROLE_ON_DUTY) await member.roles.remove(process.env.ROLE_ON_DUTY).catch(() => {});
        } catch {}
        await apiFor(interaction.user.id).post('/api/shifts/action', { discordId: targetId, shiftType, action }).catch((e) => console.error('Shift action error:', e.response?.data?.error || e.message));
        return renderShiftPanelInteraction(interaction, targetId, shiftType, null, true);
      }
      if (parts[0] === 'loa') {
        const [, action, requestId, targetId] = parts;
        await interaction.deferReply({ ephemeral: true });
        try {
          await apiFor(interaction.user.id).post('/api/loa/action', { requestId, action });
          const label = action === 'approve' ? 'Approved' : 'Declined';
          await interaction.message.edit({ components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('disabled').setLabel(`${label} by ${interaction.user.username}`).setStyle(ButtonStyle.Secondary).setDisabled(true))] });
          return interaction.editReply(`✅ LOA \`${requestId}\` ${label.toLowerCase()} for <@${targetId}>.`);
        } catch (err) { return interaction.editReply(`❌ ${err.response?.data?.error || 'Error processing LOA action.'}`); }
      }
      if (parts[0] === 'app') {
        const [, decision, applicationId] = parts;
        await interaction.deferReply({ ephemeral: true });
        try {
          const status = decision === 'accept' ? 'Accepted' : 'Denied';
          await apiFor(interaction.user.id).post(`/api/applications/${applicationId}/review`, { status });
          await interaction.message.edit({ components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('disabled').setLabel(`${status} by ${interaction.user.username}`).setStyle(ButtonStyle.Secondary).setDisabled(true))] });
          return interaction.editReply(`✅ Application \`${applicationId}\` marked **${status}**.`);
        } catch (err) { return interaction.editReply(`❌ ${err.response?.data?.error || 'Error processing application.'}`); }
      }
      if (interaction.customId.startsWith('claim_')) {
        const [, complaintId, caseId] = interaction.customId.split('_');
        if (caseId) await apiFor(interaction.user.id).post(`/api/oos/cases/${caseId}/assign`, { investigatorId: interaction.user.id }).catch(() => {});
        const originalEmbed = interaction.message.embeds[0];
        const claimedEmbed = EmbedBuilder.from(originalEmbed).setAuthor({ name: 'Report Claimed — Under Investigation', iconURL: originalEmbed.author?.iconURL }).setDescription(originalEmbed.description + `\n\n**Claimed by ${interaction.user} at <t:${Math.floor(Date.now() / 1000)}:R>.**`);
        const actionRow = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`validate_${complaintId}_${caseId || ''}`).setLabel('Complete / Validate').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId(`invalidate_${complaintId}_${caseId || ''}`).setLabel('Dismiss / Invalidate').setStyle(ButtonStyle.Danger));
        return interaction.update({ embeds: [claimedEmbed], components: [actionRow] });
      }
      if (interaction.customId.startsWith('validate_') || interaction.customId.startsWith('invalidate_')) {
        const isValid = interaction.customId.startsWith('validate_');
        const [, , caseId] = interaction.customId.split('_');
        if (caseId) await apiFor(interaction.user.id).patch(`/api/oos/cases/${caseId}`, { status: isValid ? 'Completed' : 'Dismissed', outcome: `${isValid ? 'Validated' : 'Dismissed'} via Discord OOS thread by ${interaction.user.username}` }).catch(() => {});
        const originalEmbed = interaction.message.embeds[0];
        const updatedEmbed = EmbedBuilder.from(originalEmbed).setColor(isValid ? 0x16A34A : 0xDC2626).setDescription(originalEmbed.description + `\n\n${isValid ? '✅ **Validated' : '❌ **Dismissed'} by ${interaction.user} at <t:${Math.floor(Date.now() / 1000)}:R>.**`);
        return interaction.update({ embeds: [updatedEmbed], components: [] });
      }
    }
  } catch (err) { console.error('Interaction error:', err); }
});

async function buildShiftPanelPayload(targetId, shiftType, targetName, canAdmin, actorDiscordId) {
  const res = await apiFor(actorDiscordId).get(`/api/shifts/${targetId}/${shiftType}`);
  const data = res.data;
  const embed = new EmbedBuilder().setTitle(targetName ? `Shift Management: @${targetName}` : 'Shift Management').setColor(0x2f3136).addFields({ name: '📋 All Time Information', value: `**Shift Count:** ${data.shiftCount}\n**Total Duration:** ${formatDuration(data.totalSeconds)}\n**Average Duration:** ${formatDuration(data.averageSeconds)}`, inline: false });
  let statusField = '';
  if (data.currentShift) {
    const cs = data.currentShift;
    const startTs = Math.floor(new Date(cs.start_time + 'Z').getTime() / 1000);
    if (cs.status === 'active') { embed.setColor(0x2ECC71); statusField = `**Status:** 🟢 On Shift\n**Started:** <t:${startTs}:R>\n**Shift Type:** ${shiftType}`; }
    else { embed.setColor(0xF1C40F); const breakTs = Math.floor(new Date(cs.break_start_time + 'Z').getTime() / 1000); statusField = `**Status:** 🟡 On Break\n**Started:** <t:${startTs}:R>\n**Break Started:** <t:${breakTs}:R>\n**Shift Type:** ${shiftType}`; }
  } else { statusField = `**Status:** ⚪ Off Duty\n**Shift Type:** ${shiftType}`; }
  embed.addFields({ name: '⏱️ Current Shift', value: statusField, inline: false });
  const row = new ActionRowBuilder();
  if (!data.currentShift) row.addComponents(new ButtonBuilder().setCustomId(`shift|start|${targetId}|${shiftType}`).setLabel('Start').setStyle(ButtonStyle.Success).setEmoji('⏱️'));
  else if (data.currentShift.status === 'active') row.addComponents(new ButtonBuilder().setCustomId(`shift|pause|${targetId}|${shiftType}`).setLabel('Pause').setStyle(ButtonStyle.Primary).setEmoji('⏸️'), new ButtonBuilder().setCustomId(`shift|end|${targetId}|${shiftType}`).setLabel('End').setStyle(ButtonStyle.Danger).setEmoji('⏹️'));
  else row.addComponents(new ButtonBuilder().setCustomId(`shift|resume|${targetId}|${shiftType}`).setLabel('Resume').setStyle(ButtonStyle.Primary).setEmoji('▶️'), new ButtonBuilder().setCustomId(`shift|end|${targetId}|${shiftType}`).setLabel('End').setStyle(ButtonStyle.Danger).setEmoji('⏹️'));
  const components = [row];
  if (targetName && canAdmin) components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`shift|adminactions|${targetId}|${shiftType}`).setPlaceholder('Shift Actions').addOptions([{ label: 'View Shift List', description: 'View shifts on website', value: 'view' }])));
  return { embeds: [embed], components };
}

function formatDuration(seconds) {
  if (!seconds) return '0 seconds';
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  const str = [];
  if (h > 0) str.push(`${h} hours`);
  if (m > 0) str.push(`${m} minutes`);
  if (s > 0 || str.length === 0) str.push(`${s} seconds`);
  return str.join(', ');
}

async function renderShiftPanelInteraction(interaction, targetId, shiftType, targetName = null, isUpdate = false) {
  try {
    const canAdmin = interaction.member?.roles?.cache?.has(process.env.ROLE_MANAGEMENT);
    const payload = await buildShiftPanelPayload(targetId, shiftType, targetName, canAdmin, interaction.user.id);
    if (isUpdate) return interaction.update(payload);
    return interaction.editReply(payload);
  } catch (err) {
    const msg = err.response?.data?.error || 'Failed to load shift data.';
    if (isUpdate) return interaction.reply({ content: `❌ ${msg}`, ephemeral: true });
    return interaction.editReply(`❌ ${msg}`);
  }
}

async function renderShiftPanelMessage(message, targetId, shiftType, targetName = null) {
  try {
    const canAdmin = message.member?.roles?.cache?.has(process.env.ROLE_MANAGEMENT);
    const payload = await buildShiftPanelPayload(targetId, shiftType, targetName, canAdmin, message.author.id);
    return message.reply(payload);
  } catch (err) { return message.reply(`❌ ${err.response?.data?.error || 'Failed to load shift data.'}`); }
}

if (require.main === module) {
  client.login(process.env.DISCORD_TOKEN).catch((err) => console.error('❌ Discord login failed:', err.message));
}