const express = require('express');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { INTERNAL_KEY, BOT_API_SECRET, apiFor, isConfiguredInternalApiKey, internalApiKeyMatches } = require('../apiClient');
const voiceHandler = require('./voiceHandler');

const DISCORD_ID_PATTERN = /^\d{15,22}$/;
const RANKS = new Set([
  'Probationary', 'Junior Operator', 'Operator', 'Senior Operator',
  'Specialist', 'Crew Supervisor', 'Field Supervisor', 'Trial Management',
  'Management', 'Executive', 'Chief of Operations', 'Deputy Director', 'Director'
]);

function isText(value, maxLength, allowEmpty = false) {
  return typeof value === 'string' && value.length <= maxLength &&
    (allowEmpty || value.trim().length > 0);
}

function validateSyncTask(taskType, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const discordId = (value) => typeof value === 'string' && DISCORD_ID_PATTERN.test(value);
  const optionalText = (value, maxLength) => value === undefined || value === null || isText(value, maxLength, true);

  switch (taskType) {
    case 'SYNC_RANK_ROLE':
      return discordId(payload.discordId) && RANKS.has(payload.newRank) &&
        (payload.oldRank == null || RANKS.has(payload.oldRank)) &&
        optionalText(payload.displayName, 80) && optionalText(payload.reason, 1000);
    case 'SYNC_LOA_ROLE':
    case 'SYNC_DUTY_ROLE':
      return discordId(payload.discordId) && typeof (taskType === 'SYNC_LOA_ROLE' ? payload.onLoa : payload.onDuty) === 'boolean' &&
        optionalText(payload.displayName, 80) && optionalText(payload.requestId, 80);
    case 'SYNC_PERMISSION_ROLES':
      return discordId(payload.discordId);
    case 'POST_LOA_REQUEST':
      return discordId(payload.discordId) && isText(payload.requestId, 80) &&
        isText(payload.displayName, 80) && isText(payload.reason, 1000) &&
        isText(payload.startDate, 40) && isText(payload.expectedReturn, 40);
    case 'POST_OOS_COMPLAINT':
      return isText(payload.complaintId, 80) && optionalText(payload.caseId, 80) &&
        isText(payload.name, 80) && isText(payload.category, 80) &&
        isText(payload.subject, 160) && isText(payload.description, 3000);
    case 'OOS_NOTIFICATION':
      return isText(payload.title, 160) && isText(payload.message, 3000);
    case 'POST_ANNOUNCEMENT':
      return isText(payload.title, 200) && isText(payload.content, 4000) &&
        optionalText(payload.authorName, 80) && optionalText(payload.divisionCode, 40);
    case 'POST_ROADWORK_NOTICE':
      return isText(payload.requestId, 80) && isText(payload.location, 160) &&
        isText(payload.workType, 100) && optionalText(payload.description, 2000) &&
        optionalText(payload.approvedBy, 80);
    case 'POST_APPLICATION_ALERT':
      return isText(payload.applicationId, 80) && isText(payload.username, 80) &&
        isText(payload.type, 80) && (payload.discordId == null || discordId(payload.discordId));
    case 'SYNC_APPLICATION_RESULT':
      return discordId(payload.discordId) && isText(payload.applicationId, 80) &&
        ['Accepted', 'Denied', 'Rejected'].includes(payload.decision) &&
        (payload.assignRank == null || RANKS.has(payload.assignRank)) &&
        optionalText(payload.notes, 1000);
    case 'DM_EMPLOYEE':
      return discordId(payload.discordId) && isText(payload.message, 2000) &&
        optionalText(payload.title, 160);
    default:
      return false;
  }
}

function validSyncContext(context) {
  if (context == null) return true;
  if (typeof context !== 'object' || Array.isArray(context)) return false;
  if (context.guildId != null && !DISCORD_ID_PATTERN.test(String(context.guildId))) return false;
  if (context.oosGuildId != null && !DISCORD_ID_PATTERN.test(String(context.oosGuildId))) return false;
  return ['roles', 'channels'].every((key) =>
    context[key] == null || (typeof context[key] === 'object' && !Array.isArray(context[key]))
  );
}

