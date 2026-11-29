require('dotenv').config();
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const axios = require('axios');
const express = require('express');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]
});

const API_URL = process.env.API_URL || 'http://localhost:3001';
const SHIFT_TYPES = ['On Duty', 'Supervisory Shift', 'HOD', 'COD', 'FTO'];

// --- EXPRESS SERVER (OOS REPORTS) ---
const app = express();
app.use(express.json());

app.post('/send-oos-report', async (req, res) => {
  const { complaintId, name, category, subject, description } = req.body;
  try {
    const forumChannel = await client.channels.fetch(process.env.OOS_FORUM_CHANNEL_ID);
    const logChannel = await client.channels.fetch(process.env.OOS_LOG_CHANNEL_ID);
    if (!forumChannel || !logChannel) return res.status(404).json({ error: 'Channels not found' });

    const reportEmbed = new EmbedBuilder()
      .setAuthor({ name: 'Operator Report Submitted', iconURL: 'https://i.imgur.com/your-oos-logo.png' }) 
      .setDescription(`A report was submitted at <t:${Math.floor(Date.now() / 1000)}:R>. This is report ID: **${complaintId}**\n\n- Reporter: **${name}**\n- User: **${subject}**\n- Reason: **${category}**\n- Evidence: **${description}**\n\n> Please ensure all actions are taken in best interest of the department.`)
      .setColor(0x2f3136);

    const claimRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`claim_${complaintId}`).setLabel('Claim Report').setStyle(ButtonStyle.Secondary)
    );

    await forumChannel.threads.create({
      name: `Report | ${complaintId} | ${subject}`,
      message: { content: `<@&${process.env.OOS_ROLE_ID}>`, embeds: [reportEmbed], components: [claimRow] }
    });

    await logChannel.send({ content: `<@&${process.env.OOS_ROLE_ID}>\n**${name}** reported **${subject}** for *${category}* at <t:${Math.floor(Date.now() / 1000)}:R>. Check below for more information.` });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create OOS post.' });
  }
});
app.listen(3002, () => console.log('🤖 Bot API listening on port 3002'));

// --- SLASH COMMANDS SETUP ---
const slashCommands = [
  new SlashCommandBuilder().setName('ping').setDescription('Test if the bot is awake'),
  new SlashCommandBuilder()
    .setName('shift-manage')
    .setDescription('Manage your current shift')
    .addStringOption(option => 
      option.setName('type').setDescription('The shift type to use').setRequired(true)
      .addChoices(...SHIFT_TYPES.map(t => ({ name: t, value: t })))
    ),
  new SlashCommandBuilder()
    .setName('shift-admin')
    .setDescription('Manage a staff member\'s shift')
    .addUserOption(option => option.setName('user').setDescription('The user to manage').setRequired(true)),
  new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('View the top shift leaders')
];

client.once('ready', async () => {
  console.log(`✅ Logged in as ${client.user.tag}!`);
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    await rest.put(Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, process.env.DISCORD_GUILD_ID), { body: slashCommands });
    console.log('✅ Slash commands registered!');
  } catch (error) {
    console.error('❌ Failed to register commands:', error);
  }
});

// --- HELPER: Format Time ---
function formatDuration(seconds) {
  if (!seconds) return "0 seconds";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  let str = [];
  if (h > 0) str.push(`${h} hours`);
  if (m > 0) str.push(`${m} minutes`);
  if (s > 0 || str.length === 0) str.push(`${s} seconds`);
  return str.join(', ');
}

// --- INTERACTION HANDLER ---
client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand() && !interaction.isButton() && !interaction.isStringSelectMenu()) return;

  // ─── SLASH COMMANDS ───
  if (interaction.isChatInputCommand()) {
    await interaction.deferReply();

    if (interaction.commandName === 'ping') {
      return interaction.editReply('🏓 Pong!');
    }

    if (interaction.commandName === 'shift-manage') {
      const type = interaction.options.getString('type');
      const user = interaction.user;
      await renderShiftPanel(interaction, user.id, type);
    }

    if (interaction.commandName === 'shift-admin') {
      const targetUser = interaction.options.getUser('user');
      const isManagement = interaction.member.roles.cache.has(process.env.ROLE_MANAGEMENT) || interaction.member.roles.cache.has(process.env.ROLE_EXECUTIVE);
      
      if (!isManagement) return interaction.editReply('❌ You do not have permission to use this.');

      // Default to On Duty for admin view
      await renderShiftPanel(interaction, targetUser.id, 'On Duty', targetUser.username);
    }

    if (interaction.commandName === 'leaderboard') {
      try {
        const res = await axios.get(`${API_URL}/api/shifts/leaderboard/top`);
        const top = res.data;
        
        const embed = new EmbedBuilder()
          .setTitle('🏆 Shift Leaderboard')
          .setColor(0xF1C40F)
          .setDescription(top.length === 0 ? 'No shifts logged yet.' : '');

        for (let i = 0; i < top.length; i++) {
          embed.addFields({ 
            name: `#${i + 1} - <@${top[i].discord_id}>`, 
            value: `Total: ${formatDuration(top[i].total_seconds)}`,
            inline: false 
          });
        }
        await interaction.editReply({ embeds: [embed] });
      } catch (err) {
        await interaction.editReply('❌ Failed to load leaderboard.');
      }
    }
  }

  // ─── BUTTONS ───
  if (interaction.isButton()) {
    const [action, targetId, shiftType] = interaction.customId.split('_');
    
    if (action === 'shift') {
      // Only allow the person who opened it (or admin) to click
      if (interaction.user.id !== targetId && !interaction.member.roles.cache.has(process.env.ROLE_MANAGEMENT)) {
        return interaction.reply({ content: '❌ This is not your shift panel.', ephemeral: true });
      }

      // Add On Duty role logic
      try {
        const member = await interaction.guild.members.fetch(targetId);
        if (action === 'start' || action === 'resume') await member.roles.add(process.env.ROLE_ON_DUTY).catch(()=>{});
        if (action === 'end') await member.roles.remove(process.env.ROLE_ON_DUTY).catch(()=>{});
      } catch(e) {}

      await axios.post(`${API_URL}/api/shifts/action`, { discordId: targetId, shiftType, action }).catch(()=>{});
      await renderShiftPanel(interaction, targetId, shiftType, null, true);
    }
  }
});

