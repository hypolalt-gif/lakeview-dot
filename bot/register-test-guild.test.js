const test = require('node:test');
const assert = require('node:assert');
const { safetyCheck } = require('./register-test-guild');

test('safetyCheck requires confirmation flag', () => {
  const prev = process.argv.slice();
  process.argv = process.argv.filter(a => a !== '--confirm-test-guild');
  assert.throws(() => safetyCheck());
  process.argv = prev;
});