function requireInternalKey(req, res, next) {
  const validKeys = [INTERNAL_KEY, BOT_API_SECRET].filter(Boolean);
  if (!validKeys.some(k => isConfiguredInternalApiKey(k))) {
    return res.status(503).json({ error: 'Internal API authentication is not configured.' });
  }
  const providedHeader = req.headers['x-internal-key'];
  const authHeader = req.headers.authorization;
  const providedBearer = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const matched = validKeys.some(k => internalApiKeyMatches(providedHeader, k) || internalApiKeyMatches(providedBearer, k));
  if (!matched) {
    return res.status(401).json({ error: 'Internal service authentication required.' });
  }
  next();
}

const warnedRoleMappings = new Set();

function warnMissingMappings(names = []) {
  for (const name of names) {
    if (warnedRoleMappings.has(name)) continue;
    warnedRoleMappings.add(name);
    console.warn(`Discord role mapping "${name}" has no configured role ID; role reconciliation will skip it.`);
  }
}

async function reconcileRoleGroup(client, discordId, group) {
  if (!group.guildId) {
    if (group.managedRoleIds.length || group.desiredRoleIds.length) {
      console.warn('Discord role reconciliation skipped because a target guild ID is not configured.');
    }
    return;
  }
  if (!group.managedRoleIds.length && !group.desiredRoleIds.length) return;

  const guild = client.guilds.cache.get(group.guildId) ||
    await client.guilds.fetch(group.guildId).catch((error) => {
      if (error.code === 10004) return null;
      throw error;
    });
  if (!guild) {
    console.warn('Discord role reconciliation skipped because a configured guild is unavailable.');
    return;
  }
  const member = guild.members.cache.get(discordId) ||
    await guild.members.fetch(discordId).catch((error) => {
      if (error.code === 10007) return null;
      throw error;
    });
  if (!member) return;

  const existingManaged = group.managedRoleIds.filter((id) => guild.roles.cache.has(id));
  const desired = group.desiredRoleIds.filter((id) => {
    if (!guild.roles.cache.has(id)) {
      console.warn('Discord role reconciliation skipped an unknown configured role.');
      return false;
    }
    return true;
  });
  const toRemove = existingManaged.filter((id) => member.roles.cache.has(id) && !desired.includes(id));
  const toAdd = desired.filter((id) => !member.roles.cache.has(id));
  if (toRemove.length) await member.roles.remove(toRemove, 'Lakeview DOT permission reconciliation');
  if (toAdd.length) await member.roles.add(toAdd, 'Lakeview DOT permission reconciliation');
}

async function reconcileDiscordMember(client, discordId) {
  const response = await apiFor().get(`/api/roles/reconciliation/${discordId}`);
  const state = response.data;
  warnMissingMappings(state.missingRoleMappings);
  for (const group of state.rolesByGuild || []) {
    await reconcileRoleGroup(client, state.discordId, group);
  }
}

async function reconcileAllRoleAssignments(client) {
  const response = await apiFor().get('/api/roles/reconciliation');
  warnMissingMappings(response.data.missingRoleMappings);
  for (const state of response.data.members || []) {
    for (const group of state.rolesByGuild || []) {
      try {
        await reconcileRoleGroup(client, state.discordId, group);
      } catch (error) {
        console.error('Discord permission reconciliation failed for a member:', error.message);
      }
    }
  }
}

