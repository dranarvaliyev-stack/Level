// The story of Hollowmere: Elias's broadcasts and tapes, chapter cards, and each sibling's objectives.

import { audio } from './audio.js';

export const CHARACTERS_INFO = {
  mira: {
    name: 'Mira Vane',
    short: 'Mira',
    role: 'The elder sister. An architect who reads plans the way other people read faces.',
    start: 'Starts in the study, upstairs.',
    traits: ['Reads the house: sketches, gauges, the music box', 'Works the glyph lock and the library'],
    color: '#c8961e',
  },
  theo: {
    name: 'Theo Vane',
    short: 'Theo',
    role: 'The younger brother. A musician who fixes things by hitting them, gently.',
    start: 'Starts in the cellar, in the dark.',
    traits: ['Works the machines: fuses, pipe organ, boiler valves', 'Reads the workshop chalkboard'],
    color: '#2a9a9a',
  },
};

export const CHAPTERS = {
  1: { num: 'Chapter One', title: 'Static', line: 'The storm took the road an hour ago.' },
  2: { num: 'Chapter Two', title: 'Words Without Shapes', line: 'Some things can only be described.' },
  3: { num: 'Chapter Three', title: 'Rose’s Song', line: 'She hummed it every evening.' },
  4: { num: 'Chapter Four', title: 'Pressure', line: 'Three valves below, three gauges above.' },
  5: { num: 'Chapter Five', title: 'Resonance', line: 'Together, this time.' },
  6: { num: 'Chapter Six', title: 'Out', line: 'The garden door is open.' },
};

const OBJECTIVES = {
  1: {
    mira: ['Restore the power', 'Grandpa’s wiring sketch is on the study desk. Theo has the fuse box. Tell him how to set it.', 'The sketch lists the levers by symbol. Theo’s box shows the same symbols in a different order. Describe each symbol and whether it goes UP or DOWN.'],
    theo: ['Restore the power', 'It’s pitch black. Find the fuse box in the store room. Mira may know how it should be set.', 'The fuse box is on the far wall (press F for the torch). Each lever has a symbol label. Ask Mira which symbols go up.'],
  },
  2: {
    mira: ['Open the study door', 'The door to the library is sealed by a four-glyph lock. The code is somewhere in the cellar.', 'Theo can read four glyphs off the workshop chalkboard. Turn each dial to match his description, then pull the handle.'],
    theo: ['Find the code for Mira’s door', 'The power door is open. Grandpa’s workshop chalkboard is covered in his symbols.', 'The four boxed glyphs on the chalkboard are the code, read left to right. Describe their shapes to Mira.'],
  },
  3: {
    mira: ['Rose’s song', 'Rose’s music box is on the library table. Theo has the pipes.', 'Wind the music box and read its card. The lowest staff line is Theo’s longest pipe. Tell him the five notes in order.'],
    theo: ['Play Rose’s song', 'The pipe organ in the workshop opens the gate to the boiler room. Mira can hear the song.', 'Six pipes, longest (lowest) on your left. Mira knows the five notes. Lamps above the keys count each right note.'],
  },
  4: {
    mira: ['Read the pressure', 'Three gauges on the library wall. Each needle has to rest on its green mark.', 'Each of Theo’s valves moves two gauges: its own colour a lot, the next one a little. Read the needles to him after every turn.'],
    theo: ['Balance the boiler', 'Three valves on the boiler room wall. Only Mira can see the gauges they feed.', 'Click a valve to open it a notch, right-click to close it. Each valve moves its own colour’s gauge by 2 and the next colour’s by 1.'],
  },
  5: {
    mira: ['Meet in the conservatory', 'The bookcase has opened. Find your lever by the Resonator.', 'Stand at your lever and count down with Theo over the radio. Pull within a second of each other.'],
    theo: ['Meet in the conservatory', 'The stair gate is open. Climb up to the conservatory and find your lever.', 'Stand at your lever and count down with Mira over the radio. Pull within a second of each other.'],
  },
  6: {
    mira: ['Get out, together', 'The garden door at the east end of the conservatory is open. Step outside with Theo.', 'Walk through the glass door past the Resonator. You both have to be outside for the night to end.'],
    theo: ['Get out, together', 'The garden door at the east end of the conservatory is open. Step outside with Mira.', 'Walk through the glass door past the Resonator. You both have to be outside for the night to end.'],
  },
};

