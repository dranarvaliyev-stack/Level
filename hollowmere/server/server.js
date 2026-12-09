// Hollowmere server: serves the game and relays co-op sessions over WebSocket.
//   npm start            -> http://localhost:3000
//   PORT=8080 npm start  -> another port

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room } from '../public/shared/room.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const PUBLIC = path.join(root, 'public');
const PORT = Number(process.env.PORT) || 3000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
};

function resolveFile(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  const base = PUBLIC;
  if (p.endsWith('/')) p += 'index.html';
  const full = path.normalize(path.join(base, p));
  if (!full.startsWith(base + path.sep) && full !== base) return null;
  return full;
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, hollowmere: true, rooms: rooms.size }));
    return;
  }
  const file = resolveFile(req.url || '/');
  if (!file) {
    res.writeHead(403).end();
    return;
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': /[\\/](vendor|assets)[\\/]/.test(file) ? 'public, max-age=86400' : 'no-cache',
      // Tells the page, with no extra request, that this server can run games (see net.js).
      'server-timing': 'hollowmere',
      'timing-allow-origin': '*',
    });
    fs.createReadStream(file).pipe(res);
  });
});

// ---------- rooms ----------

const rooms = new Map(); // code -> Room
const sockets = new Map(); // id -> { ws, room }
let nextId = 1;

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() {
  for (let tries = 0; tries < 1000; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_LETTERS[(Math.random() * CODE_LETTERS.length) | 0];
    if (!rooms.has(c)) return c;
  }
  throw new Error('No free room codes');
}

function deliver(id, msg) {
  const s = sockets.get(id);
  if (s && s.ws.readyState === 1) s.ws.send(JSON.stringify(msg));
}

function leaveRoom(id) {
  const s = sockets.get(id);
  if (!s || !s.room) return;
  const room = s.room;
  room.leave(id);
  s.room = null;
  if (room.size === 0) rooms.delete(room.code);
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

wss.on('connection', (ws) => {
  const id = 'p' + nextId++;
  sockets.set(id, { ws, room: null });
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const s = sockets.get(id);
    if (!s) return;
    if (m.t === 'create') {
      leaveRoom(id);
      const code = newCode();
      const room = new Room({ code, deliver });
      rooms.set(code, room);
      if (room.join(id, m.name)) s.room = room;
      return;
    }
    if (m.t === 'join') {
      const code = String(m.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) {
        deliver(id, { t: 'error', msg: `No house answers to the code ${code || '----'}.` });
        return;
      }
      leaveRoom(id);
      if (room.join(id, m.name)) s.room = room;
      return;
    }
    if (m.t === 'leave') {
      leaveRoom(id);
      return;
    }
    if (m.t === 'ping') {
      deliver(id, { t: 'pong', at: m.at });
      return;
    }
    if (s.room) s.room.handle(id, m);
  });

  ws.on('close', () => {
    leaveRoom(id);
    sockets.delete(id);
  });
});

// Drop connections that stop answering.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000).unref();

server.listen(PORT, () => {
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${PORT}`);
  console.log(`\n  Hollowmere is open.\n\n  On this computer:  http://localhost:${PORT}`);
  for (const u of lan) console.log(`  On your network:   ${u}`);
  console.log('');
});
