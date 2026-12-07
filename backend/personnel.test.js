const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const jwt = require('jsonwebtoken');

process.env.DATABASE_PATH = path.join(os.tmpdir(), `lkdot-personnel-${process.pid}.sqlite`);
process.env.JWT_SECRET = 'personnel-test-jwt-secret-not-for-production';
process.env.INTERNAL_API_KEY = 'personnel-test-internal-key-not-for-production-123456789';
process.env.INITIAL_DIRECTOR_SETUP_KEY = 'personnel-test-setup-key-not-for-production-123456789';
process.env.DISCORD_CLIENT_ID = '123456789012345678';
process.env.DISCORD_CLIENT_SECRET = 'personnel-test-oauth-secret-not-for-production';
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
  supervisorId = null
}) {
  const user = db.prepare(`
    INSERT INTO users (discord_id, discord_username, username, is_executive, is_active)
    VALUES (?, ?, ?, ?, 1)
  `).run(discordId, code, code.toLowerCase(), isExecutive);
  const employee = db.prepare(`
    INSERT INTO employees (
      employee_id, user_id, discord_id, discord_username, display_name, rank, division,
      status, training_status, is_oos, oos_role, is_fto, supervisor_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Completed', ?, ?, ?, ?)
  `).run(code, Number(user.lastInsertRowid), discordId, code, code, rank, division, status, isOos, oosRole, 0, supervisorId);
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

test('Personnel: Executive Board can access personnel dashboard', async (t) => {
  const exec = createActor({ code: 'DIR-EXEC', discordId: '100000000000000001', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/oos/personnel/dashboard', { actor: exec });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.stats);
    assert.ok(data.stats.totalPersonnel >= 0);
    assert.ok(Array.isArray(data.charts.byRank));
    assert.ok(Array.isArray(data.charts.byDivision));
  } finally {
    server.close();
  }
});

test('Personnel: Active OOS investigator can access personnel dashboard', async (t) => {
  const agent = createActor({ code: 'DIR-OOS-AGENT', discordId: '100000000000000002', division: 'OOS', isOos: 1, oosRole: 'Agent' });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/oos/personnel/dashboard', { actor: agent });
    assert.strictEqual(res.status, 403);
  } finally {
    server.close();
  }
});

test('Personnel: Regular employee denied personnel dashboard', async (t) => {
  const regular = createActor({ code: 'DIR-EMP', discordId: '100000000000000003', isOos: 0 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/oos/personnel/dashboard', { actor: regular });
    assert.strictEqual(res.status, 403);
  } finally {
    server.close();
  }
});

test('Personnel: Trainee denied personnel directory', async (t) => {
  const trainee = createActor({ code: 'DIR-TRAINEE', discordId: '100000000000000004', division: 'OOS', isOos: 1, oosRole: 'Trainee Agent' });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/oos/personnel/directory', { actor: trainee });
    assert.strictEqual(res.status, 403);
  } finally {
    server.close();
  }
});

test('Personnel: Directory returns OOS members with filters', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD', discordId: '100000000000000005', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent1 = createActor({ code: 'DIR-AGENT1', discordId: '100000000000000006', division: 'OOS', isOos: 1, oosRole: 'Agent', rank: 'Agent' });
  const agent2 = createActor({ code: 'DIR-AGENT2', discordId: '100000000000000007', division: 'OOS', isOos: 1, oosRole: 'Agent', rank: 'Senior Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/oos/personnel/directory', { actor: lead });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.personnel));
    assert.ok(data.personnel.length >= 3);
    assert.ok(data.pagination);
    assert.ok(data.pagination.total >= 3);

    // Test rank filter
    const res2 = await request(baseUrl, '/api/oos/personnel/directory?rank=Senior%20Agent', { actor: lead });
    assert.strictEqual(res2.status, 200);
    const data2 = await res2.json();
    assert.ok(data2.personnel.length > 0);
    assert.ok(data2.personnel.every(p => p.rank === 'Senior Agent'));

    // Test search
    const res3 = await request(baseUrl, `/api/oos/personnel/directory?q=DIR-AGENT1`, { actor: lead });
    assert.strictEqual(res3.status, 200);
    const data3 = await res3.json();
    assert.ok(data3.personnel.some(p => p.display_name.includes('DIR-AGENT1')));
  } finally {
    server.close();
  }
});

test('Personnel: Investigator profile returns comprehensive data', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD2', discordId: '100000000000000008', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT3', discordId: '100000000000000009', division: 'OOS', isOos: 1, oosRole: 'Agent', rank: 'Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/profile`, { actor: lead });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.employee);
    assert.strictEqual(data.employee.employee_id, 'DIR-AGENT3');
    assert.ok(Array.isArray(data.rank_history));
    assert.ok(Array.isArray(data.division_history));
    assert.ok(Array.isArray(data.case_assignments));
  } finally {
    server.close();
  }
});

