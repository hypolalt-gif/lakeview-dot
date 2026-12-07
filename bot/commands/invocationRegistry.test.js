const test = require('node:test');
const assert = require('node:assert');
const { isAllowed, getAllowedTypes, registry, INVOCATION_TYPES } = require('./invocationRegistry');

test('registry has entries', () => {
  assert.ok(Object.keys(registry).length > 0);
});

test('every registered command allows at least one invocation type', () => {
  for (const [name, entry] of Object.entries(registry)) {
    assert.ok(Array.isArray(entry.types) && entry.types.length > 0, name);
    for (const t of entry.types) {
      assert.ok(INVOCATION_TYPES.includes(t), `${name}:${t}`);
      assert.strictEqual(isAllowed(name, t), true);
    }
  }
});

test('speak supports slash and dot only', () => {
  assert.strictEqual(isAllowed('speak', 'slash'), true);
  assert.strictEqual(isAllowed('speak', 'dot'), true);
  assert.strictEqual(isAllowed('speak', 'dash'), false);
});

test('unregistered command rejected for all types', () => {
  for (const t of INVOCATION_TYPES) {
    assert.strictEqual(isAllowed('definitely-not-a-command', t), false);
  }
});

test('incorrect invocation rejected', () => {
  assert.strictEqual(isAllowed('welcome', 'slash'), false);
});

test('aliases respect invocation restrictions (none defined)', () => {
  for (const entry of Object.values(registry)) {
    assert.ok(Array.isArray(entry.aliases));
  }
});
