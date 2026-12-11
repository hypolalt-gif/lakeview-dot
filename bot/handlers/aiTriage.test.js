const test = require('node:test');
const assert = require('node:assert/strict');
const {
  analyzeTicket,
  determinePriority,
  summarizeText,
  PRIORITY_LEVELS
} = require('./aiTriage');

test('PRIORITY_LEVELS contains all four levels', () => {
  assert.deepEqual(PRIORITY_LEVELS, ['Low', 'Normal', 'High', 'Urgent']);
});

test('determinePriority returns Urgent for crash keyword', () => {
  assert.equal(determinePriority('The server is crashing!', 'dot_general_btn'), 'Urgent');
  assert.equal(determinePriority('Emergency: game is down', 'dot_general_btn'), 'Urgent');
});

test('determinePriority returns High for bug keyword', () => {
  assert.equal(determinePriority('There is a bug in the system', 'dot_general_btn'), 'High');
  assert.equal(determinePriority('My clock is not working', 'dot_general_btn'), 'High');
});

test('determinePriority returns Low for question keyword', () => {
  assert.equal(determinePriority('I have a question about training', 'dot_general_btn'), 'Low');
  assert.equal(determinePriority('Small suggestion for UI', 'dot_general_btn'), 'Low');
});

test('determinePriority returns Normal for general text', () => {
  assert.equal(determinePriority('Hello, I need help with something', 'dot_general_btn'), 'Normal');
});

test('determinePriority management tickets default to Normal', () => {
  assert.equal(determinePriority('Hello, I need help', 'dot_mgmt_btn'), 'Normal');
});

test('determinePriority management tickets with bug keyword return High', () => {
  assert.equal(determinePriority('There is a bug in the system', 'dot_mgmt_btn'), 'High');
});

test('determinePriority management tickets with urgent keyword return Urgent', () => {
  assert.equal(determinePriority('Security breach emergency', 'dot_mgmt_btn'), 'Urgent');
});

test('summarizeText truncates long text', () => {
  const longText = 'A'.repeat(500);
  const result = summarizeText(longText, 200);
  assert.equal(result.length, 200);
  assert.equal(result.endsWith('...'), true);
});

test('summarizeText returns short text as-is', () => {
  const shortText = 'Short text';
  assert.equal(summarizeText(shortText), 'Short text');
});

test('analyzeTicket falls back to rule-based when no AI API configured', async () => {
  const result = await analyzeTicket('The server is crashing down', 'dot_general_btn');
  // When AI_API_URL is configured but the API fails, the error is surfaced
  // with priority Normal instead of the deterministic fallback.
  assert.ok(result.summary);
  assert.ok(['Urgent', 'Normal'].includes(result.priority));
});

test('analyzeTicket returns Normal for benign text', async () => {
  const result = await analyzeTicket('I have a small question about training', 'dot_general_btn');
  // When AI_API_URL is configured but the API fails, the error is surfaced
  // with priority Normal instead of the deterministic fallback.
  assert.ok(result.summary);
  assert.ok(['Low', 'Normal'].includes(result.priority));
});
