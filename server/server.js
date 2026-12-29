// Небесный пилот — простой WebSocket-сервер комнат.
// Транспортная физика остаётся на клиентах; сервер ретранслирует состояние игроков и чат.
'use strict';
const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const crypto = require('crypto');
let savePool = null;
let saveDbReady = Promise.resolve(false);
if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  savePool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 7000 });
  savePool.on('error', err => console.error('Cloud-save database pool error:', err.message));
  saveDbReady = savePool.query(`CREATE TABLE IF NOT EXISTS sky_player_saves (
    save_id VARCHAR(64) PRIMARY KEY,
    save_data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).then(() => { console.log('Cloud-save database is ready'); return true; })
    .catch(err => { console.error('Cloud-save database initialization failed:', err.message); return false; });
} else {
  console.warn('DATABASE_URL is not set; cloud saves are disabled (local browser saves remain available).');
}

const PORT = Number(process.env.PORT || 10000);
const MAX_PLAYERS = Math.max(2, Math.min(64, Number(process.env.MAX_PLAYERS || 32)));
const MAX_CONNECTIONS = Math.max(MAX_PLAYERS, Math.min(1000, Number(process.env.MAX_CONNECTIONS || 256)));
const MAX_MESSAGE = 64 * 1024;
const rooms = new Map();
const clients = new Set();
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(302, { location: 'https://nebesnyi-pilot-game.onrender.com/', 'cache-control': 'no-store' });
    res.end(); return;
  }
  if (req.url === '/health') {
    const stats = [...rooms.entries()].map(([name, room]) => ({ room: name, players: room.size }));
    const body = JSON.stringify({ ok: true, service: 'nebesnyi-pilot-online', rooms: stats, players: clients.size, maxPlayersPerRoom: MAX_PLAYERS, maxConnections: MAX_CONNECTIONS });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body); return;
  }
  if (req.url === '/ws') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end('<!doctype html><meta charset="utf-8"><title>Небесный пилот — онлайн</title><h2>Это технический адрес мультиплеера.</h2><p>Откройте игру: <a href="https://nebesnyi-pilot-game.onrender.com/">Небесный пилот</a></p>');
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Not found');
});
server.headersTimeout = 10000;
server.requestTimeout = 10000;
server.keepAliveTimeout = 5000;
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE, perMessageDeflate: false });

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname !== '/ws') { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); socket.destroy(); return; }
  if (clients.size >= MAX_CONNECTIONS) {
    socket.write('HTTP/1.1 503 Service Unavailable\r\nRetry-After: 10\r\n\r\n'); socket.destroy(); return;
  }
  const origin = req.headers.origin;
  if (allowedOrigins.length && (!origin || !allowedOrigins.includes(origin))) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return;
  }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});
function safeSend(ws, obj) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); }
function roomFor(name) { let room=rooms.get(name); if(!room){room=new Map();rooms.set(name,room);} return room; }
function broadcast(room, except, obj) { const payload=JSON.stringify(obj); for(const ws of room.values()) if(ws!==except&&ws.readyState===WebSocket.OPEN) ws.send(payload); }
function cleanText(value, max) { return String(value || '').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max); }
function validVector(v,n) { return Array.isArray(v)&&v.length===n&&v.every(x=>typeof x==='number'&&Number.isFinite(x)); }
function normalizeSaveBundle(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !input.data || typeof input.data !== 'object') return null;
  const data = {};
  for (const key of ['cfg', 'records', 'hangar']) {
    if (Object.prototype.hasOwnProperty.call(input.data, key)) data[key] = input.data[key];
  }
  const bundle = { version: 2, updatedAt: new Date().toISOString(), data };
  const encoded = JSON.stringify(bundle);
  if (Buffer.byteLength(encoded, 'utf8') > 48000) return null;
  return bundle;
}
function leave(ws) {
  const p=ws.player; if(!p)return;
  const room=rooms.get(p.room);
  if(room){room.delete(p.id);broadcast(room,ws,{type:'peer_leave',id:p.id,name:p.name});if(room.size===0)rooms.delete(p.room);}
  ws.player=null;
}
function handle(ws, raw) {
  let m; try { m=JSON.parse(raw.toString()); } catch (_) { safeSend(ws,{type:'error',message:'Некорректный JSON.'});return; }
  if(!m||typeof m!=='object')return;
  if(m.type==='join'){
    if(ws.player){safeSend(ws,{type:'error',message:'Это соединение уже вошло в комнату.'});return;}
    const name=cleanText(m.name,18)||'Пилот';
    const roomName=(cleanText(m.room,20).toUpperCase().replace(/[^A-Z0-9_-]/g,'')||'NEBO-1');
    const room=roomFor(roomName);
    if(room.size>=MAX_PLAYERS){if(room.size===0)rooms.delete(roomName);safeSend(ws,{type:'room_full'});ws.close(1008,'Room full');return;}
    const id=crypto.randomUUID();
    const player={id,name,room:roomName,state:{mode:'lobby',p:[0,0,0],q:[0,0,0,1],vehicle:'',heli:false}};
    ws.player=player;ws.lastStateAt=0;ws.lastChatAt=0;ws.isAlive=true;room.set(id,ws);clients.add(ws);
    const peers=[...room.values()].filter(other=>other!==ws&&other.player).map(other=>({id:other.player.id,name:other.player.name,state:other.player.state}));
    safeSend(ws,{type:'welcome',id,room:roomName,peers});
    broadcast(room,ws,{type:'peer_join',player:{id,name}});
    return;
  }
  if(m.type==='ping'){safeSend(ws,{type:'pong',at:Date.now()});return;}
  const player=ws.player;if(!player){safeSend(ws,{type:'error',message:'Сначала подключись к комнате.'});return;}
  const room=rooms.get(player.room);if(!room)return;
  if (m.type === 'load_save') {
    const token = String(m.token || '');
    if (!/^[a-f0-9]{64}$/.test(token)) { safeSend(ws,{type:'save_error',message:'Неверный ключ сохранения.'}); return; }
    ws.saveToken = token;
    if (!savePool) { safeSend(ws,{type:'save_error',message:'Облачная база ещё не подключена.'}); return; }
    saveDbReady.then(async ready => {
      if (!ready) throw new Error('База сохранений пока не готова.');
      const result = await savePool.query('SELECT save_data FROM sky_player_saves WHERE save_id = $1',[token]);
      safeSend(ws,{type:'save_loaded',data:result.rows[0] ? result.rows[0].save_data : null});
    }).catch(err => { console.error('Cloud-save load failed:',err.message); safeSend(ws,{type:'save_error',message:'Не удалось загрузить прогресс.'}); });
    return;
  }
  if (m.type === 'save_write') {
    const token = String(m.token || '');
    if (!ws.saveToken || token !== ws.saveToken || !/^[a-f0-9]{64}$/.test(token)) { safeSend(ws,{type:'save_error',message:'Ключ сохранения не подтверждён.'}); return; }
    const now = Date.now();
    if (now - (ws.lastCloudSaveAt || 0) < 700) return;
    ws.lastCloudSaveAt = now;
    if (!savePool) { safeSend(ws,{type:'save_error',message:'Облачная база ещё не подключена.'}); return; }
    const bundle = normalizeSaveBundle(m.data);
    if (!bundle) { safeSend(ws,{type:'save_error',message:'Сохранение слишком большое или повреждено.'}); return; }
    saveDbReady.then(async ready => {
      if (!ready) throw new Error('База сохранений пока не готова.');
      await savePool.query(
        'INSERT INTO sky_player_saves (save_id,save_data,updated_at) VALUES ($1,$2::jsonb,NOW()) ON CONFLICT (save_id) DO UPDATE SET save_data=EXCLUDED.save_data,updated_at=NOW()',
        [token,JSON.stringify(bundle)]
      );
      safeSend(ws,{type:'save_saved',updatedAt:bundle.updatedAt});
    }).catch(err => { console.error('Cloud-save write failed:',err.message); safeSend(ws,{type:'save_error',message:'Не удалось записать прогресс.'}); });
    return;
  }
  if(m.type==='emote') {
    const now=Date.now(); if(now-(ws.lastEmoteAt||0)<900)return; ws.lastEmoteAt=now;
    const emote=String(m.emote||'');
    if(!['👋','😎','😂','🚀','🫡'].includes(emote))return;
    broadcast(room,null,{type:'emote',id:player.id,name:player.name,emote});
    return;
  }
  if(m.type==='room_fun') {
    const now=Date.now(); if(now-(ws.lastFunAt||0)<2500)return; ws.lastFunAt=now;
    const announcements={
      race: '🏁 '+player.name+' объявил воздушную гонку! Кто первый к взлётной полосе?',
      show: '🎆 '+player.name+' запускает небесный салют! Смотрите вверх!',
      formation: '✈ '+player.name+' собирает пилотов на совместное авиашоу!'
    };
    const text=announcements[String(m.action||'')];
    if(text) broadcast(room,null,{type:'room_fun',id:player.id,name:player.name,text});
    return;
  }
  if(m.type==='state'){
    const now=Date.now();if(now-ws.lastStateAt<35)return;ws.lastStateAt=now;
    const mode=['lobby','foot','vehicle'].includes(m.mode)?m.mode:'lobby';
    let p=[0,0,0],q=[0,0,0,1];
    if(mode!=='lobby'){
      if(!validVector(m.p,3)||!validVector(m.q,4))return;
      p=m.p.map((v,i)=>Math.max(i===1?0:-1000000,Math.min(1000000,v)));
      q=m.q.slice();const len=Math.hypot(...q);if(len<0.0001)return;q=q.map(v=>v/len);
    }
    player.state={mode,p,q,vehicle:cleanText(m.vehicle,32),heli:!!m.heli};
    broadcast(room,ws,{type:'peer_state',player:{id:player.id,name:player.name,...player.state}});
    return;
  }
  if(m.type==='chat'){
    const now=Date.now();if(now-ws.lastChatAt<850)return;ws.lastChatAt=now;
    const text=cleanText(m.text,220);if(!text)return;
    broadcast(room,ws,{type:'chat',id:player.id,name:player.name,text,at:now});
    safeSend(ws,{type:'chat',id:player.id,name:player.name,text,at:now});
  }
}

wss.on('connection',(ws)=>{
  ws.isAlive=true;clients.add(ws);
  ws.on('pong',()=>{ws.isAlive=true;});
  ws.on('message',(raw,isBinary)=>{
    if (isBinary) { safeSend(ws,{type:'error',message:'Бинарные сообщения не поддерживаются.'}); return; }
    handle(ws,raw);
  });
  ws.on('close',()=>{leave(ws);clients.delete(ws);});
  ws.on('error',()=>{leave(ws);clients.delete(ws);});
});
const heartbeat=setInterval(()=>{
  for(const ws of wss.clients){if(ws.isAlive===false){leave(ws);clients.delete(ws);ws.terminate();continue;}ws.isAlive=false;ws.ping();}
},25000);
server.listen(PORT,'0.0.0.0',()=>console.log(`Небесный пилот online server listening on ${PORT}; max ${MAX_PLAYERS} players per room; max ${MAX_CONNECTIONS} connections`));
function shutdown(){clearInterval(heartbeat);for(const ws of wss.clients)ws.close(1001,'Server shutting down');server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),8000).unref();}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
