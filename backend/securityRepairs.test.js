const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const jwt = require('jsonwebtoken');

process.env.DATABASE_PATH = path.join(os.tmpdir(), `lkdot-phase2-security-${process.pid}.sqlite`);
process.env.JWT_SECRET = 'phase2-test-jwt-secret-not-for-production';
process.env.INTERNAL_API_KEY = 'phase2-test-internal-key-not-for-production-123456789';
process.env.INITIAL_DIRECTOR_SETUP_KEY = 'phase2-initial-setup-key-not-for-production-123456789';
process.env.DISCORD_CLIENT_ID = '123456789012345678';
process.env.DISCORD_CLIENT_SECRET = 'phase2-test-oauth-secret-not-for-production';
process.env.DISCORD_REDIRECT_URI = 'http://localhost:5173/';

const db = require('./database');
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/auth', require('./routes/auth'));
app.use('/api/employees', require('./routes/employees'));
app.use('/api/shifts', require('./routes/shifts'));
app.use('/api/roles', require('./routes/roles'));
app.use('/api/loa', require('./routes/loa'));
app.use('/api/roadwork', require('./routes/roadwork'));
app.use('/api/oos', require('./routes/oos'));
app.use('/api/divisions', require('./routes/divisions'));
app.use('/api/fto', require('./routes/fto'));
app.use('/api/operations', require('./routes/operations'));
app.use('/api/executive', require('./routes/executive'));