export function objectiveFor(chapter, character) {
  const o = (OBJECTIVES[chapter] || OBJECTIVES[1])[character] || OBJECTIVES[1].mira;
  return { title: o[0], text: o[1], hint: o[2] };
}

// Elias speaks over the radio after each step. Both siblings hear the same broadcast.
const BROADCASTS = {
  intro: [
    'Is this thing on? Mira. Theo. If you’re hearing this, you both came. I wasn’t sure you would.',
    'I’m sorry about the doors. The house is going to keep you apart for a little while. One of my old tricks.',
    'You each have a radio. Use it. You two used to talk all night through the vent between your bedrooms.',
    'Theo, you’re in the cellar. Mira, the study. Start with the lights. That fuse box never did like me.',
  ],
  fuses: ['There. Light. Rose always said the house looked happiest lit from the inside.', 'Mira, the library door is next. Your brother has the words for it, even if they aren’t really words.'],
  glyphs: ['The library. Rose’s room, really. Her music box is still on the table.', 'Wind it for me, Mira. Theo, the pipes are waiting. You built half of them.'],
  melody: ['That song. She hummed it every evening while I fixed whatever I’d broken.', 'You played it just like her, Theo. Now the boiler. Mind the pressure, and listen to your sister.'],
  valves: ['The pressure’s holding. The way is open.', 'Come to the conservatory, both of you. There’s a lever each. Together, this time.'],
};

// The two of them, outside, as the storm breaks.
const OUTSIDE = [
  ['Mira', 'It stopped raining.'],
  ['Theo', 'He planned that too, probably.'],
  ['Mira', 'Probably.'],
  ['Theo', 'Same time next year?'],
  ['Mira', 'Same time next year.'],
];

const ENDING = [
  'If the Resonator is singing, then you did it together. That was always the whole point.',
  'I built this house to carry sound. Every pipe, every wall, so Rose could hear me working from anywhere in it.',
  'After she passed, the house went quiet. And so did the two of you.',
  'I won’t be here when you hear this. The doctors were kind about it, but honest.',
  'The doors were never locked to keep you in. Only to keep you talking.',
  'Hollowmere is yours now. Both of yours. Keep it loud.',
];

export const TAPES = {
  study: {
    title: 'Tape: “Eleven chimneys”',
    lines: [
      'Tape one. Mira, you were seven when you first drew this house.',
      'You gave it eleven chimneys and a slide instead of a staircase. I kept every drawing. They’re in this desk.',
      'The slide was a good idea. I never told you that. I’m telling you now.',
    ],
  },
  store: {
    title: 'Tape: “The paint-can drums”',
    lines: [
      'Theo. This cellar was your stage. You and a drum kit made of paint cans.',
      'Your grandmother pretended to complain. Then she sat at the top of the stairs and listened. Every single time.',
      'Turn the lights on, would you? It’s no good playing to a dark room.',
    ],
  },
  library: {
    title: 'Tape: “The argument”',
    lines: [
      'Three years ago, after the funeral, you two stood in this room and said things neither of you meant.',
      'I heard every word through the pipes. This house carries everything.',
      'I should have said something then. I’m saying it now: you were both grieving the same woman. Badly. Together would have been easier.',
    ],
  },
  workshop: {
    title: 'Tape: “The Resonator”',
    lines: [
      'The Resonator is the best thing I ever built, and the most useless.',
      'It does one thing. It plays the whole house like an instrument. Rose called it my very expensive doorbell.',
      'It takes two people to start it. That part was on purpose.',
    ],
  },
  boiler: {
    title: 'Tape: “Pressure”',
    lines: [
      'The boiler and I have an understanding. I don’t shout at it, and it doesn’t explode.',
      'Three valves down here, three gauges up in the library. You’ll need your sister for this one, Theo.',
      'You always needed her for the hard parts. And she always needed you for the brave ones.',
    ],
  },
  cons: {
    title: 'Tape: “Rose’s garden”',
    lines: [
      'Rose planted every one of these. The lemon tree is older than both of you.',
      'She talked to it every morning. Said it grew better for the company.',
      'So do people, I think. Water it, would you?',
    ],
  },
};

