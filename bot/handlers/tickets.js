const axios = require('axios');
const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionFlagsBits,
  MessageFlags,
  AttachmentBuilder
} = require('discord.js');
const { apiFor, API_URL } = require('../apiClient');
const { analyzeTicket, PRIORITY_LEVELS } = require('./aiTriage');

let createTranscript;
try {
  createTranscript = require('discord-html-transcripts').createTranscript;
} catch {
  createTranscript = null;
  console.warn('[TICKETS] discord-html-transcripts not available; HTML transcript generation will be skipped.');
}

const PRIORITY_COLORS = {
  Low: 0x16A34A,
  Normal: 0x1E3A5F,
  High: 0xD97706,
  Urgent: 0xDC2626
};

const TICKET_LABELS = {
  dot_general_btn: 'General Support',
  dot_mgmt_btn: 'Management',
  dot_personnel_btn: 'Personnel Support',
  dot_training_btn: 'Training Support',
  dot_recruitment_btn: 'Recruitment Support',
  dot_website_btn: 'Website Support',
  dot_technical_btn: 'Technical Support',
  dot_oos_btn: 'OOS Support',
  general: 'General Support',
  management: 'Management Support',
  personnel: 'Personnel Support',
  training: 'Training Support',
  recruitment: 'Recruitment Support',
  website: 'Website Support',
  technical: 'Technical Support',
  oos: 'OOS Support'
};

function ticketTypeLabel(type) {
  return TICKET_LABELS[type] || 'General Support';
}

function normalizeCategoryCode(type) {
  const map = {
    dot_general_btn: 'general',
    dot_mgmt_btn: 'management',
    dot_personnel_btn: 'personnel',
    dot_training_btn: 'training',
    dot_recruitment_btn: 'recruitment',
    dot_website_btn: 'website',
    dot_technical_btn: 'technical',
    dot_oos_btn: 'oos'
  };
  return map[type] || String(type || 'general').toLowerCase();
}

// Preserved default 2-button panel (required by tickets.test.js)
function buildTicketPanel() {
  return {
    embeds: [new EmbedBuilder()
      .setTitle('🎫 Lakeview DOT — Support Ticket System')
      .setDescription('Need help? Click a button below to open a support ticket. A private channel will be created for you and authorized staff.')
      .setColor(0x1E3A5F)
      .addFields(
        { name: 'General Support', value: 'For general questions and help from Supervisory staff.', inline: true },
        { name: 'Management', value: 'For management-level issues. Management and Executive only.', inline: true }
      )
      .setFooter({ text: 'Lakeview City Roleplay — Department of Transportation' })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('dot_general_btn').setLabel('General Support').setStyle(ButtonStyle.Primary).setEmoji('🔧'),
      new ButtonBuilder().setCustomId('dot_mgmt_btn').setLabel('Management').setStyle(ButtonStyle.Danger).setEmoji('⚖️')
    )]
  };
}

// Full 8-category ticket panel (Section 25.1)
function buildExtendedTicketPanel() {
  return {
    embeds: [new EmbedBuilder()
      .setTitle('🎫 Lakeview DOT — Comprehensive Support Center')
      .setDescription('Select the department category matching your inquiry. Tickets are automatically triaged by priority and synced with the LKDOT Operations Portal.')
      .setColor(0x1E3A5F)
      .addFields(
        { name: 'Operations & Staff', value: '• General Support\n• Management Support\n• Personnel Support\n• Training Support', inline: true },
        { name: 'Platform & Standards', value: '• Recruitment Support\n• Website Support\n• Technical Support\n• OOS Support (Restricted)', inline: true }
      )
      .setFooter({ text: 'Lakeview City Department of Transportation • Keeping Lakeview Moving' })],
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('dot_general_btn').setLabel('General Support').setStyle(ButtonStyle.Primary).setEmoji('🔧'),
        new ButtonBuilder().setCustomId('dot_mgmt_btn').setLabel('Management').setStyle(ButtonStyle.Danger).setEmoji('⚖️'),
        new ButtonBuilder().setCustomId('dot_personnel_btn').setLabel('Personnel').setStyle(ButtonStyle.Secondary).setEmoji('🪪'),
        new ButtonBuilder().setCustomId('dot_training_btn').setLabel('Training').setStyle(ButtonStyle.Secondary).setEmoji('🎓')
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('dot_recruitment_btn').setLabel('Recruitment').setStyle(ButtonStyle.Success).setEmoji('📝'),
        new ButtonBuilder().setCustomId('dot_website_btn').setLabel('Website').setStyle(ButtonStyle.Secondary).setEmoji('🌐'),
        new ButtonBuilder().setCustomId('dot_technical_btn').setLabel('Technical').setStyle(ButtonStyle.Secondary).setEmoji('🛠️'),
        new ButtonBuilder().setCustomId('dot_oos_btn').setLabel('OOS Support').setStyle(ButtonStyle.Danger).setEmoji('🛡️')
      )
    ]
  };
}

