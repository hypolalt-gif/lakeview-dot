const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildDivisionsEmbed,
  buildTrainingEmbed,
  hasManagementPlus,
  handleAutomaticCommand
} = require('./automaticCommands');

const CONFIG = {
  CHANNEL_DIVISIONAL_INFORMATION: '12345678901234567',
  CHANNEL_APPLY_HERE: '12345678901234568',
  CHANNEL_CADET_NOTICES: '12345678901234569',
  CHANNEL_ROBLOX_GROUP: '12345678901234570',
  CHANNEL_PROBATIONARY_REQUEST: '12345678901234571',
  ROLE_MANAGEMENT: '12345678901234572',
  ROLE_EXECUTIVE: '12345678901234573'
};

function makeMessage(roleIds = []) {
  const replies = [];
  return {
    replies,
    member: { roles: { cache: { has: roleId => roleIds.includes(roleId) } } },
    reply: async payload => replies.push(payload)
  };
}

test('divisions embed uses the configured channel mention and blue styling', () => {
  const embed = buildDivisionsEmbed(CONFIG).toJSON();

  assert.equal(embed.title, '🏛️ Department Divisions');
  assert.match(embed.description, /<#12345678901234567>/);
  assert.equal(embed.color, 0x3498DB);
  assert.equal(embed.footer.text, 'Lakeview City Roleplay — Department of Transportation');
});

test('divisions embed resolves the actual channel ID by unique channel name when no ID is configured', () => {
  const guild = {
    channels: {
      cache: new Map([['channel', {
        id: '12345678901234567',
        name: 'divisional-information',
        isTextBased: () => true
      }]])
    }
  };
  const embed = buildDivisionsEmbed({}, guild).toJSON();

  assert.match(embed.description, /<#12345678901234567>/);
});

test('training embed includes each configured recruitment channel', () => {
  const embed = buildTrainingEmbed(CONFIG).toJSON();

  assert.equal(embed.title, '🎓 Path to Junior Operator');
  for (const key of ['CHANNEL_APPLY_HERE', 'CHANNEL_CADET_NOTICES', 'CHANNEL_ROBLOX_GROUP', 'CHANNEL_PROBATIONARY_REQUEST']) {
    assert.ok(embed.description.includes(`<#${CONFIG[key]}>`));
  }
});

test('training embed resolves configured channel names from the current guild', () => {
  const names = ['apply-here', 'cadet-notices', 'roblox-group', 'probationary-request'];
  const channels = new Map(names.map((name, index) => [name, {
    id: `1234567890123457${index}`,
    name,
    isTextBased: () => true
  }]));
  const embed = buildTrainingEmbed({}, { channels: { cache: channels } }).toJSON();

  for (const channel of channels.values()) {
    assert.ok(embed.description.includes(`<#${channel.id}>`));
  }
});

test('management+ permission is limited to the configured management and executive roles', () => {
  assert.equal(hasManagementPlus(makeMessage([CONFIG.ROLE_MANAGEMENT]).member, CONFIG), true);
  assert.equal(hasManagementPlus(makeMessage([CONFIG.ROLE_EXECUTIVE]).member, CONFIG), true);
  assert.equal(hasManagementPlus(makeMessage(['12345678901234574']).member, CONFIG), false);
});

test('infotraining is silent for unauthorized users and near-matches are ignored', async () => {
  const unauthorized = makeMessage();
  assert.equal(await handleAutomaticCommand(unauthorized, 'infotraining', [], CONFIG), true);
  assert.equal(unauthorized.replies.length, 1);

  const invalid = makeMessage([CONFIG.ROLE_MANAGEMENT]);
  assert.equal(await handleAutomaticCommand(invalid, 'divisions123', [], CONFIG), false);
  assert.equal(invalid.replies.length, 0);
});

test('automatic commands reject extra arguments', async () => {
  const message = makeMessage();
  assert.equal(await handleAutomaticCommand(message, 'divisions', ['unexpected'], CONFIG), false);
  assert.equal(message.replies.length, 0);
});
