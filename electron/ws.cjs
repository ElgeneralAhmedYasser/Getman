// WebSocket client manager (main process). Events are forwarded to the renderer.
const WebSocket = require('ws');

const sockets = new Map();

function connect({ id, url, headers = [], protocols = '', verifySSL = true }, emit) {
  close({ id });
  const hdrs = {};
  for (const h of headers) if (h.enabled !== false && h.key) hdrs[h.key] = h.value ?? '';
  const protos = protocols.split(',').map((s) => s.trim()).filter(Boolean);
  let ws;
  try {
    ws = new WebSocket(url, protos.length ? protos : undefined, { headers: hdrs, rejectUnauthorized: !!verifySSL, handshakeTimeout: 15000 });
  } catch (e) {
    emit({ id, type: 'error', data: e.message, time: Date.now() });
    return false;
  }
  sockets.set(id, ws);
  ws.on('open', () => emit({ id, type: 'open', data: `Connected to ${url}`, time: Date.now() }));
  ws.on('message', (data, isBinary) => emit({ id, type: 'message', data: isBinary ? `[binary ${data.length} bytes] ${Buffer.from(data).toString('base64')}` : data.toString(), time: Date.now() }));
  ws.on('unexpected-response', (_req, res) => emit({ id, type: 'error', data: `Handshake failed: HTTP ${res.statusCode} ${res.statusMessage}`, time: Date.now() }));
  ws.on('error', (e) => emit({ id, type: 'error', data: e.message, time: Date.now() }));
  ws.on('close', (code, reason) => { sockets.delete(id); emit({ id, type: 'close', data: `Disconnected (code ${code}${reason?.length ? ', ' + reason.toString() : ''})`, time: Date.now() }); });
  return true;
}

function send({ id, data }) {
  const ws = sockets.get(id);
  if (!ws || ws.readyState !== WebSocket.OPEN) return { ok: false, error: 'Not connected' };
  ws.send(data);
  return { ok: true };
}

function close({ id }) {
  const ws = sockets.get(id);
  if (ws) { try { ws.close(1000, 'Closed by client'); } catch { ws.terminate(); } sockets.delete(id); }
  return true;
}

function closeAll() { for (const id of [...sockets.keys()]) close({ id }); }

module.exports = { connect, send, close, closeAll };
