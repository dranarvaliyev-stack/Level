// Transports. Online play talks to the server over WebSocket; solo play runs a Room in the page.
// Both deliver the same messages, so the game code does not care which one it has.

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

export class OnlineNet extends Emitter {
  constructor(url) {
    super();
    this.url = url || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    this.online = true;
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
        reject(new Error('Could not reach the Hollowmere server. Is it running?'));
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

export class LocalNet extends Emitter {
  constructor() {
    super();
    this.online = false;
    this.id = 'solo';
    this.room = new Room({
      code: 'SOLO',
      solo: true,
      deliver: (to, msg) => queueMicrotask(() => this.emit(JSON.parse(JSON.stringify(msg)))),
    });
  }

  connect() {
    return Promise.resolve();
  }

  send(m) {
    if (m.t === 'create' || m.t === 'join') {
      this.room.join(this.id, m.name);
      return;
    }
    this.room.handle(this.id, m);
  }

  close() {}
}