function createSyncServer(client) {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Legacy /send-oos-report compatibility
  app.post('/send-oos-report', requireInternalKey, async (req, res) => {
    const { complaintId, caseId, name, category, subject, description } = req.body;
    if (!validateSyncTask('POST_OOS_COMPLAINT', { complaintId, caseId, name, category, subject, description })) {
      return res.status(400).json({ error: 'Invalid OOS report payload.' });
    }
    try {
      await handleOosComplaintPost(client, { complaintId, caseId, name, category, subject, description });
      res.json({ success: true });
    } catch (error) {
      console.error('Legacy OOS report delivery failed:', error.message);
      res.status(500).json({ error: 'OOS report delivery failed.' });
    }
  });

  // Legacy /send-loa-request compatibility
  app.post('/send-loa-request', requireInternalKey, async (req, res) => {
    const { requestId, discordId, displayName, reason, startDate, expectedReturn } = req.body;
    if (!validateSyncTask('POST_LOA_REQUEST', { requestId, discordId, displayName, reason, startDate, expectedReturn })) {
      return res.status(400).json({ error: 'Invalid LOA request payload.' });
    }
    try {
      await handleLoaPost(client, { requestId, discordId, displayName, reason, startDate, expectedReturn });
      res.json({ success: true });
    } catch (error) {
      console.error('Legacy LOA request delivery failed:', error.message);
      res.status(500).json({ error: 'LOA request delivery failed.' });
    }
  });

  // Unified internal sync endpoint called by backend syncService
  app.post('/internal/sync', requireInternalKey, async (req, res) => {
    const { taskType, payload, context } = req.body || {};
    if (!validateSyncTask(taskType, payload) || !validSyncContext(context)) {
      return res.status(400).json({ error: 'Invalid sync task payload.' });
    }

    const guildId = context?.guildId || process.env.DISCORD_GUILD_ID;
    const rolesMap = context?.roles || {};
    const channelsMap = context?.channels || {};

    try {
      const guild = guildId ? (client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null)) : null;

      if (taskType === 'SYNC_RANK_ROLE') {
        if (!guild) throw new Error('Main Discord guild not found');
        const member = await guild.members.fetch(payload.discordId);
        const rankRoleMap = {
          'Probationary': rolesMap['Probationary'] || process.env.ROLE_PROBATIONARY,
          'Junior Operator': rolesMap['Junior Operator'] || process.env.ROLE_JUNIOR_OPERATOR,
          'Operator': rolesMap['Operator'] || process.env.ROLE_OPERATOR,
          'Senior Operator': rolesMap['Senior Operator'] || process.env.ROLE_SENIOR_OPERATOR,
          'Specialist': rolesMap['Specialist'] || process.env.ROLE_SPECIALIST,
          'Crew Supervisor': rolesMap['Crew'] || process.env.ROLE_CREW,
          'Field Supervisor': rolesMap['Field'] || process.env.ROLE_FIELD,
          'Trial Management': rolesMap['Management'] || process.env.ROLE_MANAGEMENT,
          'Management': rolesMap['Management'] || process.env.ROLE_MANAGEMENT,
          'Executive': rolesMap['Executive'] || process.env.ROLE_EXECUTIVE,
          'Chief of Operations': rolesMap['Executive'] || process.env.ROLE_EXECUTIVE,
          'Deputy Director': rolesMap['Executive'] || process.env.ROLE_EXECUTIVE,
          'Director': rolesMap['Executive'] || process.env.ROLE_EXECUTIVE
        };

        const oldRoleId = payload.oldRank ? rankRoleMap[payload.oldRank] : null;
        const newRoleId = payload.newRank ? rankRoleMap[payload.newRank] : null;

        if (oldRoleId && oldRoleId !== newRoleId && member.roles.cache.has(oldRoleId)) {
          await member.roles.remove(oldRoleId);
        }
        if (newRoleId && !member.roles.cache.has(newRoleId)) {
          await member.roles.add(newRoleId);
        }

        // Notify employee via DM + Management channel if configured
        await member.send(`🎖️ **Rank Updated**\nYour Lakeview DOT rank has been updated${payload.oldRank ? ` from **${payload.oldRank}**` : ''} to **${payload.newRank}**.${payload.reason ? `\nReason: ${payload.reason}` : ''}`).catch(() => {});

        const mgmtChanId = channelsMap['CHANNEL_MANAGEMENT']?.channelId || process.env.CHANNEL_MANAGEMENT;
        if (mgmtChanId) {
          const ch = await client.channels.fetch(mgmtChanId).catch(() => null);
          if (ch) await ch.send(`🎖️ **Rank Sync:** <@${payload.discordId}> (${payload.displayName}) updated to **${payload.newRank}**.`);
        }
      } else if (taskType === 'SYNC_LOA_ROLE') {
        if (!guild) throw new Error('Main Discord guild not found');
        const member = await guild.members.fetch(payload.discordId);
        const loaRoleId = rolesMap['LOA'] || process.env.ROLE_LOA;
        if (!loaRoleId) throw new Error('LOA Discord role ID is not configured');

        if (payload.onLoa) {
          if (!member.roles.cache.has(loaRoleId)) await member.roles.add(loaRoleId);
          await member.send(`✅ **LOA Approved**\nYour Leave of Absence (${payload.requestId || ''}) is now active and your LOA role has been applied.`).catch(() => {});
        } else {
          if (member.roles.cache.has(loaRoleId)) await member.roles.remove(loaRoleId);
          await member.send(`👋 **LOA Ended**\nYour Leave of Absence has ended and your LOA role has been removed. Welcome back!`).catch(() => {});
        }
      } else if (taskType === 'SYNC_DUTY_ROLE') {
        if (!guild) throw new Error('Main Discord guild not found');
        const member = await guild.members.fetch(payload.discordId);
        const dutyRoleId = rolesMap['On Duty'] || process.env.ROLE_ON_DUTY;
        if (!dutyRoleId) throw new Error('On Duty role ID is not configured');

        if (payload.onDuty) {
          if (!member.roles.cache.has(dutyRoleId)) await member.roles.add(dutyRoleId);
        } else {
          if (member.roles.cache.has(dutyRoleId)) await member.roles.remove(dutyRoleId);
        }
      } else if (taskType === 'SYNC_PERMISSION_ROLES') {
        await reconcileDiscordMember(client, payload.discordId);
      } else if (taskType === 'POST_LOA_REQUEST') {
        const loaChannelId = channelsMap['CHANNEL_LOA']?.channelId || process.env.CHANNEL_LOA || '1493397185952485498';
        const mgmtRoleId = rolesMap['Management'] || process.env.ROLE_MANAGEMENT || '1532925152206000279';
        await handleLoaPost(client, payload, loaChannelId, mgmtRoleId);
      } else if (taskType === 'POST_OOS_COMPLAINT') {
        const forumId = channelsMap['OOS_FORUM_CHANNEL_ID']?.channelId || process.env.OOS_FORUM_CHANNEL_ID;
        const logId = channelsMap['OOS_LOG_CHANNEL_ID']?.channelId || process.env.OOS_LOG_CHANNEL_ID;
        const oosRoleId = rolesMap['OOS'] || process.env.OOS_ROLE_ID;
        await handleOosComplaintPost(client, payload, forumId, logId, oosRoleId);
      } else if (taskType === 'OOS_NOTIFICATION') {
        const logId = channelsMap['OOS_LOG_CHANNEL_ID']?.channelId || process.env.OOS_LOG_CHANNEL_ID;
        if (logId) {
          const ch = await client.channels.fetch(logId).catch(() => null);
          if (ch) {
            const embed = new EmbedBuilder().setTitle(payload.title || 'OOS Update').setDescription(payload.message || '').setColor(0x7C3AED).setTimestamp();
            await ch.send({ embeds: [embed] });
          }
        }
      } else if (taskType === 'POST_ANNOUNCEMENT') {
        const chanId = channelsMap['CHANNEL_ANNOUNCEMENTS']?.channelId || process.env.CHANNEL_ANNOUNCEMENTS;
        if (chanId) {
          const ch = await client.channels.fetch(chanId).catch(() => null);
          if (ch) {
            const embed = new EmbedBuilder()
              .setTitle(`📢 ${payload.title}`)
              .setDescription(payload.content)
              .setFooter({ text: `Posted by ${payload.authorName || 'DOT Management'}${payload.divisionCode ? ` • ${payload.divisionCode}` : ''}` })
              .setColor(0xEA580C)
              .setTimestamp();

            // Duplicate prevention: check if this announcement already has a Discord message ID
            const api = apiFor();
            const existing = await api.get(`/api/announcements/${payload.id}`).catch(() => null);
            if (existing?.data?.discord_message_id) {
              res.json({ success: true, duplicate: true, discordMessageId: existing.data.discord_message_id });
              return;
            }

            const sent = await ch.send({ embeds: [embed] });

            // Store the Discord message ID back to the backend for duplicate prevention and correlation
            try {
              await api.patch(`/api/announcements/${payload.id}/discord-message-id`, {
                discordMessageId: sent.id
              });
            } catch (cbErr) {
              console.error(`Failed to store Discord message ID for announcement ${payload.id}:`, cbErr.message);
            }

            res.json({ success: true, discordMessageId: sent.id });
            return;
          } else {
            throw new Error('Announcements channel not found or not accessible');
          }
        } else {
          throw new Error('Announcements channel is not configured');
        }
      } else if (taskType === 'POST_ROADWORK_NOTICE') {
        const chanId = channelsMap['CHANNEL_ROADWORK']?.channelId || process.env.CHANNEL_ROADWORK || channelsMap['CHANNEL_ANNOUNCEMENTS']?.channelId;
        if (chanId) {
          const ch = await client.channels.fetch(chanId).catch(() => null);
          if (ch) {
            const embed = new EmbedBuilder()
              .setTitle(`🚧 Approved Roadwork: ${payload.location}`)
              .setDescription(payload.description || '')
              .addFields(
                { name: 'Request ID', value: payload.requestId, inline: true },
                { name: 'Work Type', value: payload.workType, inline: true },
                { name: 'Approved By', value: payload.approvedBy || 'Management', inline: true }
              )
              .setColor(0xEA580C)
              .setTimestamp();
            await ch.send({ embeds: [embed] });
          }
        }
      } else if (taskType === 'POST_APPLICATION_ALERT') {
        const chanId = channelsMap['CHANNEL_APPLICATIONS']?.channelId || process.env.CHANNEL_APPLICATIONS;
        if (chanId) {
          const ch = await client.channels.fetch(chanId).catch(() => null);
          if (ch) {
            const embed = new EmbedBuilder()
              .setTitle(`📝 New Application (${payload.applicationId})`)
              .setDescription(`Applicant: **${payload.username}**${payload.discordId ? ` (<@${payload.discordId}>)` : ''}\nType: **${payload.type}**`)
              .setColor(0x2563EB);
            const row = new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId(`app|accept|${payload.applicationId}`).setLabel('Accept').setStyle(ButtonStyle.Success),
              new ButtonBuilder().setCustomId(`app|deny|${payload.applicationId}`).setLabel('Deny').setStyle(ButtonStyle.Danger)
            );
            await ch.send({ embeds: [embed], components: [row] });
          }
        }
      } else if (taskType === 'SYNC_APPLICATION_RESULT') {
        if (payload.discordId) {
          const user = await client.users.fetch(payload.discordId).catch(() => null);
          if (user) {
            await user.send(`📋 **Lakeview DOT Application Update (${payload.applicationId})**\nStatus: **${payload.decision}**${payload.notes ? `\nNotes: ${payload.notes}` : ''}`).catch(() => {});
          }
          if (payload.decision === 'Accepted' && guild && payload.assignRank) {
            const member = await guild.members.fetch(payload.discordId).catch(() => null);
            const probRole = rolesMap[payload.assignRank] || rolesMap['Probationary'] || process.env.ROLE_PROBATIONARY;
            if (member && probRole) {
              await member.roles.add(probRole).catch(() => {});
            }
          }
        }
      } else if (taskType === 'DM_EMPLOYEE') {
        if (payload.discordId) {
          const user = await client.users.fetch(payload.discordId).catch(() => null);
          if (user) {
            await user.send(`${payload.title ? `**${payload.title}**\n` : ''}${payload.message || ''}`).catch(() => {});
          }
        }
      }

      res.json({ success: true });
    } catch (err) {
      console.error(`Sync task ${taskType} error:`, err.message);
      res.status(500).json({ error: 'Discord synchronization failed.' });
    }
  });

  app.get('/internal/voice/status', requireInternalKey, (req, res) => {
    res.json({ guilds: voiceHandler.getAllVoiceStates() });
  });

  app.post('/internal/voice/speak', requireInternalKey, async (req, res) => {
    try {
      const { text, guildId, channelId, priority = 'normal', voiceName = '', speechRate = 0, volume = 100, requestedBy = 'Website' } = req.body || {};
      if (!text || !guildId || !channelId) return res.status(400).json({ error: 'text, guildId, and channelId are required.' });
      const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
      const channel = guild ? (guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null)) : null;
      if (!channel || !channel.isVoiceBased?.()) return res.status(404).json({ error: 'Target voice channel not found.' });
      const item = await voiceHandler.enqueueSpeech(channel, text, { priority, voiceName, speechRate, volume, requestedBy });
      res.json({ success: true, itemId: item.id, channelName: channel.name });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/internal/voice/control', requireInternalKey, async (req, res) => {
    try {
      const { action, guildId, channelId } = req.body || {};
      if (!guildId) return res.status(400).json({ error: 'guildId required' });
      if (action === 'join') {
        const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
        const ch = guild && channelId ? (guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null)) : null;
        if (!ch || !ch.isVoiceBased?.()) return res.status(404).json({ error: 'Voice channel not found.' });
        return res.json(await voiceHandler.joinChannel(ch));
      }
      if (action === 'leave') return res.json({ left: voiceHandler.leaveChannel(guildId) });
      if (action === 'pause') return res.json({ paused: voiceHandler.pausePlayback(guildId) });
      if (action === 'resume') return res.json({ resumed: voiceHandler.resumePlayback(guildId) });
      if (action === 'stop' || action === 'clear-queue') return res.json({ stopped: voiceHandler.stopPlayback(guildId, true) });
      return res.status(400).json({ error: 'Unknown voice control action.' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', botReady: client.isReady(), tag: client.user?.tag || null });
  });

  return app;
}

async function handleOosComplaintPost(client, { complaintId, caseId, name, category, subject, description }, forumChannelId, logChannelId, oosRoleId) {
  const forumId = forumChannelId || process.env.OOS_FORUM_CHANNEL_ID;
  const logId = logChannelId || process.env.OOS_LOG_CHANNEL_ID;
  const roleId = oosRoleId || process.env.OOS_ROLE_ID;
  if (!forumId || !logId) return;

  const forumChannel = await client.channels.fetch(forumId);
  const logChannel = await client.channels.fetch(logId);

  const reportEmbed = new EmbedBuilder()
    .setAuthor({ name: 'Operator Report Submitted' })
    .setDescription(`Complaint ID: **${complaintId}**${caseId ? ` | Case ID: **${caseId}**` : ''}\n\n- Reporter: **${name}**\n- Subject: **${subject}**\n- Category: **${category}**\n- Details: **${description}**`)
    .setColor(0x2f3136);

  const claimRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`claim_${complaintId}_${caseId || ''}`).setLabel('Claim Report').setStyle(ButtonStyle.Secondary)
  );

  await forumChannel.threads.create({
    name: `Report | ${subject}`.slice(0, 95),
    message: { content: roleId ? `<@&${roleId}>` : undefined, embeds: [reportEmbed], components: [claimRow], allowedMentions: { roles: roleId ? [roleId] : [], parse: [] } }
  });
  await logChannel.send({
    content: `${roleId ? `<@&${roleId}> ` : ''}New report (${complaintId}) by **${name}** regarding **${subject}**.`,
    allowedMentions: { roles: roleId ? [roleId] : [], parse: [] }
  });
}

