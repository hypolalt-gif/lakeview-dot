const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTicketPanel, handleTicketButton } = require('./tickets');

test('buildTicketPanel returns embed with two buttons', () => {
  const panel = buildTicketPanel();
  assert.ok(panel.embeds && panel.embeds.length === 1);
  assert.equal(panel.embeds[0].data.title, '🎫 Lakeview DOT — Support Ticket System');

  assert.ok(panel.components && panel.components.length === 1);
  const row = panel.components[0];
  assert.equal(row.components.length, 2);

  const btn1 = row.components[0].data;
  assert.equal(btn1.custom_id, 'dot_general_btn');
  assert.equal(btn1.label, 'General Support');
  assert.equal(btn1.style, 1); // Primary

  const btn2 = row.components[1].data;
  assert.equal(btn2.custom_id, 'dot_mgmt_btn');
  assert.equal(btn2.label, 'Management');
  assert.equal(btn2.style, 4); // Danger
});

test('handleTicketButton shows modal with 4 required inputs', async () => {
  const shown = [];
  const interaction = {
    customId: 'dot_general_btn',
    showModal: async (modal) => { shown.push(modal); },
    deferReply: async () => {}
  };
  await handleTicketButton(interaction, 'dot_general_btn');
  assert.equal(shown.length, 1);
  assert.equal(shown[0].data.custom_id, 'modal|ticket|dot_general_btn');
  assert.equal(shown[0].data.title, 'Create General Support Ticket');

  const fields = shown[0].components.map(r => r.components[0].data.custom_id);
  assert.equal(fields[0], 'roblox_user');
  assert.equal(fields[1], 'roblox_id');
  assert.equal(fields[2], 'dot_badge');
  assert.equal(fields[3], 'issue_desc');

  for (const field of fields) {
    const input = shown[0].components.find(r => r.components[0].data.custom_id === field).components[0].data;
    assert.equal(input.required, true);
  }
});

test('handleTicketButton management modal has correct title', async () => {
  const shown = [];
  const interaction = {
    customId: 'dot_mgmt_btn',
    showModal: async (modal) => { shown.push(modal); },
    deferReply: async () => {}
  };
  await handleTicketButton(interaction, 'dot_mgmt_btn');
  assert.equal(shown[0].data.custom_id, 'modal|ticket|dot_mgmt_btn');
  assert.equal(shown[0].data.title, 'Create Management Ticket');
});

test('ticket type label helper', () => {
  const { ticketTypeLabel } = require('./tickets');
  assert.equal(ticketTypeLabel('dot_general_btn'), 'General Support');
  assert.equal(ticketTypeLabel('dot_mgmt_btn'), 'Management');
});