export class Story {
  constructor({ ui, character }) {
    this.ui = ui;
    this.character = character;
    this.queue = [];
    this.current = null;
    this.timer = 0;
    this.playingTape = null;
    this.heard = new Set();
    this.onHeard = null;
    // Optional: (who, text) => Promise<boolean> that speaks a line aloud and resolves when done
    // (true if it was spoken). Lines then last as long as the voice, not a reading timer.
    this.voice = null;
    this.hush = null; // stops the voice
    this.onLine = null; // (speaker, text) => void, for the companion's memory
  }

  isPlaying(id) {
    return this.playingTape === id;
  }

  get busy() {
    return !!this.current;
  }

  stopAll() {
    this.queue = [];
    this.current = null;
    this.playingTape = null;
    this.hush?.();
    this.ui.subtitle(null);
  }

  say(lines, { speaker = 'Elias', radio = false, tape = null, after = null } = {}) {
    if (tape) this.playingTape = tape;
    lines.forEach((line, k) => {
      const [who, text] = Array.isArray(line) ? line : [speaker, line];
      this.queue.push({ speaker: who, text, radio, tape, after: k === lines.length - 1 ? after : null });
    });
    if (!this.current) this.next();
  }

  next() {
    const item = this.queue.shift();
    if (!item) {
      this.current = null;
      this.playingTape = null;
      this.ui.subtitle(null);
      return;
    }
    this.current = item;
    if (item.radio) audio.squelch(true);
    this.ui.subtitle(item.speaker, item.text, item.radio);
    this.onLine?.(item.speaker, item.text);
    // Long enough to read comfortably: about 14 characters a second, never under 2.6 s.
    const read = Math.max(2.6, 1.2 + item.text.length / 14);
    this.timer = read;
    const who = /^Elias/.test(item.speaker) ? 'elias' : /^Mira/.test(item.speaker) ? 'mira' : /^Theo/.test(item.speaker) ? 'theo' : null;
    const p = who && this.voice ? this.voice(who, item.text) : null;
    if (p) {
      // Spoken: the subtitle stays up until the voice finishes (with a safety limit).
      this.timer = 30;
      p.then((spoken) => {
        if (this.current !== item) return;
        this.timer = spoken ? 0.35 : read;
      });
    }
  }

  update(dt) {
    if (!this.current) return;
    this.timer -= dt;
    if (this.timer <= 0) {
      const done = this.current;
      if (done.radio && !this.queue.length) audio.squelch(false);
      if (done.after) done.after();
      this.next();
    }
  }

  skip() {
    if (!this.current) return;
    this.timer = 0;
    this.hush?.();
  }

  broadcast(key, after) {
    if (key === 'outside') {
      this.stopAll();
      this.lastBroadcast = key;
      this.say(OUTSIDE, { after });
      return;
    }
    const lines = key === 'levers' ? ENDING : BROADCASTS[key];
    if (!lines) return;
    this.stopAll();
    audio.staticBurst(0.8, 0.1);
    this.lastBroadcast = key;
    this.say(lines, { radio: key !== 'levers', speaker: key === 'levers' ? 'Elias, through the Resonator' : 'Elias, on the radio', after });
  }

  replayBroadcast() {
    this.broadcast(this.lastBroadcast && this.lastBroadcast !== 'outside' ? this.lastBroadcast : 'intro');
  }

  toggleTape(id) {
    if (this.playingTape === id) {
      this.stopAll();
      return;
    }
    const tape = TAPES[id];
    if (!tape) return;
    this.stopAll();
    this.heard.add(id);
    if (this.onHeard) this.onHeard(id, tape.title);
    this.ui.toast(tape.title);
    this.say(tape.lines, { speaker: 'Elias, on tape', tape: id });
  }
}
