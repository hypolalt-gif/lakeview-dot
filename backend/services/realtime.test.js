const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');

process.env.DATABASE_PATH = path.join(os.tmpdir(), `lkdot-phase2-realtime-${process.pid}.sqlite`);
process.env.JWT_SECRET = 'phase2-realtime-test-secret-not-for-production';
process.env.INTERNAL_API_KEY = 'phase2-realtime-internal-key-not-for-production-123456';

const db = require('../database');
const { initWebSocket, broadcast } = require('./realtime');

function createActor({ code, discordId, division = 'HOD', isOos = 0, isFto = 0, oosRole = null }) {
  const user = db.prepare(`
    INSERT INTO users (discord_id, discord_username, username, is_active)
    VALUES (?, ?, ?, 1)
  `).run(discordId, code, code.toLowerCase());
  const employee = db.prepare(`
    INSERT INTO employees (
      employee_id, user_id, discord_id, discord_username, display_name, rank, division,
      status, training_status, is_oos, oos_role, is_fto
    ) VALUES (?, ?, ?, ?, ?, 'Operator', ?, 'Active', 'Completed', ?, ?, ?)
  `).run(code, user.lastInsertRowid, discordId, code, code, division, isOos, oosRole, isFto);
  return { userId: Number(user.lastInsertRowid), employeeId: Number(employee.lastInsertRowid), discordId };
}

function openSocket(url, token) {
  const ws = new WebSocket(`${url}${token ? `?token=${encodeURIComponent(token)}` : ''}`);
  const messages = [];
  ws.on('message', (message) => messages.push(JSON.parse(message.toString())));
  ws.on('error', () => {});
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

function waitForType(socket, type, timeoutMs = 1500) {
  const existing = socket.messages.find((message) => message.type === type);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.ws.off('message', onMessage);
      reject(new Error(`Timed out waiting for WebSocket message type ${type}`));
    }, timeoutMs);
    const onMessage = (data) => {
      const message = JSON.parse(data.toString());
      socket.messages.push(message);
      if (message.type === type) {
        clearTimeout(timer);
        socket.ws.off('message', onMessage);
        resolve(message);
      }
    };
    socket.ws.on('message', onMessage);
  });
}

function expectNoType(socket, type, timeoutMs = 150) {
  return new Promise((resolve, reject) => {
    const onMessage = (data) => {
      const message = JSON.parse(data.toString());
      socket.messages.push(message);
      if (message.type === type) {
        clearTimeout(timer);
        socket.ws.off('message', onMessage);
        reject(new Error(`Unexpected private WebSocket message ${type}`));
      }
    };
    const timer = setTimeout(() => {
      socket.ws.off('message', onMessage);
      resolve();
    }, timeoutMs);
    socket.ws.on('message', onMessage);
  });
}

test('WebSocket connections and private events require authorized recipients', async (t) => {
  const employee = createActor({ code: 'WS-EMP', discordId: '111111111111111111' });
  const otherEmployee = createActor({ code: 'WS-OTHER', discordId: '222222222222222222' });
  const oosMember = createActor({
    code: 'WS-OOS', discordId: '333333333333333333', division: 'OOS', isOos: 1, oosRole: 'Lead Agent'
  });
  const ftoMember = createActor({
    code: 'WS-FTO', discordId: '444444444444444444', division: 'FTO', isFto: 1
  });

  const server = http.createServer();
  const wss = initWebSocket(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `ws://127.0.0.1:${server.address().port}/ws`;
  const sockets = [];

  t.after(async () => {
    for (const socket of sockets) {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
    }
    await new Promise((resolve) => wss.close(resolve));
    if (server.closeAllConnections) server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const file = `${process.env.DATABASE_PATH}${suffix}`;
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  });

  await t.test('anonymous and invalid-token connections are rejected', async () => {
    const anonymous = new WebSocket(url);
    sockets.push(anonymous);
    anonymous.on('error', () => {});
    const anonymousClose = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Anonymous WebSocket was not closed')), 1500);
      anonymous.once('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
    assert.equal(anonymousClose, 1008);

    const invalid = new WebSocket(`${url}?token=invalid`);
    sockets.push(invalid);
    invalid.on('error', () => {});
    const invalidClose = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Invalid-token WebSocket was not closed')), 1500);
      invalid.once('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
    assert.equal(invalidClose, 1008);
  });

  await t.test('OOS, FTO, and recipient-targeted notifications are filtered', async () => {
    const employeeSocket = await openSocket(url, jwt.sign({ userId: employee.userId }, process.env.JWT_SECRET));
    const otherSocket = await openSocket(url, jwt.sign({ userId: otherEmployee.userId }, process.env.JWT_SECRET));
    const oosSocket = await openSocket(url, jwt.sign({ userId: oosMember.userId }, process.env.JWT_SECRET));
    const ftoSocket = await openSocket(url, jwt.sign({ userId: ftoMember.userId }, process.env.JWT_SECRET));
    sockets.push(employeeSocket.ws, otherSocket.ws, oosSocket.ws, ftoSocket.ws);

    await Promise.all([
      waitForType(employeeSocket, 'connected'),
      waitForType(otherSocket, 'connected'),
      waitForType(oosSocket, 'connected'),
      waitForType(ftoSocket, 'connected')
    ]);

    broadcast('oos:updated', { action: 'case_created', caseId: 'PRIVATE-OOS-ID' });
    assert.equal((await waitForType(oosSocket, 'oos:updated')).payload.caseId, 'PRIVATE-OOS-ID');
    await expectNoType(employeeSocket, 'oos:updated');
    await expectNoType(ftoSocket, 'oos:updated');

    broadcast('fto:updated', { action: 'session_logged', recordId: 'PRIVATE-FTO-ID' });
    assert.equal((await waitForType(ftoSocket, 'fto:updated')).payload.recordId, 'PRIVATE-FTO-ID');
    await expectNoType(employeeSocket, 'fto:updated');
    await expectNoType(oosSocket, 'fto:updated');

    broadcast('notification:created', {
      notificationId: 'NTF-PRIVATE',
      recipientDiscordId: employee.discordId,
      title: 'Private recipient test',
      message: 'Only the addressed employee receives this.'
    });
    assert.equal((await waitForType(employeeSocket, 'notification:created')).payload.notificationId, 'NTF-PRIVATE');
    await expectNoType(otherSocket, 'notification:created');

    broadcast('notification:created', {
      notificationId: 'NTF-OOS',
      targetRole: 'OOS',
      title: 'OOS only',
      message: 'Restricted notice.'
    });
    assert.equal((await waitForType(oosSocket, 'notification:created')).payload.notificationId, 'NTF-OOS');
    await expectNoType(employeeSocket, 'notification:created');
  });
});
