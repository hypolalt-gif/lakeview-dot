const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require('discord.js');
const { apiFor } = require('../apiClient');

function buildPanelMessage(panelType) {
  switch (panelType) {
    case 'employee_dashboard':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('🏛️ Lakeview DOT — Employee Self-Service Panel')
          .setDescription('Access your employee profile, duty hours, assignments, and training records directly from Discord.')
          .setColor(0xEA580C)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|emp_profile').setLabel('My Profile').setStyle(ButtonStyle.Primary).setEmoji('🪪'),
          new ButtonBuilder().setCustomId('panel|emp_hours').setLabel('My Hours').setStyle(ButtonStyle.Secondary).setEmoji('⏱️'),
          new ButtonBuilder().setCustomId('panel|emp_assignments').setLabel('Assignments').setStyle(ButtonStyle.Secondary).setEmoji('📋'),
          new ButtonBuilder().setCustomId('panel|emp_training').setLabel('Training & Certs').setStyle(ButtonStyle.Secondary).setEmoji('🎓'),
          new ButtonBuilder().setCustomId('panel|emp_login').setLabel('Web Portal Login').setStyle(ButtonStyle.Success).setEmoji('🔐')
        )]
      };

    case 'clock':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('⏱️ Lakeview DOT — Duty Clock-In / Clock-Out')
          .setDescription('Use the buttons below to clock in, pause, resume, or clock out. All sessions sync live with the DOT Portal and enforce eligibility rules.')
          .setColor(0x16A34A)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|clock_in').setLabel('Clock In').setStyle(ButtonStyle.Success).setEmoji('🟢'),
          new ButtonBuilder().setCustomId('panel|clock_pause').setLabel('Pause').setStyle(ButtonStyle.Primary).setEmoji('⏸️'),
          new ButtonBuilder().setCustomId('panel|clock_resume').setLabel('Resume').setStyle(ButtonStyle.Primary).setEmoji('▶️'),
          new ButtonBuilder().setCustomId('panel|clock_out').setLabel('Clock Out').setStyle(ButtonStyle.Danger).setEmoji('🔴'),
          new ButtonBuilder().setCustomId('panel|clock_status').setLabel('Check Status').setStyle(ButtonStyle.Secondary).setEmoji('ℹ️')
        )]
      };

    case 'application':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('📝 Lakeview DOT — Recruitment Applications')
          .setDescription('Interested in joining Lakeview Department of Transportation? Click below to submit an application.')
          .setColor(0x2563EB)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|open_app_modal').setLabel('Apply to DOT').setStyle(ButtonStyle.Primary).setEmoji('📝')
        )]
      };

    case 'loa':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('📅 Lakeview DOT — Leave of Absence (LOA)')
          .setDescription('Need time away from active duty? Submit an LOA request for Management review.')
          .setColor(0xF59E0B)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|open_loa_modal').setLabel('Request LOA').setStyle(ButtonStyle.Primary).setEmoji('📅')
        )]
      };

    case 'complaint':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('🛡️ Office of Standards — Submit Complaint')
          .setDescription('All complaints are logged confidentially into the OOS Case System for investigation.')
          .setColor(0xDC2626)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|open_complaint_modal').setLabel('File OOS Complaint').setStyle(ButtonStyle.Danger).setEmoji('🛡️')
        )]
      };

    case 'roadwork':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('🚧 Lakeview DOT — Roadwork & Lane Closure Requests')
          .setDescription('Submit a roadwork proposal for Management approval and public notice publication.')
          .setColor(0xEA580C)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|open_roadwork_modal').setLabel('Submit Roadwork').setStyle(ButtonStyle.Primary).setEmoji('🚧')
        )]
      };

    case 'fto':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('🎓 Field Training Bureau — FTO Operations')
          .setDescription('FTO Instructors can view active trainees and training statistics below.')
          .setColor(0x0891B2)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|fto_trainees').setLabel('View Trainees').setStyle(ButtonStyle.Primary).setEmoji('👥'),
          new ButtonBuilder().setCustomId('panel|fto_stats').setLabel('FTO Statistics').setStyle(ButtonStyle.Secondary).setEmoji('📊')
        )]
      };

    case 'oos':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('⚖️ Office of Standards (OOS) — Operations Panel')
          .setDescription('Authorized OOS personnel can view active cases, complaints, and pending disciplinary approvals.')
          .setColor(0x7C3AED)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|oos_cases').setLabel('Open Cases').setStyle(ButtonStyle.Primary).setEmoji('📂'),
          new ButtonBuilder().setCustomId('panel|oos_discipline').setLabel('Pending Discipline').setStyle(ButtonStyle.Danger).setEmoji('⚖️')
        )]
      };

    case 'management':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('📊 Lakeview DOT — Management Dashboard Panel')
          .setDescription('Quick operational overview for department Management.')
          .setColor(0x0F172A)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|mgmt_stats').setLabel('Dept Stats').setStyle(ButtonStyle.Primary).setEmoji('📊'),
          new ButtonBuilder().setCustomId('panel|mgmt_onduty').setLabel('On-Duty Roster').setStyle(ButtonStyle.Success).setEmoji('🟢'),
          new ButtonBuilder().setCustomId('panel|mgmt_queues').setLabel('Pending Queues').setStyle(ButtonStyle.Secondary).setEmoji('📥')
        )]
      };

    case 'announcement':
      return {
        embeds: [new EmbedBuilder()
          .setTitle('📢 Lakeview DOT — Announcement Publisher')
          .setDescription('Authorized Management can publish an announcement simultaneously to Discord and the DOT Website.')
          .setColor(0xEA580C)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('panel|open_announcement_modal').setLabel('Publish Announcement').setStyle(ButtonStyle.Primary).setEmoji('📢')
        )]
      };

    default:
      return null;
  }
}

