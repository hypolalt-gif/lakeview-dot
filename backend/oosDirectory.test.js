const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const jwt = require('jsonwebtoken');

process.env.DATABASE_PATH = path.join(os.tmpdir(), `lkdot-oos-directory-${process.pid}.sqlite`);
process.env.JWT_SECRET = 'oos-directory-test-jwt-secret-not-for-production';
process.env.INTERNAL_API_KEY = 'oos-directory-test-internal-key-not-for-production-123456789';
process.env.INITIAL_DIRECTOR_SETUP_KEY = 'oos-directory-test-setup-key-not-for-production-123456789';
process.env.DISCORD_CLIENT_ID = '123456789012345678';
process.env.DISCORD_CLIENT_SECRET = 'oos-directory-test-oauth-secret-not-for-production';
process.env.DISCORD_REDIRECT_URI = 'http://localhost:5173/';

const db = require('./database');
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/oos', require('./routes/oos'));

function createActor({
  code,
  discordId,
  rank = 'Operator',
  division = 'HOD',
  isOos = 0,
  oosRole = null,
  isExecutive = 0,
  status = 'Active'
}) {
  const user = db.prepare(`
    INSERT INTO users (discord_id, discord_username, username, is_executive, is_active)
    VALUES (?, ?, ?, ?, 1)
  `).run(discordId, code, code.toLowerCase(), isExecutive);
  const employee = db.prepare(`
    INSERT INTO employees (
      employee_id, user_id, discord_id, discord_username, display_name, rank, division,
      status, training_status, is_oos, oos_role, is_fto
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Completed', ?, ?, ?)
  `).run(code, Number(user.lastInsertRowid), discordId, code, code, rank, division, status, isOos, oosRole, 0);
  return {
    userId: Number(user.lastInsertRowid),
    employeeId: Number(employee.lastInsertRowid),
    discordId
  };
}

