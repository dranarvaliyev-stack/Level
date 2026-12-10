// Talking to the companion out loud: your voice to words (the browser's speech recognition),
// and its words to a voice (the browser's speech synthesis), picked and tuned per sibling.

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

// ---------- its words, to a voice ----------

// Voices people tend to find most natural, best first, by sibling. Names differ per system:
// Edge and Windows have the "Online (Natural)" voices, Chrome has Google's, Apple has its own.
const PREFER = {
  mira: [/\b(ava|aria|jenny|emma|michelle|ana|sonia|libby|maisie)\b.*(natural|online|neural)/i, /(natural|neural|online).*\b(female|woman)\b/i, /google uk english female/i, /google us english/i, /\b(samantha|karen|moira|tessa|serena|zira|susan|hazel|kate)\b/i, /female|woman/i],
  theo: [/\b(andrew|brian|guy|eric|ryan|christopher|roger|steffan|thomas)\b.*(natural|online|neural)/i, /(natural|neural|online).*\b(male|man)\b/i, /google uk english male/i, /\b(daniel|alex|aaron|arthur|fred|david|mark|george|james|oliver)\b/i, /\bmale\b|\bman\b/i],
};
// They are young: a little higher than the base voice, and natural pace.
const TUNE = { mira: { pitch: 1.18, rate: 1.04 }, theo: { pitch: 1.06, rate: 1.0 } };

export class RadioVoice {
  constructor() {
    this.supported = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
    this.voices = [];
    this.picked = {};
    this.volume = 1;
    this.speakingCount = 0;
    if (this.supported) {
      this.load();
      speechSynthesis.addEventListener?.('voiceschanged', () => this.load());
    }
  }

  load() {
    this.voices = speechSynthesis.getVoices();
    this.picked = {};
  }

  /** The best voice for a sibling, in the player's language if there is one, else English. */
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
      PREFER[character].forEach((re, i) => re.test(v.name) && (s = Math.max(s, 60 - i * 8)));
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
    // Both siblings on one voice: keep it, and let pitch tell them apart.
    this.picked[character] = best;
    return best;
  }

  get speaking() {
    return this.speakingCount > 0;
  }

  /** Say a line in a sibling's voice. Returns a promise that resolves when it is done. */
  speak(character, text, { onStart, onEnd } = {}) {
    if (!this.supported || !text || this.volume <= 0) return Promise.resolve();
    const u = new SpeechSynthesisUtterance(clean(text));
    const v = this.voiceFor(character);
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
    const tune = TUNE[character] || TUNE.mira;
    u.pitch = tune.pitch;
    u.rate = tune.rate;
    u.volume = Math.min(1, this.volume);
    this.speakingCount++;
    return new Promise((resolve) => {
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        this.speakingCount = Math.max(0, this.speakingCount - 1);
        onEnd?.();
        resolve();
      };
      u.onstart = () => onStart?.();
      u.onend = end;
      u.onerror = end;
      // Some browsers never fire onend for a cancelled or stuck line: give up after a while.
      setTimeout(end, 2500 + text.length * 120);
      speechSynthesis.speak(u);
      // Chrome pauses long speech after ~15 s unless it is nudged.
      if (speechSynthesis.paused) speechSynthesis.resume();
    });
  }

  cancel() {
    if (!this.supported) return;
    speechSynthesis.cancel();
    this.speakingCount = 0;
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