async function handlePanelButton(interaction, action) {
  const api = apiFor(interaction.user.id);

  // Modal Triggers (must NOT defer before showModal!)
  if (action === 'open_loa_modal') {
    const modal = new ModalBuilder().setCustomId('modal|loa').setTitle('Request Leave of Absence');
    modal.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('startDate').setLabel('Start Date (YYYY-MM-DD)').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('expectedReturn').setLabel('Expected Return (YYYY-MM-DD)').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel('Reason for LOA').setStyle(TextInputStyle.Paragraph).setRequired(true))
    );
    return interaction.showModal(modal);
  }

  if (action === 'open_complaint_modal') {
    const modal = new ModalBuilder().setCustomId('modal|complaint').setTitle('File an OOS Complaint');
    modal.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('category').setLabel('Category (Misconduct / Policy / Other)').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('subject').setLabel('Subject Employee / Topic').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('Detailed Description').setStyle(TextInputStyle.Paragraph).setRequired(true))
    );
    return interaction.showModal(modal);
  }

  if (action === 'open_roadwork_modal') {
    const modal = new ModalBuilder().setCustomId('modal|roadwork').setTitle('Submit Roadwork Request');
    modal.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('location').setLabel('Location / Intersection').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('workType').setLabel('Work Type (e.g. Lane Closure)').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('proposedStart').setLabel('Proposed Start (YYYY-MM-DD HH:MM)').setStyle(TextInputStyle.Short).setRequired(false)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('Description & Safety Plan').setStyle(TextInputStyle.Paragraph).setRequired(true))
    );
    return interaction.showModal(modal);
  }

  if (action === 'open_app_modal') {
    const modal = new ModalBuilder().setCustomId('modal|application').setTitle('Lakeview DOT Application');
    modal.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('robloxUsername').setLabel('Roblox Username').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('timezone').setLabel('Timezone & Availability').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('whyJoin').setLabel('Why do you want to join Lakeview DOT?').setStyle(TextInputStyle.Paragraph).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('experience').setLabel('Prior Experience / Scenario Answer').setStyle(TextInputStyle.Paragraph).setRequired(true))
    );
    return interaction.showModal(modal);
  }

  if (action === 'open_announcement_modal') {
    const modal = new ModalBuilder().setCustomId('modal|announcement').setTitle('Publish DOT Announcement');
    modal.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('title').setLabel('Announcement Title').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('divisionCode').setLabel('Division Code (optional, e.g. HOD)').setStyle(TextInputStyle.Short).setRequired(false)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('content').setLabel('Announcement Content').setStyle(TextInputStyle.Paragraph).setRequired(true))
    );
    return interaction.showModal(modal);
  }

  // Immediate ephemeral responses for panel action buttons
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    if (action === 'clock_in') {
      const res = await api.post('/api/attendance/clock-in', { discordId: interaction.user.id, shiftType: 'On Duty' });
      return interaction.editReply(`🟢 **Clocked In!** Session \`${res.data.session.session_id}\` started.`);
    }
    if (action === 'clock_out') {
      const res = await api.post('/api/attendance/clock-out', { discordId: interaction.user.id });
      return interaction.editReply(`🔴 **Clocked Out!** Session duration: **${res.data.durationMinutes} min**. Total hours: **${res.data.totals.totalHours}h**.`);
    }
    if (action === 'clock_pause') {
      await api.post('/api/attendance/pause', { discordId: interaction.user.id });
      return interaction.editReply('⏸️ Shift paused.');
    }
    if (action === 'clock_resume') {
      await api.post('/api/attendance/resume', { discordId: interaction.user.id });
      return interaction.editReply('▶️ Shift resumed.');
    }
    if (action === 'clock_status') {
      const res = await api.get(`/api/attendance/status?discordId=${interaction.user.id}`);
      const d = res.data;
      return interaction.editReply(`**${d.employee.display_name}** (${d.employee.rank})\nDuty: ${d.employee.is_on_duty ? '🟢 On Duty' : '⚪ Off Duty'}\nEligibility: ${d.eligibility.eligible ? '✅ Eligible' : `⛔ ${d.eligibility.reason}`}`);
    }
    if (action === 'emp_profile') {
      const res = await api.get(`/api/employees/${interaction.user.id}`);
      const e = res.data.employee;
      return interaction.editReply(`🪪 **${e.display_name}** (\`${e.employee_id}\`)\nRank: **${e.rank}** | Division: **${e.division}**\nCallsign: \`${e.callsign || 'N/A'}\` | Status: **${e.status}**`);
    }
    if (action === 'emp_hours') {
      const res = await api.get(`/api/employees/${interaction.user.id}`);
      const e = res.data.employee;
      return interaction.editReply(`⏱️ **Hours Summary**\nTotal: **${e.total_hours}h** | Weekly: **${e.weekly_hours}h** | Monthly: **${e.monthly_hours}h**`);
    }
    if (action === 'emp_assignments') {
      const res = await api.get(`/api/employees/${interaction.user.id}`);
      const list = res.data.assignments.slice(0, 5);
      return interaction.editReply(list.length ? list.map(a => `• \`${a.assignment_id}\` **${a.title}** [${a.status}]`).join('\n') : 'No assignments found.');
    }
    if (action === 'emp_training') {
      const res = await api.get(`/api/employees/${interaction.user.id}`);
      const certs = res.data.certifications.map(c => c.certification_name).join(', ') || 'None';
      return interaction.editReply(`🎓 Training Status: **${res.data.employee.training_status}**\nCertifications: ${certs}`);
    }
    if (action === 'emp_login') {
      const res = await api.post('/api/auth/bot-login-code', {
        discordId: interaction.user.id,
        discordUsername: interaction.user.username,
        discordAvatar: interaction.user.avatar,
        roles: interaction.member?.roles?.cache?.map(r => r.name) || []
      });
      const front = process.env.FRONTEND_URL || 'http://localhost:5173';
      return interaction.editReply(`🔐 Your one-time portal login code: **\`${res.data.code}\`** (valid 10 min)\nDirect link: ${front}/?loginCode=${res.data.code}`);
    }
    if (action === 'fto_trainees') {
      const res = await api.get('/api/fto/dashboard');
      const list = res.data.trainees.slice(0, 8);
      return interaction.editReply(list.length ? list.map(t => `• \`${t.record_id}\` **${t.trainee_name}** — ${t.stage} (${t.status})`).join('\n') : 'No trainees found.');
    }
    if (action === 'fto_stats') {
      const res = await api.get('/api/fto/dashboard');
      const s = res.data.statistics;
      return interaction.editReply(`📊 **FTO Stats**: Trainees: ${s.totalTrainees} | Active: ${s.activeTrainees} | Sessions: ${s.totalSessions} | Pass Rate: ${s.passRate}%`);
    }
    if (action === 'oos_cases') {
      const res = await api.get('/api/oos/cases');
      const open = res.data.filter(c => !['Completed', 'Dismissed'].includes(c.status)).slice(0, 8);
      return interaction.editReply(open.length ? open.map(c => `• \`${c.case_id}\` **${c.title}** [${c.status}]`).join('\n') : 'No open OOS cases.');
    }
    if (action === 'oos_discipline') {
      const res = await api.get('/api/oos/disciplinary');
      const pending = res.data.filter(d => d.status.startsWith('Pending')).slice(0, 8);
      return interaction.editReply(pending.length ? pending.map(d => `• \`${d.action_id}\` **${d.action_type}** for ${d.target_name} [${d.status}]`).join('\n') : 'No pending disciplinary proposals.');
    }
    if (action === 'mgmt_stats') {
      const res = await api.get('/api/executive/analytics');
      const d = res.data.department;
      return interaction.editReply(`📊 **Department Stats**: Total: ${d.totalEmployees} | Active: ${d.activeEmployees} | On Duty: ${d.onDutyEmployees} | LOA: ${d.loaEmployees} | Total Hours: ${d.totalHours}h`);
    }
    if (action === 'mgmt_onduty') {
      const res = await api.get('/api/employees?onDuty=1');
      return interaction.editReply(res.data.length ? res.data.map(e => `🟢 **${e.display_name}** (${e.rank} / ${e.division})`).join('\n') : 'No employees currently on duty.');
    }
    if (action === 'mgmt_queues') {
      const [loas, apps, rws] = await Promise.all([
        api.get('/api/loa?status=Pending'),
        api.get('/api/applications?status=Submitted'),
        api.get('/api/roadwork?status=Pending%20Approval')
      ]);
      return interaction.editReply(`📥 **Pending Queues**\n• LOAs: **${loas.data.length}**\n• Applications: **${apps.data.length}**\n• Roadwork: **${rws.data.length}**`);
    }
  } catch (err) {
    return interaction.editReply(`❌ ${err.response?.data?.error || err.message}`);
  }
}

