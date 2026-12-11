const path = require('path');
const axios = require('axios');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const { Client, GatewayIntentBits, REST, Routes, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, SlashCommandBuilder, MessageFlags } = require('discord.js');
const { apiFor, API_URL, isConfiguredInternalApiKey } = require('./apiClient');
const { buildMainCommands, buildOosCommand } = require('./commands/registry');
const { getRegistrationPlan } = require('./registrationMode');
const { dispatchCommand } = require('./handlers/commandDispatcher');
const { isAllowed } = require('./commands/invocationRegistry');
const { handleAutomaticCommand } = require('./handlers/automaticCommands');
const { handlePanelButton, handleModalSubmit } = require('./handlers/panels');
const { buildTicketPanel, handleTicketButton, handleTicketModalSubmit, handleTicketButtonAction } = require('./handlers/tickets');
const {
  createSyncServer,
  reconcileDiscordMember,
  reconcileAllRoleAssignments
} = require('./handlers/syncServer');
const { speakInChannel, playWelcome, leaveChannel, getAllVoiceStates, processDueVoiceAnnouncements } = require('./handlers/voiceHandler');
const { registry } = require('./commands/invocationRegistry');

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

client.on('guildMemberAdd', async (member) => {
  const managedGuildIds = new Set([process.env.DISCORD_GUILD_ID, process.env.OOS_GUILD_ID, process.env.TEST_GUILD_ID].filter(Boolean));
  if (managedGuildIds.has(member.guild.id)) queueRoleReconciliation(member.id);

  if (welcomeEnabled && process.env.CHANNEL_WELCOME) {
    const ch = member.guild.channels.cache.get(process.env.CHANNEL_WELCOME) || await member.guild.channels.fetch(process.env.CHANNEL_WELCOME).catch(() => null);
    if (ch) {
      const embed = new EmbedBuilder()
        .setTitle('🏛️ Welcome to Lakeview City Department of Transportation')
        .setDescription(`Welcome <@${member.id}> to **LKDOT**!\n\n• Visit our portal to apply or sign in using \`/login\`.\n• Run \`.divisions\` to explore divisions or open a support ticket if you need help.`)
        .setColor(0x1E3A5F)
        .setTimestamp()
        .setFooter({ text: 'Keeping Lakeview Moving • LKDOT' });
      await ch.send({ content: `<@${member.id}>`, embeds: [embed] }).catch(() => {});
    }
  }
  apiFor().post('/api/bot/logs', { category: 'welcome', level: 'info', actorDiscordId: member.id, guildId: member.guild.id, message: `Member joined: ${member.user.tag}` }).catch(() => {});
});

client.on('guildMemberRemove', async (member) => {
  if (process.env.CHANNEL_LEAVE) {
    const ch = member.guild.channels.cache.get(process.env.CHANNEL_LEAVE) || await member.guild.channels.fetch(process.env.CHANNEL_LEAVE).catch(() => null);
    if (ch) {
      const embed = new EmbedBuilder()
        .setTitle('👋 Member Departed')
        .setDescription(`**${member.user?.tag || member.id}** (<@${member.id}>) has left the server.`)
        .setColor(0x64748B)
        .setTimestamp()
        .setFooter({ text: 'Lakeview City Department of Transportation' });
      await ch.send({ embeds: [embed] }).catch(() => {});
    }
  }
  apiFor().post('/api/bot/logs', { category: 'leave', level: 'info', actorDiscordId: member.id, guildId: member.guild.id, message: `Member left: ${member.user?.tag || member.id}` }).catch(() => {});
});

