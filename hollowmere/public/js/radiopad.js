// The radio pad: press Enter to bring the radio up, then type, or use the reply buttons.
// The buttons write ordinary sentences ("Sun up, moon down…"), so they work the same whether
// your partner is a friend (who reads them in their radio log) or the bot (which understands them).

import { drawGlyph, drawFuseSymbol, PIPE_COLORS } from './docs.js';
import { FUSE_NAMES, GLYPH_NAMES, VALVE_NAMES } from './parse.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);

function icon(draw, size = 44, bg = null) {
  const c = document.createElement('canvas');
  c.width = c.height = size * 2;
  const ctx = c.getContext('2d');
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size * 2, size * 2);
  }
  draw(ctx, size);
  c.className = 'ico';
  return c;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export class RadioPad {
  constructor(root, { send }) {
    this.root = root;
    this.send = send;
  }

  /** Build the buttons that make sense for this chapter and this sibling. */
  build(chapter, me, partner) {
    const R = this.root;
    R.innerHTML = '';
    const P = partner === 'theo' ? 'Theo' : 'Mira';
    const section = (title) => {
      const s = el('div', 'pad-sec');
      s.append(el('p', 'pad-title', title));
      R.append(s);
      return s;
    };
    const quick = (s, label, text) => {
      const b = el('button', 'chip', label);
      b.type = 'button';
      b.addEventListener('click', () => this.send(text));
      s.append(b);
      return b;
    };

    if (chapter === 1 && me === 'mira') {
      const s = section(`Tell ${P} how to set the fuse levers`);
      const state = {};
      const rows = el('div', 'pad-rows');
      FUSE_NAMES.forEach((name, sym) => {
        const row = el('div', 'pad-row');
        row.append(icon((ctx, n) => drawFuseSymbol(ctx, sym, n, n, n * 1.4, '#efe6d2'), 22), el('span', 'pad-name', cap(name)));
        for (const [v, lab] of [
          [1, 'Up'],
          [0, 'Down'],
        ]) {
          const b = el('button', 'tog', lab);
          b.type = 'button';
          b.addEventListener('click', () => {
            state[sym] = state[sym] === v ? undefined : v;
            row.querySelectorAll('.tog').forEach((x, k) => x.classList.toggle('on', state[sym] === (k ? 0 : 1)));
          });
          row.append(b);
        }
        rows.append(row);
      });
      s.append(rows);
      const go = el('button', 'chip send', 'Send');
      go.type = 'button';
      go.addEventListener('click', () => {
        const parts = FUSE_NAMES.map((n, sym) => (state[sym] === undefined ? null : `${n} ${state[sym] ? 'up' : 'down'}`)).filter(Boolean);
        if (parts.length) this.send(cap(parts.join(', ')) + '.');
      });
      s.append(go);
    }
    if (chapter === 1 && me === 'theo') quick(section('Ask'), 'What does the sketch say?', 'Mira, what does the sketch say? Which symbols go up?');

    if (chapter === 2 && me === 'theo') {
      const s = section(`Read the chalkboard to ${P}, left to right`);
      const seq = [];
      const slots = el('div', 'pad-slots');
      const draw = () => {
        slots.innerHTML = '';
        for (let k = 0; k < 4; k++) {
          const slot = el('span', 'slot');
          if (seq[k] !== undefined) slot.append(icon((ctx, n) => drawGlyph(ctx, seq[k], n, n, n * 1.8, '#efe6d2'), 18));
          else slot.textContent = k + 1;
          slots.append(slot);
        }
      };
      const grid = el('div', 'pad-grid');
      GLYPH_NAMES.forEach((name, id) => {
        const b = el('button', 'glyph');
        b.type = 'button';
        b.title = name;
        b.append(icon((ctx, n) => drawGlyph(ctx, id, n, n, n * 1.7, '#efe6d2'), 22), el('span', null, cap(name)));
        b.addEventListener('click', () => {
          if (seq.length < 4) seq.push(id);
          draw();
        });
        grid.append(b);
      });
      draw();
      s.append(slots, grid);
      const row = el('div', 'pad-actions');
      const clear = el('button', 'chip ghost', 'Clear');
      clear.type = 'button';
      clear.addEventListener('click', () => {
        seq.length = 0;
        draw();
      });
      const go = el('button', 'chip send', 'Send');
      go.type = 'button';
      go.addEventListener('click', () => seq.length && this.send(cap(seq.map((g) => GLYPH_NAMES[g]).join(', ')) + '.'));
      row.append(clear, go);
      s.append(row);
    }
    if (chapter === 2 && me === 'mira') quick(section('Ask'), 'What’s on the chalkboard?', 'Theo, what symbols are on the chalkboard? Left to right.');

    if (chapter === 3 && me === 'mira') {
      const s = section(`Give ${P} the notes. Pipe 1 is his longest, on the left`);
      const seq = [];
      const slots = el('div', 'pad-slots');
      const draw = () => {
        slots.innerHTML = '';
        for (let k = 0; k < 5; k++) slots.append(el('span', 'slot' + (seq[k] !== undefined ? ' full' : ''), seq[k] !== undefined ? String(seq[k] + 1) : '·'));
      };
      const grid = el('div', 'pad-pipes');
      for (let i = 0; i < 6; i++) {
        const b = el('button', 'pipe', String(i + 1));
        b.type = 'button';
        b.style.setProperty('--pc', PIPE_COLORS[i]);
        b.style.setProperty('--ph', `${100 - i * 11}%`);
        b.addEventListener('click', () => {
          if (seq.length < 5) seq.push(i);
          draw();
        });
        grid.append(b);
      }
      draw();
      s.append(slots, grid);
      const row = el('div', 'pad-actions');
      const clear = el('button', 'chip ghost', 'Clear');
      clear.type = 'button';
      clear.addEventListener('click', () => {
        seq.length = 0;
        draw();
      });
      const go = el('button', 'chip send', 'Send');
      go.type = 'button';
      go.addEventListener('click', () => seq.length && this.send(`Pipes ${seq.map((n) => n + 1).join(', ')}.`));
      row.append(clear, go);
      s.append(row);
    }
    if (chapter === 3 && me === 'theo') quick(section('Ask'), 'Which notes?', 'Mira, which notes do I play?');

    if (chapter === 4 && me === 'mira') {
      const s = section(`Tell ${P} which valve to turn`);
      const rows = el('div', 'pad-rows');
      VALVE_NAMES.forEach((name, i) => {
        const row = el('div', 'pad-row');
        const sw = el('span', `swatch v${i}`);
        row.append(sw, el('span', 'pad-name', cap(name)));
        const open = el('button', 'tog', 'Open one');
        open.type = 'button';
        open.addEventListener('click', () => this.send(`Open ${name} one notch.`));
        const close = el('button', 'tog', 'Close one');
        close.type = 'button';
        close.addEventListener('click', () => this.send(`Close ${name} one notch.`));
        row.append(open, close);
        rows.append(row);
      });
      s.append(rows);
    }
    if (chapter === 4 && me === 'theo') quick(section('Ask'), 'Read me the gauges', 'Mira, read me the gauges. How far is each needle from its green mark?');

    if (chapter === 5) {
      const s = section('The levers');
      quick(s, 'Count us down', 'Count us down. Pull on “pull”.');
      quick(s, 'I’m at my lever', 'I’m at my lever.');
      quick(s, 'Pull now!', 'Pull now!');
    }
    if (chapter === 6) {
      const s = section('Getting out');
      quick(s, 'Come outside', 'Come outside, the garden door is open.');
      quick(s, 'Wait for me', 'Wait for me, I’m coming.');
    }
    const s = section('Anything else');
    quick(s, 'Say that again', 'Say that again?');
    quick(s, 'Where are you?', 'Where are you?');
  }
}