function buildTicketChannelEmbed(ticketId, type, robloxUser, robloxId, dotBadge, issueDesc, aiSummary, priority, user, triageReason = '', suggestedReply = 'No immediate answer available.', category = 'General') {
  const robloxLink = /^\d+$/.test(String(robloxId || '').trim())
    ? `https://www.roblox.com/users/${String(robloxId).trim()}/profile`
    : (String(robloxId || '').startsWith('http') ? robloxId : null);
  const priorityColor = PRIORITY_COLORS[priority] || PRIORITY_COLORS.Normal;

  const fields = [
    { name: 'Ticket Type', value: ticketTypeLabel(type), inline: true },
    { name: 'Opened by', value: `<@${user.id}> (${user.username})`, inline: true },
    { name: 'Priority', value: `**${priority}**`, inline: true },
    { name: 'Category', value: `**${category}**`, inline: true },
    { name: 'Status', value: '🟢 Open', inline: true },
    { name: 'AI Triage Summary', value: aiSummary || 'No summary available.', inline: false },
    { name: 'Roblox Username', value: robloxUser || 'Not provided', inline: true },
    { name: 'Roblox Profile', value: robloxLink ? `[Profile Link](${robloxLink})` : (robloxId || 'Not provided'), inline: true },
    { name: 'DOT Badge / CDL', value: dotBadge || 'Not provided', inline: true },
    { name: 'Issue Description', value: issueDesc || 'No description provided.', inline: false }
  ];
  if (triageReason) {
    fields.push({ name: 'Triage Reason', value: triageReason, inline: false });
  }
  fields.push({ name: 'AI Suggested Reply', value: suggestedReply, inline: false });

  return new EmbedBuilder()
    .setTitle(`🎫 Ticket ${ticketId}`)
    .setColor(priorityColor)
    .addFields(...fields)
    .setTimestamp()
    .setFooter({ text: 'Lakeview DOT Support Ticket System' });
}

function buildTicketControls(ticketId, isClaimed, isClosed = false) {
  const row = new ActionRowBuilder();
  if (isClosed) {
    row.addComponents(
      new ButtonBuilder().setCustomId(`ticket|reopen|${ticketId}`).setLabel('Reopen Ticket').setStyle(ButtonStyle.Success).setEmoji('🔓'),
      new ButtonBuilder().setCustomId(`ticket|transcript|${ticketId}`).setLabel('Transcript').setStyle(ButtonStyle.Secondary).setEmoji('📄')
    );
    return row;
  }

  if (!isClaimed) {
    row.addComponents(
      new ButtonBuilder().setCustomId(`ticket|claim|${ticketId}`).setLabel('Claim').setStyle(ButtonStyle.Success).setEmoji('👋'),
      new ButtonBuilder().setCustomId(`ticket|escalate|${ticketId}`).setLabel('Escalate').setStyle(ButtonStyle.Primary).setEmoji('🚨'),
      new ButtonBuilder().setCustomId(`ticket|close|${ticketId}`).setLabel('Close').setStyle(ButtonStyle.Danger).setEmoji('🔒')
    );
  } else {
    row.addComponents(
      new ButtonBuilder().setCustomId(`ticket|unclaim|${ticketId}`).setLabel('Unclaim').setStyle(ButtonStyle.Secondary).setEmoji('↩️'),
      new ButtonBuilder().setCustomId(`ticket|escalate|${ticketId}`).setLabel('Escalate').setStyle(ButtonStyle.Primary).setEmoji('🚨'),
      new ButtonBuilder().setCustomId(`ticket|transcript|${ticketId}`).setLabel('Transcript').setStyle(ButtonStyle.Secondary).setEmoji('📄'),
      new ButtonBuilder().setCustomId(`ticket|close|${ticketId}`).setLabel('Close').setStyle(ButtonStyle.Danger).setEmoji('🔒')
    );
  }
  return row;
}