async function handleLoaPost(client, { requestId, discordId, displayName, reason, startDate, expectedReturn }, chanId, mgmtRoleId) {
  const loaChannel = await client.channels.fetch(chanId || process.env.CHANNEL_LOA || '1493397185952485498');
  if (!loaChannel) return;

  const embed = new EmbedBuilder()
    .setTitle('📅 New LOA Request')
    .setDescription(`**User:** <@${discordId}> (${displayName})\n**Reason:** ${reason}\n**Start Date:** ${startDate}\n**Expected Return:** ${expectedReturn}`)
    .setColor(0xF1C40F)
    .setFooter({ text: `Request ID: ${requestId}` });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`loa|approve|${requestId}|${discordId}`).setLabel('Approve').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`loa|decline|${requestId}|${discordId}`).setLabel('Decline').setStyle(ButtonStyle.Danger)
  );

  await loaChannel.send({
    content: mgmtRoleId ? `<@&${mgmtRoleId}>` : undefined,
    embeds: [embed],
    components: [row],
    allowedMentions: { users: [discordId], roles: mgmtRoleId ? [mgmtRoleId] : [], parse: [] }
  });
}

module.exports = {
  createSyncServer,
  validateSyncTask,
  validSyncContext,
  reconcileDiscordMember,
  reconcileAllRoleAssignments
};
