require('dotenv').config();
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const axios = require('axios');
const express = require('express');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]
});

const API_URL = process.env.API_URL || 'http://localhost:3001';

// --- EXPRESS SERVER ---
const app = express();
app.use(express.json());

// Receive OOS Reports
app.post('/send-oos-report', async (req, res) => {
  const { complaintId, name, category, subject, description } = req.body;
  try {
    const forumChannel = await client.channels.fetch(process.env.OOS_FORUM_CHANNEL_ID);
    const logChannel = await client.channels.fetch(process.env.OOS_LOG_CHANNEL_ID);
    
    const reportEmbed = new EmbedBuilder()
      .setAuthor({ name: 'Operator Report Submitted' }) 
      .setDescription(`A report was submitted. ID: **${complaintId}**\n\n- Reporter: **${name}**\n- User: **${subject}**\n- Reason: **${category}**\n- Details: **${description}**`)
      .setColor(0x2f3136);

    const claimRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`claim_${complaintId}`).setLabel('Claim Report').setStyle(ButtonStyle.Secondary)
    );

    await forumChannel.threads.create({ name: `Report | ${subject}`, message: { content: `<@&${process.env.OOS_ROLE_ID}>`, embeds: [reportEmbed], components: [claimRow] } });
    await logChannel.send({ content: `<@&${process.env.OOS_ROLE_ID}> New report by **${name}** regarding **${subject}**.` });
    res.json({ success: true });
  } catch (error) { res.status(500).json({ error: 'Failed' }); }
});

// Receive LOA Requests
app.post('/send-loa-request', async (req, res) => {
  const { requestId, discordId, displayName, reason, startDate, expectedReturn } = req.body;
  try {
    const loaChannel = await client.channels.fetch('1493397185952485498');
    
    const embed = new EmbedBuilder()
      .setTitle('📅 New LOA Request')
      .setDescription(`**User:** <@${discordId}> (${displayName})\n**Reason:** ${reason}\n**Start Date:** ${startDate}\n**Expected Return:** ${expectedReturn}`)
      .setColor(0xF1C40F)
      .setFooter({ text: `Request ID: ${requestId}` });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`loa|approve|${requestId}|${discordId}`).setLabel('Approve').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`loa|decline|${requestId}|${discordId}`).setLabel('Decline').setStyle(ButtonStyle.Danger)
    );

    await loaChannel.send({ content: `<@&1532925152206000279>`, embeds: [embed], components: [row] });
    res.json({ success: true });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Failed' }); }
});

app.listen(3002, () => console.log('🤖 Bot API listening on port 3002'));

// --- SLASH COMMANDS ---
const slashCommands = [
  new SlashCommandBuilder().setName('shift-manage').setDescription('Manage your shift').addStringOption(o => o.setName('type').setDescription('Type').setRequired(true).addChoices({name:'On Duty',value:'On Duty'},{name:'HOD',value:'HOD'},{name:'FTO',value:'FTO'})),
  new SlashCommandBuilder().setName('leaderboard').setDescription('Top shift leaders')
];

client.once('ready', async () => {
  console.log(`✅ Logged in as ${client.user.tag}!`);
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    await rest.put(Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, process.env.DISCORD_GUILD_ID), { body: slashCommands });
    console.log('✅ Slash commands registered!');
  } catch (error) { console.error(error); }

  // --- AUTO-END LOA CHECKER (Every 30 minutes) ---
  setInterval(async () => {
    try {
      const res = await axios.get(`${API_URL}/api/loa/check-expired`);
      const expiredLoas = res.data;

      for (const loa of expiredLoas) {
        // DM the user
        try {
          const user = await client.users.fetch(loa.discord_id);
          await user.send(`👋 Hello ${loa.display_name},\n\nYour Leave of Absence has officially ended today. Your LOA role has been removed and you are expected to return to duty. Welcome back!`);
        } catch (e) { console.log(`Could not DM ${loa.display_name}`); }

        // Remove LOA Role
        try {
          const guild = client.guilds.cache.get(process.env.DISCORD_GUILD_ID);
          const member = await guild.members.fetch(loa.discord_id);
          await member.roles.remove('1511738669961318642');
        } catch (e) { console.log('Could not remove role'); }
      }
    } catch (err) { console.error('Auto-end LOA check failed:', err.message); }
  }, 30 * 60 * 1000); // 30 minutes
});

// --- INTERACTION HANDLER ---
client.on('interactionCreate', async interaction => {
  if (!interaction.isButton()) return;
  
  const parts = interaction.customId.split('|');

  // --- LOA BUTTONS ---
  if (parts[0] === 'loa') {
    const action = parts[1];
    const requestId = parts[2];
    const targetId = parts[3];

    await interaction.deferReply();

    try {
      if (action === 'approve') {
        await axios.post(`${API_URL}/api/loa/action`, { requestId, action: 'approve' });
        
        // Add Role & DM
        const guild = interaction.guild;
        const member = await guild.members.fetch(targetId);
        await member.roles.add('1511738669961318642').catch(()=>{});
        
        try {
          const user = await client.users.fetch(targetId);
          await user.send(`✅ **LOA Approved**\n\nYour Leave of Absence has been approved by management. Your LOA role has been applied. Please ensure you return on your expected date.`);
        } catch (e) {}

        await interaction.message.edit({ components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('disabled').setLabel('Approved').setStyle(ButtonStyle.Secondary).setDisabled(true))] });
        await interaction.editReply(`✅ Approved LOA for <@${targetId}>.`);
      } 
      
      else if (action === 'decline') {
        await axios.post(`${API_URL}/api/loa/action`, { requestId, action: 'decline' });
        
        try {
          const user = await client.users.fetch(targetId);
          await user.send(`❌ **LOA Declined**\n\nUnfortunately, your Leave of Absence request has been declined by management. Please contact a supervisor for more details.`);
        } catch (e) {}

        await interaction.message.edit({ components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('disabled').setLabel('Declined').setStyle(ButtonStyle.Secondary).setDisabled(true))] });
        await interaction.editReply(`❌ Declined LOA for <@${targetId}>.`);
      }

      else if (action === 'force-end') {
        await axios.post(`${API_URL}/api/loa/action`, { requestId, action: 'force-end' });
        
        // Remove Role & DM
        const guild = interaction.guild;
        const member = await guild.members.fetch(targetId);
        await member.roles.remove('1511738669961318642').catch(()=>{});

        try {
          const user = await client.users.fetch(targetId);
          await user.send(`👋 **LOA Ended**\n\nYour Leave of Absence has been ended early by management. Your LOA role has been removed.`);
        } catch (e) {}

        await interaction.editReply(`⏹️ Force-ended LOA for <@${targetId}>.`);
      }
    } catch (err) { await interaction.editReply('❌ Error processing LOA action.'); }
  }
});

// Keep shift commands and other text commands below if needed...
// (For brevity, shift logic is omitted here, but you can paste your shift command logic back into the client.on('interactionCreate') block above).