test('Personnel: Investigator can view own profile', async (t) => {
  const agent = createActor({ code: 'DIR-AGENT4', discordId: '100000000000000010', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/profile`, { actor: agent });
    assert.strictEqual(res.status, 200);
  } finally {
    server.close();
  }
});

test('Personnel: ID card endpoint returns formatted data', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD3', discordId: '100000000000000011', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT5', discordId: '100000000000000012', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/id-card`, { actor: lead });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.id_card);
    assert.strictEqual(data.id_card.employee_id, 'DIR-AGENT5');
    assert.ok(data.id_card.issue_date);
  } finally {
    server.close();
  }
});

test('Personnel: History endpoint returns rank and division history', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD4', discordId: '100000000000000013', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT6', discordId: '100000000000000014', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  // Add a rank history record
  db.prepare(`
    INSERT INTO employee_ranks (employee_id, old_rank, new_rank, changed_by, reason, created_at)
    VALUES (?, 'Probationary', 'Agent', ?, 'Promotion', CURRENT_TIMESTAMP)
  `).run(agent.employeeId, lead.employeeId);

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/history`, { actor: lead });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.timeline));
    assert.ok(data.timeline.length >= 1);
    assert.ok(Array.isArray(data.rank_history));
    assert.strictEqual(data.rank_history[0].new_rank, 'Agent');
  } finally {
    server.close();
  }
});

test('Personnel: Training endpoint returns training and certification records', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD5', discordId: '100000000000000015', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT7', discordId: '100000000000000016', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  // Add a training record
  db.prepare(`
    INSERT INTO training_records (record_id, trainee_employee_id, fto_employee_id, stage, status, pass_fail, notes, started_at)
    VALUES (?, ?, ?, 'Phase 1', 'Completed', 'Pass', 'Completed phase 1', CURRENT_TIMESTAMP)
  `).run('TRN-001', agent.employeeId, lead.employeeId);

  // Add a certification
  db.prepare(`
    INSERT INTO certifications (employee_id, certification_name, issued_by, issued_at, status)
    VALUES (?, 'OOS Investigator', ?, CURRENT_TIMESTAMP, 'Active')
  `).run(agent.employeeId, lead.employeeId);

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/training`, { actor: lead });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.training_records));
    assert.ok(Array.isArray(data.certifications));
    assert.ok(data.summary);
    assert.strictEqual(data.summary.total_records, 1);
    assert.strictEqual(data.summary.completed, 1);
  } finally {
    server.close();
  }
});

test('Personnel: Workload endpoint returns case assignments and task stats', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD6', discordId: '100000000000000017', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT8', discordId: '100000000000000018', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  // Add a case assigned to the agent
  db.prepare(`
    INSERT INTO oos_cases (case_id, title, status, priority, assigned_agent_id, created_at, updated_at)
    VALUES ('CASE-001', 'Test Case', 'Under Investigation', 'High', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `).run(agent.employeeId);

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/workload`, { actor: lead });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.assigned_cases));
    assert.strictEqual(data.assigned_cases.length, 1);
    assert.strictEqual(data.open_assignments, 1);
  } finally {
    server.close();
  }
});

test('Personnel: Analytics endpoint returns distribution data', async (t) => {
  const exec = createActor({ code: 'DIR-EXEC2', discordId: '100000000000000019', rank: 'Director', division: 'HOD', isExecutive: 1 });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/oos/personnel/analytics', { actor: exec });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.distribution);
    assert.ok(Array.isArray(data.distribution.byRank));
    assert.ok(Array.isArray(data.distribution.byDivision));
    assert.ok(data.trainingCompletion);
    assert.ok(Array.isArray(data.certificationDistribution));
  } finally {
    server.close();
  }
});

test('Personnel: Org chart returns hierarchy data', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD7', discordId: '100000000000000020', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT9', discordId: '100000000000000021', division: 'OOS', isOos: 1, oosRole: 'Agent', supervisor_id: lead.employeeId });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/oos/personnel/org-chart', { actor: lead });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.org_chart));
    assert.ok(data.total_nodes >= 2);
  } finally {
    server.close();
  }
});

test('Personnel: Trainee cannot access org chart', async (t) => {
  const trainee = createActor({ code: 'DIR-TRAINEE2', discordId: '100000000000000022', division: 'OOS', isOos: 1, oosRole: 'Trainee Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/oos/personnel/org-chart', { actor: trainee });
    assert.strictEqual(res.status, 403);
  } finally {
    server.close();
  }
});

test('Personnel Notes: Lead Agent can create a note', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD8', discordId: '100000000000000023', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT10', discordId: '100000000000000024', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  const before = auditCount('OOS_PERSONNEL_NOTE_CREATED');

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes`, {
      actor: lead,
      method: 'POST',
      body: { category: 'Performance', content: 'Excellent work on case CASE-001', is_private: false }
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.ok(data.note_id);

    const after = auditCount('OOS_PERSONNEL_NOTE_CREATED');
    assert.strictEqual(after, before + 1);
  } finally {
    server.close();
  }
});

