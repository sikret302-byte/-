// Проверка /health, комнат, состава игроков, состояния техники и чата.
'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const http = require('node:http');
const WebSocket = require('ws');

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(err => err ? reject(err) : resolve(port));
    });
  });
}
function waitMessage(ws, predicate, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('Таймаут ожидания сообщения')); }, timeoutMs);
    const onMessage = raw => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch (_) { return; }
      if (predicate(msg)) { cleanup(); resolve(msg); }
    };
    const onClose = () => { cleanup(); reject(new Error('Соединение закрыто раньше времени')); };
    const cleanup = () => { clearTimeout(timer); ws.off('message', onMessage); ws.off('close', onClose); };
    ws.on('message', onMessage); ws.on('close', onClose);
  });
}
function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let data = ''; res.setEncoding('utf8');
      res.on('data', chunk => data += chunk);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function open(ws) {
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
}
async function waitHealthy(url, child) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Сервер завершился при старте');
    try { const x = await getJson(url + '/health'); if (x.ok) return; } catch (_) {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Сервер не ответил на /health');
}
async function main() {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: require('node:path').join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), MAX_PLAYERS: '8', MAX_CONNECTIONS: '16', ALLOWED_ORIGINS: '' },
    stdio: 'ignore'
  });
  const clients = [];
  try {
    await waitHealthy(base, child);
    const a = new WebSocket(`ws://127.0.0.1:${port}/ws`); clients.push(a); await open(a);
    a.send(JSON.stringify({ type: 'join', name: 'Пилот-А', room: 'TEST' }));
    const wa = await waitMessage(a, m => m.type === 'welcome');
    assert.equal(wa.room, 'TEST'); assert.equal(wa.peers.length, 0);
    const b = new WebSocket(`ws://127.0.0.1:${port}/ws`); clients.push(b); await open(b);
    const peerJoin = waitMessage(a, m => m.type === 'peer_join');
    b.send(JSON.stringify({ type: 'join', name: 'Пилот-Б', room: 'TEST' }));
    const [wb] = await Promise.all([waitMessage(b, m => m.type === 'welcome'), peerJoin]);
    assert.equal(wb.peers.length, 1); assert.equal(wb.peers[0].name, 'Пилот-А');
    const gotState = waitMessage(a, m => m.type === 'peer_state' && m.player.id === wb.id);
    b.send(JSON.stringify({ type: 'state', mode: 'vehicle', p: [12, 340, -56], q: [0, 0.2, 0, 0.98], vehicle: 'heli_h125', heli: true }));
    const state = await gotState;
    assert.equal(state.player.mode, 'vehicle'); assert.equal(state.player.heli, true);
    assert.deepEqual(state.player.p, [12, 340, -56]);
    const chatA = waitMessage(a, m => m.type === 'chat' && m.text === 'Всем привет!');
    const chatB = waitMessage(b, m => m.type === 'chat' && m.text === 'Всем привет!');
    b.send(JSON.stringify({ type: 'chat', text: 'Всем привет!' }));
    await Promise.all([chatA, chatB]);
    const health = await getJson(base + '/health');
    assert.equal(health.ok, true); assert.equal(health.players, 2);
    console.log('OK: health, join, roster, vehicle state and chat.');
  } finally {
    for (const ws of clients) { try { ws.close(); } catch (_) {} }
    child.kill('SIGTERM');
  }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