async function ensureTicketCategory(guild) {
  const catId = process.env.TICKET_CATEGORY_ID;
  const category = catId ? guild.channels.cache.get(catId) : null;
  if (category) return category;

  const existingByName = guild.channels.cache.find(c => c.type === 4 && c.name.includes('Support Tickets'));
  if (existingByName) return existingByName;

  return guild.channels.create({
    name: '🎫 Support Tickets',
    type: 4,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel] }
    ]
  });
}

async function createTicketChannel(guild, user, ticketId, type, robloxUser, robloxId, dotBadge, issueDesc, aiSummary, priority, triageReason = '', suggestedReply = 'No immediate answer available.', aiCategory = 'General') {
  const discordCategory = await ensureTicketCategory(guild);
  const catCode = normalizeCategoryCode(type);
  const uniqueSuffix = Date.now().toString().slice(-4);
  const categoryTag = String(aiCategory || 'General').toLowerCase().replace(/[^a-z0-9]/g, '');
  const channelName = `ticket-${categoryTag}-${catCode}-${user.username}-${uniqueSuffix}`.toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 95);

  const ROLE_MANAGEMENT_ID = process.env.ROLE_MANAGEMENT || '1532925152206000279';
  const ROLE_EXECUTIVE_ID = process.env.ROLE_EXECUTIVE || '1484290934383448146';
  const ROLE_GENERAL_SUPPORT_ID = process.env.ROLE_GENERAL_SUPPORT || '1482181891762159779';
  const ROLE_OOS_ID = process.env.OOS_ROLE_ID || null;

  const creatorPerms = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory
  ];

  const staffPerms = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages
  ];

  const botPerms = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory,
    PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.ManageMessages
  ];

  // Explicit permission overwrites — @everyone is denied ViewChannel so NO department roles inherit from category.
  // Only the roles listed below are granted access.
  const overwrites = [
    // Deny @everyone — blocks all roles not explicitly allowed below
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    // Ticket creator
    { id: user.id, allow: creatorPerms },
    // Bot
    { id: guild.members.me.id, allow: botPerms },
    // Management — always
    { id: ROLE_MANAGEMENT_ID, allow: staffPerms },
    // Executive — always
    { id: ROLE_EXECUTIVE_ID, allow: staffPerms },
  ];

  // General Support: allow the confirmed General Support role
  if (catCode === 'general' || catCode === 'dot_general_btn') {
    overwrites.push({ id: ROLE_GENERAL_SUPPORT_ID, allow: staffPerms });
  }
  // Management: explicitly deny General Support role (they must NOT access management tickets)
  if (catCode === 'management' || catCode === 'dot_mgmt_btn') {
    overwrites.push({ id: ROLE_GENERAL_SUPPORT_ID, deny: [PermissionFlagsBits.ViewChannel] });
  }

  // OOS Support: allow OOS role and Executive
  if (catCode === 'oos') {
    if (ROLE_OOS_ID) {
      overwrites.push({ id: ROLE_OOS_ID, allow: staffPerms });
    }
  }

  const channel = await guild.channels.create({
    name: channelName,
    type: 0,
    parent: discordCategory.id,
    topic: `Ticket ${ticketId} | ${ticketTypeLabel(type)} | Priority: ${priority} | Creator: ${user.id}`,
    permissionOverwrites: overwrites
  });

  const embed = buildTicketChannelEmbed(ticketId, type, robloxUser, robloxId, dotBadge, issueDesc, aiSummary, priority, user, triageReason, suggestedReply, aiCategory);
  const controls = buildTicketControls(ticketId, false, false);

  // Build role ping content
  let pingContent = `<@${user.id}>`;
  if (catCode === 'general' || catCode === 'dot_general_btn') {
    pingContent += ` <@&${ROLE_GENERAL_SUPPORT_ID}>`;
  }
  if (catCode === 'management' || catCode === 'dot_mgmt_btn') {
    pingContent += ` <@&${ROLE_MANAGEMENT_ID}>`;
  }
  if (priority === 'Urgent') {
    if (!pingContent.includes(`<@&${ROLE_MANAGEMENT_ID}>`)) {
      pingContent += ` <@&${ROLE_MANAGEMENT_ID}>`;
    }
  }

  const sent = await channel.send({ content: pingContent, embeds: [embed], components: [controls] });

  if (priority === 'Urgent') {
    const mentions = [process.env.ROLE_MANAGEMENT, process.env.ROLE_EXECUTIVE]
      .filter(id => /^\d{15,22}$/.test(String(id || '')))
      .map(id => `<@&${id}>`)
      .join(' ');
    await channel.send(`${mentions ? mentions + ' ' : ''}🚨 **URGENT PRIORITY TICKET** — Immediate review requested.`);

    // Send management alert for Urgent ticket creation
    try {
      const mgmtChannel = await guild.channels.fetch(process.env.MANAGEMENT_ALERTS_CHANNEL_ID).catch(() => null);
      if (mgmtChannel) {
        await mgmtChannel.send({
          content: `<@&${process.env.ROLE_MANAGEMENT}> 🚨 **URGENT TICKET CREATED**\nTicket: **${ticketId}**\nChannel: <#${channel.id}>\nCreator: <@${user.id}>\nType: ${ticketTypeLabel(type)}\nGuild: ${guild.name}`,
          embeds: [embed]
        });
      }
    } catch (mgmtErr) {
      console.error(`[MGMT ALERT] Failed to send urgent ticket alert: ${mgmtErr.message}`);
    }
  } else if (priority === 'High' && /^\d{15,22}$/.test(String(process.env.ROLE_GENERAL_SUPPORT || ''))) {
    await channel.send(`<@&${process.env.ROLE_GENERAL_SUPPORT}> 🟠 **High Priority Ticket** opened.`);
  }

  return { channel, messageId: sent.id };
}

