const { WebSocketServer } = require('ws');
const jwt = require('jsonwebtoken');
const { loadActorByUserId } = require('../middleware/auth');

let wss = null;

function initWebSocket(server) {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const token = url.searchParams.get('token') || req.headers.authorization?.replace(/^Bearer\s+/i, '');
      if (!token || !process.env.JWT_SECRET) {
        ws.close(1008, 'Authentication required');
        return;
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const actor = loadActorByUserId(decoded.userId);
      if (!actor) {
        ws.close(1008, 'Authentication required');
        return;
      }
      ws.user = actor.user;
      ws.employee = actor.employee;
      ws.permissions = actor.permissions;
    } catch {
      ws.close(1008, 'Authentication required');
      return;
    }

    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.send(JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() }));
  });

  const interval = setInterval(() => {
    if (!wss) return;
    wss.clients.forEach((client) => {
      if (client.isAlive === false) return client.terminate();
      client.isAlive = false;
      client.ping();
    });
  }, 30000);

  wss.on('close', () => clearInterval(interval));
  return wss;
}

function canReceiveNotification(client, payload) {
  const permissions = client.permissions || {};
  const targetRole = payload.targetRole;
  if (targetRole) {
    const rolePermissions = {
      GENERAL: permissions.isEmployee,
      MANAGEMENT: permissions.isManagement,
      EXECUTIVE: permissions.isExecutive,
      OOS: permissions.isOOS,
      FTO: permissions.isFTO
    };
    if (!rolePermissions[String(targetRole).toUpperCase()]) return false;
  }

  const hasRecipient = Boolean(payload.userId || payload.employeeId || payload.recipientDiscordId);
  if (!hasRecipient) return true;

  return Boolean(
    (payload.userId && client.user?.id === payload.userId) ||
    (payload.employeeId && client.employee?.id === payload.employeeId) ||
    (payload.recipientDiscordId && client.user?.discord_id === payload.recipientDiscordId)
  );
}

function isOOSAuditEvent(payload) {
  const actionType = String(payload.actionType || '').toUpperCase();
  return actionType.startsWith('OOS') ||
    actionType.startsWith('DISCIPLINARY') ||
    actionType === 'COMPLAINT_SUBMITTED';
}

function broadcast(eventType, payload = {}, options = {}) {
  if (!wss) return;
  const msg = JSON.stringify({
    type: eventType,
    payload,
    timestamp: new Date().toISOString()
  });
  wss.clients.forEach((client) => {
    if (client.readyState !== 1 || !client.user) return;
    if (options.targetDiscordId && client.user.discord_id !== options.targetDiscordId) return;
    if (eventType.startsWith('oos:') && !client.permissions?.isOOS) return;
    if (eventType.startsWith('fto:') && !client.permissions?.isFTO) return;
    if (eventType === 'audit:created') {
      if (!client.permissions?.isExecutive) return;
      if (isOOSAuditEvent(payload) && !client.permissions?.isOOS) return;
    }
    if (eventType === 'notification:created' && !canReceiveNotification(client, payload)) return;
    client.send(msg);
  });
}

module.exports = {
  initWebSocket,
  broadcast,
  canReceiveNotification
};
