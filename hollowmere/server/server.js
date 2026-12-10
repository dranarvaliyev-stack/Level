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
import { askCompanion, cleanContext, COMPANION_MODEL } from '../public/shared/companion.js';
import { tts, stt, speakable, PROVIDERS } from '../public/shared/voicecloud.js';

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

// ---------- the companion's mind (optional) ----------
// With a Claude credential on this machine (ANTHROPIC_API_KEY, or `ant auth login`), the bot
// companion understands free speech and holds a real conversation. Without one, it falls back
// to its own phrase parser.

const AI_MODEL = process.env.HOLLOWMERE_MODEL || COMPANION_MODEL;
const AI_EFFORT = process.env.HOLLOWMERE_EFFORT || 'low';
let ai = null;
if (process.env.HOLLOWMERE_AI !== 'off' && (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || fs.existsSync(path.join(os.homedir(), '.config', 'anthropic')))) {
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    ai = new Anthropic();
  } catch (e) {
    console.warn(`Companion AI off: ${e.message}`);
  }
}

// ---------- the companion's voice and ears (optional) ----------
// ElevenLabs (ELEVENLABS_API_KEY) or Fish Audio (FISH_API_KEY) give every character a real
// human voice and turn your speech into words on any browser. HOLLOWMERE_VOICE picks one when
// both are set; "off" turns them off.

const voiceKeys = { elevenlabs: process.env.ELEVENLABS_API_KEY || process.env.XI_API_KEY || '', fish: process.env.FISH_API_KEY || process.env.FISH_AUDIO_API_KEY || '' };
const wanted = (process.env.HOLLOWMERE_VOICE || '').toLowerCase();
let voiceProvider = wanted === 'off' ? null : PROVIDERS.includes(wanted) && voiceKeys[wanted] ? wanted : PROVIDERS.find((p) => voiceKeys[p]) || null;
const voiceIds = { mira: process.env.HOLLOWMERE_VOICE_MIRA, theo: process.env.HOLLOWMERE_VOICE_THEO, elias: process.env.HOLLOWMERE_VOICE_ELIAS };
for (const k of Object.keys(voiceIds)) if (!voiceIds[k]) delete voiceIds[k];
const voiceBase = { elevenlabs: process.env.ELEVENLABS_BASE_URL || '', fish: process.env.FISH_BASE_URL || '' };

// Light limits, so a public server cannot be used as a free model or voice endpoint.
const usage = new Map(); // ip|kind -> [{ t, n }]
function allow(req, kind, n, perMinute) {
  const key = `${req.socket.remoteAddress || '?'}|${kind}`;
  const now = Date.now();
  const recent = (usage.get(key) || []).filter((u) => now - u.t < 60000);
  const used = recent.reduce((a, u) => a + u.n, 0);
  if (used + n > perMinute) return false;
  recent.push({ t: now, n });
  usage.set(key, recent);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of usage) if (!v.some((u) => now - u.t < 60000)) usage.delete(k);
}, 60000).unref();

const json = (res, code, body) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));

function readBody(req, limit, binary = false) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('too big'), { status: 413 }));
        req.destroy();
        return;
      }
      parts.push(c);
    });
    req.on('end', () => {
      const buf = Buffer.concat(parts);
      resolve(binary ? buf : buf.toString('utf8'));
    });
    req.on('error', reject);
  });
}

async function companion(req, res, stream) {
  if (req.method === 'GET') return json(res, 200, { ai: !!ai });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  if (!ai) return json(res, 503, { error: 'off' });
  if (!allow(req, 'ai', 1, 40)) return json(res, 429, { error: 'slow down' });
  let ctx = null;
  try {
    ctx = cleanContext(JSON.parse(await readBody(req, 40000)));
  } catch {}
  if (!ctx) return json(res, 400, { error: 'context' });
  const abort = new AbortController();
  res.on('close', () => !res.writableEnded && abort.abort());
  if (!stream) {
    try {
      json(res, 200, { reply: await askCompanion(ai, ctx, { model: AI_MODEL, effort: AI_EFFORT, signal: abort.signal }) });
    } catch (e) {
      aiFailed(e);
      if (!res.headersSent) json(res, 502, { error: 'model' });
    }
    return;
  }
  // Streaming: one JSON object per line. {"say": "..."} for each sentence, then {"reply": ...}.
  res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  try {
    const reply = await askCompanion(ai, ctx, { model: AI_MODEL, effort: AI_EFFORT, signal: abort.signal, onSay: (s) => res.write(JSON.stringify({ say: s }) + '\n') });
    res.end(JSON.stringify({ reply }) + '\n');
  } catch (e) {
    aiFailed(e);
    res.end(JSON.stringify({ error: 'model' }) + '\n');
  }
}

