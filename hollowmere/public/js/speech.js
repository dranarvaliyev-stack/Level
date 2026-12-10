// Talking to the companion out loud.
//   Your voice to words: ElevenLabs or Fish Audio when available (any browser), else the
//   browser's own speech recognition (Chrome, Edge, Safari). See mic.js for the open mic.
//   Its words to a voice: recorded human voices from ElevenLabs or Fish Audio for Mira, Theo
//   and Grandpa Elias; the browser's speech synthesis only as a last resort.

import { audio } from './audio.js';
import { tts, stt } from '../shared/voicecloud.js';

// ---------- your voice, to words ----------

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export class Listener {
  constructor() {
    this.supported = !!Recognition;
    this.rec = null;
    this.final = '';
    this.interim = '';
    this.on = false;
    this.error = null;
  }

  /** Start listening. onWords(text, done) is called as the words come in. */
  start(onWords) {
    if (!this.supported || this.on) return false;
    this.final = '';
    this.interim = '';
    this.error = null;
    this.onWords = onWords;
    const r = new Recognition();
    r.lang = navigator.language || 'en-US';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      let fin = '';
      let mid = '';
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) fin += t;
        else mid += t;
      }
      this.final = fin.trim();
      this.interim = mid.trim();
      this.onWords?.(`${this.final} ${this.interim}`.trim(), false);
    };
    r.onerror = (e) => {
      // "no-speech" and "aborted" are ordinary; anything else is worth telling you about.
      if (e.error !== 'no-speech' && e.error !== 'aborted') this.error = e.error;
    };
    r.onend = () => {
      this.on = false;
      this.rec = null;
      this.done?.();
    };
    try {
      r.start();
    } catch {
      return false;
    }
    this.rec = r;
    this.on = true;
    return true;
  }

  /** Stop listening and get everything that was said (waits for the last words). */
  stop() {
    if (!this.rec) return Promise.resolve(this.final || this.interim);
    return new Promise((resolve) => {
      const t = setTimeout(() => finish(), 1800);
      const finish = () => {
        clearTimeout(t);
        this.done = null;
        resolve(`${this.final} ${this.interim}`.trim());
      };
      this.done = finish;
      try {
        this.rec.stop();
      } catch {
        finish();
      }
    });
  }

  cancel() {
    this.done = null;
    try {
      this.rec?.abort();
    } catch {}
    this.on = false;
  }
}

export const SPEECH_ERRORS = {
  'not-allowed': 'The microphone is blocked. Allow it in the address bar, or press Enter to type.',
  'service-not-allowed': 'This browser will not turn speech into words here. Press Enter to type.',
  'audio-capture': 'No microphone was found. Press Enter to type.',
  network: 'Speech recognition needs the internet. Press Enter to type.',
  'language-not-supported': 'Speech recognition does not support your language here. Press Enter to type.',
};

// ---------- real voices: ElevenLabs or Fish Audio ----------

const VKEY = 'hollowmere.voiceKeys';

/**
 * Where real voices and transcription come from, best first: the game server (its own key),
 * then a key pasted in Settings and used straight from this browser.
 */
export class CloudVoices {
  constructor() {
    this.server = null; // provider name the server offers, or false
    this.failures = 0;
    this.sttFailures = 0;
    this.checking = this.check();
  }

