const { SlashCommandBuilder } = require('discord.js');

const SHIFT_TYPES = ['On Duty', 'Supervisory Shift', 'HOD', 'COD', 'FTO'];
const DIVISIONS = ['HOD', 'OOS', 'FTO', 'CCD', 'COD'];
const RANKS = [
  'Probationary', 'Junior Operator', 'Operator', 'Senior Operator',
  'Specialist', 'Crew Supervisor', 'Field Supervisor', 'Trial Management',
  'Management', 'Executive', 'Chief of Operations', 'Deputy Director', 'Director'
];

function buildMainCommands() {
  return [
    new SlashCommandBuilder().setName('ping').setDescription('Verify bot connectivity'),
    new SlashCommandBuilder().setName('help').setDescription('List available Lakeview DOT commands'),
    new SlashCommandBuilder().setName('login').setDescription('Get a one-time login/link code for the Lakeview DOT website'),

    // Employee Commands
    new SlashCommandBuilder()
      .setName('profile')
      .setDescription('View your (or another employee\'s) DOT profile')
      .addUserOption(o => o.setName('user').setDescription('Target Discord user (optional)')),
    new SlashCommandBuilder()
      .setName('hours')
      .setDescription('View total, weekly, and monthly hours')
      .addUserOption(o => o.setName('user').setDescription('Target Discord user (optional)')),
    new SlashCommandBuilder()
      .setName('attendance')
      .setDescription('View recent attendance sessions'),
    new SlashCommandBuilder()
      .setName('clockin')
      .setDescription('Clock in to start your duty session')
      .addStringOption(o => o.setName('type').setDescription('Shift type').addChoices(...SHIFT_TYPES.map(t => ({ name: t, value: t }))))
      .addStringOption(o => o.setName('notes').setDescription('Optional shift notes')),
    new SlashCommandBuilder()
      .setName('clockout')
      .setDescription('Clock out and finalize your active duty session'),
    new SlashCommandBuilder()
      .setName('status')
      .setDescription('Check your current duty status and clock-in eligibility'),
    new SlashCommandBuilder()
      .setName('assignments')
      .setDescription('View your active assignments'),
    new SlashCommandBuilder()
      .setName('training')
      .setDescription('View your FTO training progress and sessions'),
    new SlashCommandBuilder()
      .setName('certifications')
      .setDescription('View your earned DOT certifications'),
    new SlashCommandBuilder()
      .setName('announcements')
      .setDescription('View recent department announcements'),
    new SlashCommandBuilder()
      .setName('loa')
      .setDescription('Submit a Leave of Absence (LOA) request')
      .addStringOption(o => o.setName('start_date').setDescription('Start date (YYYY-MM-DD)').setRequired(true))
      .addStringOption(o => o.setName('return_date').setDescription('Expected return date (YYYY-MM-DD)').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason for LOA').setRequired(true)),
    new SlashCommandBuilder()
      .setName('complaint')
      .setDescription('Submit a complaint to the Office of Standards (OOS)')
      .addStringOption(o => o.setName('category').setDescription('Category').setRequired(true).addChoices(
        { name: 'Employee Misconduct', value: 'Employee Misconduct' },
        { name: 'Abuse of Authority', value: 'Abuse of Authority' },
        { name: 'Unprofessional Conduct', value: 'Unprofessional Conduct' },
        { name: 'Policy Violation', value: 'Policy Violation' },
        { name: 'Operational Issue', value: 'Operational Issue' },
        { name: 'Other', value: 'Other' }
      ))
      .addStringOption(o => o.setName('subject').setDescription('Subject employee or topic').setRequired(true))
      .addStringOption(o => o.setName('description').setDescription('Detailed description').setRequired(true)),
    new SlashCommandBuilder()
      .setName('roadwork')
      .setDescription('Submit a roadwork request')
      .addStringOption(o => o.setName('location').setDescription('Location / intersection').setRequired(true))
      .addStringOption(o => o.setName('type').setDescription('Work type').setRequired(true))
      .addStringOption(o => o.setName('description').setDescription('Work details & lane impacts').setRequired(true))
      .addStringOption(o => o.setName('start').setDescription('Proposed start (YYYY-MM-DD HH:MM)'))
      .addStringOption(o => o.setName('end').setDescription('Proposed end (YYYY-MM-DD HH:MM)')),

    // Legacy shift-manage / leaderboard kept compatible
    new SlashCommandBuilder()
      .setName('shift-manage')
      .setDescription('Open interactive shift panel')
      .addStringOption(o => o.setName('type').setDescription('Shift type').setRequired(true).addChoices(...SHIFT_TYPES.map(t => ({ name: t, value: t })))),
    new SlashCommandBuilder().setName('leaderboard').setDescription('View top DOT hours leaderboard'),

    // Management Commands
    new SlashCommandBuilder()
      .setName('employee-search')
      .setDescription('[Management] Search DOT employees')
      .addStringOption(o => o.setName('query').setDescription('Name, ID, callsign, or Discord ID').setRequired(true)),
    new SlashCommandBuilder()
      .setName('employee-create')
      .setDescription('[Management] Create a new DOT employee record')
      .addUserOption(o => o.setName('user').setDescription('Discord user').setRequired(true))
      .addStringOption(o => o.setName('display_name').setDescription('Display name').setRequired(true))
      .addStringOption(o => o.setName('rank').setDescription('Initial rank').addChoices(...RANKS.slice(0, 10).map(r => ({ name: r, value: r }))))
      .addStringOption(o => o.setName('division').setDescription('Initial division').addChoices(...DIVISIONS.map(d => ({ name: d, value: d }))))
      .addStringOption(o => o.setName('callsign').setDescription('Custom callsign')),
    new SlashCommandBuilder()
      .setName('employee-edit')
      .setDescription('[Management] Edit employee callsign or Roblox username')
      .addUserOption(o => o.setName('user').setDescription('Target employee').setRequired(true))
      .addStringOption(o => o.setName('callsign').setDescription('New callsign'))
      .addStringOption(o => o.setName('roblox').setDescription('Roblox username'))
      .addStringOption(o => o.setName('display_name').setDescription('New display name')),
    new SlashCommandBuilder()
      .setName('employee-rank')
      .setDescription('[Management] Promote or change an employee rank (syncs Discord roles)')
      .addUserOption(o => o.setName('user').setDescription('Target employee').setRequired(true))
      .addStringOption(o => o.setName('rank').setDescription('New rank').setRequired(true).addChoices(...RANKS.map(r => ({ name: r, value: r }))))
      .addStringOption(o => o.setName('reason').setDescription('Reason for rank change')),
    new SlashCommandBuilder()
      .setName('employee-transfer')
      .setDescription('[Management] Transfer an employee to a different division')
      .addUserOption(o => o.setName('user').setDescription('Target employee').setRequired(true))
      .addStringOption(o => o.setName('division').setDescription('Target division').setRequired(true).addChoices(...DIVISIONS.map(d => ({ name: d, value: d }))))
      .addStringOption(o => o.setName('reason').setDescription('Transfer reason')),
    new SlashCommandBuilder()
      .setName('employee-status')
      .setDescription('[Management] Update employment status (Active, LOA, Archived, etc.)')
      .addUserOption(o => o.setName('user').setDescription('Target employee').setRequired(true))
      .addStringOption(o => o.setName('status').setDescription('New status').setRequired(true).addChoices(
        { name: 'Active', value: 'Active' },
        { name: 'LOA', value: 'LOA' },
        { name: 'Inactive', value: 'Inactive' },
        { name: 'Archived', value: 'Archived' },
        { name: 'Suspended', value: 'Suspended' }
      ))
      .addStringOption(o => o.setName('reason').setDescription('Reason')),
    new SlashCommandBuilder()
      .setName('employee-notes')
      .setDescription('[Management] Update notes on an employee profile')
      .addUserOption(o => o.setName('user').setDescription('Target employee').setRequired(true))
      .addStringOption(o => o.setName('notes').setDescription('Notes text').setRequired(true)),
    new SlashCommandBuilder()
      .setName('assign')
      .setDescription('[Management] Assign a task/shift to an employee')
      .addUserOption(o => o.setName('user').setDescription('Assignee').setRequired(true))
      .addStringOption(o => o.setName('title').setDescription('Assignment title').setRequired(true))
      .addStringOption(o => o.setName('location').setDescription('Location'))
      .addStringOption(o => o.setName('description').setDescription('Instructions')),
    new SlashCommandBuilder()
      .setName('assignment-remove')
      .setDescription('[Management] Cancel an assignment by ID')
      .addStringOption(o => o.setName('assignment_id').setDescription('Assignment ID (ASN-...)').setRequired(true)),
    new SlashCommandBuilder()
      .setName('loa-review')
      .setDescription('[Management] Approve, decline, or end an LOA request')
      .addStringOption(o => o.setName('request_id').setDescription('LOA Request ID').setRequired(true))
      .addStringOption(o => o.setName('decision').setDescription('Decision').setRequired(true).addChoices(
        { name: 'Approve', value: 'approve' },
        { name: 'Decline', value: 'decline' },
        { name: 'Return / Force-End', value: 'return' }
      ))
      .addStringOption(o => o.setName('notes').setDescription('Review notes')),
    new SlashCommandBuilder()
      .setName('application-review')
      .setDescription('[Management] Review a recruitment application')
      .addStringOption(o => o.setName('application_id').setDescription('Application ID (APP-...)').setRequired(true))
      .addStringOption(o => o.setName('status').setDescription('New status').setRequired(true).addChoices(
        { name: 'Under Review', value: 'Under Review' },
        { name: 'Interview Required', value: 'Interview Required' },
        { name: 'Accepted', value: 'Accepted' },
        { name: 'Denied', value: 'Denied' }
      ))
      .addStringOption(o => o.setName('notes').setDescription('Reviewer notes')),
    new SlashCommandBuilder()
      .setName('roadwork-review')
      .setDescription('[Management] Review or update roadwork request status')
      .addStringOption(o => o.setName('request_id').setDescription('Roadwork ID (RW-...)').setRequired(true))
      .addStringOption(o => o.setName('status').setDescription('Status').setRequired(true).addChoices(
        { name: 'Approved', value: 'Approved' },
        { name: 'Rejected', value: 'Rejected' },
        { name: 'Scheduled', value: 'Scheduled' },
        { name: 'In Progress', value: 'In Progress' },
        { name: 'Completed', value: 'Completed' }
      ))
      .addStringOption(o => o.setName('notes').setDescription('Notes')),
    new SlashCommandBuilder()
      .setName('announcement-create')
      .setDescription('[Management] Publish a department announcement to website & Discord')
      .addStringOption(o => o.setName('title').setDescription('Title').setRequired(true))
      .addStringOption(o => o.setName('content').setDescription('Body').setRequired(true))
      .addStringOption(o => o.setName('division').setDescription('Division (optional)').addChoices(...DIVISIONS.map(d => ({ name: d, value: d })))),
    new SlashCommandBuilder()
      .setName('attendance-review')
      .setDescription('[Management] View live on-duty roster and recent sessions'),
    new SlashCommandBuilder()
      .setName('department-stats')
      .setDescription('[Management] View real-time department statistics'),
    new SlashCommandBuilder()
      .setName('management-dashboard')
      .setDescription('[Management] View management overview & pending queues'),
    new SlashCommandBuilder()
      .setName('shift-admin')
      .setDescription('[Management] Manage another employee shift panel')
      .addUserOption(o => o.setName('user').setDescription('Target user').setRequired(true)),
    new SlashCommandBuilder()
      .setName('panel-deploy')
      .setDescription('[Management/Exec] Deploy a persistent interactive DOT panel in this channel')
      .addStringOption(o => o.setName('panel').setDescription('Panel type').setRequired(true).addChoices(
        { name: '1. Employee Dashboard Panel', value: 'employee_dashboard' },
        { name: '2. Clock-In / Clock-Out Panel', value: 'clock' },
        { name: '3. Application Panel', value: 'application' },
        { name: '4. LOA Request Panel', value: 'loa' },
        { name: '5. Complaint Submission Panel', value: 'complaint' },
        { name: '6. Roadwork Request Panel', value: 'roadwork' },
        { name: '7. FTO Training Panel', value: 'fto' },
        { name: '8. OOS Management Panel', value: 'oos' },
        { name: '9. Management Dashboard Panel', value: 'management' },
        { name: '10. Announcement Panel', value: 'announcement' }
      )),

    // FTO Group
    buildFtoCommand(),
    // Executive Group
    buildExecutiveCommand()
    // OOS Group is registered only in the OOS guild (see bot.js)
  ];
}

function buildOosCommand() {
  return new SlashCommandBuilder()
    .setName('oos')
    .setDescription('Office of Standards (OOS) investigation & disciplinary commands')
    .addSubcommand(s => s.setName('complaint').setDescription('View recent complaint queue'))
    .addSubcommand(s => s.setName('cases').setDescription('List open OOS cases'))
    .addSubcommand(s => s.setName('case-view').setDescription('View details of an OOS case')
      .addStringOption(o => o.setName('case_id').setDescription('Case ID (OOS-...)').setRequired(true)))
    .addSubcommand(s => s.setName('assign').setDescription('Assign an investigator to a case')
      .addStringOption(o => o.setName('case_id').setDescription('Case ID').setRequired(true))
      .addUserOption(o => o.setName('investigator').setDescription('Investigator').setRequired(true)))
    .addSubcommand(s => s.setName('investigate').setDescription('Update case status to Under Investigation')
      .addStringOption(o => o.setName('case_id').setDescription('Case ID').setRequired(true))
      .addStringOption(o => o.setName('summary').setDescription('Investigation notes')))
    .addSubcommand(s => s.setName('evidence').setDescription('Attach evidence to an OOS case')
      .addStringOption(o => o.setName('case_id').setDescription('Case ID').setRequired(true))
      .addStringOption(o => o.setName('type').setDescription('Evidence type').setRequired(true))
      .addStringOption(o => o.setName('url_or_content').setDescription('Link or statement').setRequired(true))
      .addStringOption(o => o.setName('description').setDescription('Description')))
    .addSubcommand(s => s.setName('evidence-upload').setDescription('Upload a Discord attachment as evidence to an OOS case')
      .addStringOption(o => o.setName('case_id').setDescription('Case ID').setRequired(true))
      .addAttachmentOption(o => o.setName('attachment').setDescription('File to upload as evidence').setRequired(true))
      .addStringOption(o => o.setName('description').setDescription('Evidence description')))
    .addSubcommand(s => s.setName('report').setDescription('Submit an investigation report for a case')
      .addStringOption(o => o.setName('case_id').setDescription('Case ID').setRequired(true))
      .addStringOption(o => o.setName('findings').setDescription('Investigation findings').setRequired(true))
      .addStringOption(o => o.setName('recommendation').setDescription('Recommended action')))
    .addSubcommand(s => s.setName('discipline-propose').setDescription('Propose a disciplinary action (requires secondary/lead approval)')
      .addUserOption(o => o.setName('target').setDescription('Target employee').setRequired(true))
      .addStringOption(o => o.setName('action_type').setDescription('Action').setRequired(true).addChoices(
        { name: 'Verbal Warning', value: 'Verbal Warning' },
        { name: 'Written Warning', value: 'Written Warning' },
        { name: 'Strike', value: 'Strike' },
        { name: 'Suspension', value: 'Suspension' },
        { name: 'Demotion', value: 'Demotion' },
        { name: 'Termination', value: 'Termination' },
        { name: 'Blacklist', value: 'Blacklist' }
      ))
      .addStringOption(o => o.setName('reason').setDescription('Reason').setRequired(true))
      .addStringOption(o => o.setName('case_id').setDescription('Linked OOS Case ID (optional)')))
    .addSubcommand(s => s.setName('discipline-review').setDescription('Secondary supervisor review of a disciplinary proposal')
      .addStringOption(o => o.setName('action_id').setDescription('Disciplinary Action ID (DSC-...)').setRequired(true))
      .addStringOption(o => o.setName('decision').setDescription('Decision').setRequired(true).addChoices({ name: 'Approve', value: 'approve' }, { name: 'Reject', value: 'reject' }))
      .addStringOption(o => o.setName('notes').setDescription('Review notes')))
    .addSubcommand(s => s.setName('approval').setDescription('Lead Agent / Deputy / Director approval for severe punishments')
      .addStringOption(o => o.setName('action_id').setDescription('Disciplinary Action ID (DSC-...)').setRequired(true))
      .addStringOption(o => o.setName('decision').setDescription('Decision').setRequired(true).addChoices({ name: 'Approve', value: 'approve' }, { name: 'Reject', value: 'reject' }))
      .addStringOption(o => o.setName('notes').setDescription('Approval notes')))
    .addSubcommand(s => s.setName('case-close').setDescription('Close an OOS case')
      .addStringOption(o => o.setName('case_id').setDescription('Case ID').setRequired(true))
      .addStringOption(o => o.setName('status').setDescription('Final status').setRequired(true).addChoices({ name: 'Completed', value: 'Completed' }, { name: 'Dismissed', value: 'Dismissed' }))
      .addStringOption(o => o.setName('outcome').setDescription('Outcome summary').setRequired(true)))
    .addSubcommand(s => s.setName('history').setDescription('View disciplinary history')
      .addUserOption(o => o.setName('user').setDescription('Filter by employee (optional)')));
}

function buildFtoCommand() {
  return new SlashCommandBuilder()
    .setName('fto')
    .setDescription('Field Training Officer (FTO) management commands')
    .addSubcommand(s => s.setName('trainee-create').setDescription('Enroll an employee as an FTO trainee')
      .addUserOption(o => o.setName('user').setDescription('Trainee').setRequired(true))
      .addStringOption(o => o.setName('stage').setDescription('Initial stage')))
    .addSubcommand(s => s.setName('trainee-view').setDescription('View active trainees'))
    .addSubcommand(s => s.setName('assign').setDescription('Assign an FTO to a trainee')
      .addStringOption(o => o.setName('record_id').setDescription('Training Record ID (TRN-...)').setRequired(true))
      .addUserOption(o => o.setName('fto').setDescription('FTO Instructor').setRequired(true)))
    .addSubcommand(s => s.setName('session').setDescription('Log a training session')
      .addUserOption(o => o.setName('trainee').setDescription('Trainee').setRequired(true))
      .addStringOption(o => o.setName('topic').setDescription('Session topic').setRequired(true))
      .addIntegerOption(o => o.setName('duration').setDescription('Duration in minutes'))
      .addIntegerOption(o => o.setName('score').setDescription('Score (0-100)'))
      .addStringOption(o => o.setName('notes').setDescription('Notes')))
    .addSubcommand(s => s.setName('evaluation').setDescription('Log a graded training evaluation')
      .addUserOption(o => o.setName('trainee').setDescription('Trainee').setRequired(true))
      .addStringOption(o => o.setName('topic').setDescription('Evaluation topic').setRequired(true))
      .addIntegerOption(o => o.setName('score').setDescription('Score (0-100)').setRequired(true))
      .addStringOption(o => o.setName('result').setDescription('Result').setRequired(true).addChoices({ name: 'Pass', value: 'Pass' }, { name: 'Fail', value: 'Fail' }))
      .addStringOption(o => o.setName('notes').setDescription('Feedback')))
    .addSubcommand(s => s.setName('progress').setDescription('View trainee progress')
      .addUserOption(o => o.setName('trainee').setDescription('Trainee').setRequired(true)))
    .addSubcommand(s => s.setName('certification').setDescription('Award a certification to an employee')
      .addUserOption(o => o.setName('user').setDescription('Employee').setRequired(true))
      .addStringOption(o => o.setName('certification').setDescription('Certification name').setRequired(true)))
    .addSubcommand(s => s.setName('complete').setDescription('Complete field training (Pass/Fail)')
      .addStringOption(o => o.setName('record_id').setDescription('Training Record ID').setRequired(true))
      .addStringOption(o => o.setName('decision').setDescription('Pass or Fail').setRequired(true).addChoices({ name: 'Pass', value: 'Pass' }, { name: 'Fail', value: 'Fail' })))
    .addSubcommand(s => s.setName('statistics').setDescription('View FTO training statistics'));
}

function buildExecutiveCommand() {
  return new SlashCommandBuilder()
    .setName('executive')
    .setDescription('Executive Command oversight commands')
    .addSubcommand(s => s.setName('dashboard').setDescription('Executive overview & system health'))
    .addSubcommand(s => s.setName('statistics').setDescription('Department-wide analytics summary'))
    .addSubcommand(s => s.setName('audit').setDescription('View recent immutable audit logs'))
    .addSubcommand(s => s.setName('reports').setDescription('Generate executive summary report'))
    .addSubcommand(s => s.setName('configuration').setDescription('View current Discord & system configuration status'));
}

module.exports = {
  SHIFT_TYPES,
  DIVISIONS,
  RANKS,
  buildMainCommands,
  buildOosCommand
};