function createActor({
  code,
  discordId,
  rank = 'Operator',
  division = 'HOD',
  isOos = 0,
  oosRole = null,
  isFto = 0,
  isExecutive = 0
}) {
  const user = db.prepare(`
    INSERT INTO users (discord_id, discord_username, username, is_executive, is_active)
    VALUES (?, ?, ?, ?, 1)
  `).run(discordId, code, code.toLowerCase(), isExecutive);
  const employee = db.prepare(`
    INSERT INTO employees (
      employee_id, user_id, discord_id, discord_username, display_name, rank, division,
      status, training_status, is_oos, oos_role, is_fto
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', 'Completed', ?, ?, ?)
  `).run(code, user.lastInsertRowid, discordId, code, code, rank, division, isOos, oosRole, isFto);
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

function addDocument(docId, { divisionCode = null, category = 'Policy', isPublic = 0 } = {}) {
  db.prepare(`
    INSERT INTO documents (doc_id, title, category, division_code, content, min_rank_level, is_public)
    VALUES (?, ?, ?, ?, 'test document', 1, ?)
  `).run(docId, docId, category, divisionCode, isPublic);
}

test('security repair routes enforce identity and authorization', async (t) => {
  const employeeA = createActor({ code: 'SEC-EMP-A', discordId: '111111111111111111' });
  const employeeB = createActor({ code: 'SEC-EMP-B', discordId: '222222222222222222' });
  const manager = createActor({ code: 'SEC-MANAGER', discordId: '333333333333333333', rank: 'Management' });
  const executive = createActor({ code: 'SEC-EXEC', discordId: '444444444444444444', rank: 'Director', isExecutive: 1 });
  const fto = createActor({ code: 'SEC-FTO', discordId: '555555555555555555', division: 'FTO', isFto: 1 });
  const oosAgent = createActor({
    code: 'SEC-OOS-AGENT', discordId: '666666666666666666', division: 'OOS', isOos: 1, oosRole: 'Agent'
  });
  const oosSupervisor = createActor({
    code: 'SEC-OOS-SUPERVISOR', discordId: '121212121212121212',
    division: 'OOS', isOos: 1, oosRole: 'Supervisory Agent'
  });
  const oosLead = createActor({
    code: 'SEC-OOS-LEAD', discordId: '777777777777777777', division: 'OOS', isOos: 1, oosRole: 'Lead Agent'
  });
  const oosExecutive = createActor({
    code: 'SEC-OOS-EXEC', discordId: '888888888888888888', rank: 'Director', division: 'OOS',
    isOos: 1, oosRole: 'Department Oversight', isExecutive: 1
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

  await t.test('database backup rejects anonymous and non-Director requests', async () => {
    const anonymous = await request(baseUrl, '/api/executive/backup');
    assert.equal(anonymous.status, 401);

    const nonDirector = await request(baseUrl, '/api/executive/backup', { actor: manager });
    assert.equal(nonDirector.status, 403);

    const director = await request(baseUrl, '/api/executive/backup', { actor: executive });
    assert.equal(director.status, 200);
    assert.equal(director.headers.get('cache-control'), 'no-store');
    assert.match(director.headers.get('content-disposition'), /attachment; filename=/);
    const backup = Buffer.from(await director.arrayBuffer());
    assert.equal(backup.subarray(0, 16).toString(), 'SQLite format 3\0');
  });

  await t.test('OOS routes deny anonymous, management, and FTO access; Executive Board has access via isExecutive', async () => {
    const anonymous = await request(baseUrl, '/api/oos/dashboard');
    assert.equal(anonymous.status, 401);
    const executiveResponse = await request(baseUrl, '/api/oos/dashboard', { actor: executive });
    assert.equal(executiveResponse.status, 200);
    for (const actor of [manager, fto]) {
      const response = await request(baseUrl, '/api/oos/dashboard', { actor });
      assert.equal(response.status, 403);
    }
    const authorized = await request(baseUrl, '/api/oos/dashboard', { actor: oosAgent });
    assert.equal(authorized.status, 200);

    const inactiveOOS = createActor({
      code: 'SEC-OOS-INACTIVE', discordId: '999999999999999999', division: 'OOS', isOos: 1, oosRole: 'Department Oversight'
    });
    db.prepare(`UPDATE employees SET status = 'Terminated' WHERE id = ?`).run(inactiveOOS.employeeId);
    const inactiveResponse = await request(baseUrl, '/api/oos/dashboard', { actor: inactiveOOS });
    assert.equal(inactiveResponse.status, 403);
  });

  await t.test('OOS leadership can manage membership but cannot edit general employee fields', async () => {
    const createOOSMember = await request(baseUrl, '/api/employees', {
      method: 'POST',
      actor: oosLead,
      body: { displayName: 'New OOS Member', division: 'OOS', isOos: true }
    });
    assert.equal(createOOSMember.status, 201);
    const createdEmployee = (await createOOSMember.json()).employee;
    assert.equal(createdEmployee.is_oos, 1);
    assert.equal(createdEmployee.division, 'OOS');

    const membershipResponse = await request(baseUrl, `/api/employees/${employeeA.employeeId}`, {
      method: 'PATCH',
      actor: oosLead,
      body: { is_oos: true, oos_role: 'Agent' }
    });
    assert.equal(membershipResponse.status, 200);
    assert.equal(db.prepare('SELECT is_oos FROM employees WHERE id = ?').get(employeeA.employeeId).is_oos, 1);

    const unauthorizedEdit = await request(baseUrl, `/api/employees/${employeeB.employeeId}`, {
      method: 'PATCH',
      actor: oosLead,
      body: { display_name: 'Not permitted' }
    });
    assert.equal(unauthorizedEdit.status, 403);

    const managementOosProfile = await request(baseUrl, `/api/employees/${createdEmployee.employee_id}`, { actor: manager });
    assert.equal(managementOosProfile.status, 404);
    const executiveOosProfile = await request(baseUrl, `/api/employees/${createdEmployee.employee_id}`, { actor: executive });
    assert.equal(executiveOosProfile.status, 200);
    const managementOosEdit = await request(baseUrl, `/api/employees/${createdEmployee.employee_id}`, {
      method: 'PATCH',
      actor: manager,
      body: { display_name: 'Not permitted' }
    });
    assert.equal(managementOosEdit.status, 404);
    const managementOosTransfer = await request(baseUrl, `/api/employees/${createdEmployee.employee_id}/transfer`, {
      method: 'POST',
      actor: manager,
      body: { newDivision: 'HOD' }
    });
    assert.equal(managementOosTransfer.status, 404);

    const managementGrant = await request(baseUrl, `/api/employees/${employeeB.employeeId}`, {
      method: 'PATCH',
      actor: manager,
      body: { is_oos: true, oos_role: 'Agent' }
    });
    assert.equal(managementGrant.status, 403);

    const managementTransfer = await request(baseUrl, `/api/employees/${employeeB.employeeId}/transfer`, {
      method: 'POST',
      actor: manager,
      body: { newDivision: 'OOS' }
    });
    assert.equal(managementTransfer.status, 403);

    const executiveTransfer = await request(baseUrl, `/api/employees/${employeeA.employeeId}/transfer`, {
      method: 'POST',
      actor: executive,
      body: { newDivision: 'OOS' }
    });
    assert.equal(executiveTransfer.status, 200);
  });

  await t.test('employees cannot view or change another employee shift; duplicates are rejected', async () => {
    const crossEmployeeStart = await request(baseUrl, '/api/shifts/action', {
      method: 'POST',
      actor: employeeA,
      body: { discordId: employeeB.discordId, shiftType: 'On Duty', action: 'start' }
    });
    assert.equal(crossEmployeeStart.status, 403);
    assert.equal(db.prepare('SELECT count(*) as count FROM shifts WHERE discord_id = ?').get(employeeB.discordId).count, 0);

    const ownStart = await request(baseUrl, '/api/shifts/action', {
      method: 'POST',
      actor: employeeA,
      body: { discordId: employeeA.discordId, shiftType: 'On Duty', action: 'start' }
    });
    assert.equal(ownStart.status, 200);

    const duplicateStart = await request(baseUrl, '/api/shifts/action', {
      method: 'POST',
      actor: employeeA,
      body: { discordId: employeeA.discordId, shiftType: 'On Duty', action: 'start' }
    });
    assert.equal(duplicateStart.status, 409);

    const otherEmployeeEnd = await request(baseUrl, '/api/shifts/action', {
      method: 'POST',
      actor: employeeB,
      body: { discordId: employeeA.discordId, shiftType: 'On Duty', action: 'end' }
    });
    assert.equal(otherEmployeeEnd.status, 403);

    const missingBotActor = await request(baseUrl, '/api/shifts/action', {
      method: 'POST',
      internalKey: process.env.INTERNAL_API_KEY,
      body: { discordId: employeeA.discordId, shiftType: 'On Duty', action: 'end' }
    });
    assert.equal(missingBotActor.status, 403);

    const managementEnd = await request(baseUrl, '/api/shifts/action', {
      method: 'POST',
      actor: manager,
      body: { discordId: employeeA.discordId, shiftType: 'On Duty', action: 'end' }
    });
    assert.equal(managementEnd.status, 200);
    assert.equal(db.prepare('SELECT count(*) as count FROM attendance_sessions WHERE employee_id = ? AND is_active = 1').get(employeeA.employeeId).count, 0);
  });

  await t.test('role synchronization requires internal or management authorization and valid data', async () => {
    const anonymous = await request(baseUrl, '/api/roles/sync', { method: 'POST', body: { counts: [] } });
    assert.equal(anonymous.status, 401);

    const invalidKey = await request(baseUrl, '/api/roles/sync', {
      method: 'POST',
      internalKey: 'not-the-internal-key',
      body: { counts: [] }
    });
    assert.equal(invalidKey.status, 401);

    const invalidBody = await request(baseUrl, '/api/roles/sync', {
      method: 'POST',
      actor: manager,
      body: { counts: [{ role_name: 'Management', count: -1 }] }
    });
    assert.equal(invalidBody.status, 400);

    const internal = await request(baseUrl, '/api/roles/sync', {
      method: 'POST',
      internalKey: process.env.INTERNAL_API_KEY,
      body: { counts: [{ role_name: 'Test Role', count: 2 }] }
    });
    assert.equal(internal.status, 200);
  });

  await t.test('LOA expiry requires authorization and processes only approved expired requests', async () => {
    db.prepare(`UPDATE employees SET status = 'LOA' WHERE id = ?`).run(employeeB.employeeId);
    db.prepare(`
      INSERT INTO loa_requests (request_id, employee_id, reason, start_date, expected_return, status)
      VALUES ('SEC-LOA-1', ?, 'test', '2000-01-01', '2000-01-02', 'Approved')
    `).run(employeeB.employeeId);

    const anonymous = await request(baseUrl, '/api/loa/check-expired');
    assert.equal(anonymous.status, 401);
    assert.equal(db.prepare(`SELECT status FROM loa_requests WHERE request_id = 'SEC-LOA-1'`).get().status, 'Approved');

    const unauthorized = await request(baseUrl, '/api/loa/check-expired', { actor: employeeA });
    assert.equal(unauthorized.status, 403);
    assert.equal(db.prepare(`SELECT status FROM loa_requests WHERE request_id = 'SEC-LOA-1'`).get().status, 'Approved');

    const processed = await request(baseUrl, '/api/loa/check-expired', {
      internalKey: process.env.INTERNAL_API_KEY
    });
    assert.equal(processed.status, 200);
    assert.equal((await processed.json()).length, 1);
    assert.equal(db.prepare(`SELECT status FROM loa_requests WHERE request_id = 'SEC-LOA-1'`).get().status, 'Completed');
    assert.equal(db.prepare('SELECT status FROM employees WHERE id = ?').get(employeeB.employeeId).status, 'Active');
  });

  await t.test('management cannot approve their own LOA or roadwork requests', async () => {
    db.prepare(`
      INSERT INTO loa_requests (request_id, employee_id, reason, start_date, expected_return, status)
      VALUES ('SEC-LOA-SELF', ?, 'test request', '2099-01-01', '2099-01-02', 'Pending')
    `).run(manager.employeeId);

    const loaReview = await request(baseUrl, '/api/loa/action', {
      method: 'POST',
      actor: manager,
      body: { requestId: 'SEC-LOA-SELF', action: 'approve' }
    });
    assert.equal(loaReview.status, 403);
    assert.equal(db.prepare(`SELECT status FROM loa_requests WHERE request_id = 'SEC-LOA-SELF'`).get().status, 'Pending');
    assert.equal(db.prepare('SELECT status FROM employees WHERE id = ?').get(manager.employeeId).status, 'Active');

    db.prepare(`
      INSERT INTO roadwork_requests (request_id, employee_id, location, work_type, description, status)
      VALUES ('SEC-RW-SELF', ?, 'Test location', 'Lane Restriction', 'Test plan', 'Pending Approval')
    `).run(manager.employeeId);

    const roadworkReview = await request(baseUrl, '/api/roadwork/SEC-RW-SELF/review', {
      method: 'POST',
      actor: manager,
      body: { status: 'Approved' }
    });
    assert.equal(roadworkReview.status, 403);
    assert.equal(db.prepare(`SELECT status FROM roadwork_requests WHERE request_id = 'SEC-RW-SELF'`).get().status, 'Pending Approval');
    assert.equal(db.prepare(`
      SELECT count(*) as count FROM roadwork_approvals
      WHERE request_id = (SELECT id FROM roadwork_requests WHERE request_id = 'SEC-RW-SELF')
    `).get().count, 0);
    assert.equal(db.prepare(`SELECT count(*) as count FROM schedules WHERE schedule_id = 'SCH-SEC-RW-SELF'`).get().count, 0);
  });

  await t.test('employee document listing applies rank, division, OOS, FTO, and private visibility rules', async () => {
    addDocument('SEC-DOC-PUBLIC', { isPublic: 1 });
    addDocument('SEC-DOC-PRIVATE', { isPublic: 0 });
    addDocument('SEC-DOC-HOD', { divisionCode: 'HOD', isPublic: 0 });
    addDocument('SEC-DOC-OOS', { divisionCode: 'OOS', isPublic: 1 });
    addDocument('SEC-DOC-FTO', { divisionCode: 'FTO', category: 'FTO Training', isPublic: 1 });

    const regularResponse = await request(baseUrl, '/api/operations/documents', { actor: employeeB });
    assert.equal(regularResponse.status, 200);
    const regularIds = (await regularResponse.json()).map((document) => document.doc_id);
    assert(regularIds.includes('SEC-DOC-PUBLIC'));
    assert(regularIds.includes('SEC-DOC-HOD'));
    assert(!regularIds.includes('SEC-DOC-PRIVATE'));
    assert(!regularIds.includes('SEC-DOC-OOS'));
    assert(!regularIds.includes('SEC-DOC-FTO'));

    const executiveResponse = await request(baseUrl, '/api/operations/documents', { actor: executive });
    const executiveIds = (await executiveResponse.json()).map((document) => document.doc_id);
    assert(executiveIds.includes('SEC-DOC-OOS')); // Executive can see OOS documents via canReviewOOS

    const ftoResponse = await request(baseUrl, '/api/operations/documents', { actor: fto });
    const ftoIds = (await ftoResponse.json()).map((document) => document.doc_id);
    assert(ftoIds.includes('SEC-DOC-FTO'));
    assert(!ftoIds.includes('SEC-DOC-OOS'));

    const oosResponse = await request(baseUrl, '/api/operations/documents', { actor: oosAgent });
    const oosIds = (await oosResponse.json()).map((document) => document.doc_id);
    assert(oosIds.includes('SEC-DOC-OOS'));

    const managerResponse = await request(baseUrl, '/api/operations/documents', { actor: manager });
    const managerIds = (await managerResponse.json()).map((document) => document.doc_id);
    assert(managerIds.includes('SEC-DOC-PRIVATE'));
    assert(!managerIds.includes('SEC-DOC-OOS'));
  });

  await t.test('executive without OOS membership can access OOS documents via canReviewOOS', async () => {
    const execWithoutOOS = createActor({
      code: 'EXEC-DOC', discordId: 'EXEC-DOC-999', rank: 'Director', division: 'HOD', isExecutive: 1
    });
    addDocument('SEC-DOC-OOS-EXEC', { divisionCode: 'OOS', isPublic: 1 });

    const response = await request(baseUrl, '/api/operations/documents', { actor: execWithoutOOS });
    assert.equal(response.status, 200);
    const ids = (await response.json()).map((document) => document.doc_id);
    assert(ids.includes('SEC-DOC-OOS-EXEC'));
  });

  await t.test('ordinary DOT management cannot access OOS documents', async () => {
    const response = await request(baseUrl, '/api/operations/documents', { actor: manager });
    assert.equal(response.status, 200);
    const ids = (await response.json()).map((document) => document.doc_id);
    assert(!ids.includes('SEC-DOC-OOS'));
    assert(!ids.includes('SEC-DOC-OOS-EXEC'));
  });

  await t.test('executive analytics and audit exports omit OOS data without explicit OOS membership', async () => {
    for (const actionType of ['OOS_CASE_CREATED', 'DISCIPLINARY_PROPOSED', 'COMPLAINT_SUBMITTED', 'EMPLOYEE_CREATED']) {
      db.prepare(`
        INSERT INTO audit_logs (event_id, action_type, actor_name, related_record_id)
        VALUES (?, ?, 'Security Test', ?)
      `).run(`SEC-AUDIT-${actionType}`, actionType, `record-${actionType}`);
    }

    const analyticsResponse = await request(baseUrl, '/api/executive/analytics', { actor: executive });
    assert.equal(analyticsResponse.status, 200);
    assert.equal((await analyticsResponse.json()).oos, null);

    const auditResponse = await request(baseUrl, '/api/executive/audit-logs', { actor: executive });
    const auditRows = await auditResponse.json();
    assert(!auditRows.some((row) => row.action_type.startsWith('OOS') || row.action_type.startsWith('DISCIPLINARY') || row.action_type === 'COMPLAINT_SUBMITTED'));

    const exportResponse = await request(baseUrl, '/api/executive/reports/export?type=audit', { actor: executive });
    const exportRows = (await exportResponse.json()).rows;
    assert(!exportRows.some((row) => row.action_type.startsWith('OOS') || row.action_type.startsWith('DISCIPLINARY') || row.action_type === 'COMPLAINT_SUBMITTED'));

    const oosAuditResponse = await request(baseUrl, '/api/executive/audit-logs', { actor: oosExecutive });
    const oosAuditRows = await oosAuditResponse.json();
    assert(oosAuditRows.some((row) => row.action_type === 'OOS_CASE_CREATED'));
  });

  await t.test('division and FTO access is independent from Management', async () => {
    const managerFtoDivision = await request(baseUrl, '/api/divisions/FTO', { actor: manager });
    assert.equal(managerFtoDivision.status, 403);

    const managerFtoDashboard = await request(baseUrl, '/api/fto/dashboard', { actor: manager });
    assert.equal(managerFtoDashboard.status, 403);

    const ftoDashboard = await request(baseUrl, '/api/fto/dashboard', { actor: fto });
    assert.equal(ftoDashboard.status, 200);

    const ftoWrite = await request(baseUrl, '/api/fto/trainees', {
      method: 'POST',
      actor: fto,
      body: { employeeId: employeeA.employeeId }
    });
    assert.equal(ftoWrite.status, 403);

    db.prepare('UPDATE employees SET discord_id = NULL WHERE id = ?').run(employeeB.employeeId);
    const executiveMembership = await request(baseUrl, '/api/divisions/HOD/memberships', {
      method: 'POST',
      actor: executive,
      body: { employeeId: employeeB.employeeId, role: 'Supervisor', isPrimary: false }
    });
    assert.equal(executiveMembership.status, 201);

    const managementMembership = await request(baseUrl, '/api/divisions/CCD/memberships', {
      method: 'POST',
      actor: manager,
      body: { employeeId: employeeA.employeeId, role: 'Member', isPrimary: false }
    });
    assert.equal(managementMembership.status, 403);
  });

  await t.test('OOS members without supervisory roles cannot read or propose discipline', async () => {
    const readActions = await request(baseUrl, '/api/oos/disciplinary', { actor: oosAgent });
    assert.equal(readActions.status, 403);

    const proposeAction = await request(baseUrl, '/api/oos/disciplinary', {
      method: 'POST',
      actor: oosAgent,
      body: { targetEmployeeId: employeeA.employeeId, actionType: 'Verbal Warning', reason: 'test' }
    });
    assert.equal(proposeAction.status, 403);

    const leadCanRead = await request(baseUrl, '/api/oos/disciplinary', { actor: oosLead });
    assert.equal(leadCanRead.status, 200);
  });

  await t.test('a Lead Agent cannot approve both stages of a severe disciplinary action', async () => {
    const proposal = await request(baseUrl, '/api/oos/disciplinary', {
      method: 'POST',
      actor: oosSupervisor,
      body: {
        targetEmployeeId: employeeB.employeeId,
        actionType: 'Suspension',
        reason: 'Security regression test'
      }
    });
    assert.equal(proposal.status, 201);
    const { actionId } = await proposal.json();

    const secondaryReview = await request(baseUrl, `/api/oos/disciplinary/${actionId}/review`, {
      method: 'POST',
      actor: oosLead,
      body: { decision: 'approve', stage: 'secondary' }
    });
    assert.equal(secondaryReview.status, 200);

    const sameLeadApproval = await request(baseUrl, `/api/oos/disciplinary/${actionId}/review`, {
      method: 'POST',
      actor: oosLead,
      body: { decision: 'approve', stage: 'lead' }
    });
    assert.equal(sameLeadApproval.status, 403);

    const action = db.prepare(`
      SELECT status, secondary_reviewer_id, lead_agent_id
      FROM disciplinary_actions WHERE action_id = ?
    `).get(actionId);
    assert.equal(action.status, 'Pending Lead Agent Approval');
    assert.equal(action.secondary_reviewer_id, oosLead.employeeId);
    assert.equal(action.lead_agent_id, null);
    assert.equal(db.prepare(`
      SELECT count(*) as count FROM disciplinary_approvals WHERE action_id =
        (SELECT id FROM disciplinary_actions WHERE action_id = ?)
    `).get(actionId).count, 1);
  });

  await t.test('Discord role reconciliation derives LOA and On Duty roles from employee state', async () => {
    db.prepare(`UPDATE discord_role_mappings SET role_id = '999999999999999991' WHERE name = 'On Duty'`).run();
    db.prepare(`UPDATE discord_role_mappings SET role_id = '999999999999999992' WHERE name = 'LOA'`).run();
    db.prepare(`UPDATE employees SET status = 'Active', is_on_duty = 1 WHERE id = ?`).run(employeeA.employeeId);

    const onDutyResponse = await request(baseUrl, `/api/roles/reconciliation/${employeeA.discordId}`, {
      internalKey: process.env.INTERNAL_API_KEY
    });
    assert.equal(onDutyResponse.status, 200);
    const onDutyState = await onDutyResponse.json();
    assert(onDutyState.rolesByGuild.some(group => group.desiredRoleIds.includes('999999999999999991')));

    db.prepare(`UPDATE employees SET status = 'LOA', is_on_duty = 0 WHERE id = ?`).run(employeeA.employeeId);
    const loaResponse = await request(baseUrl, `/api/roles/reconciliation/${employeeA.discordId}`, {
      internalKey: process.env.INTERNAL_API_KEY
    });
    assert.equal(loaResponse.status, 200);
    const loaState = await loaResponse.json();
    assert(loaState.rolesByGuild.some(group => group.desiredRoleIds.includes('999999999999999992')));
    assert(!loaState.rolesByGuild.some(group => group.desiredRoleIds.includes('999999999999999991')));
  });

  await t.test('rank permission configuration is executive-only and preserves structural restrictions', async () => {
    const unauthorized = await request(baseUrl, '/api/executive/config/rank-permissions', {
      method: 'PUT',
      actor: manager,
      body: { rank: 'Probationary', isManagement: false, isExecutive: false, canClockIn: false }
    });
    assert.equal(unauthorized.status, 403);

    const invalidFieldSupervisor = await request(baseUrl, '/api/executive/config/rank-permissions', {
      method: 'PUT',
      actor: executive,
      body: { rank: 'Field Supervisor', isManagement: true, isExecutive: false, canClockIn: true }
    });
    assert.equal(invalidFieldSupervisor.status, 400);

    const validUpdate = await request(baseUrl, '/api/executive/config/rank-permissions', {
      method: 'PUT',
      actor: executive,
      body: { rank: 'Probationary', isManagement: false, isExecutive: false, canClockIn: false }
    });
    assert.equal(validUpdate.status, 200);
    assert.equal(db.prepare(`SELECT can_clock_in FROM rank_definitions WHERE name = 'Probationary'`).get().can_clock_in, 0);
  });

  await t.test('Discord OAuth configuration validates all server-side values and exact redirect', async () => {
    const { validateDiscordOAuthConfig } = require('./routes/auth');
    assert.equal(validateDiscordOAuthConfig({}).ok, false);
    assert.equal(validateDiscordOAuthConfig({
      DISCORD_CLIENT_ID: 'not-an-id',
      DISCORD_CLIENT_SECRET: 'secret',
      DISCORD_REDIRECT_URI: 'https://example.com/'
    }).ok, false);
    assert.equal(validateDiscordOAuthConfig({
      DISCORD_CLIENT_ID: '123456789012345678',
      DISCORD_CLIENT_SECRET: 'secret',
      DISCORD_REDIRECT_URI: 'http://example.com/'
    }).ok, false);
    assert.equal(validateDiscordOAuthConfig({
      DISCORD_CLIENT_ID: process.env.DISCORD_CLIENT_ID,
      DISCORD_CLIENT_SECRET: process.env.DISCORD_CLIENT_SECRET,
      DISCORD_REDIRECT_URI: process.env.DISCORD_REDIRECT_URI
    }).ok, true);

    const originalSecret = process.env.DISCORD_CLIENT_SECRET;
    delete process.env.DISCORD_CLIENT_SECRET;
    try {
      const incomplete = await request(baseUrl, '/api/auth/discord-callback', {
        method: 'POST',
        body: { code: 'test-code', redirectUri: process.env.DISCORD_REDIRECT_URI }
      });
      assert.equal(incomplete.status, 503);
      assert.doesNotMatch(await incomplete.text(), /secret/i);
    } finally {
      process.env.DISCORD_CLIENT_SECRET = originalSecret;
    }

    const mismatch = await request(baseUrl, '/api/auth/discord-callback', {
      method: 'POST',
      body: { code: 'test-code', redirectUri: 'https://attacker.example/callback' }
    });
    assert.equal(mismatch.status, 400);
  });

  await t.test('initial Director setup requires its secret key and remains one-time', async () => {
    const setupKey = process.env.INITIAL_DIRECTOR_SETUP_KEY;
    delete process.env.INITIAL_DIRECTOR_SETUP_KEY;
    const unconfigured = await request(baseUrl, '/api/auth/setup-director', {
      method: 'POST',
      body: { username: 'setup-director', password: 'secure-test-password' }
    });
    assert.equal(unconfigured.status, 503);
    process.env.INITIAL_DIRECTOR_SETUP_KEY = setupKey;

    const missingKey = await request(baseUrl, '/api/auth/setup-director', {
      method: 'POST',
      body: { username: 'setup-director', password: 'secure-test-password' }
    });
    assert.equal(missingKey.status, 403);

    const invalidKey = await request(baseUrl, '/api/auth/setup-director', {
      method: 'POST',
      body: { setupKey: 'not-the-setup-key', username: 'setup-director', password: 'secure-test-password' }
    });
    assert.equal(invalidKey.status, 403);

    const initialized = await request(baseUrl, '/api/auth/setup-director', {
      method: 'POST',
      body: {
        setupKey: process.env.INITIAL_DIRECTOR_SETUP_KEY,
        username: 'setup-director',
        displayName: 'Setup Director',
        password: 'secure-test-password'
      }
    });
    assert.equal(initialized.status, 200);
    const setupStatus = await request(baseUrl, '/api/auth/setup-status');
    assert.equal((await setupStatus.json()).needsInitialSetup, false);

    const secondSetup = await request(baseUrl, '/api/auth/setup-director', {
      method: 'POST',
      body: {
        setupKey: process.env.INITIAL_DIRECTOR_SETUP_KEY,
        username: 'another-director',
        password: 'another-secure-password'
      }
    });
    assert.equal(secondSetup.status, 403);
  });
});