  get keys() {
    try {
      return JSON.parse(localStorage.getItem(VKEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  set keys(v) {
    try {
      const clean = {};
      for (const p of ['elevenlabs', 'fish']) if (v?.[p]?.trim()) clean[p] = v[p].trim();
      localStorage.setItem(VKEY, JSON.stringify(clean));
    } catch {}
    this.failures = 0;
    this.sttFailures = 0;
  }

  async check() {
    try {
      const r = await fetch('api/voice', { cache: 'no-store' });
      this.server = (r.ok && (await r.json()).voice) || false;
    } catch {
      this.server = false;
    }
    return this.server;
  }

  /** 'server', 'key' or null. */
  get mode() {
    if (this.failures >= 3) return null;
    if (this.server) return 'server';
    const k = this.keys;
    return k.elevenlabs || k.fish ? 'key' : null;
  }

  get provider() {
    if (this.mode === 'server') return this.server;
    if (this.mode === 'key') return this.keys.elevenlabs ? 'elevenlabs' : 'fish';
    return null;
  }

  get canHear() {
    return !!this.mode && this.sttFailures < 3;
  }

  /** The MP3 for one line, as bytes. Throws on failure. */
  async line(who, text, prev, signal) {
    let r;
    if (this.mode === 'server') {
      r = await fetch('api/tts', { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ who, text, prev }) });
      if (r.status === 503) {
        this.server = false;
        throw Object.assign(new Error('voice off'), { status: 503 });
      }
      if (!r.ok) throw Object.assign(new Error(`voice ${r.status}`), { status: r.status });
    } else {
      const provider = this.provider;
      r = await tts({ provider, key: this.keys[provider], who, text, prev, signal });
    }
    return r.arrayBuffer();
  }

  /** Recorded speech (a WAV Blob) to words. Throws on failure. */
  async hear(blob, lang = navigator.language || 'en') {
    try {
      let text;
      if (this.mode === 'server') {
        const r = await fetch(`api/stt?lang=${encodeURIComponent(lang)}`, { method: 'POST', headers: { 'content-type': blob.type || 'audio/wav' }, body: blob });
        if (!r.ok) throw Object.assign(new Error(`stt ${r.status}`), { status: r.status });
        text = (await r.json()).text || '';
      } else {
        const provider = this.provider;
        text = await stt({ provider, key: this.keys[provider], audio: blob, lang });
      }
      this.sttFailures = 0;
      return text;
    } catch (e) {
      this.sttFailures++;
      if (e?.status === 401 || e?.status === 403) this.sttFailures = 3;
      throw e;
    }
  }
}

// ---------- the browser's own voices, a last resort ----------

// Voices people tend to find most natural, best first, by sibling. Names differ per system:
// Edge and Windows have the "Online (Natural)" voices, Chrome has Google's, Apple has its own.
const PREFER = {
  mira: [/\b(ava|aria|jenny|emma|michelle|ana|sonia|libby|maisie)\b.*(natural|online|neural)/i, /(natural|neural|online).*\b(female|woman)\b/i, /google uk english female/i, /google us english/i, /\b(samantha|karen|moira|tessa|serena|zira|susan|hazel|kate)\b/i, /female|woman/i],
  theo: [/\b(andrew|brian|guy|eric|ryan|christopher|roger|steffan|thomas)\b.*(natural|online|neural)/i, /(natural|neural|online).*\b(male|man)\b/i, /google uk english male/i, /\b(daniel|alex|aaron|arthur|fred|david|mark|george|james|oliver)\b/i, /\bmale\b|\bman\b/i],
};
PREFER.elias = PREFER.theo;
const TUNE = { mira: { pitch: 1.05, rate: 1.0 }, theo: { pitch: 0.98, rate: 1.0 }, elias: { pitch: 0.85, rate: 0.9 } };

/**
 * Says lines in a character's voice, one after another. Real voices are fetched as soon as a
 * line is queued, so the next one is ready while the current one plays.
 */
export class RadioVoice {
  constructor(cloud = new CloudVoices()) {
    this.cloud = cloud;
    this.synth = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
    this.voices = [];
    this.picked = {};
    this.volume = 1;
    this.queue = [];
    this.playing = null;
    this.lastText = {};
    this.lastSource = null; // 'cloud' or 'browser', for the status line
    if (this.synth) {
      this.load();
      speechSynthesis.addEventListener?.('voiceschanged', () => this.load());
    }
  }

  /** Browser voices are only for the siblings: Grandpa only ever speaks in a real voice. */
  get supported() {
    return !!this.cloud.mode || this.synth;
  }

  get real() {
    return !!this.cloud.mode;
  }

  load() {
    this.voices = speechSynthesis.getVoices();
    this.picked = {};
  }

  voiceFor(character) {
    if (this.picked[character] !== undefined) return this.picked[character];
    const lang = (navigator.language || 'en').slice(0, 2).toLowerCase();
    const pool = this.voices.filter((v) => v.lang?.toLowerCase().startsWith(lang));
    const list = pool.length ? pool : this.voices.filter((v) => v.lang?.toLowerCase().startsWith('en'));
    const other = character === 'mira' ? 'theo' : 'mira';
    let best = null;
    let bestScore = -Infinity;
    for (const v of list) {
      let s = 0;
      (PREFER[character] || PREFER.mira).forEach((re, i) => re.test(v.name) && (s = Math.max(s, 60 - i * 8)));
      if (PREFER[other].some((re, i) => i < 3 && re.test(v.name))) s -= 40;
      if (/natural|neural|online|premium|enhanced/i.test(v.name)) s += 12;
      if (/google/i.test(v.name)) s += 6;
      if (v.localService === false) s += 2;
      if (/compact|espeak|whisper|bells|organ|bad news|zarvox|trinoids|albert|jester/i.test(v.name)) s -= 50;
      if (s > bestScore) {
        bestScore = s;
        best = v;
      }
    }
    this.picked[character] = best;
    return best;
  }

  get speaking() {
    return !!this.playing || this.queue.length > 0;
  }

  /**
   * Say a line. Resolves when it has been spoken (or skipped). `browser: false` keeps a line
   * silent rather than read by a synthetic voice (Grandpa's tapes).
   */
  speak(character, text, { onStart, onEnd, browser = true } = {}) {
    if (!text || this.volume <= 0) return Promise.resolve(false);
    return new Promise((resolve) => {
      const item = { who: character, text, onStart, onEnd, browser, resolve, abort: new AbortController(), audio: null };
      if (this.cloud.mode) {
        const prev = this.lastText[character] || '';
        this.lastText[character] = text;
        item.audio = this.cloud.line(character, text, prev, item.abort.signal).catch((e) => {
          if (!item.abort.signal.aborted) {
            this.cloud.failures++;
            console.warn('Voice unavailable:', e?.status || '', e?.message || e);
          }
          return null;
        });
      }
      this.queue.push(item);
      if (!this.playing) this.next();
    });
  }

  async next() {
    const item = this.queue.shift();
    if (!item) {
      this.playing = null;
      return;
    }
    this.playing = item;
    let spoken = false;
    try {
      const bytes = item.audio ? await item.audio : null;
      // Someone else on the channel (Grandpa's broadcast): wait for them to finish.
      while (this.yieldTo?.speaking && this.playing === item) await new Promise((r) => setTimeout(r, 150));
      if (this.playing !== item) return; // cancelled while it was on its way
      if (bytes && bytes.byteLength > 200) spoken = await this.playBytes(item, bytes);
      if (!spoken && item.browser && this.synth && this.playing === item) spoken = await this.playSynth(item);
    } catch (e) {
      console.warn('Voice playback:', e?.message || e);
    }
    if (this.playing !== item) return;
    item.onEnd?.();
    item.resolve(spoken);
    this.next();
  }

  async playBytes(item, bytes) {
    audio.init();
    const ctx = audio.ctx;
    if (!ctx) return false;
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    let buf;
    try {
      buf = await ctx.decodeAudioData(bytes.slice(0));
    } catch {
      return false;
    }
    if (this.playing !== item) return false;
    if (!this.chain) this.chain = audio.voiceChain();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = Math.min(1.5, this.volume);
    src.connect(g).connect(this.chain);
    item.stop = () => {
      try {
        src.stop();
      } catch {}
    };
    this.lastSource = 'cloud';
    item.onStart?.();
    await new Promise((res) => {
      src.onended = res;
      item.cut = res;
      src.start();
    });
    return true;
  }

  playSynth(item) {
    const u = new SpeechSynthesisUtterance(clean(item.text));
    const v = this.voiceFor(item.who);
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
    const tune = TUNE[item.who] || TUNE.mira;
    u.pitch = tune.pitch;
    u.rate = tune.rate;
    u.volume = Math.min(1, this.synthVolume ?? this.volume);
    this.lastSource = 'browser';
    return new Promise((resolve) => {
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        resolve(true);
      };
      item.cut = end;
      item.stop = () => speechSynthesis.cancel();
      u.onstart = () => item.onStart?.();
      u.onend = end;
      u.onerror = end;
      // Some browsers never fire onend for a cancelled or stuck line: give up after a while.
      setTimeout(end, 2500 + item.text.length * 120);
      speechSynthesis.speak(u);
      if (speechSynthesis.paused) speechSynthesis.resume();
    });
  }

  /** Stop talking now and drop everything queued. */
  cancel() {
    const all = [this.playing, ...this.queue].filter(Boolean);
    this.queue = [];
    this.playing = null;
    for (const it of all) {
      it.abort.abort();
      it.stop?.();
      it.cut?.();
      it.onEnd?.();
      it.resolve(false);
    }
    if (this.synth) speechSynthesis.cancel();
  }
}

/** Words a voice reads badly: curly quotes, dashes and ellipses become plain pauses. */
function clean(text) {
  return text
    .replace(/[“”"]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/\s+—\s+|—/g, ', ')
    .replace(/\bUP\b/g, 'up')
    .replace(/\bDOWN\b/g, 'down');
}
