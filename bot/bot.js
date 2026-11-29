require('dotenv').config();
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const axios = require('axios');
const express = require('express');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages, 
    GatewayIntentBits.MessageContent 
  ]
});

// ═══════════════════════════════════════════════
// EXPRESS SERVER (To receive reports from backend)
// ═══════════════════════════════════════════════
const app = express();
app.use(express.json());

app.post('/send-oos-report', async (req, res) => {
  const { complaintId, name, category, subject, description } = req.body;
  
  try {
    const forumChannel = await client.channels.fetch(process.env.OOS_FORUM_CHANNEL_ID);
    const logChannel = await client.channels.fetch(process.env.OOS_LOG_CHANNEL_ID);
    
    if (!forumChannel || !logChannel) return res.status(404).json({ error: 'Channels not found' });

    // 1. Create the Forum Post Embed
    const reportEmbed = new EmbedBuilder()
      .setAuthor({ name: 'Operator Report Submitted', iconURL: 'https://i.imgur.com/your-oos-logo.png' }) // You can replace this icon URL later
      .setDescription(`A report was submitted at <t:${Math.floor(Date.now() / 1000)}:R>. This is report ID: **${complaintId}**\n\n` +
                      `- Reporter: **${name}**\n` +
                      `- User: **${subject}**\n` +
                      `- Reason: **${category}**\n` +
                      `- Evidence: **${description}**\n\n` +
                      `> Please ensure all actions are taken in best interest of the department.`)
      .setColor(0x2f3136);

    // 2. Claim Button
    const claimRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`claim_${complaintId}`)
        .setLabel('Claim Report')
        .setStyle(ButtonStyle.Secondary)
    );

    // 3. Send to Forum Channel (Creates a new thread)
    const thread = await forumChannel.threads.create({
      name: `Report | ${complaintId} | ${subject}`,
      message: {
        content: `<@&${process.env.OOS_ROLE_ID}>`,
        embeds: [reportEmbed],
        components: [claimRow]
      }
    });

    // 4. Send to Log Channel
    const logEmbed = new EmbedBuilder()
      .setDescription(`<@&${process.env.OOS_ROLE_ID}>\n**${name}** reported **${subject}** for *${category}* at <t:${Math.floor(Date.now() / 1000)}:R>. Check below for more information.`)
      .setColor(0x2f3136);
      
    await logChannel.send({ embeds: [logEmbed] });

    res.json({ success: true, threadId: thread.id });
  } catch (error) {
    console.error('Error creating OOS report:', error);
    res.status(500).json({ error: 'Failed to create OOS post.' });
  }
});

app.listen(3002, () => console.log('🤖 Bot API listening on port 3002 for OOS reports'));

// ═══════════════════════════════════════════════
// DISCORD CLIENT SETUP
// ═══════════════════════════════════════════════
const slashCommands = [
  new SlashCommandBuilder().setName('ping').setDescription('Test if the bot is awake')
];

client.once('ready', async () => {
  console.log(`✅ Logged in as ${client.user.tag}!`);
  
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    await rest.put(
      Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, process.env.DISCORD_GUILD_ID),
      { body: slashCommands }
    );
    console.log('✅ Slash commands registered successfully!');
  } catch (error) {
    console.error('❌ Failed to register commands:', error);
  }

  // --- ROLE COUNTING SYSTEM ---
  const updateRoleCounts = async () => {
    try {
      const guild = client.guilds.cache.get(process.env.DISCORD_GUILD_ID);
      if (!guild) return console.log('❌ Guild not found for role counting.');

      await guild.members.fetch(); 

      const rolesToCount = [
        { name: 'Specialist', id: process.env.ROLE_SPECIALIST },
        { name: 'Senior Operator', id: process.env.ROLE_SENIOR_OPERATOR },
        { name: 'Operator', id: process.env.ROLE_OPERATOR },
        { name: 'Junior Operator', id: process.env.ROLE_JUNIOR_OPERATOR },
        { name: 'Probationary', id: process.env.ROLE_PROBATIONARY },
        { name: 'Field Supervisor', id: process.env.ROLE_FIELD },
        { name: 'Crew Supervisor', id: process.env.ROLE_CREW },
        { name: 'Management', id: process.env.ROLE_MANAGEMENT },
        { name: 'Executive', id: process.env.ROLE_EXECUTIVE }
      ];

      const counts = [];
      for (const role of rolesToCount) {
        const roleObj = guild.roles.cache.get(role.id);
        if (roleObj) {
          const count = roleObj.members.filter(m => !m.user.bot).size;
          counts.push({ role_name: role.name, count: count });
        }
      }

      await axios.post('http://localhost:3001/api/roles/sync', { counts });
      console.log('📊 Updated role counts to database.');
    } catch (err) {
      console.error('❌ Failed to update role counts:', err.message);
    }
  };

  updateRoleCounts();
  setInterval(updateRoleCounts, 5 * 60 * 1000); 
});

