// Where the companion's understanding comes from, best first:
//   1. the game server, if it has a Claude credential (nothing to set up in the browser);
//   2. a Claude API key you paste in Settings, used straight from this browser;
//   3. nothing: the bot's own phrase parser (parse.js), which needs no network at all.

import { askCompanion, cleanContext } from '../shared/companion.js';

const KEY = 'hollowmere.aiKey';

export class CompanionAI {
  constructor() {
    this.server = null; // null: not asked yet; then true or false
    this.client = null;
    this.failures = 0;
    this.checking = this.check();
  }

  get key() {
    try {
      return localStorage.getItem(KEY) || '';
    } catch {
      return '';
    }
  }

  set key(v) {
    try {
      if (v) localStorage.setItem(KEY, v.trim());
      else localStorage.removeItem(KEY);
    } catch {}
    this.client = null;
    this.failures = 0;
  }

  async check() {
    try {
      const r = await fetch('api/companion', { cache: 'no-store' });
      this.server = r.ok && (await r.json()).ai === true;
    } catch {
      this.server = false;
    }
    return this.server;
  }

  /** 'server', 'key' or null: how the companion will understand you right now. */
  get mode() {
    if (this.failures >= 3) return null;
    if (this.server) return 'server';
    if (this.key) return 'key';
    return null;
  }

  /** Returns { say, command } or null (then the caller falls back to the phrase parser). */
  async ask(context) {
    await this.checking;
    const ctx = cleanContext(context);
    if (!ctx || !this.mode) return null;
    try {
      const reply = this.mode === 'server' ? await this.viaServer(ctx) : await this.viaKey(ctx);
      this.failures = 0;
      return reply;
    } catch (e) {
      this.failures++;
      console.warn('Companion AI unavailable:', e?.status || '', e?.message || e);
      if (e?.status === 401 || e?.status === 403) this.failures = 3;
      return null;
    }
  }

  async viaServer(ctx) {
    const r = await fetch('api/companion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ctx) });
    if (r.status === 503) {
      this.server = false;
      return this.key ? this.viaKey(ctx) : null;
    }
    if (!r.ok) throw Object.assign(new Error(`server ${r.status}`), { status: r.status === 502 ? 0 : r.status });
    return (await r.json()).reply || null;
  }

  async viaKey(ctx) {
    if (!this.client) {
      // The SDK is a large file: load it only for players who added a key.
      const { default: Anthropic } = await import('../vendor/anthropic/sdk.js');
      this.client = new Anthropic({ apiKey: this.key, dangerouslyAllowBrowser: true });
    }
    return askCompanion(this.client, ctx);
  }
}
