// Hollowmere: shared game rules.
// The same module runs on the Node server (online play) and in the browser (solo play),
// so both modes follow exactly the same puzzle rules.

export const CHARACTERS = ['mira', 'theo'];

export const PUZZLES = ['fuses', 'glyphs', 'melody', 'valves', 'levers', 'escape'];

export const GLYPH_COUNT = 8;
export const FUSE_COUNT = 5;
export const PIPE_COUNT = 6;
export const MELODY_LENGTH = 5;
export const VALVE_COUNT = 3;
export const VALVE_MAX = 4;
export const LEVER_WINDOW_MS = 1200;

// Valve i turns pressure into gauge i (x2) and gauge (i+1) % 3 (x1).
export function gaugeValues(valves) {
  const g = [0, 0, 0];
  for (let i = 0; i < VALVE_COUNT; i++) {
    g[i] += 2 * valves[i];
    g[(i + 1) % VALVE_COUNT] += valves[i];
  }
  return g;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeSolution(seed) {
  const rnd = mulberry32(seed);
  const int = (n) => Math.floor(rnd() * n);

  // Fuses: a pattern of up/down levers with 2 to 4 levers up.
  let fuses;
  do {
    fuses = Array.from({ length: FUSE_COUNT }, () => int(2));
    const ups = fuses.reduce((a, b) => a + b, 0);
    if (ups >= 2 && ups <= 4) break;
  } while (true);

  // Glyph lock: four different glyphs, none of them the starting glyph 0 in the first slot.
  const pool = Array.from({ length: GLYPH_COUNT }, (_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = int(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  let glyphs = pool.slice(0, 4);
  if (glyphs.every((g) => g === 0) || glyphs[0] === 0) glyphs = [glyphs[1], glyphs[0], glyphs[2], glyphs[3]];

  // Melody: five pipe notes, no note repeated twice in a row.
  const melody = [];
  while (melody.length < MELODY_LENGTH) {
    const n = int(PIPE_COUNT);
    if (melody.length && melody[melody.length - 1] === n) continue;
    melody.push(n);
  }

  // Valves: a secret setting; the gauges' green marks are what that setting produces.
  let valveSecret;
  do {
    valveSecret = Array.from({ length: VALVE_COUNT }, () => 1 + int(VALVE_MAX));
  } while (new Set(valveSecret).size === 1);
  const gaugeTargets = gaugeValues(valveSecret);

  // The fuse box labels its levers with symbols in a shuffled order; Mira's sketch lists them in order.
  const fuseSymbols = [0, 1, 2, 3, 4];
  for (let i = fuseSymbols.length - 1; i > 0; i--) {
    const j = int(i + 1);
    [fuseSymbols[i], fuseSymbols[j]] = [fuseSymbols[j], fuseSymbols[i]];
  }

  return { fuses, fuseSymbols, glyphs, melody, valveSecret, gaugeTargets };
}

function freshPuzzleState() {
  return {
    solved: { fuses: false, glyphs: false, melody: false, valves: false, levers: false, escape: false },
    fuses: Array(FUSE_COUNT).fill(0),
    glyphDials: [0, 0, 0, 0],
    melodyInput: [],
    valves: Array(VALVE_COUNT).fill(0),
    levers: { mira: 0, theo: 0 },
    outside: { mira: false, theo: false },
    chapter: 1,
  };
}

/**
 * GameLogic owns one session: who plays whom, and the state of every puzzle.
 * It never touches the network; callers pass in actions and get back messages to deliver.
 * Each message is { to: 'all' | playerId, msg }.
 */
export class GameLogic {
  constructor({ seed = (Math.random() * 2 ** 31) | 0, solo = false, now = () => Date.now() } = {}) {
    this.seed = seed >>> 0;
    this.solo = solo;
    this.now = now;
    this.solution = makeSolution(this.seed);
    this.players = new Map(); // id -> { id, name, character, ready }
    this.phase = 'lobby';
    this.puzzles = freshPuzzleState();
    this.leverTimers = { mira: null, theo: null };
  }

  // ---------- lobby ----------

  addPlayer(id, name) {
    if (this.players.size >= 2 && !this.players.has(id)) return { error: 'This house already has two guests.' };
    const clean = String(name || '').replace(/[^\p{L}\p{N} _'.-]/gu, '').trim().slice(0, 18) || 'Guest';
    this.players.set(id, { id, name: clean, character: null, ready: false });
    // Offer the free character automatically.
    const taken = [...this.players.values()].map((p) => p.character);
    const free = CHARACTERS.find((c) => !taken.includes(c));
    if (this.players.size === 1 || this.solo) this.players.get(id).character = free || null;
    return { ok: true };
  }

  removePlayer(id) {
    this.players.delete(id);
    if (this.phase === 'lobby') for (const p of this.players.values()) p.ready = false;
  }

  pick(id, character) {
    const p = this.players.get(id);
    if (!p || this.phase !== 'lobby' || !CHARACTERS.includes(character)) return;
    for (const other of this.players.values()) {
      if (other.id !== id && other.character === character) {
        // Swap: the other player takes the one we leave behind.
        other.character = p.character || CHARACTERS.find((c) => c !== character);
        other.ready = false;
      }
    }
    p.character = character;
    p.ready = false;
  }

  setReady(id, ready) {
    const p = this.players.get(id);
    if (!p || this.phase !== 'lobby' || !p.character) return;
    p.ready = !!ready;
  }

  canStart() {
    if (this.solo) return this.players.size >= 1;
    if (this.players.size !== 2) return false;
    const ps = [...this.players.values()];
    return ps.every((p) => p.ready) && new Set(ps.map((p) => p.character)).size === 2 && ps.every((p) => p.character);
  }

  start() {
    this.phase = 'playing';
    this.puzzles = freshPuzzleState();
  }

  lobbyView() {
    return {
      phase: this.phase,
      solo: this.solo,
      players: [...this.players.values()].map((p) => ({ ...p })),
    };
  }

  /** Who controls a character: in solo the single player controls both. */
  controls(id, character) {
    if (this.solo) return this.players.has(id);
    const p = this.players.get(id);
    return !!p && p.character === character;
  }

  // ---------- play ----------

  view() {
    return {
      phase: this.phase,
      seed: this.seed,
      solution: this.solution,
      puzzles: JSON.parse(JSON.stringify(this.puzzles)),
      gauges: gaugeValues(this.puzzles.valves),
    };
  }

  /**
   * Apply one action from a player. Returns a list of events to broadcast.
   * Every event is { name, ...data }. A 'state' refresh is always sent by the caller afterwards.
   */
  act(id, a) {
    if (this.phase === 'lobby' || !a || typeof a.type !== 'string') return [];
    if (this.phase === 'ending' && a.type !== 'restart') return [];
    const P = this.puzzles;
    const S = this.solution;
    const ev = [];
    const solve = (key, chapterAfter) => {
      if (P.solved[key]) return;
      P.solved[key] = true;
      if (chapterAfter) P.chapter = Math.max(P.chapter, chapterAfter);
      ev.push({ name: 'solved', puzzle: key });
    };

    switch (a.type) {
      case 'fuse': {
        if (!this.controls(id, 'theo') || P.solved.fuses) break;
        const i = a.index | 0;
        if (i < 0 || i >= FUSE_COUNT) break;
        P.fuses[i] = P.fuses[i] ? 0 : 1;
        ev.push({ name: 'fuse', index: i, value: P.fuses[i] });
        if (P.fuses.every((v, k) => v === S.fuses[k])) solve('fuses', 2);
        break;
      }
      case 'glyph': {
        if (!this.controls(id, 'mira') || P.solved.glyphs || !P.solved.fuses) break;
        const i = a.index | 0;
        if (i < 0 || i > 3) break;
        const dir = a.dir === -1 ? -1 : 1;
        P.glyphDials[i] = (P.glyphDials[i] + dir + GLYPH_COUNT) % GLYPH_COUNT;
        ev.push({ name: 'glyph', index: i, value: P.glyphDials[i] });
        break;
      }
      case 'glyphSubmit': {
        if (!this.controls(id, 'mira') || P.solved.glyphs || !P.solved.fuses) break;
        if (P.glyphDials.every((v, k) => v === S.glyphs[k])) solve('glyphs', 3);
        else ev.push({ name: 'glyphWrong' });
        break;
      }
      case 'pipe': {
        if (!this.controls(id, 'theo') || P.solved.melody) break;
        const n = a.index | 0;
        if (n < 0 || n >= PIPE_COUNT) break;
        ev.push({ name: 'pipe', index: n });
        if (!P.solved.glyphs) break; // The organ plays, but the house is not listening yet.
        P.melodyInput.push(n);
        const k = P.melodyInput.length - 1;
        if (S.melody[k] !== n) {
          P.melodyInput = S.melody[0] === n ? [n] : [];
          ev.push({ name: 'melodyWrong' });
        } else if (P.melodyInput.length === S.melody.length) {
          solve('melody', 4);
        }
        break;
      }
      case 'valve': {
        if (!this.controls(id, 'theo') || P.solved.valves || !P.solved.melody) break;
        const i = a.index | 0;
        if (i < 0 || i >= VALVE_COUNT) break;
        const dir = a.dir === -1 ? -1 : 1;
        const next = Math.max(0, Math.min(VALVE_MAX, P.valves[i] + dir));
        if (next === P.valves[i]) {
          ev.push({ name: 'valveStuck', index: i });
          break;
        }
        P.valves[i] = next;
        ev.push({ name: 'valve', index: i, value: next });
        const g = gaugeValues(P.valves);
        if (g.every((v, k) => v === S.gaugeTargets[k])) solve('valves', 5);
        break;
      }
      case 'lever': {
        const who = a.who === 'theo' ? 'theo' : 'mira';
        if (!this.controls(id, who) || P.solved.levers || !P.solved.valves) break;
        const t = this.now();
        P.levers[who] = t;
        ev.push({ name: 'lever', who });
        const other = who === 'mira' ? 'theo' : 'mira';
        if (P.levers[other] && Math.abs(t - P.levers[other]) <= LEVER_WINDOW_MS) {
          // The Resonator sings and the garden door opens: chapter six is getting out.
          solve('levers', 6);
        }
        break;
      }
      case 'leverRelease': {
        // The client asks for a lever to spring back once its window has passed.
        const who = a.who === 'theo' ? 'theo' : 'mira';
        if (P.solved.levers || !P.levers[who]) break;
        if (this.now() - P.levers[who] >= LEVER_WINDOW_MS - 50) {
          P.levers[who] = 0;
          ev.push({ name: 'leverMiss', who });
        }
        break;
      }
      case 'outside': {
        // A sibling stepped through the garden door (or back in). Both out together ends the night.
        const who = a.who === 'theo' ? 'theo' : 'mira';
        if (!this.controls(id, who) || !P.solved.levers || P.solved.escape) break;
        const on = !!a.on;
        if (P.outside[who] === on) break;
        P.outside[who] = on;
        ev.push({ name: 'outside', who, on });
        if (P.outside.mira && P.outside.theo) {
          solve('escape', 7);
          this.phase = 'ending';
        }
        break;
      }
      case 'restart': {
        if (this.phase !== 'ending') break;
        this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
        this.solution = makeSolution(this.seed);
        this.start();
        ev.push({ name: 'restarted' });
        break;
      }
      default:
        break;
    }
    return ev;
  }
}