client.once('clientReady', async () => {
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

    // AI Auto-Responder: respond in unclaimed ticket channels
    try {
      const ticketRes = await apiFor().get(`/api/tickets?channelId=${message.channel.id}&status=open`);
      const tickets = Array.isArray(ticketRes.data) ? ticketRes.data : [];
      const ticket = tickets[0];
      if (ticket && ticket.discord_id === message.author.id && ticket.status === 'open' && !ticket.claimed_by) {
        await message.channel.sendTyping();
        try {
          const knowledgeRes = await apiFor().get('/api/ai/knowledge?limit=10');
          const knowledgeRows = Array.isArray(knowledgeRes.data) ? knowledgeRes.data : [];
          const knowledgeContext = knowledgeRows.length > 0
            ? `\n\n## LKDOT Knowledge:\n${knowledgeRows.map((r, i) => `${i + 1}. ${r.knowledge_text}`).join('\n')}\n`
            : '';

          const fetched = await message.channel.messages.fetch({ limit: 10 });
          const messages = Array.from(fetched.values())
            .reverse()
            .map(m => ({
              role: m.author.id === message.client.user.id ? 'assistant' : m.author.id === message.author.id ? 'user' : 'system',
              content: m.content || '[Embed/Attachment]'
            }));

          const aiResponse = await axios.post(process.env.AI_API_URL || 'http://localhost:11434/v1/chat/completions', {
            model: process.env.AI_MODEL || 'lkd-ai',
            messages: [
              { role: 'system', content: `You are the LKDOT AI Assistant in a support ticket channel. Respond helpfully and briefly to the ticket creator. Use this LKDOT-specific knowledge:${knowledgeContext}` },
              ...messages
            ],
            temperature: 0.3,
            max_tokens: 300
          }, {
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${process.env.AI_API_KEY || ''}`
            },
            timeout: 15000
          });

          const replyText = aiResponse.data?.choices?.[0]?.message?.content || 'I am having trouble thinking right now, a staff member will assist you shortly.';
          await message.channel.send(replyText);
        } catch (aiErr) {
          console.error('[AI AUTO-RESPONDER] Error:', aiErr.message);
          await message.channel.send('I am having trouble thinking right now, a staff member will assist you shortly.');
        }
        return;
      }
    } catch (err) {
      console.error('[AI AUTO-RESPONDER] Ticket check error:', err.message);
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

    if (commandName === 'panel') {
      const subCommand = (args[0] || 'ticket').toLowerCase();
      if (subCommand === 'ticket') {
        const panelPayload = buildTicketPanel();
        return message.channel.send(panelPayload);
      }
      return message.reply('Usage: `.panel ticket` — Open the support ticket panel.');
    }

    if (commandName === 'aiteach') {
      const hasMgmt = message.member?.roles?.cache?.has(process.env.ROLE_MANAGEMENT);
      const hasExec = message.member?.roles?.cache?.has(process.env.ROLE_EXECUTIVE);
      if (!hasMgmt && !hasExec) {
        return message.reply('❌ `.aiteach` is restricted to Management and Executive staff.');
      }

      const subCommand = (args[0] || '').toLowerCase();

      if (subCommand === 'list') {
        try {
          const api = apiFor(message.author.id);
          const res = await api.get('/api/ai/knowledge?limit=10');
          const rows = Array.isArray(res.data) ? res.data : [];
          if (rows.length === 0) {
            return message.reply('📭 No AI knowledge entries found.');
          }
          const lines = rows.map(r => `• \`#${r.id}\`: ${r.knowledge_text.slice(0, 100)}${r.knowledge_text.length > 100 ? '...' : ''}`).join('\n');
          return message.reply(`📚 **AI Knowledge (recent 10):**\n${lines}`);
        } catch (err) {
          console.error('[AITEACH LIST] Error:', err.message);
          return message.reply('❌ Failed to list AI knowledge.');
        }
      }

      if (subCommand === 'remove') {
        const id = args[1];
        if (!id || isNaN(parseInt(id))) {
          return message.reply('Usage: `.aiteach remove <id>` — Delete a knowledge rule by ID.');
        }
        try {
          const api = apiFor(message.author.id);
          const row = await api.get(`/api/ai/knowledge/${id}`).then(r => r.data);
          await api.delete(`/api/ai/knowledge/${id}`);
          // Log removal to AI_LOG_CHANNEL_ID
          try {
            const logChannel = await message.client.channels.fetch(process.env.AI_LOG_CHANNEL_ID).catch(() => null);
            if (logChannel) {
              await logChannel.send({
                embeds: [new EmbedBuilder()
                  .setTitle('🗑️ AI Knowledge Removed')
                  .setDescription(`Removed knowledge entry #${id}\n**Text:** ${row.knowledge_text?.slice(0, 500) || 'N/A'}`)
                  .addFields({ name: 'Removed by', value: `<@${message.author.id}>`, inline: true })
                  .setColor(0xDC2626)
                  .setTimestamp()]
              });
            }
          } catch (logErr) {
            console.error('[AI LOG] Failed to log removal:', logErr.message);
          }
          return message.reply(`✅ Knowledge entry #${id} removed.`);
        } catch (err) {
          console.error('[AITEACH REMOVE] Error:', err.message);
          return message.reply(`❌ Failed to remove entry #${id}: ${err.response?.data?.error || err.message}`);
        }
      }

      // Default: add
      const knowledgeText = args.join(' ').trim();
      if (!knowledgeText) {
        return message.reply('Usage: `.aiteach add <text>` — Save a rule. Or use `.aiteach list` / `.aiteach remove <id>`.');
      }
      try {
        const api = apiFor(message.author.id);
        const res = await api.post('/api/ai/knowledge', {
          knowledge_text: knowledgeText,
          added_by: message.author.id
        });
        // Log addition to AI_LOG_CHANNEL_ID
        try {
          const logChannel = await message.client.channels.fetch(process.env.AI_LOG_CHANNEL_ID).catch(() => null);
          if (logChannel) {
            await logChannel.send({
              embeds: [new EmbedBuilder()
                .setTitle('➕ AI Knowledge Added')
                .setDescription(`Added knowledge entry #${res.data.id}\n**Text:** ${knowledgeText.slice(0, 500)}`)
                .addFields({ name: 'Added by', value: `<@${message.author.id}>`, inline: true })
                .setColor(0x16A34A)
                .setTimestamp()]
            });
          }
        } catch (logErr) {
          console.error('[AI LOG] Failed to log addition:', logErr.message);
        }
        return message.reply(`✅ AI knowledge saved (ID: \`${res.data.id}\`): "${knowledgeText}"`);
      } catch (err) {
        console.error('[AITEACH] Failed to save knowledge:', err.response?.data?.error || err.message);
        return message.reply(`❌ Failed to save AI knowledge: ${err.response?.data?.error || err.message}`);
      }
    }

    if (commandName === 'ticket') {
      const subCommand = (args[0] || '').toLowerCase();
      const hasMgmt = message.member?.roles?.cache?.has(process.env.ROLE_MANAGEMENT);
      const hasExec = message.member?.roles?.cache?.has(process.env.ROLE_EXECUTIVE);
      if (!hasMgmt && !hasExec) {
        return message.reply('❌ `.ticket` is restricted to Management and Executive staff.');
      }

      if (subCommand === 'forceclose') {
        const ticketId = args[1];
        const api = apiFor(message.author.id);

        if (ticketId) {
          // Force close a specific ticket
          try {
            const ticket = await api.get(`/api/tickets/${ticketId}`).then(r => r.data);
            if (!ticket) {
              return message.reply(`❌ Ticket **${ticketId}** not found in the database.`);
            }
            await api.patch(`/api/tickets/${ticketId}/close`, { reason: `Force closed by ${message.author.username}` });
            // Delete the Discord channel if it still exists
            if (ticket.channel_id) {
              try {
                const channel = await message.guild.channels.fetch(ticket.channel_id).catch(() => null);
                if (channel) await channel.delete(`Force closed by ${message.author.username}`);
              } catch {}
            }
            return message.reply(`✅ Ticket **${ticketId}** forcefully closed in the database.`);
          } catch (err) {
            console.error('[TICKET FORCECLOSE] Error:', err.response?.data?.error || err.message);
            return message.reply(`❌ Failed to force close ticket: ${err.response?.data?.error || err.message}`);
          }
        } else {
          // Force close all open tickets for the user
          try {
            const tickets = await api.get(`/api/tickets?discordId=${message.author.id}&status=open`).then(r => r.data);
            const arr = Array.isArray(tickets) ? tickets : [];
            for (const t of arr) {
              try {
                await api.patch(`/api/tickets/${t.ticket_id}/close`, { reason: `Force closed by ${message.author.username}` });
                if (t.channel_id) {
                  try {
                    const channel = await message.guild.channels.fetch(t.channel_id).catch(() => null);
                    if (channel) await channel.delete(`Force closed by ${message.author.username}`);
                  } catch {}
                }
              } catch {}
            }
            return message.reply(`✅ Force closed ${arr.length} open ticket(s) in the database.`);
          } catch (err) {
            console.error('[TICKET FORCECLOSE] Error:', err.response?.data?.error || err.message);
            return message.reply(`❌ Failed to force close tickets: ${err.response?.data?.error || err.message}`);
          }
        }
      }

      return message.reply('Usage: `.ticket forceclose <TICKET_ID>` — Force close a ticket in the database. Omit the ID to close all your open tickets.');
    }

    if (commandName === 'ai') {
      const subCommand = (args[0] || '').toLowerCase();
      const hasMgmt = message.member?.roles?.cache?.has(process.env.ROLE_MANAGEMENT);
      const hasSup = message.member?.roles?.cache?.has(process.env.ROLE_GENERAL_SUPPORT);
      const hasExec = message.member?.roles?.cache?.has(process.env.ROLE_EXECUTIVE);
      if (!hasMgmt && !hasSup && !hasExec) {
        return message.reply('❌ `.ai` is restricted to Management, Supervisory, and Executive staff.');
      }

      if (subCommand === 'assist') {
        const question = args.slice(1).join(' ').trim();
        if (!question) {
          return message.reply('Usage: `.ai assist <question>` — Ask the AI copilot about this ticket.');
        }
        try {
          // Find current channel's ticket
          const ticketRes = await apiFor(message.author.id).get(`/api/tickets?channelId=${message.channel.id}&status=open`);
          const tickets = Array.isArray(ticketRes.data) ? ticketRes.data : [];
          const ticket = tickets[0];
          if (!ticket) {
            return message.reply('❌ No active ticket found in this channel.');
          }

          // Fetch knowledge
          const knowledgeRes = await apiFor(message.author.id).get('/api/ai/knowledge?limit=10');
          const knowledgeRows = Array.isArray(knowledgeRes.data) ? knowledgeRes.data : [];
          const knowledgeContext = knowledgeRows.length > 0
            ? `\n\n## LKDOT Knowledge:\n${knowledgeRows.map((r, i) => `${i + 1}. ${r.knowledge_text}`).join('\n')}\n`
            : '';

          // Fetch last 10 messages for context
          const fetched = await message.channel.messages.fetch({ limit: 10 });
          const contextMsgs = Array.from(fetched.values())
            .reverse()
            .map(m => `${m.author.username}: ${m.content || '[Embed/Attachment]'}`)
            .join('\n');

          const aiResponse = await axios.post(process.env.AI_API_URL || 'http://localhost:11434/v1/chat/completions', {
            model: process.env.AI_MODEL || 'lkd-ai',
            messages: [
              { role: 'system', content: `You are the LKDOT AI Staff Copilot. Help staff answer ticket questions accurately based on LKDOT knowledge and ticket context.${knowledgeContext}` },
              { role: 'user', content: `Ticket context (recent messages):\n${contextMsgs}\n\nStaff question: ${question}` }
            ],
            temperature: 0.2,
            max_tokens: 300
          }, {
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${process.env.AI_API_KEY || ''}`
            },
            timeout: 15000
          });

          const replyText = aiResponse.data?.choices?.[0]?.message?.content || 'I am having trouble thinking right now, please try again later.';
          await message.author.send(`🤖 **AI Copilot — Ticket ${ticket.ticket_id}**\n\n${replyText}`);
          await message.reply('🔐 I sent the AI response to your direct messages.');

          // Log AI assist to AI_LOG_CHANNEL_ID
          try {
            const logChannel = await message.client.channels.fetch(process.env.AI_LOG_CHANNEL_ID).catch(() => null);
            if (logChannel) {
              await logChannel.send({
                embeds: [new EmbedBuilder()
                  .setTitle('🤖 AI Assist Log')
                  .setDescription(`**Staff:** <@${message.author.id}>\n**Ticket:** ${ticket.ticket_id}\n**Question:** ${question.slice(0, 500)}\n**AI Answer:** ${replyText.slice(0, 1000)}`)
                  .setColor(0x3B82F6)
                  .setTimestamp()]
              });
            }
          } catch (logErr) {
            console.error('[AI LOG] Failed to log AI assist:', logErr.message);
          }
        } catch (err) {
          console.error('[AI ASSIST] Error:', err.message);
          await message.reply('❌ AI assist failed. Check console for details.');
        }
        return;
      }

      return message.reply('Usage: `.ai assist <question>` — Ask the AI copilot about the current ticket.');
    }

    const knownCommands = new Set(Object.keys(registry));

    if (!knownCommands.has(commandName)) return;

    await dispatchCommand({
      commandName, subcommand: null, actor: message.author, member: message.member, guild: message.guild, channel: message.channel, args, restText: args.join(' '),
      getOptionUser: () => null, getOptionString: () => null, getOptionInt: () => null, getOptionChannel: () => null,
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

  // Sync command registry & start heartbeat + voice scheduler
  const cmdPayload = Object.values(registry).map(c => ({
    name: c.name,
    category: c.oos ? 'oos' : (c.name.startsWith('voice') || ['speak', 'tts', 'say'].includes(c.name) ? 'voice' : (c.name.startsWith('ticket') ? 'tickets' : 'operations')),
    description: `LKDOT ${c.name} command`,
    types: c.types
  }));
  apiFor().post('/api/bot/commands/sync', { commands: cmdPayload }).catch(() => {});

  const sendHeartbeat = () => {
    const guilds = Array.from(client.guilds.cache.values()).map(g => ({ id: g.id, name: g.name, memberCount: g.memberCount }));
    apiFor().post('/api/bot/heartbeat', {
      botId: 'lkdot-management',
      botTag: client.user?.tag || 'LKDOT Management#5252',
      uptimeSeconds: Math.floor(process.uptime()),
      guildCount: guilds.length,
      guilds,
      commandsCount: cmdPayload.length,
      registrationMode: process.env.BOT_REGISTRATION_MODE || 'test',
      voiceState: { guilds: getAllVoiceStates() }
    }).catch(() => {});
  };
  sendHeartbeat();
  setInterval(sendHeartbeat, 30 * 1000);
  setInterval(() => processDueVoiceAnnouncements(client), 30 * 1000);
});

client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'ticket') {
        const catBtn = interaction.options.getString('category') || 'dot_general_btn';
        return handleTicketButton(interaction, catBtn);
      }
      if (interaction.commandName === 'speak') {
        await interaction.deferReply();
        return speakInChannel(interaction, interaction.options.getString('text'));
      }
      const subcommand = interaction.options.getSubcommand(false);
      await interaction.deferReply({ flags: ['oos', 'executive', 'login', 'complaint', 'panel-deploy', 'ticketpanel', 'audit'].includes(interaction.commandName) ? MessageFlags.Ephemeral : 0 });

      return dispatchCommand({
        commandName: interaction.commandName, subcommand, actor: interaction.user, member: interaction.member, guild: interaction.guild, channel: interaction.channel, args: [], restText: '',
        getOptionUser: (n) => interaction.options.getUser(n), getOptionString: (n) => interaction.options.getString(n), getOptionInt: (n) => interaction.options.getInteger(n), getOptionChannel: (n) => interaction.options.getChannel(n), getOptionAttachment: (n) => interaction.options.getAttachment(n),
        reply: async (payload) => {
          if (typeof payload === 'string') return interaction.editReply(payload);
          const { ephemeral, ...clean } = payload;
          return interaction.editReply(clean);
        },
        renderShiftPanel: (targetId, shiftType, targetName) => renderShiftPanelInteraction(interaction, targetId, shiftType, targetName, false)
      });
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId.startsWith('modal|ticket')) return handleTicketModalSubmit(interaction);
      return handleModalSubmit(interaction);
    }

    if (interaction.isButton()) {
      const parts = interaction.customId.split('|');
      if (parts[0] === 'panel') return handlePanelButton(interaction, parts[1]);
      if (parts[0] === 'shift') {
        const [, action, targetId, shiftType] = parts;
        if (interaction.user.id !== targetId && !interaction.member.roles.cache.has(process.env.ROLE_MANAGEMENT)) return interaction.reply({ content: '❌ This is not your shift panel.', flags: MessageFlags.Ephemeral });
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
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          await apiFor(interaction.user.id).post('/api/loa/action', { requestId, action });
          const label = action === 'approve' ? 'Approved' : 'Declined';
          await interaction.message.edit({ components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('disabled').setLabel(`${label} by ${interaction.user.username}`).setStyle(ButtonStyle.Secondary).setDisabled(true))] });
          return interaction.editReply(`✅ LOA \`${requestId}\` ${label.toLowerCase()} for <@${targetId}>.`);
        } catch (err) { return interaction.editReply(`❌ ${err.response?.data?.error || 'Error processing LOA action.'}`); }
      }
      if (parts[0] === 'app') {
        const [, decision, applicationId] = parts;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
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
      if (['dot_general_btn', 'dot_mgmt_btn', 'dot_personnel_btn', 'dot_training_btn', 'dot_recruitment_btn', 'dot_website_btn', 'dot_technical_btn', 'dot_oos_btn'].includes(interaction.customId)) {
        return handleTicketButton(interaction, interaction.customId);
      }
      if (interaction.customId.startsWith('ticket|')) {
        const [, action, ticketId] = interaction.customId.split('|');
        return handleTicketButtonAction(interaction, action, ticketId);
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
    if (isUpdate) return interaction.reply({ content: `❌ ${msg}`, flags: MessageFlags.Ephemeral });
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