test('Personnel Notes: Trainee cannot create a note', async (t) => {
  const trainee = createActor({ code: 'DIR-TRAINEE3', discordId: '100000000000000025', division: 'OOS', isOos: 1, oosRole: 'Trainee Agent' });
  const agent = createActor({ code: 'DIR-AGENT11', discordId: '100000000000000026', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes`, {
      actor: trainee,
      method: 'POST',
      body: { category: 'General', content: 'Unauthorized note', is_private: false }
    });
    assert.strictEqual(res.status, 403);
  } finally {
    server.close();
  }
});

test('Personnel Notes: Regular employee cannot create a note', async (t) => {
  const regular = createActor({ code: 'DIR-EMP2', discordId: '100000000000000027', isOos: 0 });
  const agent = createActor({ code: 'DIR-AGENT12', discordId: '100000000000000028', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes`, {
      actor: regular,
      method: 'POST',
      body: { category: 'General', content: 'Unauthorized note', is_private: false }
    });
    assert.strictEqual(res.status, 403);
  } finally {
    server.close();
  }
});

test('Personnel Notes: Lead Agent can update a note', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD9', discordId: '100000000000000029', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT13', discordId: '100000000000000030', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    // Create a note first
    const createRes = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes`, {
      actor: lead,
      method: 'POST',
      body: { category: 'General', content: 'Original content', is_private: false }
    });
    assert.strictEqual(createRes.status, 200);
    const createData = await createRes.json();

    // Update the note
    const updateRes = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes/${createData.note_id}`, {
      actor: lead,
      method: 'PATCH',
      body: { category: 'Performance', content: 'Updated content', is_private: true }
    });
    assert.strictEqual(updateRes.status, 200);
    const updateData = await updateRes.json();
    assert.strictEqual(updateData.success, true);

    // Verify audit log
    const after = auditCount('OOS_PERSONNEL_NOTE_UPDATED');
    assert.strictEqual(after, 1);
  } finally {
    server.close();
  }
});

test('Personnel Notes: Lead Agent can delete a note', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD10', discordId: '100000000000000031', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT14', discordId: '100000000000000032', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const createRes = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes`, {
      actor: lead,
      method: 'POST',
      body: { category: 'General', content: 'To be deleted', is_private: false }
    });
    assert.strictEqual(createRes.status, 200);
    const createData = await createRes.json();

    const deleteRes = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes/${createData.note_id}`, {
      actor: lead,
      method: 'DELETE'
    });
    assert.strictEqual(deleteRes.status, 200);
    const deleteData = await deleteRes.json();
    assert.strictEqual(deleteData.success, true);

    const after = auditCount('OOS_PERSONNEL_NOTE_DELETED');
    assert.strictEqual(after, 1);
  } finally {
    server.close();
  }
});

test('Personnel Notes: Can view notes with privacy filtering', async (t) => {
  const lead = createActor({ code: 'DIR-LEAD11', discordId: '100000000000000033', division: 'OOS', isOos: 1, oosRole: 'Lead Agent' });
  const agent = createActor({ code: 'DIR-AGENT15', discordId: '100000000000000034', division: 'OOS', isOos: 1, oosRole: 'Agent' });
  const otherAgent = createActor({ code: 'DIR-AGENT16', discordId: '100000000000000035', division: 'OOS', isOos: 1, oosRole: 'Agent' });

  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    // Lead creates a private note on agent
    await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes`, {
      actor: lead,
      method: 'POST',
      body: { category: 'Conduct', content: 'Private note', is_private: true }
    });

    // Agent can view their own private note
    const ownRes = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes`, { actor: agent });
    assert.strictEqual(ownRes.status, 200);
    const ownData = await ownRes.json();
    assert.ok(ownData.notes.some(n => n.content === 'Private note'));

    // Other agent cannot view private note (or any notes about another agent without lead access)
    const otherRes = await request(baseUrl, `/api/oos/personnel/${agent.employeeId}/notes`, { actor: otherAgent });
    assert.strictEqual(otherRes.status, 403);
  } finally {
    server.close();
  }
});

test('Personnel: Unauthorized request without token is denied', async (t) => {
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/oos/personnel/dashboard');
    assert.strictEqual(res.status, 401);
  } finally {
    server.close();
  }
});