// ═══════════════════════════════════════════════
// INTERACTION HANDLERS (Buttons)
// ═══════════════════════════════════════════════
client.on('interactionCreate', async interaction => {
  // Handle Slash Commands
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === 'ping') {
      await interaction.reply('🏓 Pong! The LKDOT Bot is awake!');
    }
    return;
  }

  // Handle Buttons
  if (interaction.isButton()) {
    const { customId, user, message } = interaction;

    // ─── CLAIM REPORT ───
    if (customId.startsWith('claim_')) {
      const originalEmbed = message.embeds[0];
      
      const claimedEmbed = EmbedBuilder.from(originalEmbed)
        .setAuthor({ name: 'Report Claimed - Success', iconURL: originalEmbed.author?.iconURL })
        .setDescription(originalEmbed.description + `\n\n**This report was claimed by ${user} at <t:${Math.floor(Date.now() / 1000)}:R>.**`);

      const actionRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`validate_${customId.split('_')[1]}`).setLabel('Validate').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`invalidate_${customId.split('_')[1]}`).setLabel('Invalidate').setStyle(ButtonStyle.Danger)
      );

      await interaction.update({ embeds: [claimedEmbed], components: [actionRow] });
    }

    // ─── VALIDATE REPORT ───
    if (customId.startsWith('validate_')) {
      const originalEmbed = message.embeds[0];
      
      const validatedEmbed = EmbedBuilder.from(originalEmbed)
        .setColor(0x00FF00)
        .setDescription(originalEmbed.description + `\n\n✅ **Report validated by ${user} at <t:${Math.floor(Date.now() / 1000)}:R>.**`);

      // Remove buttons after validation
      await interaction.update({ embeds: [validatedEmbed], components: [] });
      
      await interaction.channel.send(`Report validated by ${user}.`);
    }

    // ─── INVALIDATE REPORT ───
    if (customId.startsWith('invalidate_')) {
      const originalEmbed = message.embeds[0];
      
      const invalidatedEmbed = EmbedBuilder.from(originalEmbed)
        .setColor(0xFF0000)
        .setDescription(originalEmbed.description + `\n\n❌ **Report invalidated by ${user} at <t:${Math.floor(Date.now() / 1000)}:R>.**`);

      await interaction.update({ embeds: [invalidatedEmbed], components: [] });
      
      await interaction.channel.send(`Report invalidated by ${user}.`);
    }
  }
});

// ═══════════════════════════════════════════════
// TEXT COMMANDS
// ═══════════════════════════════════════════════
client.on('messageCreate', async message => {
  if (message.author.bot) return;

  // Sync Announcements
  if (message.channel.id === '1478142273169526864') {
    try {
      const lines = message.content.split('\n');
      const title = lines[0].substring(0, 80) || 'New Announcement';
      const content = lines.length > 1 ? lines.slice(1).join('\n') : message.content;

      await axios.post('http://localhost:3001/api/announcements/sync', {
        title: title, content: content, discord_message_id: message.id, author_name: message.author.username
      });
      console.log(`✅ Synced announcement: ${title}`);
    } catch (err) {
      console.error('❌ Failed to sync announcement:', err.message);
    }
  }

  // .divisions
  if (message.content === '.divisions') {
    const isManagement = message.member.roles.cache.has(process.env.ROLE_MANAGEMENT);
    const isExecutive = message.member.roles.cache.has(process.env.ROLE_EXECUTIVE);
    if (!isManagement && !isExecutive) return message.reply('❌ You do not have permission to use this command.');
    await message.delete().catch(() => {});
    const embed = new EmbedBuilder()
      .setTitle('🏛️ Department Divisions')
      .setDescription('Are you looking to join a specialized division?\n\nPlease make sure to submit your application in the divisional information channel: <#1513093641130868826>')
      .setColor(0x3498db)
      .setFooter({ text: 'Lakeview City Roleplay — Department of Transportation' });
    await message.channel.send({ embeds: [embed] });
  }

  // .infotraining
  if (message.content === '.infotraining') {
    const allowedRoles = [process.env.ROLE_SENIOR_OPERATOR, process.env.ROLE_SPECIALIST, process.env.ROLE_CREW, process.env.ROLE_FIELD, process.env.ROLE_MANAGEMENT, process.env.ROLE_EXECUTIVE];
    const hasPermission = allowedRoles.some(roleId => message.member.roles.cache.has(roleId));
    if (!hasPermission) return message.reply('❌ Only Senior Operators and above can use this command.');
    await message.delete().catch(() => {});
    const trainingEmbed = new EmbedBuilder()
      .setTitle('🎓 Path to Junior Operator')
      .setDescription('Interested in joining the Department of Transportation? Follow the steps below to begin your journey.')
      .setColor(0x2ecc71)
      .addFields(
        { name: '**1️⃣ Take the Cadet Quiz**', value: 'Pass the quiz in <#1477789346869543195> to become a Cadet.\n*Note: All answers can be found in the department handbook.*' },
        { name: '**2️⃣ Attend Orientation**', value: 'Attend and pass an orientation hosted in <#1527827500871454822>.', inline: false },
        { name: '**3️⃣ Request Group Access**', value: 'Once you have passed your quiz and orientation, request access in <#1514729309649113158>.', inline: false },
        { name: '**4️⃣ Complete Ride-Along**', value: 'Finish your required ride-along in <#1485514823818153994>. Upon successful completion, you will be promoted to Junior Operator.', inline: false }
      )
      .setFooter({ text: 'Lakeview City Roleplay — Department of Transportation' });
    await message.channel.send({ embeds: [trainingEmbed] });
  }
});

client.login(process.env.DISCORD_TOKEN);