// --- RENDER PANEL ---
async function renderShiftPanel(interaction, targetId, shiftType, targetName = null, isUpdate = false) {
  try {
    const res = await axios.get(`${API_URL}/api/shifts/${targetId}/${shiftType}`);
    const data = res.data;

    const embed = new EmbedBuilder()
      .setTitle(targetName ? `Shift Management: @${targetName}` : 'Shift Management')
      .setColor(0x2f3136);

    // Top Section: All Time
    embed.addFields({
      name: '📋 All Time Information',
      value: `**Shift Count:** ${data.shiftCount}\n**Total Duration:** ${formatDuration(data.totalSeconds)}\n**Average Duration:** ${formatDuration(data.averageSeconds)}`,
      inline: false
    });

    // Middle Section: Current/Last Shift
    let statusField = '';
    if (data.currentShift) {
      const cs = data.currentShift;
      const startTimestamp = Math.floor(new Date(cs.start_time + 'Z').getTime() / 1000);
      
      if (cs.status === 'active') {
        embed.setColor(0x2ECC71); // Green
        statusField = `**Status:** 🟢 On Shift\n**Started:** <t:${startTimestamp}:R>\n**Shift Type:** ${shiftType}`;
      } else if (cs.status === 'paused') {
        embed.setColor(0xF1C40F); // Yellow
        const breakTs = Math.floor(new Date(cs.break_start_time + 'Z').getTime() / 1000);
        statusField = `**Status:** 🟡 On Break\n**Started:** <t:${startTimestamp}:R>\n**Break Started:** <t:${breakTs}:R>\n**Shift Type:** ${shiftType}`;
      }
    } else {
      statusField = `**Status:** ⚪ Off Duty\n**Shift Type:** ${shiftType}`;
    }
    
    embed.addFields({ name: '⏱️ Current Shift', value: statusField, inline: false });

    // Buttons
    const row = new ActionRowBuilder();
    if (!data.currentShift) {
      row.addComponents(new ButtonBuilder().setCustomId(`shift_start_${targetId}_${shiftType}`).setLabel('Start').setStyle(ButtonStyle.Success).setEmoji('⏱️'));
    } else if (data.currentShift.status === 'active') {
      row.addComponents(
        new ButtonBuilder().setCustomId(`shift_pause_${targetId}_${shiftType}`).setLabel('Pause').setStyle(ButtonStyle.Primary).setEmoji('⏸️'),
        new ButtonBuilder().setCustomId(`shift_end_${targetId}_${shiftType}`).setLabel('End').setStyle(ButtonStyle.Danger).setEmoji('⏹️')
      );
    } else if (data.currentShift.status === 'paused') {
      row.addComponents(
        new ButtonBuilder().setCustomId(`shift_resume_${targetId}_${shiftType}`).setLabel('Resume').setStyle(ButtonStyle.Primary).setEmoji('▶️'),
        new ButtonBuilder().setCustomId(`shift_end_${targetId}_${shiftType}`).setLabel('End').setStyle(ButtonStyle.Danger).setEmoji('⏹️')
      );
    }

    // Dropdown for Admins
    const components = [row];
    if (targetName && interaction.member.roles.cache.has(process.env.ROLE_MANAGEMENT)) {
      const select = new StringSelectMenuBuilder()
        .setCustomId(`shift_adminactions_${targetId}_${shiftType}`)
        .setPlaceholder('Shift Actions')
        .addOptions([
          { label: 'View Shift List', description: 'View all shifts for this user', value: 'view' },
          { label: 'Modify Shift', description: 'Modify a shift: add, remove, or set time', value: 'modify' },
          { label: 'Delete Shift', description: 'Delete a shift', value: 'delete' },
          { label: 'Clear User Shifts', description: 'Clear all shifts in this shift type', value: 'clear' },
        ]);
      components.push(new ActionRowBuilder().addComponents(select));
    }

    if (isUpdate) {
      await interaction.update({ embeds: [embed], components });
    } else {
      await interaction.editReply({ embeds: [embed], components });
    }
  } catch (err) {
    console.error(err);
    if (isUpdate) return interaction.reply({ content: '❌ Error updating shift.', ephemeral: true });
    await interaction.editReply('❌ Failed to load shift data.');
  }
}

// Keep OOS Report logic and Announcement Sync below...
client.on('messageCreate', async message => {
  if (message.author.bot) return;
  if (message.channel.id === '1478142273169526864') {
    try {
      const lines = message.content.split('\n');
      const title = lines[0].substring(0, 80) || 'New Announcement';
      const content = lines.length > 1 ? lines.slice(1).join('\n') : message.content;
      await axios.post(`${API_URL}/api/announcements/sync`, { title: title, content: content, discord_message_id: message.id, author_name: message.author.username });
    } catch (err) {}
  }
});

client.login(process.env.DISCORD_TOKEN);