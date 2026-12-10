// The companion: a bot that plays the other sibling when you have nobody to play with.
//
// It is a real second player in the Room: it walks its own half of the house, reads its own
// clues out over the radio, and only does what you ask it to on the machines it controls.
// It never solves your half for you. If you are stuck for a while it gives you a nudge.
//
// You talk to it out loud (hold V), by typing on the radio (Enter), or with the radio pad's
// reply buttons. With Claude available (ai.js), free speech is understood: Claude answers in
// character and turns what you meant into one of the radio commands below, which the same
// rules then carry out. Without it, parse.js understands sentences like "sun up, moon down…".


import * as THREE from 'three';
import { SPAWNS } from './world.js';
import { gaugeValues } from '../shared/logic.js';
import { objectiveFor } from './story.js';

import { FUSE_NAMES, GLYPH_NAMES, GLYPH_WORDS, VALVE_NAMES, parseFuses, parseGlyphs, parseNotes, parseValves } from './parse.js';

// ---------- the walk ----------

// Waypoints through each half of the house. The bot is out of sight until the two halves open,
// but it still walks the route, so the timing feels like a person moving through the rooms.
const ROUTES = {
  theo: {
    fuses: [[30.6, 3.2], [29.4, 0.4], [31.1, -2.3]],
    chalkboard: [[29.4, 0.2], [25.4, 0], [23.0, 0], [19.2, -2.6], [18.3, -4.5]],
    organ: [[18.6, -1.0], [18.3, 3.95]],
    valves: [[15.2, 1.8], [13.2, 0], [11.0, 0], [5.6, 1.2], [-0.55, 0]],
    lever: [[5.0, 2.0], [10.0, 3.6], [11.3, 4.4], [11.0, 5.9], [10.6, 5.9], [3.1, 5.9], [2.0, 4.6], [3.5, 2.6], [9.6, 2.2], [10.1, -3.0], [9.8, -4.55]],
  },
  mira: {
    fuses: [[-22.6, 2.6], [-21.6, -1.0], [-20.35, -3.45]],
    chalkboard: [[-19.0, -1.2], [-17.25, 1.15]],
    organ: [[-17.4, 0], [-15.0, 0], [-11.6, 2.4], [-9.3, 2.3]],
    valves: [[-9.3, 3.6], [-9.0, 5.55]],
    lever: [[-7.0, 4.2], [-3.4, 1.2], [-2.6, 0], [-1.0, 0], [-0.9, -2.5], [0.6, -4.55]],
  },
};
const FACING = {
  theo: { fuses: [1, 0], chalkboard: [0, -1], organ: [0, 1], valves: [-1, 0], lever: [0, -1] },
  mira: { fuses: [0, -1], chalkboard: [1, 0], organ: [0, -1], valves: [0, 1], lever: [0, -1] },
};
// The way out, from either lever: through the garden door in the conservatory's east wall.
const GARDEN = {
  theo: [[10.6, -2.6], [11.0, -0.4], [12.4, -0.2], [14.6, -0.4], [16.4, -1.2]],
  mira: [[2.0, -3.2], [7.6, 1.6], [11.0, 0.3], [12.4, 0.2], [14.6, 0.5], [16.4, 1.1]],
};

