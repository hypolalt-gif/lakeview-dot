const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const jwt = require('jsonwebtoken');

process.env.DATABASE_PATH = path.join(os.tmpdir(), `lkdot-master-db-${process.pid}.sqlite`);
process.env.JWT_SECRET = 'master-db-test-jwt-secret-not-for-production';
process.env.INTERNAL_API_KEY = 'master-db-test-internal-key-not-for-production-123456789';
process.env.INITIAL_DIRECTOR_SETUP_KEY = 'master-db-test-setup-key-not-for-production-123456789';
process.env.DISCORD_CLIENT_ID = '123456789012345678';
process.env.DISCORD_CLIENT_SECRET = 'master-db-test-oauth-secret-not-for-production';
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
  status = 'Active',
  trainingStatus = 'Completed'
}) {
  const user = db.prepare(`
    INSERT INTO users (discord_id, discord_username, username, is_executive, is_active)
    VALUES (?, ?, ?, ?, 1)
  `).run(discordId, code, code.toLowerCase(), isExecutive);
  const employee = db.prepare(`
    INSERT INTO employees (
      employee_id, user_id, discord_id, discord_username, display_name, rank, division,
      status, training_status, is_oos, oos_role, is_fto
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(code, Number(user.lastInsertRowid), discordId, code, code, rank, division, status, trainingStatus, isOos, oosRole, 0);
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

test('OOS Master Database & Trainee Access Control (Phase 2B-4A)', async (t) => {
  const regular = createActor({ code: 'MDB-EMP-A', discordId: '100000000000000101' });
  const oosAgent = createActor({
    code: 'MDB-OOS-AGENT', discordId: '100000000000000102', division: 'OOS', isOos: 1, oosRole: 'Agent'
  });
  const oosLead = createActor({
    code: 'MDB-OOS-LEAD', discordId: '100000000000000103', division: 'OOS', isOos: 1, oosRole: 'Lead Agent'
  });
  const trainee = createActor({
    code: 'MDB-TRAINEE', discordId: '100000000000000104', division: 'OOS', isOos: 1, oosRole: 'Trainee Agent', trainingStatus: 'In Progress'
  });
  const executive = createActor({
    code: 'MDB-EXEC', discordId: '100000000000000105', rank: 'Director', division: 'HOD', isExecutive: 1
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

  await t.test('trainee is denied access to main OOS investigator dashboard', async () => {
    const res = await request(baseUrl, '/api/oos/dashboard', { actor: trainee });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.ok(body.error.includes('Trainee'));
  });

  await t.test('trainee is denied access to OOS cases', async () => {
    const res = await request(baseUrl, '/api/oos/cases', { actor: trainee });
    assert.equal(res.status, 403);
  });

  await t.test('trainee is denied access to OOS evidence', async () => {
    const res = await request(baseUrl, '/api/oos/evidence/FAKE/download', { actor: trainee });
    assert.equal(res.status, 403);
  });

  await t.test('trainee is denied access to OOS reports', async () => {
    const res = await request(baseUrl, '/api/oos/cases/FAKE/reports', { method: 'POST', actor: trainee, body: { findings: 'test' } });
    assert.equal(res.status, 403);
  });

  await t.test('trainee is denied access to OOS disciplinary', async () => {
    const res = await request(baseUrl, '/api/oos/disciplinary', { actor: trainee });
    assert.equal(res.status, 403);
  });

  await t.test('trainee can access the Trainee Training Area', async () => {
    const res = await request(baseUrl, '/api/oos/training-area', { actor: trainee });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.trainee.display_name, 'MDB-TRAINEE');
    assert.equal(body.isTrainee, true);
    assert.equal(body.isOwnView, true);
    assert.ok(Array.isArray(body.records));
    assert.ok(Array.isArray(body.announcements));
  });

  await t.test('trainee cannot view another trainee training area via employeeId parameter (ignored for trainees)', async () => {
    const res = await request(baseUrl, '/api/oos/training-area?employeeId=' + regular.employeeId, { actor: trainee });
    assert.equal(res.status, 200);
    const body = await res.json();
    // Trainees can only view their own data; employeeId is ignored for non-Lead/Executive
    assert.equal(body.trainee.display_name, 'MDB-TRAINEE');
    assert.equal(body.isOwnView, true);
  });

  await t.test('ordinary investigator is denied Master Database access', async () => {
    const res = await request(baseUrl, '/api/oos/master-database/personnel', { actor: regular });
    assert.equal(res.status, 403);
  });

  await t.test('OOS Agent (non-lead) is denied Master Database access', async () => {
    const res = await request(baseUrl, '/api/oos/master-database/personnel', { actor: oosAgent });
    assert.equal(res.status, 403);
  });

  await t.test('Lead Agent can access Master Database personnel', async () => {
    const res = await request(baseUrl, '/api/oos/master-database/personnel', { actor: oosLead });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.personnel));
  });

  await t.test('Executive can access Master Database personnel', async () => {
    const res = await request(baseUrl, '/api/oos/master-database/personnel', { actor: executive });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.personnel));
  });

  await t.test('Lead Agent can access Master Database permissions overview', async () => {
    const res = await request(baseUrl, '/api/oos/master-database/permissions', { actor: oosLead });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.permissions));
  });

  await t.test('Executive can access Master Database access control matrix', async () => {
    const res = await request(baseUrl, '/api/oos/master-database/access-control', { actor: executive });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.sections));
    assert.ok(Array.isArray(body.accessMatrix));
  });

  await t.test('Lead Agent can access Master Database account status', async () => {
    const res = await request(baseUrl, '/api/oos/master-database/account-status', { actor: oosLead });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.statuses));
  });

  await t.test('Lead Agent can access Master Database audit history', async () => {
    const res = await request(baseUrl, '/api/oos/master-database/audit-history', { actor: oosLead });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.audit));
  });

  await t.test('Lead Agent can add an OOS member via Master Database', async () => {
    const before = auditCount('oos_member_added');
    const res = await request(baseUrl, '/api/oos/master-database/members', {
      method: 'POST',
      actor: oosLead,
      body: { employee_id: regular.employeeId, oos_role: 'Agent' }
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(auditCount('oos_member_added'), before + 1);
  });

  await t.test('Executive can update member record via Master Database', async () => {
    // First add regular as OOS member
    await request(baseUrl, '/api/oos/master-database/members', {
      method: 'POST',
      actor: executive,
      body: { employee_id: regular.employeeId, oos_role: 'Agent' }
    });

    const before = auditCount('OOS_MEMBER_ROLE_CHANGED');
    const res = await request(baseUrl, `/api/oos/master-database/members/${regular.employeeId}`, {
      method: 'PATCH',
      actor: executive,
      body: { oos_role: 'Senior Agent', rank: 'Senior Operator', status: 'Active', reason: 'Promotion to Senior Agent' }
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(auditCount('OOS_MEMBER_ROLE_CHANGED'), before + 1);
  });

  await t.test('Lead Agent cannot promote to executive-only status (termination)', async () => {
    const res = await request(baseUrl, `/api/oos/master-database/members/${regular.employeeId}`, {
      method: 'PATCH',
      actor: oosLead,
      body: { status: 'Terminated', reason: 'Unauthorized termination attempt' }
    });
    assert.equal(res.status, 403);
  });

  await t.test('Executive can terminate a member', async () => {
    const res = await request(baseUrl, `/api/oos/master-database/members/${regular.employeeId}`, {
      method: 'PATCH',
      actor: executive,
      body: { status: 'Terminated', reason: 'Executive termination' }
    });
    assert.equal(res.status, 200);
    const emp = db.prepare('SELECT status FROM employees WHERE id = ?').get(regular.employeeId);
    assert.equal(emp.status, 'Terminated');
  });

  await t.test('Executive override authority is preserved for disciplinary actions', async () => {
    const before = auditCount('DISCIPLINARY_EXECUTIVE_OVERRIDE');
    const res = await request(baseUrl, '/api/oos/disciplinary', {
      method: 'POST',
      actor: executive,
      body: { targetEmployeeId: oosAgent.employeeId, actionType: 'Written Warning', reason: 'Executive override test' }
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'Executed');
    assert.equal(auditCount('DISCIPLINARY_EXECUTIVE_OVERRIDE'), before + 1);
  });

  await t.test('Membership removal revokes OOS dashboard access', async () => {
    // Re-add regular as OOS member first (they were terminated, so re-add with active status)
    await request(baseUrl, `/api/oos/master-database/members/${regular.employeeId}`, {
      method: 'PATCH',
      actor: executive,
      body: { status: 'Active', reason: 'Reinstate for removal test' }
    });
    await request(baseUrl, '/api/oos/master-database/members', {
      method: 'POST',
      actor: oosLead,
      body: { employee_id: regular.employeeId, oos_role: 'Agent' }
    });

    const beforeAccess = await request(baseUrl, '/api/oos/dashboard', { actor: regular });
    assert.equal(beforeAccess.status, 200);

    const removed = await request(baseUrl, `/api/oos/master-database/members/${regular.employeeId}`, {
      method: 'DELETE',
      actor: oosLead
    });
    assert.equal(removed.status, 200);

    const afterAccess = await request(baseUrl, '/api/oos/dashboard', { actor: regular });
    assert.equal(afterAccess.status, 403);
  });

  await t.test('anonymous access to Master Database is rejected', async () => {
    const res = await request(baseUrl, '/api/oos/master-database/personnel');
    assert.equal(res.status, 401);
  });

  await t.test('existing OOS directory endpoint still works for Lead Agent', async () => {
    const res = await request(baseUrl, '/api/oos/members', { actor: oosLead });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.members));
  });

  await t.test('existing OOS dashboard still works for Lead Agent', async () => {
    const res = await request(baseUrl, '/api/oos/dashboard', { actor: oosLead });
    assert.equal(res.status, 200);
  });
});
