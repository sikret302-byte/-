// Небесный пилот — простой WebSocket-сервер комнат.
// Транспортная физика остаётся на клиентах; сервер ретранслирует состояние игроков и чат.
'use strict';
const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 10000);
const MAX_PLAYERS = Math.max(2, Math.min(64, Number(process.env.MAX_PLAYERS || 32)));
const MAX_CONNECTIONS = Math.max(MAX_PLAYERS, Math.min(1000, Number(process.env.MAX_CONNECTIONS || 256)));
const MAX_MESSAGE = 8192;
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
  if(m.type==='state'){
    const now=Date.now();if(now-ws.lastStateAt<35)return;ws.lastStateAt=now;
    const mode=['lobby','foot','vehicle'].includes(m.mode)?m.mode:'lobby';
    let p=[0,0,0],q=[0,0,0,1];
    if(mode!=='lobby'){
      if(!validVector(m.p,3)||!validVector(m.q,4))return;
      p=m.p.map((v,i)=>Math.max(i===1?0:-24000,Math.min(24000,v)));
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
