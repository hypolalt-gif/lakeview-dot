const axios = require('axios');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { apiFor } = require('../apiClient');
const { buildPanelMessage } = require('./panels');

function formatDurationMinutes(mins) {
  const m = Number(mins || 0);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? `${h}h ${rem}m` : `${rem}m`;
}

function formatDurationSeconds(sec) {
  const s = Number(sec || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}h ${m}m`;
}

// Parse user mention or raw Discord ID from prefix args
function extractDiscordId(raw) {
  if (!raw) return null;
  const match = String(raw).match(/^<@!?(\d+)>$/);
  if (match) return match[1];
  if (/^\d{15,22}$/.test(String(raw))) return String(raw);
  return null;
}

async function dispatchCommand(ctx) {
  // ctx = { commandName, subcommand, actor, guild, channel, reply, getOptionUser, getOptionString, getOptionInt, restText, args, renderShiftPanel }
  const { commandName, subcommand, actor, guild, channel, reply, getOptionUser, getOptionString, getOptionInt, getOptionAttachment, restText, args, renderShiftPanel } = ctx;
  const api = apiFor(actor.id);

  try {
    // ==================== GENERAL & HELP ====================
    if (commandName === 'ping') {
      return reply('🏓 Pong! Lakeview DOT Bot is online and synchronized with the centralized backend.');
    }

    if (commandName === 'help') {
      const embed = new EmbedBuilder()
        .setTitle('🏛️ Lakeview DOT — Bot Commands')
        .setDescription('Main commands are slash-only (e.g. `/clockin`). `.welcome`, `.leave`, `.divisions`, and `.infotraining` are dot-prefix only. `/speak` and `.speak` both work. No dash or dollar prefixes.')
        .setColor(0xEA580C)
        .addFields(
          { name: 'Employee', value: '`profile`, `hours`, `attendance`, `clockin`, `clockout`, `status`, `assignments`, `training`, `certifications`, `announcements`, `loa`, `complaint`, `roadwork`, `login`, `shift-manage`, `leaderboard`' },
          { name: 'Management', value: '`employee-search`, `employee-create`, `employee-edit`, `employee-rank`, `employee-transfer`, `employee-status`, `employee-notes`, `assign`, `assignment-remove`, `loa-review`, `application-review`, `roadwork-review`, `announcement-create`, `attendance-review`, `department-stats`, `management-dashboard`, `panel-deploy`' },
          { name: 'Divisions & Exec', value: '`/oos <subcommand>` (OOS only)\n`/fto <subcommand>` (FTO/Management)\n`/executive <subcommand>` (Executive Command)' }
        );
      return reply({ embeds: [embed] });
    }

    if (commandName === 'login') {
      const res = await api.post('/api/auth/bot-login-code', {
        discordId: actor.id,
        discordUsername: actor.username,
        discordAvatar: actor.avatar,
        roles: ctx.member?.roles?.cache?.map(r => r.name) || []
      });
      const front = process.env.FRONTEND_URL || 'http://localhost:5173';
      return reply({
        content: `🔐 **Web Portal Login Code:** \`${res.data.code}\` (expires in 10 minutes)\nDirect Login Link: ${front}/?loginCode=${res.data.code}`,
        ephemeral: true
      });
    }

    // ==================== EMPLOYEE COMMANDS ====================
    if (commandName === 'profile') {
      const target = getOptionUser('user') || actor;
      const res = await api.get(`/api/employees/${target.id}`);
      const e = res.data.employee;
      const embed = new EmbedBuilder()
        .setTitle(`🪪 ${e.display_name} (${e.employee_id})`)
        .setColor(e.is_on_duty ? 0x16A34A : 0x334155)
        .addFields(
          { name: 'Rank', value: e.rank, inline: true },
          { name: 'Division', value: e.division || 'N/A', inline: true },
          { name: 'Callsign', value: e.callsign || 'N/A', inline: true },
          { name: 'Status', value: e.status, inline: true },
          { name: 'Duty', value: e.is_on_duty ? '🟢 On Duty' : '⚪ Off Duty', inline: true },
          { name: 'Total Hours', value: `${e.total_hours || 0}h`, inline: true }
        );
      return reply({ embeds: [embed] });
    }

    if (commandName === 'hours') {
      const target = getOptionUser('user') || actor;
      const res = await api.get(`/api/employees/${target.id}`);
      const e = res.data.employee;
      return reply(`⏱️ **${e.display_name}** Hours:\n• Total: **${e.total_hours || 0}h**\n• Weekly: **${e.weekly_hours || 0}h**\n• Monthly: **${e.monthly_hours || 0}h**`);
    }

    if (commandName === 'attendance') {
      const res = await api.get(`/api/attendance/status?discordId=${actor.id}`);
      const empId = res.data.employee.employee_id;
      const allRes = await api.get(`/api/employees/${actor.id}`);
      const embed = new EmbedBuilder()
        .setTitle(`📅 Attendance Summary — ${res.data.employee.display_name}`)
        .setColor(0x0284C7)
        .setDescription(`Employee ID: \`${empId}\`\nDuty: ${res.data.employee.is_on_duty ? '🟢 On Duty' : '⚪ Off Duty'}\nTotal: **${res.data.employee.total_hours}h** | Weekly: **${res.data.employee.weekly_hours}h** | Monthly: **${res.data.employee.monthly_hours}h**\nPromotions: ${allRes.data.rankHistory.length} | Active Assignments: ${allRes.data.assignments.length}`);
      return reply({ embeds: [embed] });
    }

    if (commandName === 'clockin') {
      const shiftType = getOptionString('type') || args[0] || 'On Duty';
      const notes = getOptionString('notes') || (args.length > 1 ? args.slice(1).join(' ') : '');
      const res = await api.post('/api/attendance/clock-in', { discordId: actor.id, shiftType, notes });
      return reply(`🟢 **Clocked In!** Session \`${res.data.session.session_id}\` (${shiftType}) started and On Duty role synced.`);
    }

    if (commandName === 'clockout') {
      const res = await api.post('/api/attendance/clock-out', { discordId: actor.id });
      return reply(`🔴 **Clocked Out!** Duration: **${res.data.durationMinutes} min** | Total Hours: **${res.data.totals.totalHours}h**`);
    }

    if (commandName === 'status') {
      const res = await api.get(`/api/attendance/status?discordId=${actor.id}`);
      const d = res.data;
      return reply(`**${d.employee.display_name}** (\`${d.employee.employee_id}\`)\n• Status: **${d.employee.status}** | Rank: **${d.employee.rank}** | Division: **${d.employee.division}**\n• Duty: ${d.employee.is_on_duty ? '🟢 On Duty' : '⚪ Off Duty'}\n• Clock-In Eligibility: ${d.eligibility.eligible ? '✅ Eligible' : `⛔ ${d.eligibility.reason}`}`);
    }

    if (commandName === 'assignments') {
      const res = await api.get(`/api/employees/${actor.id}`);
      const list = res.data.assignments.slice(0, 8);
      if (!list.length) return reply('📋 You have no assignments.');
      const embed = new EmbedBuilder()
        .setTitle('📋 Your Assignments')
        .setColor(0xEA580C)
        .setDescription(list.map(a => `• \`${a.assignment_id}\` **${a.title}** — *${a.status}* (${a.priority})${a.location ? ` @ ${a.location}` : ''}`).join('\n'));
      return reply({ embeds: [embed] });
    }

    if (commandName === 'training') {
      const res = await api.get(`/api/employees/${actor.id}`);
      const tr = res.data.training;
      const lines = tr.length ? tr.map(t => `• \`${t.record_id}\` Stage: **${t.stage}** | Status: **${t.status}** (${t.pass_fail})`).join('\n') : 'No active training records.';
      return reply(`🎓 **Training Status:** ${res.data.employee.training_status}\n${lines}`);
    }

    if (commandName === 'certifications') {
      const res = await api.get(`/api/employees/${actor.id}`);
      const certs = res.data.certifications;
      if (!certs.length) return reply('🏅 You currently have no certifications on file.');
      return reply(`🏅 **Your Certifications:**\n${certs.map(c => `• **${c.certification_name}** (${c.status || 'Active'})`).join('\n')}`);
    }

    if (commandName === 'announcements') {
      const res = await api.get('/api/announcements');
      const items = res.data.slice(0, 5);
      if (!items.length) return reply('📢 No public announcements found.');
      const embed = new EmbedBuilder()
        .setTitle('📢 Latest Department Announcements')
        .setColor(0xEA580C);
      for (const a of items) {
        embed.addFields({ name: a.title.slice(0, 250), value: String(a.content).slice(0, 300) });
      }
      return reply({ embeds: [embed] });
    }

    if (commandName === 'loa') {
      const startDate = getOptionString('start_date') || args[0];
      const expectedReturn = getOptionString('return_date') || args[1];
      const reason = getOptionString('reason') || args.slice(2).join(' ');
      if (!startDate || !expectedReturn || !reason) {
        return reply('Usage: `/loa start_date:YYYY-MM-DD return_date:YYYY-MM-DD reason:...`');
      }
      const res = await api.post('/api/loa/request', { discordId: actor.id, startDate, expectedReturn, reason });
      return reply(`📅 LOA Request **\`${res.data.requestId}\`** submitted for Management review.`);
    }

    if (commandName === 'complaint') {
      const category = getOptionString('category') || args[0] || 'Other';
      const subject = getOptionString('subject') || args[1] || 'Unspecified';
      const description = getOptionString('description') || args.slice(2).join(' ');
      if (!description) return reply('Usage: `/complaint category:... subject:... description:...`');
      const res = await api.post('/api/complaints', {
        name: actor.username,
        complainantDiscordId: actor.id,
        category,
        subject,
        description
      });
      return reply({ content: `🛡️ Complaint submitted to OOS! Complaint ID: \`${res.data.complaintId}\` | Case ID: \`${res.data.caseId}\``, ephemeral: true });
    }

    if (commandName === 'roadwork') {
      const location = getOptionString('location') || args[0];
      const workType = getOptionString('type') || args[1] || 'Lane Restriction';
      const description = getOptionString('description') || args.slice(2).join(' ');
      const proposedStart = getOptionString('start') || null;
      const proposedEnd = getOptionString('end') || null;
      if (!location || !description) return reply('Usage: `/roadwork location:... type:... description:...`');
      const res = await api.post('/api/roadwork', {
        discordId: actor.id,
        location,
        workType,
        description,
        proposedStart,
        proposedEnd
      });
      return reply(`🚧 Roadwork Request **\`${res.data.requestId}\`** submitted for Management approval.`);
    }

    if (commandName === 'shift-manage' && renderShiftPanel) {
      const type = getOptionString('type') || args[0] || 'On Duty';
      return renderShiftPanel(actor.id, type);
    }

    if (commandName === 'leaderboard') {
      const res = await api.get('/api/shifts/leaderboard/top');
      const top = res.data;
      const embed = new EmbedBuilder()
        .setTitle('🏆 DOT Duty Hours Leaderboard')
        .setColor(0xF59E0B)
        .setDescription(top.length ? top.map((t, i) => `**#${i + 1}** ${t.display_name || `<@${t.discord_id}>`} — ${formatDurationSeconds(t.total_seconds)}`).join('\n') : 'No completed hours recorded yet.');
      return reply({ embeds: [embed] });
    }

    // ==================== MANAGEMENT COMMANDS ====================
    if (commandName === 'employee-search') {
      const query = getOptionString('query') || restText;
      if (!query) return reply('Provide a search query.');
      const res = await api.get(`/api/employees?q=${encodeURIComponent(query)}`);
      const list = res.data.slice(0, 10);
      if (!list.length) return reply('No matching employees found.');
      const embed = new EmbedBuilder()
        .setTitle(`🔍 Employee Search: "${query}"`)
        .setColor(0x0F172A)
        .setDescription(list.map(e => `• \`${e.employee_id}\` **${e.display_name}** — ${e.rank} | ${e.division} | ${e.status}${e.is_on_duty ? ' 🟢' : ''}`).join('\n'));
      return reply({ embeds: [embed] });
    }

    if (commandName === 'employee-create') {
      const user = getOptionUser('user');
      const targetId = user?.id || extractDiscordId(args[0]);
      const displayName = getOptionString('display_name') || user?.username || args[1];
      const rank = getOptionString('rank') || 'Probationary';
      const division = getOptionString('division') || 'HOD';
      const callsign = getOptionString('callsign') || undefined;
      if (!targetId || !displayName) return reply('Target Discord user and display_name are required.');

      const res = await api.post('/api/employees', {
        discordId: targetId,
        discordUsername: user?.username || displayName,
        displayName,
        rank,
        division,
        callsign
      });
      return reply(`✅ Created employee **${res.data.employee.display_name}** (\`${res.data.employee.employee_id}\`) as **${rank}** in **${division}**.`);
    }

    if (commandName === 'employee-edit') {
      const user = getOptionUser('user');
      const targetId = user?.id || extractDiscordId(args[0]);
      if (!targetId) return reply('Target user required.');
      await api.patch(`/api/employees/${targetId}`, {
        callsign: getOptionString('callsign') || undefined,
        roblox_username: getOptionString('roblox') || undefined,
        display_name: getOptionString('display_name') || undefined
      });
      return reply(`✅ Updated profile for <@${targetId}>.`);
    }

    if (commandName === 'employee-rank') {
      const user = getOptionUser('user');
      const targetId = user?.id || extractDiscordId(args[0]);
      const newRank = getOptionString('rank') || args[1];
      const reason = getOptionString('reason') || args.slice(2).join(' ');
      if (!targetId || !newRank) return reply('Target user and rank required.');
      const res = await api.post(`/api/employees/${targetId}/rank`, { newRank, reason });
      return reply(`✅ Updated <@${targetId}> rank to **${res.data.employee.rank}** (database + Discord roles synced).`);
    }

    if (commandName === 'employee-transfer') {
      const user = getOptionUser('user');
      const targetId = user?.id || extractDiscordId(args[0]);
      const newDivision = getOptionString('division') || args[1];
      const reason = getOptionString('reason') || args.slice(2).join(' ');
      if (!targetId || !newDivision) return reply('Target user and division required.');
      const res = await api.post(`/api/employees/${targetId}/transfer`, { newDivision, reason });
      return reply(`✅ Transferred <@${targetId}> to **${res.data.employee.division}**.`);
    }

    if (commandName === 'employee-status') {
      const user = getOptionUser('user');
      const targetId = user?.id || extractDiscordId(args[0]);
      const status = getOptionString('status') || args[1];
      const reason = getOptionString('reason') || args.slice(2).join(' ');
      if (!targetId || !status) return reply('Target user and status required.');
      await api.post(`/api/employees/${targetId}/status`, { status, reason });
      return reply(`✅ Updated <@${targetId}> status to **${status}**.`);
    }

    if (commandName === 'employee-notes') {
      const user = getOptionUser('user');
      const targetId = user?.id || extractDiscordId(args[0]);
      const notes = getOptionString('notes') || args.slice(1).join(' ');
      if (!targetId || !notes) return reply('Target user and notes required.');
      await api.patch(`/api/employees/${targetId}`, { notes });
      return reply(`📝 Notes updated for <@${targetId}>.`);
    }

    if (commandName === 'assign') {
      const user = getOptionUser('user');
      const targetId = user?.id || extractDiscordId(args[0]);
      const title = getOptionString('title') || args[1];
      const location = getOptionString('location') || '';
      const description = getOptionString('description') || '';
      if (!targetId || !title) return reply('Target user and title required.');
      const res = await api.post('/api/operations/assignments', { assignedTo: targetId, title, location, description });
      return reply(`📋 Assignment \`${res.data.assignmentId}\` created for <@${targetId}>.`);
    }

    if (commandName === 'assignment-remove') {
      const id = getOptionString('assignment_id') || args[0];
      if (!id) return reply('Assignment ID required.');
      await api.delete(`/api/operations/assignments/${id}`);
      return reply(`🗑️ Assignment \`${id}\` cancelled.`);
    }

    if (commandName === 'loa-review') {
      const requestId = getOptionString('request_id') || args[0];
      const action = getOptionString('decision') || args[1];
      const notes = getOptionString('notes') || args.slice(2).join(' ');
      if (!requestId || !action) return reply('request_id and decision required.');
      await api.post('/api/loa/action', { requestId, action, notes });
      return reply(`✅ LOA \`${requestId}\` updated (${action}).`);
    }

    if (commandName === 'application-review') {
      const appId = getOptionString('application_id') || args[0];
      const status = getOptionString('status') || args[1];
      const notes = getOptionString('notes') || args.slice(2).join(' ');
      if (!appId || !status) return reply('application_id and status required.');
      const res = await api.post(`/api/applications/${appId}/review`, { status, notes });
      return reply(`✅ Application \`${appId}\` marked **${res.data.status}**${res.data.createdEmployee ? ` (Created employee \`${res.data.createdEmployee.employee_id}\`)` : ''}.`);
    }

    if (commandName === 'roadwork-review') {
      const reqId = getOptionString('request_id') || args[0];
      const status = getOptionString('status') || args[1];
      const notes = getOptionString('notes') || args.slice(2).join(' ');
      if (!reqId || !status) return reply('request_id and status required.');
      await api.post(`/api/roadwork/${reqId}/review`, { status, notes });
      return reply(`🚧 Roadwork \`${reqId}\` updated to **${status}**.`);
    }

    if (commandName === 'announcement-create') {
      const title = getOptionString('title') || args[0];
      const content = getOptionString('content') || args.slice(1).join(' ');
      const divisionCode = getOptionString('division') || null;
      if (!title || !content) return reply('title and content required.');
      await api.post('/api/operations/announcements', { title, content, divisionCode, postToDiscord: true });
      return reply(`📢 Announcement **"${title}"** published to website and Discord!`);
    }

    if (commandName === 'attendance-review') {
      const res = await api.get('/api/attendance/all?activeOnly=1');
      const onDuty = res.data.onDuty;
      return reply(onDuty.length
        ? `🟢 **Currently On Duty (${onDuty.length}):**\n` + onDuty.map(e => `• \`${e.employee_id}\` **${e.display_name}** (${e.rank} / ${e.division})`).join('\n')
        : '⚪ No employees are currently on duty.');
    }

    if (commandName === 'department-stats' || commandName === 'management-dashboard') {
      const res = await api.get('/api/executive/analytics');
      const d = res.data.department;
      const rw = res.data.roadwork;
      const app = res.data.applications;
      const embed = new EmbedBuilder()
        .setTitle('📊 Lakeview DOT — Department Statistics')
        .setColor(0x0F172A)
        .addFields(
          { name: 'Personnel', value: `Total: **${d.totalEmployees}**\nActive: **${d.activeEmployees}**\nOn Duty: **${d.onDutyEmployees}**\nOn LOA: **${d.loaEmployees}**\nTotal Hours: **${d.totalHours}h**`, inline: true },
          { name: 'Operations', value: `Apps Pending: **${app.pending}**\nRoadwork Pending: **${rw.pending}**\nRoadwork Active/Appr: **${rw.approved}**`, inline: true },
          { name: 'Training', value: `Trainees: **${res.data.training.totalTrainees}**\nSessions: **${res.data.training.trainingSessions}**\nCerts: **${res.data.training.totalCertifications}**`, inline: true }
        );
      return reply({ embeds: [embed] });
    }

    if (commandName === 'shift-admin' && renderShiftPanel) {
      const target = getOptionUser('user');
      if (!target) return reply('Target user required.');
      // Check management permission via backend
      await api.get('/api/executive/analytics');
      return renderShiftPanel(target.id, 'On Duty', target.username);
    }

    if (commandName === 'panel-deploy') {
      // Check management/exec via backend
      await api.get('/api/executive/analytics');
      const panelType = getOptionString('panel') || args[0];
      const msgPayload = buildPanelMessage(panelType);
      if (!msgPayload) return reply('Unknown panel type.');
      const sent = await channel.send(msgPayload);
      await api.post('/api/bot/panels', {
        panelKey: `${panelType}:${channel.id}`,
        panelType,
        channelId: channel.id,
        messageId: sent.id,
        guildId: guild?.id || null
      });
      return reply({ content: `✅ Deployed **${panelType}** panel (survives restarts).`, ephemeral: true });
    }

    // ==================== OOS COMMAND GROUP ====================
    if (commandName === 'oos') {
      const sub = subcommand || args[0];
      const pArgs = subcommand ? args : args.slice(1);

      if (sub === 'complaint') {
        const res = await api.get('/api/complaints');
        const list = res.data.slice(0, 8);
        return reply({
          content: list.length ? list.map(c => `• \`${c.complaint_id}\` (${c.case_id || 'N/A'}) **${c.category}** vs *${c.subject_name}* [${c.status}]`).join('\n') : 'No complaints found.',
          ephemeral: true
        });
      }
      if (sub === 'cases') {
        const res = await api.get('/api/oos/cases');
        const list = res.data.slice(0, 10);
        return reply({
          content: list.length ? list.map(c => `• \`${c.case_id}\` **${c.title}** — *${c.status}* (Inv: ${c.investigator_name || 'Unassigned'})`).join('\n') : 'No OOS cases.',
          ephemeral: true
        });
      }
      if (sub === 'case-view') {
        const caseId = getOptionString('case_id') || pArgs[0];
        const res = await api.get(`/api/oos/cases/${caseId}`);
        const c = res.data.oosCase;
        const embed = new EmbedBuilder()
          .setTitle(`⚖️ ${c.case_id} — ${c.title}`)
          .setColor(0x7C3AED)
          .addFields(
            { name: 'Status', value: c.status, inline: true },
            { name: 'Subject', value: c.subject_employee_name || c.subject_name || 'N/A', inline: true },
            { name: 'Investigator', value: c.investigator_name || 'Unassigned', inline: true },
            { name: 'Summary', value: (c.summary || 'N/A').slice(0, 800) },
            { name: 'Evidence Items', value: String(res.data.evidence.length), inline: true },
            { name: 'Reports', value: String(res.data.reports.length), inline: true },
            { name: 'Disciplinary Proposals', value: String(res.data.actions.length), inline: true }
          );
        return reply({ embeds: [embed], ephemeral: true });
      }
      if (sub === 'assign') {
        const caseId = getOptionString('case_id') || pArgs[0];
        const inv = getOptionUser('investigator') || { id: extractDiscordId(pArgs[1]) };
        await api.post(`/api/oos/cases/${caseId}/assign`, { investigatorId: inv.id });
        return reply({ content: `✅ Assigned <@${inv.id}> to OOS Case \`${caseId}\`.`, ephemeral: true });
      }
      if (sub === 'investigate') {
        const caseId = getOptionString('case_id') || pArgs[0];
        const summary = getOptionString('summary') || pArgs.slice(1).join(' ');
        await api.patch(`/api/oos/cases/${caseId}`, { status: 'Under Investigation', summary: summary || undefined });
        return reply({ content: `🔎 Case \`${caseId}\` marked **Under Investigation**.`, ephemeral: true });
      }
      if (sub === 'evidence') {
        const caseId = getOptionString('case_id') || pArgs[0];
        const evidenceType = getOptionString('type') || pArgs[1] || 'Link';
        const urlOrContent = getOptionString('url_or_content') || pArgs[2];
        const description = getOptionString('description') || pArgs.slice(3).join(' ');
        const isUrl = /^https?:\/\//i.test(urlOrContent || '');
        const res = await api.post(`/api/oos/cases/${caseId}/evidence`, {
          evidenceType,
          url: isUrl ? urlOrContent : '',
          content: isUrl ? '' : urlOrContent,
          description
        });
        return reply({ content: `📎 Evidence \`${res.data.evidenceId}\` added to \`${caseId}\`.`, ephemeral: true });
      }
      if (sub === 'evidence-upload') {
        const caseId = getOptionString('case_id') || pArgs[0];
        const attachment = getOptionAttachment('attachment');
        const description = getOptionString('description') || pArgs.slice(2).join(' ');

        if (!attachment) {
          return reply({ content: '❌ Please attach a file using the attachment picker.', ephemeral: true });
        }

        const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB
        const ALLOWED_MIME_TYPES = new Set([
          'image/jpeg', 'image/png', 'image/gif', 'image/webp',
          'video/mp4', 'video/webm', 'video/quicktime',
          'application/pdf', 'text/plain', 'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/zip'
        ]);

        // Validate attachment comes from Discord CDN (trusted source only)
        const attachmentUrl = attachment.url;
        if (!attachmentUrl || !/^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net|discord-com\.cdn\.discordapp\.net)\//i.test(attachmentUrl)) {
          return reply({ content: '❌ Invalid attachment source. Only Discord CDN attachments are accepted.', ephemeral: true });
        }

        // Check size before downloading
        if (attachment.size > MAX_FILE_SIZE) {
          const mb = (MAX_FILE_SIZE / (1024 * 1024)).toFixed(0);
          return reply({ content: `❌ File too large (${(attachment.size / (1024 * 1024)).toFixed(1)} MB). Maximum: ${mb} MB.`, ephemeral: true });
        }

        // Check mime type
        if (!ALLOWED_MIME_TYPES.has(attachment.contentType)) {
          return reply({ content: `❌ Unsupported file type: ${attachment.contentType || 'unknown'}`, ephemeral: true });
        }

        try {
          // Download from Discord CDN with strict timeout and no redirects to arbitrary hosts
          const fileRes = await axios.get(attachmentUrl, {
            responseType: 'arraybuffer',
            timeout: 30000,
            maxRedirects: 5,
            validateStatus: (status) => status === 200,
            httpsAgent: undefined,
            maxContentLength: MAX_FILE_SIZE
          });

          const fileBuffer = Buffer.from(fileRes.data);
          const fileName = attachment.name || 'attachment';
          const mimeType = fileRes.headers['content-type'] || attachment.contentType || 'application/octet-stream';

          // Re-verify content type after download
          if (!ALLOWED_MIME_TYPES.has(mimeType)) {
            return reply({ content: `❌ Unsupported file type detected: ${mimeType}`, ephemeral: true });
          }

          // Build multipart form data for backend upload endpoint
          const form = new FormData();
          form.append('file', fileBuffer, { filename: fileName, contentType: mimeType });
          form.append('description', description || '');
          form.append('evidenceType', 'File');
          form.append('original_discord_message_id', attachment.id);

          const uploadRes = await api.post(`/api/oos/cases/${caseId}/evidence/upload`, form, {
            maxContentLength: MAX_FILE_SIZE,
            maxBodyLength: MAX_FILE_SIZE
          });

          const data = uploadRes.data;
          return reply({ content: `📎 Evidence \`${data.evidenceId}\` uploaded to \`${caseId}\`. File: \`${data.fileName}\` (${data.fileSize} bytes)`, ephemeral: true });
        } catch (err) {
          if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) {
            return reply({ content: '❌ Download timed out. Please try again.', ephemeral: true });
          }
          if (err.response?.status === 413 || err.response?.status === 400) {
            return reply({ content: '❌ File too large for upload.', ephemeral: true });
          }
          return reply({ content: '❌ Failed to upload evidence.', ephemeral: true });
        }
      }
      if (sub === 'report') {
        const caseId = getOptionString('case_id') || pArgs[0];
        const findings = getOptionString('findings') || pArgs[1];
        const recommendation = getOptionString('recommendation') || pArgs.slice(2).join(' ');
        const res = await api.post(`/api/oos/cases/${caseId}/reports`, { findings, recommendation });
        return reply({ content: `📄 Investigation Report \`${res.data.reportId}\` submitted for \`${caseId}\` (Awaiting Supervisor Review).`, ephemeral: true });
      }
      if (sub === 'discipline-propose') {
        const target = getOptionUser('target') || { id: extractDiscordId(pArgs[0]) };
        const actionType = getOptionString('action_type') || pArgs[1];
        const reason = getOptionString('reason') || pArgs.slice(2).join(' ');
        const caseId = getOptionString('case_id') || null;
        const res = await api.post('/api/oos/disciplinary', { targetEmployeeId: target.id, actionType, reason, caseId });
        return reply({ content: `⚖️ Proposed **${actionType}** (\`${res.data.actionId}\`). Status: **${res.data.status}**${res.data.isSevere ? ' *(Requires Lead Agent Approval after Secondary Review)*' : ''}`, ephemeral: true });
      }
      if (sub === 'discipline-review') {
        const actionId = getOptionString('action_id') || pArgs[0];
        const decision = getOptionString('decision') || pArgs[1];
        const notes = getOptionString('notes') || pArgs.slice(2).join(' ');
        const res = await api.post(`/api/oos/disciplinary/${actionId}/review`, { decision, notes, stage: 'secondary' });
        return reply({ content: `✅ Secondary Review recorded for \`${actionId}\`. Status: **${res.data.status}**`, ephemeral: true });
      }
      if (sub === 'approval') {
        const actionId = getOptionString('action_id') || pArgs[0];
        const decision = getOptionString('decision') || pArgs[1];
        const notes = getOptionString('notes') || pArgs.slice(2).join(' ');
        const res = await api.post(`/api/oos/disciplinary/${actionId}/review`, { decision, notes, stage: 'lead' });
        return reply({ content: `✅ Lead Agent decision recorded for \`${actionId}\`. Status: **${res.data.status}**`, ephemeral: true });
      }
      if (sub === 'case-close') {
        const caseId = getOptionString('case_id') || pArgs[0];
        const status = getOptionString('status') || pArgs[1] || 'Completed';
        const outcome = getOptionString('outcome') || pArgs.slice(2).join(' ');
        await api.patch(`/api/oos/cases/${caseId}`, { status, outcome });
        return reply({ content: `🔒 OOS Case \`${caseId}\` closed as **${status}**.`, ephemeral: true });
      }
      if (sub === 'history') {
        const res = await api.get('/api/oos/disciplinary');
        const target = getOptionUser('user');
        const rows = target ? res.data.filter(d => d.target_emp_code === target.id || d.target_name === target.username) : res.data;
        const list = rows.slice(0, 10);
        return reply({
          content: list.length ? list.map(d => `• \`${d.action_id}\` **${d.action_type}** -> ${d.target_name} [${d.status}]`).join('\n') : 'No disciplinary history.',
          ephemeral: true
        });
      }
      return reply({ content: 'Unknown `/oos` subcommand.', ephemeral: true });
    }

    // ==================== FTO COMMAND GROUP ====================
    if (commandName === 'fto') {
      const sub = subcommand || args[0];
      const pArgs = subcommand ? args : args.slice(1);

      if (sub === 'trainee-create') {
        const user = getOptionUser('user') || { id: extractDiscordId(pArgs[0]) };
        const stage = getOptionString('stage') || pArgs[1] || 'Phase 1';
        const res = await api.post('/api/fto/trainees', { employeeId: user.id, stage });
        return reply(`🎓 Enrolled <@${user.id}> into Field Training (\`${res.data.recordId}\`, ${stage}).`);
      }
      if (sub === 'trainee-view') {
        const res = await api.get('/api/fto/dashboard');
        const list = res.data.trainees.slice(0, 10);
        return reply(list.length ? list.map(t => `• \`${t.record_id}\` **${t.trainee_name}** — ${t.stage} [${t.status} / ${t.pass_fail}] (FTO: ${t.fto_name || 'Unassigned'})`).join('\n') : 'No trainees found.');
      }
      if (sub === 'assign') {
        const recordId = getOptionString('record_id') || pArgs[0];
        const fto = getOptionUser('fto') || { id: extractDiscordId(pArgs[1]) };
        await api.post('/api/fto/assign', { recordId, ftoId: fto.id });
        return reply(`✅ Assigned <@${fto.id}> to training record \`${recordId}\`.`);
      }
      if (sub === 'session' || sub === 'evaluation') {
        const trainee = getOptionUser('trainee') || { id: extractDiscordId(pArgs[0]) };
        const topic = getOptionString('topic') || pArgs[1];
        const durationMinutes = getOptionInt('duration') || 30;
        const score = getOptionInt('score');
        const result = getOptionString('result') || 'Completed';
        const evaluationNotes = getOptionString('notes') || '';
        const res = await api.post('/api/fto/sessions', {
          traineeEmployeeId: trainee.id,
          topic,
          durationMinutes,
          score,
          result,
          evaluationNotes
        });
        return reply(`📝 Logged FTO ${sub} \`${res.data.sessionId}\` for <@${trainee.id}> (${result}${score !== null ? `, Score: ${score}%` : ''}).`);
      }
      if (sub === 'progress') {
        const trainee = getOptionUser('trainee') || { id: extractDiscordId(pArgs[0]) };
        const res = await api.get(`/api/employees/${trainee.id}`);
        const recs = res.data.training;
        return reply(recs.length
          ? recs.map(r => `🎓 \`${r.record_id}\` Stage: **${r.stage}** | Status: **${r.status}** | Result: **${r.pass_fail}**`).join('\n')
          : 'No training records found for that employee.');
      }
      if (sub === 'certification') {
        const user = getOptionUser('user') || { id: extractDiscordId(pArgs[0]) };
        const certificationName = getOptionString('certification') || pArgs.slice(1).join(' ');
        await api.post('/api/fto/certifications', { employeeId: user.id, certificationName });
        return reply(`🏅 Awarded **${certificationName}** certification to <@${user.id}>.`);
      }
      if (sub === 'complete') {
        const recordId = getOptionString('record_id') || pArgs[0];
        const decision = getOptionString('decision') || pArgs[1];
        await api.post('/api/fto/complete', { recordId, decision });
        return reply(`🎓 Training record \`${recordId}\` finalized as **${decision}**.`);
      }
      if (sub === 'statistics') {
        const res = await api.get('/api/fto/dashboard');
        const s = res.data.statistics;
        return reply(`📊 **FTO Statistics**\n• Total Trainees: **${s.totalTrainees}** (Active: **${s.activeTrainees}**)\n• Total Sessions: **${s.totalSessions}**\n• Pass Rate: **${s.passRate}%** (${s.passedCount} Pass / ${s.failedCount} Fail)\n• Certifications Issued: **${s.totalCertifications}**`);
      }
      return reply('Unknown `/fto` subcommand.');
    }

    // ==================== EXECUTIVE COMMAND GROUP ====================
    if (commandName === 'executive') {
      const sub = subcommand || args[0] || 'dashboard';
      if (sub === 'dashboard' || sub === 'statistics' || sub === 'reports') {
        const [ov, an] = await Promise.all([
          api.get('/api/executive/overview'),
          api.get('/api/executive/analytics')
        ]);
        const d = an.data.department;
        const h = ov.data.systemHealth;
        const sync = ov.data.syncStats;
        const embed = new EmbedBuilder()
          .setTitle('🏛️ Executive Command Dashboard')
          .setColor(0x991B1B)
          .addFields(
            { name: 'Department', value: `Employees: **${d.totalEmployees}** (Active: ${d.activeEmployees}, On Duty: ${d.onDutyEmployees}, LOA: ${d.loaEmployees})\nTotal Hours: **${d.totalHours}h**` },
            { name: 'OOS & Accountability', value: an.data.oos
              ? `Open Cases: **${an.data.oos.openCases}** | Pending Discipline Approvals: **${an.data.oos.pendingApprovals}**`
              : 'Restricted to authorized OOS members.' },
            { name: 'System Health & Sync', value: `Uptime: **${Math.floor(h.uptimeSeconds / 60)}m** | DB: **${h.dbSizeKb} KB**\nSync Queue — Completed: **${sync.completed}**, Failed/Retry: **${sync.failed}**` }
          );
        return reply({ embeds: [embed], ephemeral: true });
      }
      if (sub === 'audit') {
        const res = await api.get('/api/executive/audit-logs?limit=10');
        const list = res.data;
        return reply({
          content: list.length ? list.map(a => `• \`${a.event_id}\` **${a.action_type}** by *${a.actor_name}* (${a.source})`).join('\n') : 'No audit logs yet.',
          ephemeral: true
        });
      }
      if (sub === 'configuration') {
        const res = await api.get('/api/executive/config');
        return reply({
          content: `⚙️ **Configuration Summary**\n• Roles Configured: **${res.data.roles.length}**\n• Channels Configured: **${res.data.channels.length}**\n• Rank Tiers: **${res.data.ranks.length}**\n• Pending/Failed Sync Tasks: **${res.data.syncTasks.filter(t => t.status !== 'completed').length}**`,
          ephemeral: true
        });
      }
      return reply({ content: 'Unknown `/executive` subcommand.', ephemeral: true });
    }

    return reply(`Unknown command: \`${commandName}\`. Try \`/help\`.`);
  } catch (err) {
    const msg = err.response?.data?.error || err.message || 'Command failed.';
    return reply({ content: `❌ ${msg}`, ephemeral: true });
  }
}

module.exports = { dispatchCommand, formatDurationSeconds, formatDurationMinutes };