async function handleTicketButton(interaction, type) {
  try {
    const modal = new ModalBuilder()
      .setCustomId(`modal|ticket|${type}`)
      .setTitle(`Create ${ticketTypeLabel(type)} Ticket`.slice(0, 45));
    modal.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('roblox_user').setLabel('Roblox Username').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('Your Roblox username').setMaxLength(50)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('roblox_id').setLabel('Roblox ID / Profile Link').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('Your Roblox user ID or profile link').setMaxLength(100)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('dot_badge').setLabel('DOT Badge / CDL Number').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('Your DOT badge or CDL number').setMaxLength(50)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('issue_desc').setLabel('Issue Description').setStyle(TextInputStyle.Paragraph).setRequired(true).setPlaceholder('Describe your issue in detail').setMaxLength(1000))
    );
    return interaction.showModal(modal);
  } catch (err) {
    console.error(`[TICKET] Error showing modal:`, err.message);
    if (!interaction.replied && !interaction.deferred) {
      return interaction.reply({ content: '❌ An error occurred creating your ticket.', flags: MessageFlags.Ephemeral });
    }
  }
}

async function handleTicketModalSubmit(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  // Active ticket check — prevent duplicate tickets
  const api = apiFor(interaction.user.id);
  try {
    const existing = await api.get(`/api/tickets?discordId=${interaction.user.id}&status=open`);
    const rows = Array.isArray(existing.data) ? existing.data : [];
    if (rows.length > 0) {
      return interaction.editReply(`❌ You already have an active ticket (**${rows[0].ticket_id}**). Please close it first.`);
    }
  } catch (err) {
    // If the check fails, continue anyway — the backend will enforce duplicates on creation too
    console.error(`[TICKET] Active ticket check failed:`, err.message);
  }

  const parts = interaction.customId.split('|');
  if (parts[0] !== 'modal' || parts[1] !== 'ticket' || !parts[2]) return false;

  const type = parts[2];
  const catCode = normalizeCategoryCode(type);
  const robloxUser = interaction.fields.getTextInputValue('roblox_user');
  const robloxId = interaction.fields.getTextInputValue('roblox_id');
  const dotBadge = interaction.fields.getTextInputValue('dot_badge');
  const issueDesc = interaction.fields.getTextInputValue('issue_desc');

  let aiResult = {
    summary: "No summary available.",
    priority: "Normal",
    reason: "Standard ticket.",
    suggestedReply: "No immediate answer available."
  };

  try {
    const subject = `${ticketTypeLabel(type)} — ${interaction.user.username}`;
    aiResult = await analyzeTicket(issueDesc, catCode);

    const res = await api.post('/api/tickets', {
      discordId: interaction.user.id,
      discordUsername: interaction.user.username,
      subject,
      type: catCode,
      priority: aiResult.priority,
      robloxUser,
      robloxId,
      dotBadge,
      issueDesc,
      aiSummary: aiResult.summary,
      triageReason: aiResult.reason,
      triageIndicators: aiResult.indicators,
      suggestedReply: aiResult.suggestedReply || 'No immediate answer available.'
    });
    const ticketId = res.data.ticketId;

    const guild = interaction.guild;
    if (!guild) return interaction.editReply('❌ Tickets can only be created in a server.');

    const { channel, messageId } = await createTicketChannel(
      guild, interaction.user, ticketId, type, robloxUser, robloxId, dotBadge,
      issueDesc, aiResult.summary, aiResult.priority, aiResult.reason, aiResult.suggestedReply || 'No immediate answer available.', aiResult.category || 'General'
    );

    await api.patch(`/api/tickets/${ticketId}`, { channelId: channel.id, messageId, guildId: guild.id });

    return interaction.editReply(`✅ Ticket **${ticketId}** created! Priority: **${aiResult.priority}**. Channel: ${channel}`);
  } catch (err) {
    // Ghost ticket handling: if duplicate active ticket exists but its Discord channel is gone,
    // close the stale ticket and retry creation.
    if (err.response && err.response.status === 409 && err.response.data?.existingTicketId) {
      const { existingTicketId, channelId } = err.response.data;
      const guild = interaction.guild;
      if (guild) {
        try {
          await guild.channels.fetch(channelId);
          // Channel exists — real duplicate, show normal error
          return interaction.editReply(`❌ You already have an active ticket (**${existingTicketId}**). Please use or close that ticket first.`);
        } catch (fetchErr) {
          // Channel not found — ghost ticket. Close it in the DB and retry.
          console.log(`[GHOST TICKET] Channel ${channelId} not found for ticket ${existingTicketId}. Closing stale ticket.`);
          try {
            await api.patch(`/api/tickets/${existingTicketId}/close`, { reason: 'Ghost ticket: Discord channel missing' });
          } catch (closeErr) {
            console.error(`[GHOST TICKET] Failed to close stale ticket ${existingTicketId}:`, closeErr.message);
          }
          // Retry creation allowing duplicate
          try {
            const res2 = await api.post('/api/tickets', {
              discordId: interaction.user.id,
              discordUsername: interaction.user.username,
              subject: `${ticketTypeLabel(type)} — ${interaction.user.username}`,
              type: catCode,
              priority: aiResult.priority,
              robloxUser,
              robloxId,
              dotBadge,
              issueDesc,
              aiSummary: aiResult.summary,
              triageReason: aiResult.reason,
              triageIndicators: aiResult.indicators,
              suggestedReply: aiResult.suggestedReply || 'No immediate answer available.',
              allowDuplicate: true
            });
            const ticketId = res2.data.ticketId;
            if (!guild) return interaction.editReply('❌ Tickets can only be created in a server.');
            const { channel, messageId } = await createTicketChannel(
              guild, interaction.user, ticketId, type, robloxUser, robloxId, dotBadge,
              issueDesc, aiResult.summary, aiResult.priority, aiResult.reason, aiResult.suggestedReply || 'No immediate answer available.', aiResult.category || 'General'
            );
            await api.patch(`/api/tickets/${ticketId}`, { channelId: channel.id, messageId, guildId: guild.id });
            return interaction.editReply(`✅ Ticket **${ticketId}** created! Priority: **${aiResult.priority}**. Channel: ${channel}`);
          } catch (retryErr) {
            console.error(`[TICKET] Retry failed (${API_URL}):`, retryErr.response?.data || retryErr.message);
            return interaction.editReply(`❌ ${retryErr.response?.data?.error || retryErr.message}`);
          }
        }
      }
    }
    console.error(`[TICKET] Error (${API_URL}):`, err.response?.data || err.message);
    return interaction.editReply(`❌ ${err.response?.data?.error || err.message}`);
  }
}

