// All sound in Hollowmere is synthesised with the Web Audio API: rain, thunder, footsteps,
// the pipe organ, the music box, the radio, and the score.

export const PIPE_FREQS = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66]; // D minor pentatonic

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.volumes = { master: 0.9, sfx: 1, music: 0.55, voice: 1 };
    this.loops = new Map();
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.volumes.master;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.8, 2.4);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.35;
    this.reverbSend.connect(this.reverb).connect(this.master);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.volumes.sfx;
    this.sfx.connect(this.master);
    this.sfx.connect(this.reverbSend);
    this.music = ctx.createGain();
    this.music.gain.value = this.volumes.music;
    this.music.connect(this.master);
    this.music.connect(this.reverbSend);
    this.ambience = ctx.createGain();
    this.ambience.gain.value = 0.8;
    this.ambience.connect(this.master);
    this.voice = ctx.createGain();
    this.voice.gain.value = this.volumes.voice;
    this.voice.connect(this.master);

    this.noise = this.noiseBuffer(4);
    this.brown = this.noiseBuffer(4, 'brown');
    this.ready = true;
    this.startRain();
  }

  setVolume(kind, v) {
    this.volumes[kind] = v;
    if (!this.ctx) return;
    const node = { master: this.master, sfx: this.sfx, music: this.music, voice: this.voice }[kind];
    if (node) node.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  noiseBuffer(sec, kind = 'white') {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  impulse(sec, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  // ---------- 3D ----------

  setListener(pos, fwd) {
    if (!this.ctx) return;
    const L = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(pos.x, t, 0.02);
      L.positionY.setTargetAtTime(pos.y, t, 0.02);
      L.positionZ.setTargetAtTime(pos.z, t, 0.02);
      L.forwardX.setTargetAtTime(fwd.x, t, 0.02);
      L.forwardY.setTargetAtTime(fwd.y, t, 0.02);
      L.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
      L.upX.value = 0;
      L.upY.value = 1;
      L.upZ.value = 0;
    } else {
      L.setPosition(pos.x, pos.y, pos.z);
      L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }
  }

  panner(pos, ref = 1.5, rolloff = 1.4) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = ref;
    p.rolloffFactor = rolloff;
    p.maxDistance = 60;
    if (p.positionX) {
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
    } else p.setPosition(pos.x, pos.y, pos.z);
    p.connect(this.sfx);
    return p;
  }

  out(pos) {
    return pos ? this.panner(pos) : this.sfx;
  }

  // ---------- weather ----------

  startRain() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 2400;
    hp.Q.value = 0.4;
    const g1 = ctx.createGain();
    g1.gain.value = 0.05;
    src.connect(hp).connect(g1);

    const src2 = ctx.createBufferSource();
    src2.buffer = this.brown;
    src2.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const g2 = ctx.createGain();
    g2.gain.value = 0.22;
    src2.connect(lp).connect(g2);

    this.rainFilter = ctx.createBiquadFilter();
    this.rainFilter.type = 'lowpass';
    this.rainFilter.frequency.value = 2500;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0.7;
    g1.connect(this.rainFilter);
    g2.connect(this.rainFilter);
    this.rainFilter.connect(this.rainGain).connect(this.ambience);
    src.start();
    src2.start();
  }

  /** 0 = deep underground, 1 = under the glass roof. */
  setOutdoorness(v) {
    if (!this.rainGain) return;
    const t = this.ctx.currentTime;
    this.rainGain.gain.setTargetAtTime(0.15 + v * 0.85, t, 0.6);
    this.rainFilter.frequency.setTargetAtTime(500 + v * 5000, t, 0.6);
  }

  thunder(distance = 0.5) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + distance * 2.2;
    const src = ctx.createBufferSource();
    src.buffer = this.brown;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900 - distance * 500, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 4);
    const g = ctx.createGain();
    const peak = 1.4 - distance * 0.7;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.08);
    g.gain.exponentialRampToValueAtTime(peak * 0.4, t + 0.7);
    g.gain.exponentialRampToValueAtTime(peak * 0.6, t + 1.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 5.5);
    src.connect(lp).connect(g).connect(this.ambience);
    src.start(t, Math.random() * 2);
    src.stop(t + 6);
  }

  // ---------- one-shots ----------

  burst({ dur = 0.08, freq = 1200, q = 1, type = 'bandpass', gain = 0.3, pos = null, buffer = null, attack = 0.002 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer || this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out(pos));
    src.start(t, Math.random() * 3);
    src.stop(t + dur + 0.05);
  }

  tone({ freq = 440, dur = 0.3, type = 'sine', gain = 0.2, pos = null, attack = 0.005, slide = 0, dest = null, when = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest || this.out(pos));
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  footstep(surface = 'wood', pos = null) {
    const r = Math.random();
    if (surface === 'stone') {
      this.burst({ dur: 0.07, freq: 900 + r * 400, q: 0.8, gain: 0.25, pos });
      this.burst({ dur: 0.12, freq: 180, type: 'lowpass', gain: 0.3, pos, buffer: this.brown });
    } else if (surface === 'rug') {
      this.burst({ dur: 0.09, freq: 500 + r * 200, q: 0.6, gain: 0.09, pos });
    } else if (surface === 'metal') {
      this.burst({ dur: 0.05, freq: 2400, q: 3, gain: 0.15, pos });
      this.tone({ freq: 310 + r * 40, dur: 0.25, type: 'triangle', gain: 0.05, pos });
    } else {
      this.burst({ dur: 0.08, freq: 260 + r * 120, q: 1.5, gain: 0.35, pos });
      this.burst({ dur: 0.04, freq: 1800 + r * 600, q: 2, gain: 0.05, pos });
      if (r > 0.82) this.creak(pos, 0.04);
    }
  }

  creak(pos = null, gain = 0.12) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const base = 120 + Math.random() * 120;
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * (0.7 + Math.random() * 0.6), t + 0.5);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 28 + Math.random() * 20;
    const lg = ctx.createGain();
    lg.gain.value = 30;
    lfo.connect(lg).connect(o.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900;
    f.Q.value = 4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(f).connect(g).connect(this.out(pos));
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.7);
    lfo.stop(t + 0.7);
  }

  click(pos) {
    this.burst({ dur: 0.03, freq: 3200, q: 2, gain: 0.25, pos });
    this.tone({ freq: 1800, dur: 0.04, type: 'square', gain: 0.03, pos });
  }

  clunk(pos) {
    this.burst({ dur: 0.18, freq: 160, type: 'lowpass', gain: 0.6, pos, buffer: this.brown });
    this.tone({ freq: 90, dur: 0.25, type: 'triangle', gain: 0.25, pos, slide: 0.7 });
    this.burst({ dur: 0.05, freq: 2600, q: 3, gain: 0.2, pos });
  }

  ratchet(pos) {
    for (let k = 0; k < 4; k++) setTimeout(() => this.burst({ dur: 0.025, freq: 2800, q: 4, gain: 0.18, pos }), k * 45);
  }

  steam(pos, dur = 1.2, gain = 0.25) {
    this.burst({ dur, freq: 5000, type: 'highpass', gain, pos, attack: 0.05 });
  }

  buzz(pos, dur = 0.4) {
    this.tone({ freq: 60, dur, type: 'sawtooth', gain: 0.08, pos });
    this.tone({ freq: 120, dur, type: 'square', gain: 0.03, pos });
  }

  error(pos) {
    this.tone({ freq: 140, dur: 0.35, type: 'sawtooth', gain: 0.12, pos });
    this.tone({ freq: 147, dur: 0.35, type: 'sawtooth', gain: 0.12, pos });
  }

  doorOpen(pos) {
    this.creak(pos, 0.2);
    setTimeout(() => this.clunk(pos), 450);
  }

  unlock(pos) {
    this.click(pos);
    setTimeout(() => this.clunk(pos), 120);
    this.chime(pos);
  }

  chime(pos = null) {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, k) => this.tone({ freq: f, dur: 1.6, type: 'sine', gain: 0.07, pos, when: k * 0.09 }));
  }

  /** A short sting when a puzzle is solved. */
  solved() {
    if (!this.ready) return;
    const notes = [293.66, 349.23, 440, 587.33];
    notes.forEach((f, k) => {
      this.tone({ freq: f, dur: 2.5, type: 'triangle', gain: 0.06, when: k * 0.12, dest: this.music });
      this.tone({ freq: f * 2, dur: 2, type: 'sine', gain: 0.035, when: k * 0.12 + 0.02, dest: this.music });
    });
  }

  // ---------- instruments ----------

  /** One pipe of the cellar organ. */
  pipe(n, pos, dur = 1.4) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const f = PIPE_FREQS[n] || 220;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.08);
    g.gain.setValueAtTime(0.22, t + dur - 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    const out = this.out(pos);
    lp.connect(g).connect(out);
    for (const [mult, amp, type] of [
      [1, 0.6, 'sine'],
      [2, 0.25, 'sine'],
      [3, 0.12, 'triangle'],
      [4, 0.06, 'sine'],
      [1.003, 0.3, 'sawtooth'],
    ]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mult;
      const og = ctx.createGain();
      og.gain.value = amp * (type === 'sawtooth' ? 0.15 : 1);
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    // Breath
    this.burst({ dur: 0.25, freq: f * 4, q: 6, gain: 0.04, pos });
  }

  /** One tine of the music box (FM bell). */
  bell(n, pos = null, when = 0, gain = 0.16) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const f = (PIPE_FREQS[n] || 220) * 4;
    const t = ctx.currentTime + when;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const mg = ctx.createGain();
    car.frequency.value = f;
    mod.frequency.value = f * 3.5;
    mg.gain.setValueAtTime(f * 1.2, t);
    mg.gain.exponentialRampToValueAtTime(1, t + 1.2);
    mod.connect(mg).connect(car.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    car.connect(g).connect(this.out(pos));
    car.start(t);
    mod.start(t);
    car.stop(t + 2.3);
    mod.stop(t + 2.3);
  }

  playMelody(melody, pos = null, gap = 0.62) {
    melody.forEach((n, k) => this.bell(n, pos, 0.25 + k * gap));
    return 0.25 + melody.length * gap;
  }

  // ---------- radio ----------

  squelch(open = true) {
    if (!this.ready) return;
    this.burst({ dur: 0.12, freq: 3000, q: 0.5, gain: 0.16, type: 'bandpass' });
    this.tone({ freq: open ? 1400 : 1000, dur: 0.07, type: 'square', gain: 0.04, dest: this.voice });
  }

  staticBurst(dur = 0.6, gain = 0.08) {
    this.burst({ dur, freq: 1800, q: 0.3, gain, attack: 0.02 });
  }

  /** A radio speaker chain for remote voice: band-limited and a little crunchy. */
  radioChain() {
    const ctx = this.ctx;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 380;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    const ws = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    ws.curve = curve;
    const g = ctx.createGain();
    g.gain.value = 1.4;
    hp.connect(lp).connect(ws).connect(g).connect(this.voice);
    return hp;
  }

  /**
   * A clean speaker chain for recorded voices: just enough band-limiting and compression to
   * sound like it comes out of a good handset, with none of the crunch.
   */
  voiceChain() {
    const ctx = this.ctx;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 120;
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2600;
    presence.Q.value = 0.8;
    presence.gain.value = 2.5;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 9000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 2.5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    const g = ctx.createGain();
    g.gain.value = 1.15;
    hp.connect(presence).connect(lp).connect(comp).connect(g).connect(this.voice);
    return hp;
  }

  // ---------- loops ----------

  /** Positional ambient loops: fire, boiler, hum, clock. */
  loop(name, kind, pos, gain = 0.2) {
    if (!this.ready || this.loops.has(name)) return;
    const ctx = this.ctx;
    const out = this.panner(pos, 1.2, 1.6);
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(out);
    const nodes = [];
    if (kind === 'fire') {
      const src = ctx.createBufferSource();
      src.buffer = this.brown;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      src.connect(lp).connect(g);
      src.start();
      nodes.push(src);
      const crackle = () => {
        if (!this.loops.has(name)) return;
        if (Math.random() < 0.7) {
          const t = ctx.currentTime;
          const s = ctx.createBufferSource();
          s.buffer = this.noise;
          const f = ctx.createBiquadFilter();
          f.type = 'bandpass';
          f.frequency.value = 2000 + Math.random() * 3000;
          const cg = ctx.createGain();
          cg.gain.setValueAtTime(0.3 * Math.random(), t);
          cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
          s.connect(f).connect(cg).connect(g);
          s.start(t, Math.random() * 3);
          s.stop(t + 0.05);
        }
        setTimeout(crackle, 40 + Math.random() * 220);
      };
      crackle();
    } else if (kind === 'hum') {
      for (const [f, a] of [
        [60, 0.5],
        [120, 0.3],
        [180, 0.12],
      ]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        const og = ctx.createGain();
        og.gain.value = a;
        o.connect(og).connect(g);
        o.start();
        nodes.push(o);
      }
    } else if (kind === 'boiler') {
      const src = ctx.createBufferSource();
      src.buffer = this.brown;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 200;
      src.connect(lp).connect(g);
      src.start();
      nodes.push(src);
      const o = ctx.createOscillator();
      o.frequency.value = 48;
      const og = ctx.createGain();
      og.gain.value = 0.3;
      o.connect(og).connect(g);
      o.start();
      nodes.push(o);
    } else if (kind === 'clock') {
      let tick = 0;
      const step = () => {
        if (!this.loops.has(name)) return;
        const t = ctx.currentTime;
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = tick++ % 2 ? 2100 : 1700;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.25, t);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
        o.connect(cg).connect(g);
        o.start(t);
        o.stop(t + 0.04);
        setTimeout(step, 1000);
      };
      step();
    } else if (kind === 'drip') {
      const step = () => {
        if (!this.loops.has(name)) return;
        const t = ctx.currentTime;
        const o = ctx.createOscillator();
        const f0 = 900 + Math.random() * 900;
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(f0 * 2.2, t + 0.05);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.25, t);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
        o.connect(cg).connect(g);
        o.start(t);
        o.stop(t + 0.1);
        setTimeout(step, 900 + Math.random() * 3500);
      };
      step();
    }
    g.gain.setTargetAtTime(gain, ctx.currentTime, 0.8);
    this.loops.set(name, { g, nodes });
  }

  stopLoop(name) {
    const l = this.loops.get(name);
    if (!l) return;
    this.loops.delete(name);
    l.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    setTimeout(() => l.nodes.forEach((n) => n.stop && n.stop()), 1500);
  }

  stopAllLoops() {
    for (const k of [...this.loops.keys()]) this.stopLoop(k);
  }

  // ---------- score ----------

  /** A slow, generative pad: minor chords drifting under the storm. */
  startScore(mood = 'house') {
    if (!this.ready) return;
    this.stopScore();
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.gain.setTargetAtTime(mood === 'ending' ? 0.5 : 0.28, ctx.currentTime, 3);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = mood === 'ending' ? 1800 : 900;
    bus.connect(lp).connect(this.music);
    const chords =
      mood === 'ending'
        ? [
            [146.83, 220, 293.66, 349.23],
            [116.54, 174.61, 233.08, 293.66],
            [174.61, 261.63, 349.23, 440],
            [130.81, 196, 261.63, 329.63],
          ]
        : [
            [73.42, 146.83, 174.61, 220],
            [58.27, 116.54, 146.83, 174.61],
            [65.41, 130.81, 164.81, 196],
            [55, 110, 130.81, 164.81],
          ];
    let idx = 0;
    const playChord = () => {
      if (this.score !== state) return;
      const t = ctx.currentTime;
      const ch = chords[idx++ % chords.length];
      const len = mood === 'ending' ? 6 : 9;
      for (const f of ch) {
        for (const det of [-4, 4]) {
          const o = ctx.createOscillator();
          o.type = mood === 'ending' ? 'triangle' : 'sawtooth';
          o.frequency.value = f;
          o.detune.value = det;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(mood === 'ending' ? 0.05 : 0.03, t + len * 0.4);
          g.gain.linearRampToValueAtTime(0.0001, t + len * 1.05);
          o.connect(g).connect(bus);
          o.start(t);
          o.stop(t + len * 1.1);
        }
      }
      if (mood === 'ending' && this.endingMelody) {
        const m = this.endingMelody;
        m.forEach((n, k) => this.bell(n, null, 0.5 + k * 0.7, 0.09));
      } else if (Math.random() < 0.5) {
        // A lonely high note now and then.
        const f = ch[2] * 4;
        this.tone({ freq: f, dur: 4, type: 'sine', gain: 0.015, when: 2 + Math.random() * 3, dest: bus });
      }
      state.timer = setTimeout(playChord, len * 1000 * 0.82);
    };
    const state = { bus, timer: null };
    this.score = state;
    playChord();
  }

  stopScore() {
    if (!this.score) return;
    const s = this.score;
    this.score = null;
    clearTimeout(s.timer);
    s.bus.gain.setTargetAtTime(0, this.ctx.currentTime, 1.2);
    setTimeout(() => s.bus.disconnect(), 5000);
  }
}

export const audio = new AudioEngine();
