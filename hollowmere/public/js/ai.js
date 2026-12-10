// Where the companion's understanding comes from, best first:
//   1. the game server, if it has a Claude credential (nothing to set up in the browser);
//   2. a Claude API key you paste in Settings, used straight from this browser;
//   3. nothing: the bot's own phrase parser (parse.js), which needs no network at all.
// Replies stream sentence by sentence, so the voice can start before the answer is finished.

import { askCompanion, cleanContext, cleanReply } from '../shared/companion.js';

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

  /**
   * Returns { say, commands } or null (then the caller falls back to the phrase parser).
   * onSay(sentence) is called for each spoken sentence as soon as it arrives.
   */
  async ask(context, { onSay, signal } = {}) {
    await this.checking;
    const ctx = cleanContext(context);
    if (!ctx || !this.mode) return null;
    try {
      const reply = this.mode === 'server' ? await this.viaServer(ctx, onSay, signal) : await this.viaKey(ctx, onSay, signal);
      this.failures = 0;
      return reply;
    } catch (e) {
      if (signal?.aborted) return null;
      this.failures++;
      console.warn('Companion AI unavailable:', e?.status || '', e?.message || e);
      if (e?.status === 401 || e?.status === 403) this.failures = 3;
      return null;
    }
  }

  async viaServer(ctx, onSay, signal) {
    const r = await fetch('api/companion?stream=1', { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(ctx) });
    if (r.status === 503) {
      this.server = false;
      return this.key ? this.viaKey(ctx, onSay, signal) : null;
    }
    if (!r.ok) throw Object.assign(new Error(`server ${r.status}`), { status: r.status === 502 ? 0 : r.status });
    // One JSON object per line: {"say"} for each sentence, then {"reply"} or {"error"}.
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let reply = null;
    let failed = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (value) buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let m;
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        if (typeof m.say === 'string') onSay?.(m.say);
        if (m.reply !== undefined) reply = m.reply ? cleanReply(m.reply) : null;
        if (m.error) failed = true;
      }
      if (done) break;
    }
    if (failed && !reply) throw Object.assign(new Error('model'), { status: 0 });
    return reply;
  }

  async viaKey(ctx, onSay, signal) {
    if (!this.client) {
      // The SDK is a large file: load it only for players who added a key.
      const { default: Anthropic } = await import('../vendor/anthropic/sdk.js');
      this.client = new Anthropic({ apiKey: this.key, dangerouslyAllowBrowser: true });
    }
    return askCompanion(this.client, ctx, { onSay, signal });
  }
}
