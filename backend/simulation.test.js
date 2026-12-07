const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const jwt = require('jsonwebtoken');

process.env.DATABASE_PATH = path.join(os.tmpdir(), `lkdot-sim-${process.pid}.sqlite`);
process.env.JWT_SECRET = 'sim-test-jwt-secret-not-for-production';
process.env.INTERNAL_API_KEY = 'sim-test-internal-key-not-for-production-123456789';
process.env.INITIAL_DIRECTOR_SETUP_KEY = 'sim-test-setup-key-not-for-production-123456789';
process.env.DISCORD_CLIENT_ID = '123456789012345678';
process.env.DISCORD_CLIENT_SECRET = 'sim-test-oauth-secret-not-for-production';
process.env.DISCORD_REDIRECT_URI = 'http://localhost:5173/';

const db = require('./database');
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/oos', require('./routes/oos'));
app.use('/api/simulation', require('./routes/simulation'));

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

test('OOS Simulation Center (Phase 2B-4B)', async (t) => {
  const oosAgent = createActor({
    code: 'SIM-OOS-AGENT', discordId: '100000000000000201', division: 'OOS', isOos: 1, oosRole: 'Agent'
  });
  const oosLead = createActor({
    code: 'SIM-OOS-LEAD', discordId: '100000000000000202', division: 'OOS', isOos: 1, oosRole: 'Lead Agent'
  });
  const trainee = createActor({
    code: 'SIM-TRAINEE', discordId: '100000000000000203', division: 'OOS', isOos: 1, oosRole: 'Trainee Agent', trainingStatus: 'In Progress'
  });
  const executive = createActor({
    code: 'SIM-EXEC', discordId: '100000000000000204', rank: 'Director', division: 'HOD', isExecutive: 1
  });
  const regular = createActor({
    code: 'SIM-REG', discordId: '100000000000000205', division: 'HOD'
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

  await t.test('anonymous access to simulation scenarios is rejected', async () => {
    const res = await request(baseUrl, '/api/simulation/scenarios');
    assert.equal(res.status, 401);
  });

  await t.test('regular investigator is denied simulation access (not OOS)', async () => {
    const res = await request(baseUrl, '/api/simulation/scenarios', { actor: regular });
    assert.equal(res.status, 403);
  });

  await t.test('trainee is denied simulation center access', async () => {
    const res = await request(baseUrl, '/api/simulation/scenarios', { actor: trainee });
    assert.equal(res.status, 403);
  });

  await t.test('OOS agent can list simulation scenarios', async () => {
    const res = await request(baseUrl, '/api/simulation/scenarios', { actor: oosAgent });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.scenarios));
    assert.ok(body.scenarios.length >= 3);
    assert.ok(body.scenarios.some(s => s.scenario_id === 'SIM-001'));
    assert.ok(body.scenarios.some(s => s.scenario_id === 'SIM-002'));
    assert.ok(body.scenarios.some(s => s.scenario_id === 'SIM-003'));
  });

  await t.test('OOS agent can get scenario details', async () => {
    const res = await request(baseUrl, '/api/simulation/scenarios/SIM-001', { actor: oosAgent });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.scenario);
    assert.equal(body.scenario.scenario_id, 'SIM-001');
    assert.equal(body.scenario.title, 'Alleged Misuse of Department Vehicle');
    assert.equal(body.scenario.difficulty, 'Beginner');
    assert.ok(Array.isArray(body.scenario.witness_statements));
    assert.ok(Array.isArray(body.scenario.available_evidence));
    assert.ok(Array.isArray(body.scenario.investigation_objectives));
    assert.equal(body.scenario.correct_findings, undefined);
  });

  await t.test('OOS agent can start a simulation', async () => {
    const res = await request(baseUrl, '/api/simulation/start', {
      method: 'POST',
      actor: oosAgent,
      body: { scenarioId: 'SIM-001' }
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.attemptId);
    assert.ok(body.sessionId);
    assert.ok(body.scenario);
    assert.equal(body.scenario.scenario_id, 'SIM-001');
  });

  await t.test('OOS agent can record investigation actions', async () => {
    const startRes = await request(baseUrl, '/api/simulation/start', {
      method: 'POST',
      actor: oosAgent,
      body: { scenarioId: 'SIM-002' }
    });
    const { sessionId } = await startRes.json();

    const reviewRes = await request(baseUrl, `/api/simulation/session/${sessionId}/action`, {
      method: 'POST',
      actor: oosAgent,
      body: { actionType: 'review_evidence', targetId: 'EV-002', targetType: 'evidence' }
    });
    assert.equal(reviewRes.status, 200);
    const reviewBody = await reviewRes.json();
    assert.ok(reviewBody.evidence_reviewed.includes('EV-002'));

    const interviewRes = await request(baseUrl, `/api/simulation/session/${sessionId}/action`, {
      method: 'POST',
      actor: oosAgent,
      body: { actionType: 'interview_witness', targetId: 'WS-001', targetType: 'witness' }
    });
    assert.equal(interviewRes.status, 200);
    const interviewBody = await interviewRes.json();
    assert.ok(interviewBody.witnesses_interviewed.includes('WS-001'));

    const noteRes = await request(baseUrl, `/api/simulation/session/${sessionId}/action`, {
      method: 'POST',
      actor: oosAgent,
      body: { actionType: 'add_note', targetId: '', targetType: 'note', note: 'Test note for simulation' }
    });
    assert.equal(noteRes.status, 200);
    const noteBody = await noteRes.json();
    assert.ok(noteBody.notes.some(n => n.text === 'Test note for simulation'));
  });

  await t.test('OOS agent can submit simulation and get evaluation', async () => {
    const startRes = await request(baseUrl, '/api/simulation/start', {
      method: 'POST',
      actor: oosAgent,
      body: { scenarioId: 'SIM-003' }
    });
    const { sessionId } = await startRes.json();

    await request(baseUrl, `/api/simulation/session/${sessionId}/action`, {
      method: 'POST',
      actor: oosAgent,
      body: { actionType: 'review_evidence', targetId: 'EV-001', targetType: 'evidence' }
    });
    await request(baseUrl, `/api/simulation/session/${sessionId}/action`, {
      method: 'POST',
      actor: oosAgent,
      body: { actionType: 'interview_witness', targetId: 'WS-001', targetType: 'witness' }
    });

    const submitRes = await request(baseUrl, '/api/simulation/submit', {
      method: 'POST',
      actor: oosAgent,
      body: {
        sessionId,
        findings: 'The operator accessed confidential records without a documented business need, which is a policy violation.',
        recommendation: 'Written warning with mandatory retraining on records access policy.'
      }
    });
    assert.equal(submitRes.status, 200);
    const body = await submitRes.json();
    assert.equal(body.success, true);
    assert.ok(body.overallScore >= 0 && body.overallScore <= 100);
    assert.ok(body.categoryScores);
    assert.ok(body.feedback);
    assert.ok(Array.isArray(body.improvementRecommendations));
  });

  await t.test('OOS agent can list previous simulation attempts', async () => {
    const res = await request(baseUrl, '/api/simulation/attempts', { actor: oosAgent });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.attempts));
    assert.ok(body.statistics);
    assert.ok(body.statistics.totalAttempts >= 3);
    assert.ok(body.statistics.averageScore >= 0);
    assert.ok(body.statistics.bestScore >= 0);
  });

  await t.test('Lead Agent can access admin scenario list', async () => {
    const res = await request(baseUrl, '/api/simulation/admin/scenarios', { actor: oosLead });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.scenarios));
  });

  await t.test('Executive can access admin scenario list', async () => {
    const res = await request(baseUrl, '/api/simulation/admin/scenarios', { actor: executive });
    assert.equal(res.status, 200);
  });

  await t.test('OOS agent is denied admin scenario creation', async () => {
    const res = await request(baseUrl, '/api/simulation/admin/scenarios', {
      method: 'POST',
      actor: oosAgent,
      body: {
        scenarioId: 'SIM-TEST-1',
        title: 'Test Scenario',
        category: 'Test',
        difficulty: 'Beginner',
        description: 'A test scenario',
        initialComplaint: 'Test complaint'
      }
    });
    assert.equal(res.status, 403);
  });

  await t.test('Lead Agent can create a new simulation scenario', async () => {
    const res = await request(baseUrl, '/api/simulation/admin/scenarios', {
      method: 'POST',
      actor: oosLead,
      body: {
        scenarioId: 'SIM-TEST-1',
        title: 'Test Scenario',
        category: 'Test',
        difficulty: 'Beginner',
        description: 'A test scenario for admin creation',
        initialComplaint: 'Test complaint for admin scenario',
        witnessStatements: [],
        availableEvidence: []
      }
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.scenarioId, 'SIM-TEST-1');
  });

  await t.test('Lead Agent can access admin stats', async () => {
    const res = await request(baseUrl, '/api/simulation/admin/stats', { actor: oosLead });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(typeof body.totalAttempts === 'number');
    assert.ok(typeof body.averageScore === 'number');
  });

  await t.test('Scenario with missing optional fields is listed safely', async () => {
    const res = await request(baseUrl, '/api/simulation/admin/scenarios', {
      method: 'POST',
      actor: oosLead,
      body: {
        scenarioId: 'SIM-MISSING-FIELDS',
        title: 'Missing Fields Scenario',
        category: 'Test',
        difficulty: 'Beginner',
        description: 'A scenario with missing optional fields',
        initialComplaint: 'Test complaint',
        witnessStatements: [],
        availableEvidence: []
      }
    });
    assert.equal(res.status, 200);

    const listRes = await request(baseUrl, '/api/simulation/scenarios', { actor: oosAgent });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    const scenario = listBody.scenarios.find(s => s.scenario_id === 'SIM-MISSING-FIELDS');
    assert.ok(scenario, 'Scenario should appear in list');
    assert.equal(scenario.scenario_id, 'SIM-MISSING-FIELDS');
    assert.equal(scenario.title, 'Missing Fields Scenario');
  });

  await t.test('Scenario with missing optional fields can be started safely', async () => {
    const startRes = await request(baseUrl, '/api/simulation/start', {
      method: 'POST',
      actor: oosAgent,
      body: { scenarioId: 'SIM-MISSING-FIELDS' }
    });
    assert.equal(startRes.status, 200);
    const body = await startRes.json();
    assert.equal(body.success, true);
    assert.ok(body.sessionId);
    assert.ok(body.attemptId);

    const detailRes = await request(baseUrl, `/api/simulation/scenarios/SIM-MISSING-FIELDS`, { actor: oosAgent });
    assert.equal(detailRes.status, 200);
    const detailBody = await detailRes.json();
    assert.ok(detailBody.scenario);
    assert.equal(detailBody.scenario.scenario_id, 'SIM-MISSING-FIELDS');
    assert.equal(detailBody.scenario.title, 'Missing Fields Scenario');
    assert.ok(Array.isArray(detailBody.scenario.witness_statements));
    assert.ok(Array.isArray(detailBody.scenario.available_evidence));
    assert.ok(Array.isArray(detailBody.scenario.investigation_objectives));
    assert.ok(Array.isArray(detailBody.scenario.procedural_considerations));
    assert.ok(detailBody.scenario.subject_info);
    assert.equal(detailBody.scenario.initial_complaint, 'Test complaint');
  });

  await t.test('Scenario details endpoint handles NULL optional fields gracefully', async () => {
    const res = await request(baseUrl, '/api/simulation/scenarios/SIM-001', { actor: oosAgent });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.scenario);
    assert.ok(Array.isArray(body.scenario.witness_statements || []));
    assert.ok(Array.isArray(body.scenario.available_evidence || []));
    assert.ok(Array.isArray(body.scenario.investigation_objectives || []));
    assert.ok(Array.isArray(body.scenario.procedural_considerations || []));
  });

  await t.test('List endpoint returns parsed arrays for double-encoded JSON fields', async () => {
    // Insert a scenario with double-encoded JSON fields directly into the DB
    const doubleEncoded = JSON.stringify(JSON.stringify(['obj1', 'obj2']));
    db.prepare(`
      INSERT INTO simulation_scenarios
        (scenario_id, title, category, difficulty, description, subject_info, initial_complaint,
         witness_statements, available_evidence, investigation_objectives, procedural_considerations,
         correct_findings, evaluation_criteria, created_by, is_enabled, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
    `).run(
      'SIM-DOUBLE-ENC', 'Double Encoded Scenario', 'Test', 'Beginner',
      'A scenario with double-encoded JSON fields',
      JSON.stringify(JSON.stringify({ name: 'Test Subject', employee_id: 'DS-001', rank: 'Operator' })),
      'Test complaint',
      doubleEncoded, // witness_statements: double-encoded array
      doubleEncoded, // available_evidence: double-encoded array
      doubleEncoded, // investigation_objectives: double-encoded array
      doubleEncoded, // procedural_considerations: double-encoded array
      '[]', '{}', null
    );

    const listRes = await request(baseUrl, '/api/simulation/scenarios', { actor: oosAgent });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    const scenario = listBody.scenarios.find(s => s.scenario_id === 'SIM-DOUBLE-ENC');
    assert.ok(scenario, 'Double-encoded scenario should appear in list');
    assert.ok(Array.isArray(scenario.witness_statements), 'witness_statements should be an array');
    assert.ok(Array.isArray(scenario.available_evidence), 'available_evidence should be an array');
    assert.ok(Array.isArray(scenario.investigation_objectives), 'investigation_objectives should be an array');
    assert.ok(Array.isArray(scenario.procedural_considerations), 'procedural_considerations should be an array');
    assert.ok(typeof scenario.subject_info === 'object', 'subject_info should be an object');
    assert.equal(Array.isArray(scenario.witness_statements) && scenario.witness_statements.length, 2, 'should have 2 witness statements');
  });

  await t.test('Details endpoint returns parsed arrays for double-encoded JSON fields', async () => {
    const res = await request(baseUrl, '/api/simulation/scenarios/SIM-DOUBLE-ENC', { actor: oosAgent });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.scenario);
    assert.ok(Array.isArray(body.scenario.witness_statements), 'witness_statements should be an array');
    assert.ok(Array.isArray(body.scenario.available_evidence), 'available_evidence should be an array');
    assert.ok(Array.isArray(body.scenario.investigation_objectives), 'investigation_objectives should be an array');
    assert.ok(Array.isArray(body.scenario.procedural_considerations), 'procedural_considerations should be an array');
    assert.ok(typeof body.scenario.subject_info === 'object', 'subject_info should be an object');
    assert.equal(body.scenario.witness_statements.length, 2, 'should have 2 witness statements');
  });

  await t.test('Start endpoint returns parsed arrays for double-encoded JSON fields', async () => {
    const startRes = await request(baseUrl, '/api/simulation/start', {
      method: 'POST',
      actor: oosAgent,
      body: { scenarioId: 'SIM-DOUBLE-ENC' }
    });
    assert.equal(startRes.status, 200);
    const body = await startRes.json();
    assert.equal(body.success, true);
    assert.ok(body.scenario);
    assert.ok(Array.isArray(body.scenario.witness_statements), 'witness_statements should be an array');
    assert.ok(Array.isArray(body.scenario.available_evidence), 'available_evidence should be an array');
    assert.ok(Array.isArray(body.scenario.investigation_objectives), 'investigation_objectives should be an array');
    assert.ok(Array.isArray(body.scenario.procedural_considerations), 'procedural_considerations should be an array');
    assert.ok(typeof body.scenario.subject_info === 'object', 'subject_info should be an object');
  });

  await t.test('Malformed JSON fields return safe defaults', async () => {
    db.prepare(`
      INSERT INTO simulation_scenarios
        (scenario_id, title, category, difficulty, description, subject_info, initial_complaint,
         witness_statements, available_evidence, investigation_objectives, procedural_considerations,
         correct_findings, evaluation_criteria, created_by, is_enabled, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
    `).run(
      'SIM-MALFORMED', 'Malformed JSON Scenario', 'Test', 'Beginner',
      'A scenario with malformed JSON fields',
      'not-json-at-all',
      'Test complaint',
      'not-json-at-all', // witness_statements: malformed
      'not-json-at-all', // available_evidence: malformed
      'not-json-at-all', // investigation_objectives: malformed
      'not-json-at-all', // procedural_considerations: malformed
      '[]', '{}', null
    );

    const listRes = await request(baseUrl, '/api/simulation/scenarios', { actor: oosAgent });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    const scenario = listBody.scenarios.find(s => s.scenario_id === 'SIM-MALFORMED');
    assert.ok(scenario, 'Malformed scenario should appear in list');
    assert.ok(Array.isArray(scenario.witness_statements), 'malformed witness_statements should default to []');
    assert.ok(Array.isArray(scenario.available_evidence), 'malformed available_evidence should default to []');
    assert.ok(Array.isArray(scenario.investigation_objectives), 'malformed investigation_objectives should default to []');
    assert.ok(Array.isArray(scenario.procedural_considerations), 'malformed procedural_considerations should default to []');
    assert.ok(typeof scenario.subject_info === 'object', 'malformed subject_info should default to {}');
  });
});