function tokenFor(actor) {
  return jwt.sign({ userId: actor.userId }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

async function request(baseUrl, route, { method = 'GET', actor, internalKey, body } = {}) {
  const headers = {};
  if (actor) headers.Authorization = `Bearer ${tokenFor(actor)}`;
  if (internalKey) headers['x-internal-key'] = internalKey;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function auditCount(actionType) {
  return db.prepare('SELECT count(*) as c FROM audit_logs WHERE action_type = ?').get(actionType).c;
}

test('OOS confidential investigator directory access and membership management', async (t) => {
  const regular = createActor({ code: 'DIR-EMP-A', discordId: '100000000000000001' });
  const oosAgent = createActor({
    code: 'DIR-OOS-AGENT', discordId: '100000000000000002', division: 'OOS', isOos: 1, oosRole: 'Agent'
  });
  const oosLead = createActor({
    code: 'DIR-OOS-LEAD', discordId: '100000000000000003', division: 'OOS', isOos: 1, oosRole: 'Lead Agent'
  });
  const executive = createActor({
    code: 'DIR-EXEC', discordId: '100000000000000004', rank: 'Director', division: 'HOD', isExecutive: 1
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    if (server.closeAllConnections) server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const file = `${process.env.DATABASE_PATH}${suffix}`;
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  });

  await t.test('directory endpoint is protected: anonymous and non-OOS users are rejected', async () => {
    const anonymous = await request(baseUrl, '/api/oos/members');
    assert.equal(anonymous.status, 401);

    const regularEmployee = await request(baseUrl, '/api/oos/members', { actor: regular });
    assert.equal(regularEmployee.status, 403);

    const oosAgentOnly = await request(baseUrl, '/api/oos/members', { actor: oosAgent });
    assert.equal(oosAgentOnly.status, 403);
  });

  await t.test('OOS Lead Agents and Executive Board can read the directory', async () => {
    const leadResponse = await request(baseUrl, '/api/oos/members', { actor: oosLead });
    assert.equal(leadResponse.status, 200);
    const leadBody = await leadResponse.json();
    assert(Array.isArray(leadBody.members));

    const executiveResponse = await request(baseUrl, '/api/oos/members', { actor: executive });
    assert.equal(executiveResponse.status, 200);
    const executiveBody = await executiveResponse.json();
    assert(Array.isArray(executiveBody.members));
    assert.ok(executiveBody.members.every((m) => 'discord_id' in m));
  });

  await t.test('Lead Agent can add an OOS member and the change is audit logged', async () => {
    const before = auditCount('oos_member_added');
    const response = await request(baseUrl, '/api/oos/members', {
      method: 'POST',
      actor: oosLead,
      body: { employee_id: regular.employeeId, oos_role: 'Trainee Agent' }
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).success, true);

    const emp = db.prepare('SELECT is_oos, oos_role FROM employees WHERE id = ?').get(regular.employeeId);
    assert.equal(emp.is_oos, 1);
    assert.equal(emp.oos_role, 'Trainee Agent');
    const membership = db.prepare("SELECT 1 FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'OOS'").get(regular.employeeId);
    assert.ok(membership);
    assert.equal(auditCount('oos_member_added'), before + 1);
  });

  await t.test('Executive Board can add an OOS member through isExecutive permission', async () => {
    const before = auditCount('oos_member_added');
    const response = await request(baseUrl, '/api/oos/members', {
      method: 'POST',
      actor: executive,
      body: { employeeId: oosAgent.employeeId, oos_role: 'Agent' }
    });
    assert.equal(response.status, 200);
    const emp = db.prepare('SELECT is_oos FROM employees WHERE id = ?').get(oosAgent.employeeId);
    assert.equal(emp.is_oos, 1);
    assert.equal(auditCount('oos_member_added'), before + 1);
  });

  await t.test('add member rejects duplicates, unknown employees, and unauthorized actors', async () => {
    const duplicate = await request(baseUrl, '/api/oos/members', {
      method: 'POST',
      actor: oosLead,
      body: { employee_id: regular.employeeId }
    });
    assert.equal(duplicate.status, 409);

    const unknown = await request(baseUrl, '/api/oos/members', {
      method: 'POST',
      actor: oosLead,
      body: { employee_id: 'DOES-NOT-EXIST' }
    });
    assert.equal(unknown.status, 404);

    const nonLead = await request(baseUrl, '/api/oos/members', {
      method: 'POST',
      actor: oosAgent,
      body: { employee_id: regular.employeeId }
    });
    assert.equal(nonLead.status, 403);

    const anonymous = await request(baseUrl, '/api/oos/members', {
      method: 'POST',
      body: { employee_id: regular.employeeId }
    });
    assert.equal(anonymous.status, 401);
  });

  await t.test('removing an OOS member revokes OOS access and is audit logged', async () => {
    const before = auditCount('oos_member_removed');
    const response = await request(baseUrl, `/api/oos/members/${regular.employeeId}`, {
      method: 'DELETE',
      actor: oosLead
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).success, true);

    const emp = db.prepare('SELECT is_oos, oos_role FROM employees WHERE id = ?').get(regular.employeeId);
    assert.equal(emp.is_oos, 0);
    assert.equal(emp.oos_role, null);
    assert.ok(!db.prepare("SELECT 1 FROM employee_division_memberships WHERE employee_id = ? AND division_code = 'OOS'").get(regular.employeeId));
    assert.equal(auditCount('oos_member_removed'), before + 1);

    const revokedAccess = await request(baseUrl, '/api/oos/dashboard', { actor: regular });
    assert.equal(revokedAccess.status, 403);
  });

  await t.test('Executive Board can remove an OOS member', async () => {
    await request(baseUrl, '/api/oos/members', {
      method: 'POST',
      actor: executive,
      body: { employee_id: regular.employeeId, oos_role: 'Agent' }
    });
    const removed = await request(baseUrl, `/api/oos/members/${regular.employeeId}`, {
      method: 'DELETE',
      actor: executive
    });
    assert.equal(removed.status, 200);
    assert.equal(db.prepare('SELECT is_oos FROM employees WHERE id = ?').get(regular.employeeId).is_oos, 0);
  });

  await t.test('remove member rejects unknown employee and unauthorized actors', async () => {
    const unknown = await request(baseUrl, '/api/oos/members/DOES-NOT-EXIST', {
      method: 'DELETE',
      actor: oosLead
    });
    assert.equal(unknown.status, 404);

    const nonLead = await request(baseUrl, `/api/oos/members/${oosAgent.employeeId}`, {
      method: 'DELETE',
      actor: regular
    });
    assert.equal(nonLead.status, 403);

    const anonymous = await request(baseUrl, `/api/oos/members/${oosAgent.employeeId}`, {
      method: 'DELETE'
    });
    assert.equal(anonymous.status, 401);
  });

  await t.test('Executive without OOS membership can access every OOS feature', async () => {
    const dashboard = await request(baseUrl, '/api/oos/dashboard', { actor: executive });
    assert.equal(dashboard.status, 200);

    const members = await request(baseUrl, '/api/oos/members', { actor: executive });
    assert.equal(members.status, 200);

    const cases = await request(baseUrl, '/api/oos/cases', { actor: executive });
    assert.equal(cases.status, 200);

    const disciplinary = await request(baseUrl, '/api/oos/disciplinary', { actor: executive });
    assert.equal(disciplinary.status, 200);

    const audit = await request(baseUrl, '/api/oos/audit', { actor: executive });
    assert.equal(audit.status, 200);
  });

  await t.test('Executive can issue punishments without secondary review', async () => {
    const before = auditCount('DISCIPLINARY_EXECUTIVE_OVERRIDE');
    const response = await request(baseUrl, '/api/oos/disciplinary', {
      method: 'POST',
      actor: executive,
      body: { targetEmployeeId: regular.employeeId, actionType: 'Written Warning', reason: 'Executive override test' }
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status, 'Executed');

    const action = db.prepare('SELECT * FROM disciplinary_actions WHERE proposed_by = ? ORDER BY created_at DESC LIMIT 1').get(executive.employeeId);
    assert.ok(action, 'Disciplinary action should exist');
    assert.equal(action.executive_override, 1);
    assert.equal(action.executive_override_reason, 'Executive override test');
    assert.ok(action.executive_override_at);
    assert.equal(action.proposed_by, executive.employeeId);
    assert.equal(auditCount('DISCIPLINARY_EXECUTIVE_OVERRIDE'), before + 1);

    const emp = db.prepare('SELECT status FROM employees WHERE id = ?').get(regular.employeeId);
    assert.equal(emp.status, 'Active'); // Written Warning doesn't change status
  });

  await t.test('Executive override records bypassed secondary review in audit log', async () => {
    await request(baseUrl, '/api/oos/disciplinary', {
      method: 'POST',
      actor: executive,
      body: { targetEmployeeId: regular.employeeId, actionType: 'Verbal Warning', reason: 'Audit trail test' }
    });

    const logs = db.prepare(`
      SELECT * FROM audit_logs WHERE action_type = 'DISCIPLINARY_EXECUTIVE_OVERRIDE'
      ORDER BY id DESC LIMIT 1
    `).all();
    assert.equal(logs.length, 1);
    assert.ok(logs[0].actor_name);
    assert.ok(logs[0].target_employee_id);
    assert.ok(logs[0].new_value);
    const details = JSON.parse(logs[0].new_value);
    assert.equal(details.executiveOverride, true);
    assert.ok(logs[0].reason.includes('bypassed secondary review'));
  });

  await t.test('Non-Executive OOS members still require secondary review', async () => {
    const response = await request(baseUrl, '/api/oos/disciplinary', {
      method: 'POST',
      actor: oosLead,
      body: { targetEmployeeId: regular.employeeId, actionType: 'Written Warning', reason: 'Normal proposal' }
    });
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.status, 'Pending Secondary Review');

    const action = db.prepare('SELECT * FROM disciplinary_actions WHERE proposed_by = ? ORDER BY created_at DESC LIMIT 1').get(oosLead.employeeId);
    assert.equal(action.executive_override, 0);
    assert.equal(action.status, 'Pending Secondary Review');
  });

  await t.test('Issuer cannot approve their own normal punishment review', async () => {
    const propose = await request(baseUrl, '/api/oos/disciplinary', {
      method: 'POST',
      actor: oosLead,
      body: { targetEmployeeId: regular.employeeId, actionType: 'Verbal Warning', reason: 'Self-review test' }
    });
    assert.equal(propose.status, 201);
    const proposeBody = await propose.json();

    const action = db.prepare('SELECT * FROM disciplinary_actions WHERE proposed_by = ? ORDER BY created_at DESC LIMIT 1').get(oosLead.employeeId);

    const review = await request(baseUrl, `/api/oos/disciplinary/${action.action_id}/review`, {
      method: 'POST',
      actor: oosLead,
      body: { decision: 'approve', stage: 'secondary' }
    });
    assert.equal(review.status, 403);
  });

  await t.test('Ordinary DOT management and non-OOS employees cannot access OOS disciplinary endpoints', async () => {
    const propose = await request(baseUrl, '/api/oos/disciplinary', {
      method: 'POST',
      actor: regular,
      body: { targetEmployeeId: oosAgent.employeeId, actionType: 'Verbal Warning', reason: 'Management attempt' }
    });
    assert.equal(propose.status, 403);

    const dashboard = await request(baseUrl, '/api/oos/dashboard', { actor: regular });
    assert.equal(dashboard.status, 403);
  });

  await t.test('Existing Lead Agent and Oversight membership permissions still work', async () => {
    // Lead Agent can add a member
    const addResponse = await request(baseUrl, '/api/oos/members', {
      method: 'POST',
      actor: oosLead,
      body: { employee_id: regular.employeeId, oos_role: 'Agent' }
    });
    assert.equal(addResponse.status, 200);

    // OOS Agent (member) can read directory through canReviewOOS? No - only Lead/Executive can read /members
    // But OOS Lead can access all features
    const dashboard = await request(baseUrl, '/api/oos/dashboard', { actor: oosLead });
    assert.equal(dashboard.status, 200);
  });

  await t.test('Removing membership still revokes access for non-Executive members', async () => {
    // Add regular as OOS member first
    await request(baseUrl, '/api/oos/members', {
      method: 'POST',
      actor: oosLead,
      body: { employee_id: regular.employeeId, oos_role: 'Agent' }
    });

    // Verify they have access
    const beforeRemoval = await request(baseUrl, '/api/oos/dashboard', { actor: regular });
    assert.equal(beforeRemoval.status, 200);

    // Remove them
    const removed = await request(baseUrl, `/api/oos/members/${regular.employeeId}`, {
      method: 'DELETE',
      actor: oosLead
    });
    assert.equal(removed.status, 200);

    // Verify access is revoked
    const afterRemoval = await request(baseUrl, '/api/oos/dashboard', { actor: regular });
    assert.equal(afterRemoval.status, 403);

    const emp = db.prepare('SELECT is_oos FROM employees WHERE id = ?').get(regular.employeeId);
    assert.equal(emp.is_oos, 0);
  });
});
