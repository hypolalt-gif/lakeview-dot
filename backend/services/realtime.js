const { WebSocketServer } = require('ws');
const jwt = require('jsonwebtoken');

let wss = null;

function initWebSocket(server) {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const token = url.searchParams.get('token');
      if (token && process.env.JWT_SECRET) {
        try {
          ws.user = jwt.verify(token, process.env.JWT_SECRET);
        } catch {
          ws.user = null;
        }
      }
    } catch {
      ws.user = null;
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

function broadcast(eventType, payload = {}, options = {}) {
  if (!wss) return;
  const msg = JSON.stringify({
    type: eventType,
    payload,
    timestamp: new Date().toISOString()
  });
  wss.clients.forEach((client) => {
    if (client.readyState !== 1) return;
    if (options.publicOnly === false && !client.user) return;
    if (options.targetDiscordId && client.user?.discordId !== options.targetDiscordId) return;
    client.send(msg);
  });
}

module.exports = {
  initWebSocket,
  broadcast
};
