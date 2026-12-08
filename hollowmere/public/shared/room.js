// A Room wraps one GameLogic and speaks the wire protocol.
// The server runs one Room per lobby code; solo play runs one Room inside the page.

import { GameLogic, LEVER_WINDOW_MS } from './logic.js';

export class Room {
  /**
   * @param {object} opts
   * @param {string} opts.code  lobby code
   * @param {boolean} opts.solo single player controls both characters
   * @param {(to: string, msg: object) => void} opts.deliver send to one player id
   */
  constructor({ code, solo = false, deliver, seed }) {
    this.code = code;
    this.deliver = deliver;
    this.logic = new GameLogic({ solo, seed });
    this.ids = new Set();
  }

  get size() {
    return this.ids.size;
  }

  broadcast(msg, except) {
    for (const id of this.ids) if (id !== except) this.deliver(id, msg);
  }

  join(id, name) {
    const r = this.logic.addPlayer(id, name);
    if (r.error) {
      this.deliver(id, { t: 'error', msg: r.error });
      return false;
    }
    this.ids.add(id);
    this.deliver(id, { t: 'joined', code: this.code, id, solo: this.logic.solo });
    this.broadcast({ t: 'lobby', lobby: this.logic.lobbyView() });
    if (this.logic.phase !== 'lobby') this.deliver(id, { t: 'state', s: this.logic.view() });
    return true;
  }

  leave(id) {
    if (!this.ids.has(id)) return;
    this.ids.delete(id);
    this.logic.removePlayer(id);
    this.broadcast({ t: 'peer-left', id });
    this.broadcast({ t: 'lobby', lobby: this.logic.lobbyView() });
  }

  handle(id, m) {
    if (!m || typeof m !== 'object' || !this.ids.has(id)) return;
    const L = this.logic;
    switch (m.t) {
      case 'pick':
        L.pick(id, m.character);
        this.broadcast({ t: 'lobby', lobby: L.lobbyView() });
        break;
      case 'ready':
        L.setReady(id, m.ready);
        if (L.phase === 'lobby' && L.canStart()) {
          L.start();
          this.broadcast({ t: 'lobby', lobby: L.lobbyView() });
          this.broadcast({ t: 'start', s: L.view() });
        } else {
          this.broadcast({ t: 'lobby', lobby: L.lobbyView() });
        }
        break;
      case 'action': {
        const events = L.act(id, m.a);
        for (const e of events) this.broadcast({ t: 'event', e, by: id });
        if (events.length) this.broadcast({ t: 'state', s: L.view() });
        if (m.a && m.a.type === 'lever' && events.some((e) => e.name === 'lever')) {
          // Spring the lever back if the partner does not pull in time.
          const who = m.a.who;
          setTimeout(() => this.handle(id, { t: 'action', a: { type: 'leverRelease', who } }), LEVER_WINDOW_MS + 20);
        }
        break;
      }
      case 'pose':
        if (Array.isArray(m.p) && m.p.length <= 8) this.broadcast({ t: 'pose', id, c: m.c, p: m.p }, id);
        break;
      case 'chat': {
        const text = String(m.text || '').slice(0, 160);
        if (text.trim()) {
          const p = L.players.get(id);
          this.broadcast({ t: 'chat', id, from: p ? p.character || p.name : '?', name: p ? p.name : '?', text });
        }
        break;
      }
      case 'rtc':
        // Voice signalling: offers, answers and ICE candidates pass straight through.
        this.broadcast({ t: 'rtc', id, data: m.data }, id);
        break;
      case 'ptt':
        this.broadcast({ t: 'ptt', id, on: !!m.on }, id);
        break;
      default:
        break;
    }
  }
}
