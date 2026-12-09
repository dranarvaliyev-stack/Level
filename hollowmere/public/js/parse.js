// What you say over the radio, understood. Shared by the bot companion and its tests.
// The radio pad's reply buttons write sentences in the same shape, so both paths meet here.

export const FUSE_NAMES = ['sun', 'moon', 'star', 'diamond', 'triangle'];
export const GLYPH_NAMES = ['eye', 'fish', 'trident', 'spiral', 'hourglass', 'crescent', 'key', 'waves'];
export const GLYPH_WORDS = [
  'an eye with a line down the middle',
  'a fish',
  'a branch with three prongs, like a trident',
  'a spiral',
  'an hourglass with little bars on its sides',
  'a crescent moon with a dot inside',
  'a key',
  'two wavy lines over a straight one',
];
export const VALVE_NAMES = ['red', 'blue', 'green'];

const GLYPH_KEYS = [
  [/\beyes?\b/, 0],
  [/\bfish\b/, 1],
  [/\b(trident|branch|fork|prongs?|pitchfork|tree)\b/, 2],
  [/\b(spiral|swirl|snail|coil)\b/, 3],
  [/\b(hour ?glass|hourglass|timer)\b/, 4],
  [/\b(crescent|moon)\b/, 5],
  [/\bkey\b/, 6],
  [/\b(waves?|wavy|water|squiggles?)\b/, 7],
];
const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, once: 1, twice: 2 };

// ---------- understanding what you say ----------

function words(text) {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9+\- ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** "sun up, moon down" → { 0: 1, 1: 0 }. Returns null if no symbol is named with a direction. */
export function parseFuses(text) {
  const w = words(text);
  const out = {};
  let n = 0;
  for (let i = 0; i < w.length; i++) {
    const sym = FUSE_NAMES.indexOf(w[i].replace(/s$/, ''));
    if (sym < 0) continue;
    for (let j = i + 1; j < Math.min(w.length, i + 4); j++) {
      if (FUSE_NAMES.includes(w[j].replace(/s$/, ''))) break;
      if (/^(up|on|raise|raised|high)$/.test(w[j])) {
        out[sym] = 1;
        n++;
        break;
      }
      if (/^(down|off|lower|lowered|low)$/.test(w[j])) {
        out[sym] = 0;
        n++;
        break;
      }
    }
  }
  // "only sun and star go up": every other symbol is down.
  if (n && /\bonly\b/.test(text.toLowerCase()) && Object.values(out).every((v) => v === 1)) for (let s = 0; s < 5; s++) if (!(s in out)) out[s] = 0;
  return n ? out : null;
}

/** "eye, fish, spiral, key" → [0, 1, 3, 6] in the order spoken. */
export function parseGlyphs(text) {
  const t = ` ${text.toLowerCase()} `;
  const hits = [];
  for (const [re, id] of GLYPH_KEYS) {
    const g = new RegExp(re.source, 'g');
    let m;
    while ((m = g.exec(t))) hits.push([m.index, id]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  return hits.map((h) => h[1]);
}

/** "3 5 1 2 6" or "three, five…" → pipe indices (0 = longest). */
export function parseNotes(text) {
  const out = [];
  for (const w of words(text)) {
    const n = /^[1-6]$/.test(w) ? +w : NUM_WORDS[w];
    if (n >= 1 && n <= 6) out.push(n - 1);
    else if (/^[1-6]{2,}$/.test(w)) for (const ch of w) out.push(+ch - 1);
  }
  return out;
}

/** "open red twice, close blue" → [{ index: 0, dir: 1, n: 2 }, { index: 1, dir: -1, n: 1 }]. */
export function parseValves(text) {
  const w = words(text);
  const out = [];
  let lastDir = 1;
  const OPEN = /^(open|up|more|raise|increase|\+|plus|right)$/;
  const CLOSE = /^(close|down|less|lower|decrease|-|minus|back|left)$/;
  const colours = w.map((x, i) => (VALVE_NAMES.includes(x) ? i : -1)).filter((i) => i >= 0);
  colours.forEach((i, k) => {
    const prev = k ? colours[k - 1] : -1;
    const next = k < colours.length - 1 ? colours[k + 1] : w.length;
    let dir = 0;
    // A verb right before the colour wins ("close blue"), then one after it ("red up").
    for (let j = i - 1; j > prev && !dir; j--) dir = OPEN.test(w[j]) ? 1 : CLOSE.test(w[j]) ? -1 : 0;
    for (let j = i + 1; j < next && !dir; j++) dir = OPEN.test(w[j]) ? 1 : CLOSE.test(w[j]) ? -1 : 0;
    dir = dir || lastDir;
    let n = 1;
    for (let j = i + 1; j < next; j++) {
      const c = /^[1-4]$/.test(w[j]) ? +w[j] : NUM_WORDS[w[j]];
      if (c >= 1 && c <= 4) {
        n = c;
        break;
      }
    }
    lastDir = dir;
    out.push({ index: VALVE_NAMES.indexOf(w[i]), dir, n });
  });
  return out;
}