const yawToward = (dx, dz) => Math.atan2(-dx, -dz);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class BotBrain {
  constructor({ world, ai = null, voiceBusy = null }) {
    this.world = world;
    this.ai = ai; // CompanionAI, or null
    this.voiceBusy = voiceBusy; // () => true while the line is still being spoken aloud
    this.history = [];
    this.send = () => {};
    this.local = () => {};
    this.id = null;
    this.character = null;
    this.human = null;
    this.view = null;
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = -0.05;
    this.torch = false;
    this.path = [];
    this.arrive = null;
    this.speed = 2.2;
    this.poseTimer = 0;
    this.epoch = 0;
    this.asked = 0;
    this.lines = [];
    this.talking = 0;
    this.lastInfo = '';
    this.lastHeard = 0;
    this.chapter = 0;
    this.stopped = false;
    this.busy = false;
    this.leverReady = false;
    this.outside = false;
  }

  stop() {
    this.stopped = true;
    this.epoch++;
  }

  get other() {
    return this.character === 'mira' ? 'theo' : 'mira';
  }

  get otherName() {
    return this.character === 'mira' ? 'Theo' : 'Mira';
  }

  name() {
    return this.character === 'mira' ? 'Mira' : 'Theo';
  }

  // ---------- messages from the Room ----------

  receive(m) {
    if (this.stopped) return;
    switch (m.t) {
      case 'joined':
        this.id = m.id;
        break;
      case 'lobby':
        this.onLobby(m.lobby);
        break;
      case 'start':
        this.begin(m.s);
        break;
      case 'state':
        this.onState(m.s);
        break;
      case 'event':
        this.onEvent(m.e, m.by === this.id);
        break;
      case 'chat':
        this.history.push({ who: m.id === this.id ? this.name() : this.otherName, text: m.text });
        if (this.history.length > 30) this.history.shift();
        if (m.id !== this.id) this.hear(m.text);
        break;
      case 'pose':
        this.human = m.p;
        break;
      default:
        break;
    }
  }

  onLobby(L) {
    const me = L.players.find((p) => p.id === this.id);
    const you = L.players.find((p) => p.id !== this.id);
    if (!me || L.phase !== 'lobby') return;
    const want = you?.character ? (you.character === 'mira' ? 'theo' : 'mira') : null;
    if (want && me.character !== want) this.send({ t: 'pick', character: want });
    else if (!me.ready && me.character) this.send({ t: 'ready', ready: true });
    this.character = me.character;
  }

  begin(view) {
    this.view = view;
    this.epoch++;
    this.lines = [];
    this.path = [];
    this.outside = false;
    this.leverReady = false;
    const s = SPAWNS[this.character];
    this.pos.copy(s.pos);
    const g = this.world.groundAt(s.pos.x, s.pos.z, s.pos.y + 0.5);
    if (g.y > -Infinity) this.pos.y = g.y;
    this.yaw = s.yaw;
    this.torch = this.character === 'theo';
    this.chapter = view.puzzles.chapter;
    this.run(this.chapter, true);
  }

  onState(view) {
    const prev = this.view;
    this.view = view;
    if (!prev) return;
    if (view.phase === 'playing' && prev.phase !== 'playing') return this.begin(view);
    if (view.puzzles.chapter !== this.chapter) {
      this.chapter = view.puzzles.chapter;
      this.run(this.chapter, false);
    }
  }

  onEvent(e, mine) {
    const C = this.character;
    if (e.name === 'restarted') {
      this.view = null;
      return;
    }
    if (e.name === 'glyphWrong' && C === 'theo') this.say(`Didn't open? Again, left to right: ${this.glyphLine()}`, 600);
    if (e.name === 'glyphWrong' && C === 'mira' && mine) this.say('No luck, the lock shook. Are you sure about the order? Read me all four again, left to right.', 600);
    if (e.name === 'melodyWrong' && C === 'mira') this.say(`That wasn't her song. From the start: ${this.noteLine()}.`, 900);
    if (e.name === 'melodyWrong' && C === 'theo' && mine) this.say('The lamps went dark, so that wasn’t it. Read me the notes again?', 900);
    if (e.name === 'valve' && C === 'mira') this.gaugeReport();
    if (e.name === 'leverMiss' && e.who === this.character) this.say('Mine sprang back. We have to pull within a second of each other. Count us down?', 300);
    if (e.name === 'lever' && e.who === this.other && this.leverReady && !this.view?.puzzles.solved.levers) {
      // You pulled: follow you within the window.
      setTimeout(() => this.pullLever(), 380 + Math.random() * 250);
    }
    if (e.name === 'outside' && e.who === this.other && e.on && !this.outside) this.say('Wait for me!', 200);
  }

  // ---------- speaking ----------

  /** Queue a radio line. It is sent after `delay` ms and the key is held while it is read. */
  say(text, delay = 0) {
    this.lines.push({ text, at: performance.now() + delay });
  }

  /** A line heard on the radio that was not a chat message (Grandpa's broadcasts and tapes). */
  note(who, text) {
    this.history.push({ who, text });
    if (this.history.length > 30) this.history.shift();
  }

  info(text, delay = 0) {
    this.lastInfo = text;
    this.say(text, delay);
  }

  glyphLine() {
    const g = this.view.solution.glyphs;
    return g.map((id, k) => `${['one', 'two', 'three', 'four'][k]}, ${GLYPH_WORDS[id]}`).join('. ') + '.';
  }

  noteLine() {
    return this.view.solution.melody.map((n) => n + 1).join(', ');
  }

  fuseLine() {
    const S = this.view.solution;
    return FUSE_NAMES.map((name, sym) => `${name} ${S.fuses[S.fuseSymbols.indexOf(sym)] ? 'UP' : 'DOWN'}`).join(', ');
  }

  boxOrderLine() {
    return this.view.solution.fuseSymbols.map((s) => FUSE_NAMES[s]).join(', ');
  }

  gaugeReport(immediate = false) {
    clearTimeout(this.gaugeTimer);
    this.gaugeTimer = setTimeout(
      () => {
        if (!this.view || this.view.puzzles.solved.valves || this.character !== 'mira') return;
        const g = gaugeValues(this.view.puzzles.valves);
        const tg = this.view.solution.gaugeTargets;
        const parts = g.map((v, i) => {
          const d = tg[i] - v;
          if (d === 0) return `${VALVE_NAMES[i]} is on its mark`;
          return `${VALVE_NAMES[i]} at ${v}, mark ${tg[i]} (${d > 0 ? `${d} short` : `${-d} over`})`;
        });
        const line = `Gauges: ${parts.join('; ')}.`;
        this.lastInfo = line;
        this.say(line);
      },
      immediate ? 0 : 1400,
    );
  }

  // ---------- understanding you ----------

  hear(text) {
    if (!this.view || this.view.phase === 'lobby') return;
    this.lastHeard = performance.now();
    if (this.ai?.mode) return this.hearAI(text);
    return this.hearRules(text);
  }

  /** Free speech: Claude answers in character and picks the command; the rules carry it out. */
  async hearAI(text) {
    const epoch = this.epoch;
    const asked = ++this.asked;
    // Talking again before the answer came: the newer words win, like in a real conversation.
    this.asking?.abort();
    const abort = (this.asking = new AbortController());
    this.local({ t: 'botThinking', on: true });
    let reply = null;
    let spoke = false;
    const live = () => !this.stopped && epoch === this.epoch && asked === this.asked && !!this.view;
    try {
      reply = await this.ai.ask(this.aiContext(text), {
        signal: abort.signal,
        onSay: (sentence) => {
          if (!live()) return;
          if (!spoke) this.local({ t: 'botThinking', on: false });
          spoke = true;
          this.lines.push({ text: sentence, at: 0, stream: true });
        },
      });
    } catch {
      reply = null;
    }
    if (asked === this.asked) this.local({ t: 'botThinking', on: false });
    if (!live()) return;
    if (!reply) return spoke ? undefined : this.hearRules(text);
    for (const c of reply.commands || []) this.hearRules(c, true);
  }

  aiContext(heard) {
    const P = this.view.puzzles;
    const C = this.character;
    const k = Math.max(0, Math.min(3, (this.chapter || 1) - 1));
    let task;
    if (P.solved.levers) task = 'You both pulled the levers. Now you are getting out into the garden together.';
    else if (P.solved.valves) task = 'At your lever in the conservatory by the Resonator. You must both pull within one second of each other.';
    else if (C === 'theo') task = ['At the fuse box. Your sibling has Grandpa’s sketch of which levers go up.', 'Reading the chalkboard so your sibling can open the glyph lock on the study door.', 'At the pipe organ. Your sibling has the music box card with the notes.', 'At the boiler valves. Your sibling reads the gauges and tells you which way to turn.'][k];
    else task = ['Reading Grandpa’s fuse sketch to your sibling, who is at the fuse box.', 'At the glyph lock on the study door. Your sibling reads the chalkboard symbols.', 'Holding the music box card. Your sibling is at the organ.', 'Reading the gauges while your sibling turns the boiler valves.'][k];
    const facts = [];
    if (!P.solved.valves) {
      if (C === 'theo' && !P.solved.fuses) facts.push(`Your fuse box symbols, left to right: ${this.boxOrderLine()}.`);
      if (C === 'theo' && P.solved.fuses && !P.solved.glyphs) facts.push(`The chalkboard, left to right: ${this.glyphLine()}`);
      if (C === 'theo' && P.solved.glyphs && !P.solved.melody) facts.push('The organ has six pipes; pipe 1 is the longest, on the left.');
      if (C === 'mira' && !P.solved.fuses) facts.push(`Grandpa’s sketch: ${this.fuseLine()}.`);
      if (C === 'mira' && P.solved.fuses && !P.solved.glyphs) facts.push(`The lock takes four symbols; their names are ${GLYPH_NAMES.join(', ')}.`);
      if (C === 'mira' && P.solved.glyphs && !P.solved.melody) facts.push(`The music box card, counting the longest pipe as one: ${this.noteLine()}.`);
    }
    if (this.lastInfo) facts.push(`The last thing you read out: ${this.lastInfo}`);
    if (P.solved.valves && !P.solved.levers) facts.push(this.leverReady ? 'You are standing at your lever, hand on it.' : 'You are on your way to your lever.');
    const partnerTask = objectiveFor(P.chapter || 1, this.other);
    const done = [];
    if (P.solved.fuses) done.push('the power is back on');
    if (P.solved.glyphs) done.push('the study door is open');
    if (P.solved.melody) done.push('Rose’s song opened the organ gate');
    if (P.solved.valves) done.push('the boiler pressure is set and the way to the conservatory is open');
    if (P.solved.levers) done.push('the Resonator is singing and the garden door is open');
    return {
      me: this.name(),
      you: this.otherName,
      chapter: P.chapter || 1,
      where: this.whereLine(),
      task,
      partnerTask: `${partnerTask.title}. ${partnerTask.text} ${partnerTask.hint}`,
      facts,
      done,
      commands: this.aiCommands(),
      history: this.history.slice(0, -1),
      heard,
    };
  }

  /** The radio commands hearRules() acts on right now, for Claude to choose from. */
  aiCommands() {
    const P = this.view.puzzles;
    const C = this.character;
    const c = [
      { cmd: 'again', does: 'repeat the last thing you read out' },
      { cmd: 'where', does: 'say where you are' },
    ];
    if (P.solved.levers) return c.concat({ cmd: 'come outside', does: 'follow your sibling out into the garden' });
    if (P.solved.valves) return c.concat({ cmd: 'count us down', does: 'count three, two, one so you both pull together' }, { cmd: 'pull now', does: 'pull your lever right away' });
    if (C === 'theo') {
      if (!P.solved.fuses) return c.concat({ cmd: 'sketch', does: 'read the order of the symbols on your fuse box' }, { cmd: '<symbol> up, <symbol> down, …', does: `set your fuse levers to what your sibling read; symbols: ${FUSE_NAMES.join(', ')}` });
      if (!P.solved.glyphs) return c.concat({ cmd: 'chalkboard', does: 'read the four chalkboard symbols again, left to right' });
      if (!P.solved.melody) return c.concat({ cmd: 'notes <n>, <n>, <n>, <n>, <n>', does: 'play the organ pipes in that order, by number from 1 to 6' });
      return c.concat({ cmd: '<open|close> <red|blue|green> <1-4> times', does: 'turn a boiler valve that many times; join several with "and"' });
    }
    if (!P.solved.fuses) return c.concat({ cmd: 'sketch', does: 'read Grandpa’s fuse sketch out' });
    if (!P.solved.glyphs) return c.concat({ cmd: '<glyph>, <glyph>, <glyph>, <glyph>', does: `enter four symbols on the lock, left to right; names: ${GLYPH_NAMES.join(', ')}` });
    if (!P.solved.melody) return c.concat({ cmd: 'notes', does: 'read the numbers on the music box card' });
    return c.concat({ cmd: 'gauges', does: 'read the three gauges' });
  }

  /** The bot's own rules. `quiet`: Claude already answered, so no "Sorry, I didn't get that". */
  hearRules(text, quiet = false) {
    this.quiet = quiet;
    try {
      return this.understand(text);
    } finally {
      this.quiet = false;
    }
  }

  understand(text) {
    const t = text.toLowerCase();
    const P = this.view.puzzles;
    const C = this.character;

    if (/\b(again|repeat|what did you say|say that|pardon|sorry\?)\b/.test(t)) return this.say(this.lastInfo || 'I haven’t found anything yet. Give me a second.', 500);
    if (/\bwhere\b/.test(t)) return this.say(this.whereLine(), 500);
    if (/\b(hello|hi|hey)\b/.test(t) && t.length < 16) return this.quiet ? undefined : this.say(`Hey. I'm here.`, 400);

    if (P.solved.levers) {
      if (/\b(out|outside|garden|door|come|go|lets go)\b/.test(t)) return this.say('Right behind you.', 400);
      return;
    }
    if (P.solved.valves) return this.hearLevers(t);

    if (C === 'theo') {
      if (!P.solved.fuses) {
        const f = parseFuses(text);
        if (f) return this.doFuses(f);
        if (/\b(sketch|which|what|levers?|symbols?)\b/.test(t)) return this.say(`The box goes, left to right: ${this.boxOrderLine()}. Which ones go up?`, 500);
        return this.confused('Tell me symbol by symbol, like “sun up, moon down”.');
      }
      if (!P.solved.glyphs) {
        if (/\b(chalk|board|symbols?|glyphs?|code|what)\b/.test(t)) return this.say(this.glyphLine(), 500);
        return this.confused('I’ll read the chalkboard again if you say “again”.');
      }
      if (!P.solved.melody) {
        const n = parseNotes(text);
        if (n.length) return this.doNotes(n);
        return this.confused('Give me the pipes by number, longest on the left is one. Like “3, 5, 1, 2, 6”.');
      }
      const v = parseValves(text);
      if (v.length) return this.doValves(v);
      return this.confused('Tell me a colour and which way, like “open red twice” or “close blue”.');
    }

    // Mira
    if (!P.solved.fuses) {
      if (/\b(sketch|fuse|which|what|levers?|symbols?|up|down)\b/.test(t)) return this.say(`The sketch says: ${this.fuseLine()}.`, 500);
      return this.confused('Ask me about the sketch and I’ll read it out.');
    }
    if (!P.solved.glyphs) {
      const g = parseGlyphs(text);
      if (g.length) return this.doGlyphs(g);
      return this.confused('Name the four chalkboard symbols left to right: eye, fish, trident, spiral, hourglass, crescent, key or waves.');
    }
    if (!P.solved.melody) {
      if (/\b(notes?|song|card|music|which|what|pipes?)\b/.test(t)) return this.say(`Counting your longest pipe as one: ${this.noteLine()}.`, 500);
      return this.confused('Ask me for the notes whenever you’re ready.');
    }
    if (/\b(gauges?|needles?|read|what|how)\b/.test(t)) return this.gaugeReport(true);
    return this.confused('Turn a valve and I’ll read you the gauges.');
  }

  confused(help) {
    if (this.quiet) return;
    const now = performance.now();
    if (now - (this.lastConfused || 0) < 4000) return;
    this.lastConfused = now;
    this.say(`Sorry, I didn’t get that. ${help}`, 700);
  }

  whereLine() {
    const C = this.character;
    const P = this.view.puzzles;
    if (P.solved.levers) return this.outside ? 'I’m outside in the garden, by the path.' : 'Heading for the garden door, east end of the conservatory.';
    if (P.solved.valves) return this.leverReady ? 'At my lever in the conservatory, the one on the right as you face the Resonator.' : 'On my way to the conservatory.';
    if (C === 'theo') return ['In the store room, at the fuse box.', 'In the workshop by the chalkboard.', 'At the pipe organ in the workshop.', 'In the boiler room at the valves.'][Math.min(3, this.chapter - 1)];
    return ['In the study, at Grandpa’s desk.', 'At the study door, by the glyph lock.', 'In the library, at the music box.', 'In the library, by the gauges.'][Math.min(3, this.chapter - 1)];
  }

  hearLevers(t) {
    if (!this.leverReady) return this.say('Almost at my lever, hang on.', 400);
    if (/\b(count|countdown|ready|three|3)\b/.test(t)) return this.countdown();
    if (/\b(pull|now|go)\b/.test(t)) return setTimeout(() => this.pullLever(), 250);
    return this.confused('Say “count us down”, or just pull yours and I’ll follow.');
  }

  async countdown() {
    if (this.counting) return;
    this.counting = true;
    const ep = this.epoch;
    this.say('On my count. Three…', 200);
    await sleep(1300);
    this.say('Two…');
    await sleep(1100);
    this.say('One…');
    await sleep(1100);
    if (ep !== this.epoch) return (this.counting = false);
    this.say('Pull!');
    await sleep(150);
    this.pullLever();
    this.counting = false;
  }

  pullLever() {
    if (!this.leverReady || this.view?.puzzles.solved.levers) return;
    this.send({ t: 'action', a: { type: 'lever', who: this.character } });
  }

  // ---------- doing things ----------

  async doFuses(map) {
    if (this.busy) return;
    this.busy = true;
    const S = this.view.solution;
    const named = Object.keys(map).map((s) => FUSE_NAMES[s]);
    this.say(named.length === 5 ? 'Okay, setting all five.' : `Okay: ${named.join(', ')}.`, 300);
    await sleep(900);
    for (let i = 0; i < 5; i++) {
      const sym = S.fuseSymbols[i];
      if (!(sym in map)) continue;
      if (this.view.puzzles.fuses[i] !== map[sym]) {
        this.send({ t: 'action', a: { type: 'fuse', index: i } });
        await sleep(550);
      }
    }
    await sleep(900);
    this.busy = false;
    if (!this.view.puzzles.solved.fuses) {
      const up = FUSE_NAMES.filter((n, sym) => this.view.puzzles.fuses[S.fuseSymbols.indexOf(sym)]);
      this.say(`Done. Up now: ${up.join(', ') || 'none'}. Still dark, though. ${Object.keys(map).length < 5 ? 'What about the others?' : 'Check the sketch again?'}`);
    }
  }

  async doGlyphs(list) {
    if (this.busy) return;
    if (list.length < 4) return this.say(`I got ${list.map((g) => GLYPH_NAMES[g]).join(', ')}. I need all four, left to right.`, 500);
    this.busy = true;
    const want = list.slice(0, 4);
    this.say(`${want.map((g) => GLYPH_NAMES[g]).join(', ')}. Turning the dials.`, 300);
    await sleep(900);
    for (let i = 0; i < 4; i++) {
      let cur = this.view.puzzles.glyphDials[i];
      let diff = (want[i] - cur + 8) % 8;
      const dir = diff <= 4 ? 1 : -1;
      let steps = dir === 1 ? diff : 8 - diff;
      while (steps-- > 0) {
        this.send({ t: 'action', a: { type: 'glyph', index: i, dir } });
        await sleep(260);
      }
    }
    await sleep(500);
    this.send({ t: 'action', a: { type: 'glyphSubmit' } });
    await sleep(800);
    this.busy = false;
  }

  async doNotes(notes) {
    if (this.busy) return;
    this.busy = true;
    this.say(`Playing ${notes.map((n) => n + 1).join(', ')}.`, 300);
    await sleep(1000);
    for (const n of notes) {
      if (this.view.puzzles.solved.melody) break;
      this.send({ t: 'action', a: { type: 'pipe', index: n } });
      await sleep(720);
    }
    this.busy = false;
    const P = this.view.puzzles;
    if (!P.solved.melody && notes.length < 5 && P.melodyInput.length) this.say(`That's ${P.melodyInput.length} lamp${P.melodyInput.length > 1 ? 's' : ''} lit. What comes next?`, 600);
  }

  async doValves(list) {
    if (this.busy) return;
    this.busy = true;
    const desc = list.map((v) => `${v.dir > 0 ? 'opening' : 'closing'} ${VALVE_NAMES[v.index]}${v.n > 1 ? ` ${v.n} notches` : ''}`).join(', ');
    this.say(`${desc[0].toUpperCase()}${desc.slice(1)}.`, 300);
    await sleep(800);
    for (const v of list) {
      for (let k = 0; k < v.n; k++) {
        this.send({ t: 'action', a: { type: 'valve', index: v.index, dir: v.dir } });
        await sleep(600);
      }
    }
    this.busy = false;
    const vs = this.view.puzzles.valves;
    if (!this.view.puzzles.solved.valves) this.say(`Valves now: red ${vs[0]}, blue ${vs[1]}, green ${vs[2]}. How do the gauges look?`, 700);
  }

  // ---------- each chapter, from the bot's side ----------

  async run(chapter, fresh) {
    const ep = ++this.epoch;
    const alive = () => ep === this.epoch && !this.stopped;
    const wait = async (ms) => {
      await sleep(ms);
      return alive();
    };
    const C = this.character;
    const R = ROUTES[C];
    this.busy = false;
    this.leverReady = false;
    const go = async (key) => {
      await this.walk(R[key], FACING[C][key]);
      return alive();
    };
    const nudge = (ms, text) =>
      setTimeout(() => {
        if (alive() && performance.now() - this.lastHeard > ms * 0.8) this.say(text);
      }, ms);

    if (chapter === 1) {
      if (fresh && !(await wait(19000))) return;
      if (C === 'theo') {
        this.say("Mira? It's Theo. I'm in the cellar and it's pitch black down here. Torch on.");
        if (!(await go('fuses'))) return;
        this.info(`Found the fuse box. Five levers, each with a symbol. Left to right: ${this.boxOrderLine()}. Which ones go up? Grandpa's sketch should be on your desk.`, 400);
        nudge(80000, 'Mira, the blue wiring sketch is on the study desk. Tell me which symbols go up, like “sun up, moon down”.');
      } else {
        this.say("Theo? It's Mira. I'm upstairs in the study. There's a wiring sketch on Grandpa's desk, let me look.");
        if (!(await go('fuses'))) return;
        this.info(`Got it. Go by the symbols, not the order of the levers: ${this.fuseLine()}.`, 400);
        nudge(90000, 'Theo, the fuse box is on the far wall of the store room. Press F for your torch, then flip the levers by symbol.');
      }
    } else if (chapter === 2) {
      if (!(await wait(9000))) return;
      if (C === 'theo') {
        this.torch = false;
        this.say("Lights! The power door's open. There's a chalkboard in the workshop, going to look.");
        if (!(await go('chalkboard'))) return;
        this.info(`Four boxed symbols on the chalkboard. Left to right: ${this.glyphLine()}`, 500);
        nudge(100000, 'Mira, the lock is right by the study door. Turn each dial to the symbol I read out, then pull the handle.');
      } else {
        this.say("The lights are on up here too! The study door has a lock with four symbol dials. I bet the code is somewhere down with you. What do you see?");
        if (!(await go('chalkboard'))) return;
        this.lastInfo = 'The lock has four dials, eight symbols each. I need the four from your side, left to right.';
        nudge(100000, 'Theo, try the workshop through the power door. Is there anything written on the walls?');
      }
    } else if (chapter === 3) {
      if (!(await wait(9000))) return;
      if (C === 'theo') {
        this.say("You're through! I'll go to the organ.");
        if (!(await go('organ'))) return;
        this.info("I'm at the organ. Six pipes, longest on the left is pipe one. What's the song?", 400);
        nudge(110000, 'Mira, Rose’s music box is on the library table. Wind it and read me the card.');
      } else {
        this.say("I'm in the library. Rose's music box is on the table. Winding it.");
        if (!(await go('organ'))) return;
        if (!(await wait(2500))) return;
        this.info(`There's a card with five notes. Counting your longest pipe as one: ${this.noteLine()}.`);
        nudge(110000, 'Theo, the pipe organ is on the workshop’s south wall. The longest pipe on the left is one.');
      }
    } else if (chapter === 4) {
      if (!(await wait(9000))) return;
      if (C === 'theo') {
        this.say('Gate’s up. Heading for the boiler room.');
        if (!(await go('valves'))) return;
        this.info('I’m at the valves: red, blue and green, all closed. Each valve pushes its own gauge by two and the next colour’s by one. Tell me what to turn.', 400);
        nudge(120000, 'If it helps: tell me how far each needle is from its green mark, and which valve to open.');
      } else {
        this.say('Three gauges on the library wall. Going over.');
        if (!(await go('valves'))) return;
        this.info('Each gauge has a green mark. I’ll read them after every turn. Each valve pushes its own colour by two and the next colour by one.');
        this.gaugeReport();
        nudge(120000, 'Theo, the valves are on the boiler room’s west wall. Click to open, right-click to close.');
      }
    } else if (chapter === 5) {
      if (!(await wait(8000))) return;
      this.say(C === 'theo' ? 'The stair gate swung open! Coming up to the conservatory.' : 'The bookcase opened! I’m going through to the conservatory.');
      if (!(await go('lever'))) return;
      this.leverReady = true;
      this.info('I’m at my lever. Say “count us down”, or just pull yours and I’ll pull with you.', 300);
    } else if (chapter === 6) {
      if (!(await wait(2500))) return;
      this.say('Did you hear that? The Resonator… and the garden door just unlocked.');
      if (!(await wait(9000))) return;
      this.info('Let’s get out of here. Garden door, east end of the conservatory. I’ll meet you outside.');
      await this.walk(GARDEN[C], [-1, 0]);
      if (!alive()) return;
      this.outside = true;
      this.send({ t: 'action', a: { type: 'outside', who: C, on: true } });
      this.say('I’m out. It’s stopped raining. Come on!', 600);
    }
  }

  // ---------- moving ----------

  walk(points, face) {
    return new Promise((resolve) => {
      this.path = points.map(([x, z]) => new THREE.Vector3(x, 0, z));
      this.face = face;
      if (this.arrive) this.arrive();
      this.arrive = resolve;
    });
  }

  update(dt) {
    if (this.stopped || !this.character || !this.view) return;
    const now = performance.now();
    // Radio lines: hold the key while the line is read, then let go.
    // Sentences streamed from Claude go out at once: the voice queue plays them in order, and
    // fetching each one early is what keeps the gaps short.
    while (this.lines.length && this.lines[0].stream) {
      const l = this.lines.shift();
      if (this.talking <= 0) this.send({ t: 'ptt', on: true });
      this.send({ t: 'chat', text: l.text });
      this.talking = Math.max(this.talking, 0) + Math.min(6, 0.6 + l.text.length * 0.03);
    }
    if (this.talking > 0) {
      this.talking -= dt;
      // Spoken aloud, the line can run longer than the estimate: keep the key held until done.
      if (this.talking <= 0 && this.voiceBusy?.()) this.talking = 0.1;
      if (this.talking <= 0) this.send({ t: 'ptt', on: false });
    } else if (this.lines.length && this.lines[0].at <= now) {
      const l = this.lines.shift();
      this.send({ t: 'ptt', on: true });
      this.send({ t: 'chat', text: l.text });
      this.talking = Math.min(6, 1 + l.text.length * 0.035);
      if (this.lines.length) this.lines[0].at = Math.max(this.lines[0].at, now + this.talking * 1000 + 500);
    }

    if (this.path.length) {
      const target = this.path[0];
      const dx = target.x - this.pos.x;
      const dz = target.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      const step = this.speed * dt;
      if (d <= step) {
        this.pos.x = target.x;
        this.pos.z = target.z;
        this.path.shift();
        if (!this.path.length) {
          if (this.face) this.targetYaw = yawToward(this.face[0], this.face[1]);
          const r = this.arrive;
          this.arrive = null;
          setTimeout(() => r && r(), 400);
        }
      } else {
        this.pos.x += (dx / d) * step;
        this.pos.z += (dz / d) * step;
        this.targetYaw = yawToward(dx, dz);
      }
      const g = this.world.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.5);
      if (g.y > -Infinity) this.pos.y += (g.y - this.pos.y) * Math.min(1, dt * 12);
    } else if (this.outside && this.human) {
      // Waiting in the garden: watch for you.
      this.targetYaw = yawToward(this.human[0] - this.pos.x, this.human[2] - this.pos.z);
    }
    if (this.targetYaw !== undefined) {
      let dy = this.targetYaw - this.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      this.yaw += dy * Math.min(1, dt * 6);
    }

    this.poseTimer -= dt;
    if (this.poseTimer <= 0) {
      this.poseTimer = 1 / 15;
      const p = this.pos;
      this.send({ t: 'pose', c: this.character, p: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3), +this.yaw.toFixed(3), this.pitch, this.torch ? 1 : 0] });
    }
  }
}