function aiFailed(e) {
  if (e?.name === 'AbortError' || e?.name === 'APIUserAbortError') return;
  if (e?.status === 401 || e?.status === 403) ai = null; // a bad credential: stop trying
  console.warn(`Companion AI: ${e?.status || ''} ${e?.message || e}`);
}

async function speech(req, res) {
  if (!voiceProvider) return json(res, 503, { error: 'off' });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  let body;
  try {
    body = JSON.parse(await readBody(req, 8000));
  } catch {
    return json(res, 400, { error: 'body' });
  }
  const who = ['mira', 'theo', 'elias'].includes(body?.who) ? body.who : 'mira';
  const text = speakable(body?.text);
  if (!text) return json(res, 400, { error: 'text' });
  if (!allow(req, 'tts', text.length, 6000)) return json(res, 429, { error: 'slow down' });
  const abort = new AbortController();
  res.on('close', () => !res.writableEnded && abort.abort());
  try {
    const r = await tts({ provider: voiceProvider, key: voiceKeys[voiceProvider], who, text, prev: String(body.prev || ''), voices: voiceIds, base: voiceBase[voiceProvider], signal: abort.signal });
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' });
    for await (const chunk of r.body) res.write(chunk);
    res.end();
  } catch (e) {
    voiceFailed(e);
    if (!res.headersSent) json(res, 502, { error: 'voice', status: e?.status || 0 });
    else res.end();
  }
}

async function hearing(req, res) {
  if (!voiceProvider) return json(res, 503, { error: 'off' });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  let audio;
  try {
    audio = await readBody(req, 3_000_000, true);
  } catch (e) {
    return json(res, e.status || 400, { error: 'audio' });
  }
  if (audio.length < 1000) return json(res, 200, { text: '' });
  if (!allow(req, 'stt', 1, 40)) return json(res, 429, { error: 'slow down' });
  const lang = String(new URL(req.url, 'http://x').searchParams.get('lang') || '').slice(0, 8);
  try {
    const text = await stt({ provider: voiceProvider, key: voiceKeys[voiceProvider], audio: new Blob([audio], { type: req.headers['content-type'] || 'audio/wav' }), lang, base: voiceBase[voiceProvider] });
    json(res, 200, { text });
  } catch (e) {
    voiceFailed(e);
    json(res, 502, { error: 'stt', status: e?.status || 0 });
  }
}

function voiceFailed(e) {
  if (e?.name === 'AbortError') return;
  console.warn(`Voice (${voiceProvider}): ${e?.message || e}`);
  // A key the provider refuses will not start working by itself: fall back to browser voices.
  if (e?.status === 401) voiceProvider = null;
}

const server = http.createServer((req, res) => {
  const route = (req.url || '').split('?')[0];
  if (route === '/api/companion') return companion(req, res, /[?&]stream=1/.test(req.url));
  if (route === '/api/voice') return json(res, 200, { ai: !!ai, voice: voiceProvider });
  if (route === '/api/tts') return speech(req, res);
  if (route === '/api/stt') return hearing(req, res);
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
  console.log(ai ? `\n  The companion understands free speech (${AI_MODEL}).` : '\n  Companion AI off: set ANTHROPIC_API_KEY (or run `ant auth login`) for free speech.');
  console.log(voiceProvider ? `  Voices and speech recognition: ${voiceProvider === 'fish' ? 'Fish Audio' : 'ElevenLabs'}.` : '  Real voices off: set ELEVENLABS_API_KEY or FISH_API_KEY for recorded human voices.');
  console.log('');
});
