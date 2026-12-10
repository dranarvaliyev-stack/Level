// Transports. They all deliver the same messages, so the game code does not care which one it has.
//
//   OnlineNet  WebSocket to the Node server (npm start), which runs the Room.
//   PeerNet    Peer to peer for static hosting (GitHub Pages and the like): the host's browser runs
//              the Room and the guest talks to it over a WebRTC data channel. PeerJS's public broker
//              only introduces the two browsers; game traffic and voice go directly between them.
//   BotNet     Everything in this page: a Room with you and a bot companion as the second player.

import { Room } from '../shared/room.js';

class Emitter {
  constructor() {
    this.handlers = new Set();
  }
  on(fn) {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }
  emit(m) {
    for (const h of this.handlers) h(m);
  }
}

const clone = (m) => JSON.parse(JSON.stringify(m));

export class OnlineNet extends Emitter {
  constructor(url) {
    super();
    this.url = url || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${location.pathname.replace(/[^/]*$/, '')}ws`;
    this.online = true;
    this.kind = 'server';
    this.id = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = (this.ws = new WebSocket(this.url));
      const timer = setTimeout(() => reject(new Error('The house did not answer (connection timed out).')), 8000);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Could not reach the Hollowmere server.'));
      };
      ws.onclose = () => this.emit({ t: 'disconnected' });
      ws.onmessage = (ev) => {
        let m;
        try {
          m = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (m.t === 'joined') this.id = m.id;
        this.emit(m);
      };
      this.ping = setInterval(() => this.send({ t: 'ping', at: performance.now() }), 5000);
    });
  }

  send(m) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  close() {
    clearInterval(this.ping);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
    }
  }
}

/** Is the page served by the Hollowmere Node server (which has /health), or by a static host? */
export async function hasServer() {
  // The Node server marks its pages with a Server-Timing entry, so a static host (where the
  // health check would only log a 404) is recognised without a request.
  const nav = performance.getEntriesByType?.('navigation')?.[0];
  if (nav && Array.isArray(nav.serverTiming)) {
    if (nav.serverTiming.some((e) => e.name === 'hollowmere')) return true;
    if (location.protocol !== 'file:') return false;
  }
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2500);
    const res = await fetch(new URL('health', location.href), { cache: 'no-store', signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const j = await res.json();
    return !!(j && j.hollowmere);
  } catch {
    return false;
  }
}

// ---------- peer to peer ----------

const PEER_PREFIX = 'hollowmere-v2-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

let peerLib = null;
function loadPeerJS() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (peerLib) return peerLib;
  peerLib = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('vendor/peerjs/peerjs.min.js', document.baseURI).href;
    s.onload = () => (window.Peer ? resolve(window.Peer) : reject(new Error('PeerJS did not load.')));
    s.onerror = () => reject(new Error('Could not load the networking library.'));
    document.head.append(s);
  });
  return peerLib;
}

/** Broker options. ?peer=host:port/path points at a self-hosted PeerServer (used by the tests). */
function peerOptions() {
  const q = new URLSearchParams(location.search).get('peer');
  const opts = { debug: 0 };
  if (q) {
    const m = /^([^:/]+)(?::(\d+))?(\/.*)?$/.exec(q);
    if (m) {
      opts.host = m[1];
      opts.port = +(m[2] || 443);
      opts.path = m[3] || '/';
      opts.secure = opts.port === 443;
    }
  }
  return opts;
}

const PEER_ERRORS = {
  'peer-unavailable': (code) => `No house answers to the code ${code}. Check it with your friend, and make sure their game is still on the invite screen.`,
  network: () => 'Lost touch with the matchmaking server. Check your internet connection.',
  'server-error': () => 'The matchmaking server is not answering. Try again in a minute.',
  'socket-error': () => 'Could not reach the matchmaking server. Check your internet connection.',
  'browser-incompatible': () => 'This browser cannot do peer-to-peer play. Try a current Chrome, Edge, Firefox or Safari.',
  'webrtc': () => 'The connection between your browsers failed. A strict firewall or VPN may be blocking it.',
  embedded: () => 'Playing with a friend does not work inside this embedded preview, which blocks connections between browsers. Open the game at its own web address to play together, or play with the companion here.',
};
const FRAMED = (() => {
  try {
    return window.top !== window;
  } catch {
    return true;
  }
})();

export class PeerNet extends Emitter {
  constructor() {
    super();
    this.online = true;
    this.kind = 'peer';
    this.id = null;
    this.peer = null;
    this.room = null; // host only
    this.conns = new Map(); // host: playerId -> DataConnection
    this.conn = null; // guest: connection to the host
    this.closed = false;
    this.seen = new Map(); // peer -> last time we heard from it
  }

  async connect() {
    if (typeof RTCPeerConnection === 'undefined') throw new Error(PEER_ERRORS[FRAMED ? 'embedded' : 'browser-incompatible']());
    this.Peer = await loadPeerJS();
    // Closing the tab: tell the other side now rather than letting it time out.
    this.onHide = () => this.close();
    addEventListener('pagehide', this.onHide);
    // Heartbeats both ways. A side that says nothing for 30 s has gone (a closed tab says so
    // at once through pagehide; the long wait is for slow machines and background tabs).
    this.beat = setInterval(() => {
      const now = performance.now();
      if (this.room) {
        for (const [pid, c] of this.conns) {
          if (c.open) c.send({ t: 'hb' });
          if (now - (this.seen.get(pid) ?? now) > 30000) {
            this.conns.delete(pid);
            c.close();
            this.room.leave(pid);
          }
        }
      } else if (this.conn && this.conn.open) {
        this.conn.send({ t: 'hb' });
        if (now - (this.seen.get('host') ?? now) > 30000 && !this.closed) {
          this.closed = true;
          this.emit({ t: 'disconnected' });
        }
      }
    }, 2000);
  }

  send(m) {
    if (m.t === 'create') return this.host(m.name);
    if (m.t === 'join') return this.join(m.code, m.name);
    if (m.t === 'leave' || m.t === 'ping') return;
    if (this.room) this.room.handle(this.id, m);
    else if (this.conn && this.conn.open) this.conn.send(m);
  }

  fail(type, code) {
    // Embedded previews (an iframe with a strict sandbox) block the matchmaking socket and WebRTC.
    if (FRAMED && type !== 'peer-unavailable') type = 'embedded';
    const f = PEER_ERRORS[type] || (() => 'Something went wrong with the connection.');
    this.emit({ t: 'error', msg: f(code) });
  }

  // Host: claim a peer id made from a fresh code, then run the Room here.
  host(name, tries = 0) {
    const code = Array.from({ length: 4 }, () => LETTERS[(Math.random() * LETTERS.length) | 0]).join('');
    const peer = (this.peer = new this.Peer(PEER_PREFIX + code, peerOptions()));
    peer.on('open', () => {
      this.id = 'host';
      this.room = new Room({
        code,
        deliver: (to, msg) => {
          if (to === this.id) queueMicrotask(() => this.emit(clone(msg)));
          else {
            const c = this.conns.get(to);
            if (c && c.open) c.send(msg);
          }
        },
      });
      this.room.join(this.id, name);
    });
    peer.on('connection', (conn) => {
      const pid = `p-${conn.peer.slice(-8)}`;
      conn.on('open', () => {
        if (this.room.size >= 2) {
          conn.send({ t: 'error', msg: 'This house already has two guests.' });
          setTimeout(() => conn.close(), 300);
          return;
        }
        this.conns.set(pid, conn);
        this.seen.set(pid, performance.now());
        this.room.join(pid, (conn.metadata && conn.metadata.name) || 'Guest');
      });
      conn.on('data', (m) => {
        this.seen.set(pid, performance.now());
        if (m && typeof m === 'object' && m.t !== 'create' && m.t !== 'join' && m.t !== 'hb') this.room?.handle(pid, m);
      });
      conn.on('close', () => {
        if (this.conns.get(pid) === conn) {
          this.conns.delete(pid);
          this.room?.leave(pid);
        }
      });
    });
    peer.on('disconnected', () => {
      // Lost the broker: the game link still works; try to get back for new joins.
      if (!this.closed && !peer.destroyed) setTimeout(() => peer.reconnect(), 1500);
    });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && tries < 4 && !this.room) {
        peer.destroy();
        this.host(name, tries + 1);
        return;
      }
      if (!this.room) this.fail(err.type);
    });
  }

  // Guest: connect to the host's peer id; the host's Room answers with 'joined'.
  join(code, name) {
    const peer = (this.peer = new this.Peer(peerOptions()));
    let opened = false;
    const timer = setTimeout(() => {
      if (!opened) this.fail('peer-unavailable', code);
    }, 15000);
    peer.on('open', () => {
      const conn = (this.conn = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json', metadata: { name } }));
      conn.on('open', () => {
        opened = true;
        this.seen.set('host', performance.now());
        clearTimeout(timer);
      });
      conn.on('data', (m) => {
        this.seen.set('host', performance.now());
        if (!m || typeof m !== 'object' || m.t === 'hb') return;
        if (m.t === 'joined') this.id = m.id;
        this.emit(m);
      });
      conn.on('close', () => {
        if (!this.closed) this.emit({ t: 'disconnected' });
      });
    });
    peer.on('error', (err) => {
      clearTimeout(timer);
      if (!opened) this.fail(err.type, code);
      else if (err.type === 'network' || err.type === 'webrtc') this.emit({ t: 'disconnected' });
    });
  }

  close() {
    this.closed = true;
    clearInterval(this.beat);
    if (this.onHide) removeEventListener('pagehide', this.onHide);
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    this.conn?.close();
    this.peer?.destroy();
  }
}

// ---------- you and the bot ----------

export class BotNet extends Emitter {
  constructor() {
    super();
    this.online = false;
    this.kind = 'bot';
    this.id = 'you';
    this.botId = 'bot';
    this.brain = null;
    this.room = new Room({
      code: 'BOT',
      deliver: (to, msg) => {
        const m = clone(msg);
        if (to === this.id) queueMicrotask(() => this.emit(m));
        else if (to === this.botId) queueMicrotask(() => this.brain?.receive(m));
      },
    });
  }

  connect() {
    return Promise.resolve();
  }

  /** The bot is a second player in the Room; its brain sends through here. */
  attach(brain) {
    this.brain = brain;
    brain.send = (m) => queueMicrotask(() => this.room.handle(this.botId, m));
    // Things the bot shows only on your screen, like the radio reply buttons.
    brain.local = (m) => queueMicrotask(() => this.emit(m));
  }

  send(m) {
    if (m.t === 'create' || m.t === 'join') {
      this.room.join(this.id, m.name);
      this.room.join(this.botId, 'Companion');
      return;
    }
    if (m.t === 'leave' || m.t === 'ping') return;
    this.room.handle(this.id, m);
  }

  close() {
    this.brain?.stop();
  }
}
