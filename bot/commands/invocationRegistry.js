const INVOCATION_TYPES = ['slash', 'dot'];

const prefixOnly = {
  welcome: ['dot'],
  leave: ['dot'],
  divisions: ['dot'],
  infotraining: ['dot']
};

const slashOnlyMain = [
  'ping','help','login','profile','hours','attendance','clockin','clockout','status',
  'assignments','training','certifications','announcements','loa','complaint','roadwork',
  'shift-manage','leaderboard','employee-search','employee-create','employee-edit',
  'employee-rank','employee-transfer','employee-status','employee-notes','assign',
  'assignment-remove','loa-review','application-review','roadwork-review',
  'announcement-create','attendance-review','department-stats','management-dashboard',
  'shift-admin','panel-deploy','fto','executive','oos','speak'
];

const registry = {};

for (const name of slashOnlyMain) {
  registry[name] = { name, aliases: [], types: ['slash'], oos: name === 'oos', guild: name === 'oos' ? 'oos' : 'main' };
}

for (const [name, types] of Object.entries(prefixOnly)) {
  registry[name] = { name, aliases: [], types, oos: false, guild: null };
}

registry.speak.types = ['slash', 'dot'];

function getAllowedTypes(commandName) {
  const entry = registry[commandName];
  return entry ? entry.types : [];
}

function isAllowed(commandName, invocationType) {
  return getAllowedTypes(commandName).includes(invocationType);
}

module.exports = { INVOCATION_TYPES, registry, getAllowedTypes, isAllowed };
