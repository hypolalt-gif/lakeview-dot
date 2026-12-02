const express = require('express');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { INTERNAL_KEY } = require('../apiClient');

function createSyncServer(client) {
  const app = express();
  app.use(express.json());

  // Legacy /send-oos-report compatibility
  app.post('/send-oos-report', async (req, res) => {
    const { complaintId, caseId, name, category, subject, description } = req.body;
    try {
      await handleOosComplaintPost(client, { complaintId, caseId, name, category, subject, description });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed' });
    }
  });

  // Legacy /send-loa-request compatibility
  app.post('/send-loa-request', async (req, res) => {
    const { requestId, discordId, displayName, reason, startDate, expectedReturn } = req.body;
    try {
      await handleLoaPost(client, { requestId, discordId, displayName, reason, startDate, expectedReturn });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: error.message || 'Failed' });
    }
  });

  // Unified internal sync endpoint called by backend syncService
  app.post('/internal/sync', async (req, res) => {
    if (req.headers['x-internal-key'] !== INTERNAL_KEY) {
      return res.status(403).json({ error: 'Invalid internal key' });
    }

    const { taskType, payload, context } = req.body;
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
            await ch.send({ embeds: [embed] });
          }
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
    message: { content: roleId ? `<@&${roleId}>` : undefined, embeds: [reportEmbed], components: [claimRow] }
  });
  await logChannel.send({ content: `${roleId ? `<@&${roleId}> ` : ''}New report (${complaintId}) by **${name}** regarding **${subject}**.` });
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

  await loaChannel.send({ content: mgmtRoleId ? `<@&${mgmtRoleId}>` : undefined, embeds: [embed], components: [row] });
}

module.exports = { createSyncServer };