async function collectChannelTranscript(channel) {
  if (!channel?.messages?.fetch) return [];
  const fetched = await channel.messages.fetch({ limit: 100 });
  return Array.from(fetched.values())
    .reverse()
    .map(m => ({
      author: m.author?.tag || m.author?.username || 'User',
      content: m.content || (m.embeds?.[0]?.title ? `[Embed: ${m.embeds[0].title}]` : ''),
      timestamp: m.createdAt?.toISOString() || '',
      attachments: Array.from(m.attachments?.values() || []).map(a => a.url)
    }));
}

async function handleTicketButtonAction(interaction, action, ticketId) {
  const api = apiFor(interaction.user.id);
  const memberRoles = interaction.member?.roles?.cache;
  const isStaff = [process.env.ROLE_MANAGEMENT, process.env.ROLE_EXECUTIVE, process.env.ROLE_SUPERVISORY, process.env.OOS_ROLE_ID]
    .some(id => id && memberRoles?.has(id));

  if (!isStaff) {
    return interaction.reply({ content: '❌ Only authorized support staff can perform ticket controls.', flags: MessageFlags.Ephemeral });
  }

  try {
    if (action === 'claim') {
      await api.patch(`/api/tickets/${ticketId}/claim`);
      const original = interaction.message.embeds[0];
      const updated = EmbedBuilder.from(original)
        .setColor(0x16A34A)
        .addFields({ name: 'Claimed by', value: `<@${interaction.user.id}> (${interaction.user.username})`, inline: true });
      return interaction.update({ embeds: [updated], components: [buildTicketControls(ticketId, true, false)] });
    }

    if (action === 'unclaim') {
      await api.patch(`/api/tickets/${ticketId}/unclaim`);
      const original = interaction.message.embeds[0];
      const updated = EmbedBuilder.from(original)
        .setColor(0x1E3A5F)
        .addFields({ name: 'Status Update', value: `Unclaimed by <@${interaction.user.id}>`, inline: true });
      return interaction.update({ embeds: [updated], components: [buildTicketControls(ticketId, false, false)] });
    }

    if (action === 'escalate') {
      await api.patch(`/api/tickets/${ticketId}`, { priority: 'Urgent', escalated: true });
      const original = interaction.message.embeds[0];
      const updated = EmbedBuilder.from(original)
        .setColor(0xFF0000)
        .spliceFields(0, original.fields.length, ...original.fields.map(f => {
          if (f.name === 'Priority') {
            return { name: 'Priority', value: '**Urgent**', inline: true };
          }
          return f;
        }));
      await interaction.message.edit({ embeds: [updated] });
      await interaction.channel.send(`🚨 Ticket **${ticketId}** escalated to **Urgent** by <@${interaction.user.id}>.`);

      // Send management alert
      try {
        const mgmtChannel = await interaction.client.channels.fetch(process.env.MANAGEMENT_ALERTS_CHANNEL_ID).catch(() => null);
        if (mgmtChannel) {
          await mgmtChannel.send({
            content: `<@&${process.env.ROLE_MANAGEMENT}> 🚨 **URGENT TICKET ESCALATED**\nTicket: **${ticketId}**\nChannel: <#${interaction.channel.id}>\nEscalated by: <@${interaction.user.id}>\nGuild: ${interaction.guild?.name}`,
            embeds: [updated]
          });
        }
      } catch (mgmtErr) {
        console.error(`[MGMT ALERT] Failed to send escalation alert: ${mgmtErr.message}`);
      }

      return interaction.reply({ content: `🚨 Escalated **${ticketId}** to Urgent.`, flags: MessageFlags.Ephemeral });
    }

    if (action === 'transcript') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const messages = await collectChannelTranscript(interaction.channel);
      const res = await api.post(`/api/tickets/${ticketId}/transcript`, { messages });
      return interaction.editReply(`📄 Transcript **${res.data.transcriptId}** saved (${res.data.messageCount} messages). View/download it in the Website Ticket Dashboard.`);
    }

    if (action === 'close') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      console.log(`[TICKET CLOSE] Starting close for ticket ${ticketId} in channel ${interaction.channel.id} (guild: ${interaction.guild?.id})`);

      console.log("Starting transcript generation...");

      // AI Close Summary: fetch last 20 messages and generate resolution summary
      let aiCloseSummary = 'No resolution summary available.';
      try {
        const fetched = await interaction.channel.messages.fetch({ limit: 20 });
        const closeContextMsgs = Array.from(fetched.values())
          .reverse()
          .map(m => `${m.author.username}: ${m.content || '[Embed/Attachment]'}`)
          .join('\n');

        const knowledgeRes = await api.get('/api/ai/knowledge?limit=5');
        const knowledgeRows = Array.isArray(knowledgeRes.data) ? knowledgeRes.data : [];
        const knowledgeContext = knowledgeRows.length > 0
          ? `\n\n## LKDOT Knowledge:\n${knowledgeRows.map((r, i) => `${i + 1}. ${r.knowledge_text}`).join('\n')}\n`
          : '';

        const summaryResponse = await axios.post(process.env.AI_API_URL || 'http://localhost:11434/v1/chat/completions', {
          model: process.env.AI_MODEL || 'lkd-ai',
          messages: [
            { role: 'system', content: `You are the LKDOT AI Ticket Closer. Generate a 1-sentence resolution summary describing how this ticket was resolved. Be concise.${knowledgeContext}` },
            { role: 'user', content: `Ticket messages:\n${closeContextMsgs}\n\nGenerate a 1-sentence resolution summary.` }
          ],
          temperature: 0.2,
          max_tokens: 150
        }, {
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${process.env.AI_API_KEY || ''}`
          },
          timeout: 15000
        });
        aiCloseSummary = summaryResponse.data?.choices?.[0]?.message?.content || 'No resolution summary available.';
        console.log(`[AI CLOSE SUMMARY] ${aiCloseSummary}`);
      } catch (sumErr) {
        console.error(`[AI CLOSE SUMMARY] Failed: ${sumErr.message}`);
      }

      let transcriptAttachment = null;
      if (createTranscript) {
        try {
          const transcript = await createTranscript(interaction.channel, {
            limit: -1,
            returnType: 'attachment',
            filename: `ticket-${interaction.channel.name}.html`
          });
          transcriptAttachment = transcript;
          console.log("Transcript generated, attempting to send to log channel...");

          const logChannel = await interaction.client.channels.fetch(process.env.TICKET_LOG_CHANNEL_ID || '1545858901239668907').catch(() => null);
          if (logChannel) {
            await logChannel.send({
              content: `🔴 Ticket **${interaction.channel.name}** closed by ${interaction.user.tag}.\n\n📝 **Resolution Summary:** ${aiCloseSummary}`,
              files: [transcriptAttachment]
            });
            console.log("✅ Transcript sent to log channel.");
          } else {
            console.error(`[TICKET CLOSE] Log channel 1545858901239668907 not found`);
          }
        } catch (err) {
          console.error(`[TICKET CLOSE] Failed to generate/send HTML transcript: ${err.message}`);
        }
      } else {
        console.warn('[TICKETS] discord-html-transcripts not available; HTML transcript generation will be skipped.');
      }

      // Save transcript to database via API
      try {
        const messages = await collectChannelTranscript(interaction.channel);
        const res = await api.post(`/api/tickets/${ticketId}/transcript`, { messages });
        console.log(`[TICKET CLOSE] Transcript saved to database: ${res.data.transcriptId} (${res.data.messageCount} messages)`);
      } catch (err) {
        console.error(`[TICKET CLOSE] Failed to save transcript to database: ${err.response?.data?.error || err.message}`);
      }

      // Close ticket in database
      let closeReason = `Closed in Discord by ${interaction.user.username}`;
      try {
        await api.patch(`/api/tickets/${ticketId}/close`, { reason: closeReason });
        console.log(`[TICKET CLOSE] Ticket ${ticketId} closed in database`);
      } catch (err) {
        console.error(`[TICKET CLOSE] Failed to close ticket in database: ${err.response?.data?.error || err.message}`);
      }

      // Send DM to ticket creator
      try {
        const topic = interaction.channel.topic || '';
        const creatorMatch = topic.match(/Creator:\s*(\d+)/);
        const creatorId = creatorMatch ? creatorMatch[1] : null;
        if (creatorId) {
          const creatorUser = await interaction.client.users.fetch(creatorId).catch(() => null);
          if (creatorUser) {
            const dmEmbed = new EmbedBuilder()
              .setTitle('Heads Up! Your ticket was deleted')
              .setDescription(`@${creatorUser.username}, we deleted your ticket that was created on ${new Date().toLocaleString()}. with reason: ${closeReason}.\n\nYou can check further information on your ticket transcript, simply log in & check messages you may have missed!`)
              .setColor(0xA67C52)
              .setFooter({ text: 'LAKEVIEW DOT | Ticket System' });
            await creatorUser.send({ embeds: [dmEmbed] });
            console.log(`[TICKET CLOSE] DM sent to ticket creator ${creatorId}`);
          }
        }
      } catch (dmErr) {
        console.log('Could not DM user');
      }

      // Update embed and controls
      const original = interaction.message.embeds[0];
      const updated = EmbedBuilder.from(original)
        .setColor(0x4B5563)
        .addFields({ name: 'Closed by', value: `<@${interaction.user.id}>`, inline: true });
      await interaction.message.edit({ embeds: [updated], components: [buildTicketControls(ticketId, false, true)] });
      await interaction.channel.send(`🔒 Ticket **${ticketId}** closed by <@${interaction.user.id}>. Transcript archived.`);

      // Delete the channel AFTER transcript is sent and DM is delivered
      try {
        await interaction.channel.delete(`Ticket ${ticketId} closed by ${interaction.user.username}`);
        console.log(`[TICKET CLOSE] Channel ${interaction.channel.id} deleted`);
      } catch (err) {
        console.error(`[TICKET CLOSE] Failed to delete channel: ${err.response?.data?.error || err.message}`);
      }

      return interaction.editReply(`🔒 Ticket **${ticketId}** closed and transcript saved.`);
    }

    if (action === 'reopen') {
      await api.patch(`/api/tickets/${ticketId}/reopen`);
      const original = interaction.message.embeds[0];
      const updated = EmbedBuilder.from(original)
        .setColor(0x16A34A)
        .addFields({ name: 'Reopened by', value: `<@${interaction.user.id}>`, inline: true });
      return interaction.update({ embeds: [updated], components: [buildTicketControls(ticketId, false, false)] });
    }
  } catch (err) {
    const msg = `❌ ${err.response?.data?.error || err.message}`;
    if (interaction.deferred || interaction.replied) return interaction.editReply(msg);
    return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
  }
}

module.exports = {
  buildTicketPanel,
  buildExtendedTicketPanel,
  handleTicketButton,
  handleTicketModalSubmit,
  handleTicketButtonAction,
  createTicketChannel,
  collectChannelTranscript,
  ticketTypeLabel,
  normalizeCategoryCode,
  PRIORITY_LEVELS
};