async function handleModalSubmit(interaction) {
  const parts = interaction.customId.split('|');
  if (parts[0] !== 'modal') return;

  const kind = parts[1];
  const api = apiFor(interaction.user.id);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    if (kind === 'loa') {
      const res = await api.post('/api/loa/request', {
        discordId: interaction.user.id,
        startDate: interaction.fields.getTextInputValue('startDate'),
        expectedReturn: interaction.fields.getTextInputValue('expectedReturn'),
        reason: interaction.fields.getTextInputValue('reason')
      });
      return interaction.editReply(`✅ LOA Request \`${res.data.requestId}\` submitted for review.`);
    }

    if (kind === 'complaint') {
      const res = await api.post('/api/complaints', {
        name: interaction.user.username,
        complainantDiscordId: interaction.user.id,
        category: interaction.fields.getTextInputValue('category'),
        subject: interaction.fields.getTextInputValue('subject'),
        description: interaction.fields.getTextInputValue('description')
      });
      return interaction.editReply(`🛡️ Complaint submitted! Complaint ID: \`${res.data.complaintId}\` | OOS Case: \`${res.data.caseId}\``);
    }

    if (kind === 'roadwork') {
      const res = await api.post('/api/roadwork', {
        discordId: interaction.user.id,
        location: interaction.fields.getTextInputValue('location'),
        workType: interaction.fields.getTextInputValue('workType'),
        proposedStart: interaction.fields.getTextInputValue('proposedStart') || null,
        description: interaction.fields.getTextInputValue('description')
      });
      return interaction.editReply(`🚧 Roadwork Request \`${res.data.requestId}\` submitted for approval.`);
    }

    if (kind === 'application') {
      const roblox = interaction.fields.getTextInputValue('robloxUsername');
      const res = await api.post('/api/applications', {
        discordId: interaction.user.id,
        discordUsername: interaction.user.username,
        robloxUsername: roblox,
        applicationType: 'Department Operator Application',
        source: 'discord',
        answers: {
          robloxUsername: roblox,
          timezone: interaction.fields.getTextInputValue('timezone'),
          whyJoin: interaction.fields.getTextInputValue('whyJoin'),
          experience: interaction.fields.getTextInputValue('experience')
        }
      });
      return interaction.editReply(`📝 Application \`${res.data.applicationId}\` submitted! Track your status in the website portal.`);
    }

    if (kind === 'announcement') {
      const title = interaction.fields.getTextInputValue('title');
      const divisionCode = interaction.fields.getTextInputValue('divisionCode') || null;
      const content = interaction.fields.getTextInputValue('content');
      await api.post('/api/operations/announcements', { title, divisionCode, content, postToDiscord: true });
      return interaction.editReply(`📢 Announcement **"${title}"** published to website and Discord!`);
    }
  } catch (err) {
    return interaction.editReply(`❌ ${err.response?.data?.error || err.message}`);
  }
}

module.exports = { buildPanelMessage, handlePanelButton, handleModalSubmit };
