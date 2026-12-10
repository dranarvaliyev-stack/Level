// The open mic: talk to the companion like a person, no button to hold.
//
// The microphone runs through a small voice detector. When you start speaking it records;
// when you stop for a moment it turns what you said into words, by the best way available:
//   1. ElevenLabs or Fish Audio (through the game server, or your own key): any browser;
//   2. the browser's own speech recognition (Chrome, Edge, Safari);
//   3. Whisper running inside this browser (downloads about 80 MB once; works offline after).
// Holding V does the same thing on demand, for noisy rooms.

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('hollowmere-tap', Tap);
`;

export const MIC_ERRORS = {
  NotAllowedError: 'The microphone is blocked. Click the lock or camera icon in the address bar and allow it, then press M.',
  SecurityError: 'This page cannot use the microphone (it has to be opened over https or on localhost).',
  NotFoundError: 'No microphone was found. Plug one in and press M, or press Enter to type.',
  NotReadableError: 'Another app is using the microphone. Close it and press M.',
  OverconstrainedError: 'The microphone did not accept the settings. Press M to try again.',
  unsupported: 'This browser cannot use a microphone here. Press Enter to type.',
};

/** Voice detector + recorder over one microphone stream. */
export class LiveMic {
  constructor(ctxFn) {
    this.ctxFn = ctxFn; // returns the running AudioContext
    this.on = false;
    this.stream = null;
    this.state = 'off'; // off | listening | hearing
    this.level = 0;
    this.floor = 0.004;
    this.paused = false;
    this.raised = false; // the companion is talking: only a clear voice counts (barge-in)
    this.held = false; // V is held: record regardless of the detector
    this.auto = true; // the detector starts recordings by itself (the open mic)
    this.pre = []; // last ~0.35 s, so the first syllable is not lost
    this.rec = null; // chunks of the utterance being recorded
    this.loud = 0;
    this.quiet = 0;
    this.onUtterance = null; // (wavBlob, seconds) => void
    this.onState = null; // (state) => void
    this.onStartSpeech = null;
    this.error = null;
  }

  async start() {
    if (this.on) return true;
    this.error = null;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.error = 'unsupported';
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      this.error = e?.name || 'NotAllowedError';
      return false;
    }
    const ctx = this.ctxFn();
    if (!ctx) {
      this.error = 'unsupported';
      return false;
    }
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    this.rate = ctx.sampleRate;
    this.src = ctx.createMediaStreamSource(this.stream);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    try {
      if (!LiveMic.loaded?.has(ctx)) {
        const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
        await ctx.audioWorklet.addModule(url);
        (LiveMic.loaded ||= new WeakSet()).add(ctx);
      }
      this.node = new AudioWorkletNode(ctx, 'hollowmere-tap');
      this.node.port.onmessage = (e) => this.frame(e.data);
    } catch {
      // Older browsers: the deprecated processor still works everywhere.
      this.node = ctx.createScriptProcessor(2048, 1, 1);
      this.node.onaudioprocess = (e) => this.frame(new Float32Array(e.inputBuffer.getChannelData(0)));
    }
    this.src.connect(this.node).connect(mute).connect(ctx.destination);
    this.mute = mute;
    this.on = true;
    this.setState('listening');
    // A browser can take the microphone away (another tab, unplugged): notice it.
    for (const t of this.stream.getAudioTracks()) t.onended = () => this.stop('NotReadableError');
    return true;
  }

  stop(error = null) {
    if (!this.on) return;
    this.on = false;
    try {
      this.src?.disconnect();
      this.node?.disconnect();
      this.mute?.disconnect();
    } catch {}
    for (const t of this.stream?.getTracks() || []) t.stop();
    this.stream = null;
    this.rec = null;
    this.pre = [];
    this.error = error;
    this.setState('off');
  }

  setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.onState?.(s);
  }

  /** Hold-to-talk on top of the detector. */
  hold(on) {
    if (!this.on) return;
    this.held = on;
    if (on && !this.rec) this.begin();
    if (!on && this.rec) this.finish();
  }

  begin() {
    this.rec = [...this.pre];
    this.voiced = 0;
    this.setState('hearing');
    this.onStartSpeech?.();
  }

  frame(buf) {
    if (!this.on) return;
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);
    this.level = Math.min(1, rms * 12);
    const dt = buf.length / this.rate;
    if (this.paused && !this.held) {
      if (this.rec) this.rec = null;
      this.setState('listening');
      return;
    }
    // The detector: a running noise floor, and a threshold well above it.
    const startAt = this.raised ? Math.max(0.06, this.floor * 7) : Math.max(0.018, this.floor * 3.2);
    const stopAt = Math.max(0.01, this.floor * 2);
    if (!this.rec) {
      this.floor = Math.max(0.002, Math.min(0.05, this.floor * 0.97 + rms * 0.03));
      this.pre.push(buf);
      while (this.pre.length * buf.length > this.rate * 0.35) this.pre.shift();
      this.loud = rms > startAt ? this.loud + dt : 0;
      if (this.auto && this.loud >= 0.09) this.begin();
      return;
    }
    this.rec.push(buf);
    if (rms > stopAt) {
      this.voiced += dt;
      this.quiet = 0;
    } else this.quiet += dt;
    const len = (this.rec.length * buf.length) / this.rate;
    if (this.held) {
      if (len > 30) this.finish();
      return;
    }
    if (this.quiet > 0.75 || len > 15) this.finish();
  }

  finish() {
    const chunks = this.rec;
    this.rec = null;
    this.quiet = 0;
    this.loud = 0;
    this.setState('listening');
    if (!chunks || !chunks.length) return;
    const seconds = (chunks.length * chunks[0].length) / this.rate;
    // A cough or a door slam is not a sentence.
    if (!this.held && this.voiced < 0.3) return;
    this.onUtterance?.(toWav(chunks, this.rate, 16000), seconds);
  }
}

/** Float chunks at `rate` to a 16-bit mono WAV at `out` Hz. */
export function toWav(chunks, rate, out = 16000) {
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const n = Math.floor((total * out) / rate);
  const pcm = new Int16Array(n);
  const step = rate / out;
  let ci = 0;
  let off = 0;
  let base = 0;
  for (let i = 0; i < n; i++) {
    // Average the source samples that fall in this output sample (a simple low-pass).
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let acc = 0;
    let cnt = 0;
    for (let s = from; s < to; s++) {
      while (ci < chunks.length && s - base >= chunks[ci].length) {
        base += chunks[ci].length;
        ci++;
      }
      if (ci >= chunks.length) break;
      acc += chunks[ci][s - base];
      cnt++;
    }
    off = cnt ? acc / cnt : 0;
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round(off * 32767)));
  }
  const buf = new ArrayBuffer(44 + pcm.byteLength);
  const v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  v.setUint32(4, 36 + pcm.byteLength, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, out, true);
  v.setUint32(28, out * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, pcm.byteLength, true);
  new Int16Array(buf, 44).set(pcm);
  return new Blob([buf], { type: 'audio/wav' });
}

// ---------- the browser's speech recognition, left running ----------

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

/** Continuous recognition that restarts itself; each finished phrase is one utterance. */
export class OpenRecognition {
  constructor() {
    this.supported = !!Recognition;
    this.on = false;
    this.paused = false;
    this.onPhrase = null; // (text) => void
    this.onWords = null; // (interim text) => void
    this.error = null;
    this.fails = 0;
  }

  start() {
    if (!this.supported || this.on) return this.on;
    this.on = true;
    this.error = null;
    this.run();
    return true;
  }

  run() {
    if (!this.on) return;
    const r = new Recognition();
    r.lang = navigator.language || 'en-US';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      if (this.paused) return;
      let mid = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) {
          if (t.trim()) this.onPhrase?.(t.trim());
        } else mid += t;
      }
      this.onWords?.(mid.trim());
      this.fails = 0;
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      this.error = e.error;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') this.on = false;
      this.fails++;
    };
    r.onend = () => {
      this.rec = null;
      // Chrome ends a session after a minute or a long silence: start a new one.
      if (this.on && this.fails < 5) setTimeout(() => this.run(), this.fails ? 600 : 80);
      else this.on = false;
    };
    try {
      r.start();
      this.rec = r;
    } catch {
      this.on = false;
    }
  }

  stop() {
    this.on = false;
    try {
      this.rec?.abort();
    } catch {}
    this.rec = null;
  }
}

// ---------- Whisper, in this browser ----------

/** Speech to text on this computer, in a worker so the game keeps its frame rate. */
export class LocalWhisper {
  constructor() {
    this.worker = null;
    this.ready = null;
    this.jobs = new Map();
    this.n = 0;
    this.onProgress = null;
    this.failed = false;
  }

  load() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      try {
        this.worker = new Worker(new URL('./whisper-worker.js', import.meta.url), { type: 'module' });
      } catch (e) {
        this.failed = true;
        reject(e);
        return;
      }
      this.worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'progress') this.onProgress?.(m.progress);
        else if (m.type === 'ready') resolve(true);
        else if (m.type === 'error' && m.id == null) {
          this.failed = true;
          reject(new Error(m.message));
        } else if (m.id != null) {
          const job = this.jobs.get(m.id);
          this.jobs.delete(m.id);
          if (m.type === 'text') job?.resolve(m.text);
          else job?.reject(new Error(m.message));
        }
      };
      this.worker.onerror = (e) => {
        this.failed = true;
        reject(new Error(e.message || 'worker'));
      };
      this.worker.postMessage({ type: 'load' });
    });
    return this.ready;
  }

  async hear(wavBlob) {
    await this.load();
    const pcm = await wavToFloat(wavBlob);
    const id = ++this.n;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject });
      this.worker.postMessage({ type: 'hear', id, pcm }, [pcm.buffer]);
    });
  }
}

async function wavToFloat(blob) {
  const buf = await blob.arrayBuffer();
  const pcm = new Int16Array(buf, 44);
  const f = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768;
  return f;
}
