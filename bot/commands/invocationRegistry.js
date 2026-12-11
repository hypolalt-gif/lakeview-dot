const INVOCATION_TYPES = ['slash', 'dot'];

const prefixOnly = {
  welcome: ['dot'],
  leave: ['dot'],
  infotraining: ['dot'],
  panel: ['dot'],
  aiteach: ['dot']
};

const slashOnlyMain = [
  // Core & Employee
  'ping', 'help', 'login', 'profile', 'hours', 'attendance', 'clockin', 'clockout', 'status',
  'assignments', 'training', 'certifications', 'announcements', 'loa', 'complaint', 'roadwork',
  'shift-manage', 'leaderboard',
  // Management
  'employee-search', 'employee-create', 'employee-edit', 'employee-rank', 'employee-transfer',
  'employee-status', 'employee-notes', 'assign', 'assignment-remove', 'loa-review',
  'application-review', 'roadwork-review', 'announcement-create', 'attendance-review',
  'department-stats', 'management-dashboard', 'shift-admin', 'panel-deploy',
  // Command groups
  'fto', 'executive', 'oos',
  // Voice & TTS (Section 27)
  'speak', 'tts', 'say', 'voicejoin', 'voiceleave', 'voicequeue', 'voicestatus', 'voicestop', 'voicepause', 'voiceresume',
  // Tickets (Section 27)
  'ticket', 'ticketpanel', 'ticketinfo', 'ticketclaim', 'ticketclose', 'ticketreopen', 'ticketpriority', 'ticketassign', 'tickettranscript', 'ticketstats',
  // Announcements (Section 27)
  'announcement', 'announcementpublish', 'announcementedit', 'announcementstatus', 'announcementretry',
  // Personnel / Training / Management (Section 27)
  'personnel', 'personnelinfo', 'personnelstatus', 'rank', 'division', 'divisions',
  'trainingschedule', 'trainingattendance', 'trainingresults', 'management', 'applications', 'assignment', 'worklog',
  // System (Section 27)
  'botstatus', 'health', 'syncstatus', 'syncretry', 'automation', 'audit'
];

const registry = {};

for (const name of slashOnlyMain) {
  registry[name] = { name, aliases: [], types: ['slash'], oos: name === 'oos', guild: name === 'oos' ? 'oos' : 'main' };
}

for (const [name, types] of Object.entries(prefixOnly)) {
  registry[name] = { name, aliases: [], types, oos: false, guild: null };
}

registry.speak.types = ['slash', 'dot'];
registry.divisions.types = ['slash', 'dot'];

function getAllowedTypes(commandName) {
  const entry = registry[commandName];
  return entry ? entry.types : [];
}

function isAllowed(commandName, invocationType) {
  return getAllowedTypes(commandName).includes(invocationType);
}

module.exports = { INVOCATION_TYPES, registry, getAllowedTypes, isAllowed };
