// Glyphs, symbols and every readable paper in the house, drawn on canvases.
// The same canvases are used as 3D textures and in the close-up reading view.

import { canvas } from './textures.js';

const HAND = '"Caveat", "Segoe Print", "Bradley Hand", cursive';
const SERIF = '"Cormorant Garamond", Georgia, serif';

// ---------- glyphs (the study door lock) ----------

export function drawGlyph(ctx, id, cx, cy, s, color = '#111', lw = s * 0.08) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const r = s * 0.42;
  ctx.beginPath();
  switch (id) {
    case 0: // eye with a slit pupil
      ctx.moveTo(-r, 0);
      ctx.quadraticCurveTo(0, -r * 1.1, r, 0);
      ctx.quadraticCurveTo(0, r * 1.1, -r, 0);
      ctx.moveTo(0, -r * 0.45);
      ctx.lineTo(0, r * 0.45);
      break;
    case 1: // fish
      ctx.moveTo(-r * 0.2, -r * 0.55);
      ctx.quadraticCurveTo(r * 0.9, -r * 0.5, r, 0);
      ctx.quadraticCurveTo(r * 0.9, r * 0.5, -r * 0.2, r * 0.55);
      ctx.quadraticCurveTo(-r * 0.6, r * 0.2, -r, -r * 0.5);
      ctx.moveTo(-r * 0.2, -r * 0.55);
      ctx.quadraticCurveTo(-r * 0.6, -r * 0.2, -r, r * 0.5);
      ctx.moveTo(r * 0.55 + lw, -r * 0.1);
      ctx.arc(r * 0.55, -r * 0.1, lw, 0, Math.PI * 2);
      break;
    case 2: // three-pronged branch
      ctx.moveTo(0, r);
      ctx.lineTo(0, -r);
      ctx.moveTo(0, r * 0.1);
      ctx.quadraticCurveTo(-r * 0.7, 0, -r * 0.7, -r * 0.8);
      ctx.moveTo(0, r * 0.1);
      ctx.quadraticCurveTo(r * 0.7, 0, r * 0.7, -r * 0.8);
      ctx.moveTo(-r * 0.4, r);
      ctx.lineTo(r * 0.4, r);
      break;
    case 3: // spiral
      for (let a = 0; a < Math.PI * 5; a += 0.08) {
        const rr = (a / (Math.PI * 5)) * r;
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        if (a === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      break;
    case 4: // hourglass with a bar
      ctx.moveTo(-r * 0.7, -r);
      ctx.lineTo(r * 0.7, -r);
      ctx.lineTo(-r * 0.7, r);
      ctx.lineTo(r * 0.7, r);
      ctx.closePath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(-r * 0.45, 0);
      ctx.moveTo(r * 0.45, 0);
      ctx.lineTo(r, 0);
      break;
    case 5: // crescent with a dot inside
      ctx.arc(0, 0, r, Math.PI * 0.25, Math.PI * 1.75);
      ctx.arc(r * 0.45, 0, r * 0.75, Math.PI * 1.45, Math.PI * 0.55, true);
      ctx.closePath();
      ctx.moveTo(r * 0.38 + lw * 1.3, 0);
      ctx.arc(r * 0.38, 0, lw * 1.3, 0, Math.PI * 2);
      break;
    case 6: // key
      ctx.arc(-r * 0.5, 0, r * 0.38, 0, Math.PI * 2);
      ctx.moveTo(-r * 0.12, 0);
      ctx.lineTo(r, 0);
      ctx.moveTo(r * 0.7, 0);
      ctx.lineTo(r * 0.7, r * 0.4);
      ctx.moveTo(r * 0.4, 0);
      ctx.lineTo(r * 0.4, r * 0.3);
      break;
    case 7: // waves over a line
      for (let k = 0; k < 2; k++) {
        const y0 = -r * 0.5 + k * r * 0.5;
        ctx.moveTo(-r, y0);
        for (let x = -r; x <= r; x += r / 16) ctx.lineTo(x, y0 + Math.sin((x / r) * Math.PI * 2) * r * 0.18);
      }
      ctx.moveTo(-r, r * 0.6);
      ctx.lineTo(r, r * 0.6);
      break;
    default:
      break;
  }
  ctx.stroke();
  ctx.restore();
}

// ---------- fuse symbols ----------

export function drawFuseSymbol(ctx, id, cx, cy, s, color = '#111', fill = false) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = s * 0.07;
  ctx.lineCap = 'round';
  const r = s * 0.4;
  ctx.beginPath();
  switch (id) {
    case 0: // sun
      ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        ctx.moveTo(Math.cos(a) * r * 0.65, Math.sin(a) * r * 0.65);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      break;
    case 1: // moon
      ctx.arc(0, 0, r, Math.PI * 0.3, Math.PI * 1.7);
      ctx.arc(r * 0.5, 0, r * 0.8, Math.PI * 1.4, Math.PI * 0.6, true);
      ctx.closePath();
      break;
    case 2: // star
      for (let k = 0; k <= 10; k++) {
        const a = -Math.PI / 2 + (k / 10) * Math.PI * 2;
        const rr = k % 2 ? r * 0.42 : r;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      break;
    case 3: // diamond
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.7, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.7, 0);
      ctx.closePath();
      break;
    case 4: // triangle
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.9, r * 0.7);
      ctx.lineTo(-r * 0.9, r * 0.7);
      ctx.closePath();
      break;
    default:
      break;
  }
  if (fill) ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export const FUSE_SYMBOL_NAMES = ['sun', 'moon', 'star', 'diamond', 'triangle'];

// ---------- paper helpers ----------

function paper(w, h, tone = [236, 226, 200], seed = 1) {
  const cv = canvas(w, h);
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, `rgb(${tone[0]},${tone[1]},${tone[2]})`);
  g.addColorStop(1, `rgb(${tone[0] - 50},${tone[1] - 55},${tone[2] - 60})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Fibres and stains
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.globalAlpha = 0.06;
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rnd() > 0.5 ? '#000' : '#fff';
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1);
  }
  ctx.globalAlpha = 0.08;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, 20 + rnd() * 80, 0, Math.PI * 2);
    ctx.strokeStyle = '#6b4a1e';
    ctx.lineWidth = 3 + rnd() * 6;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return cv;
}

function wrapText(ctx, text, x, y, maxW, lh) {
  const words = text.split(' ');
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) {
      ctx.fillText(line, x, y);
      line = w;
      y += lh;
    } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
  return y + lh;
}

// ---------- puzzle papers ----------

/** Mira's study: Elias's wiring sketch of the cellar fuse box. */
export function blueprintCanvas(solution) {
  const W = 1400;
  const H = 1000;
  const cv = canvas(W, H);
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#1d4a7a');
  g.addColorStop(1, '#123659');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(200,225,255,0.12)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 35) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += 35) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  const ink = '#e6f0ff';
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(40, 40, W - 80, H - 80);
  ctx.font = `600 54px ${SERIF}`;
  ctx.fillText('HOLLOWMERE  ·  CELLAR MAINS', 80, 120);
  ctx.font = `28px ${SERIF}`;
  ctx.fillText('Fuse panel, east store room. Rev. 3. E. Vane', 80, 165);

  // Panel drawing: symbols in canonical order, lever drawn up or down.
  const x0 = 170;
  const step = 240;
  for (let sym = 0; sym < 5; sym++) {
    const pos = solution.fuseSymbols.indexOf(sym);
    const up = solution.fuses[pos] === 1;
    const cx = x0 + sym * step;
    const cy = 470;
    ctx.lineWidth = 4;
    ctx.strokeRect(cx - 60, cy - 150, 120, 300);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, up ? cy - 120 : cy + 120);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, up ? cy - 125 : cy + 125, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.stroke();
    drawFuseSymbol(ctx, sym, cx, cy + 220, 90, ink);
    ctx.font = `600 34px ${SERIF}`;
    ctx.fillText(up ? 'UP' : 'DOWN', cx - (up ? 24 : 48), cy - 175);
  }
  ctx.font = `44px ${HAND}`;
  ctx.fillStyle = '#ffe9a8';
  ctx.save();
  ctx.translate(90, 860);
  ctx.rotate(-0.02);
  ctx.fillText('Theo moved the labels around when he "helped" in the summer.', 0, 0);
  ctx.fillText('Go by the SYMBOLS, never by the order of the levers.', 0, 56);
  ctx.restore();
  return cv;
}

/** Theo's workshop chalkboard: the four glyphs for the study door, among Elias's scribbles. */
export function chalkboardCanvas(solution) {
  const W = 1600;
  const H = 1000;
  const cv = canvas(W, H);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#1e2b25';
  ctx.fillRect(0, 0, W, H);
  // Smudges of old chalk
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * W;
    const y = Math.random() * H;
    const r = 30 + Math.random() * 160;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(220,230,220,0.05)');
    gr.addColorStop(1, 'rgba(220,230,220,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const chalk = 'rgba(238,240,232,0.92)';
  ctx.fillStyle = chalk;
  ctx.strokeStyle = chalk;
  ctx.font = `64px ${HAND}`;
  ctx.fillText('Study door, for Mira:', 90, 130);
  ctx.font = `40px ${HAND}`;
  ctx.fillText('(left to right, she will know which way round)', 90, 185);
  for (let k = 0; k < 4; k++) {
    const cx = 210 + k * 230;
    const cy = 360;
    ctx.lineWidth = 4;
    ctx.strokeRect(cx - 90, cy - 90, 180, 180);
    drawGlyph(ctx, solution.glyphs[k], cx, cy, 160, chalk, 9);
    ctx.font = `44px ${HAND}`;
    ctx.fillText(String(k + 1), cx - 10, cy + 150);
  }
  // Decoy scribbles
  ctx.font = `42px ${HAND}`;
  ctx.globalAlpha = 0.75;
  ctx.fillText('f = 1/2L · √(T/μ)', 1080, 140);
  ctx.fillText('Rose’s song lives upstairs.', 1060, 230);
  ctx.fillText('Low pipes on the left.', 1060, 290);
  ctx.fillText('Resonator: both levers, same breath.', 900, 820);
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(1300, 520, 160, 90, 0, 0, Math.PI * 2);
  ctx.moveTo(1140, 520);
  ctx.lineTo(1460, 520);
  ctx.moveTo(1300, 430);
  ctx.lineTo(1300, 700);
  ctx.stroke();
  ctx.font = `36px ${HAND}`;
  ctx.fillText('the bell, 1:4', 1240, 740);
  ctx.globalAlpha = 0.3;
  ctx.fillText('x² + 2xy …  no', 120, 700);
  ctx.fillText('tune the house, not the radio', 120, 780);
  ctx.globalAlpha = 1;
  return cv;
}

export const PIPE_COLORS = ['#b23a2e', '#c98a2b', '#d9c35a', '#4f8a4b', '#3b6aa3', '#7b4a9a'];

/** Mira's library: the card tucked into Rose's music box. */
export function musicCardCanvas(solution) {
  const W = 1200;
  const H = 800;
  const cv = paper(W, H, [240, 230, 205], 77);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#2b1d12';
  ctx.font = `italic 58px ${SERIF}`;
  ctx.fillText('For Rose, her evening song', 80, 110);
  ctx.font = `34px ${HAND}`;
  ctx.fillText('Six pipes in the cellar, longest on the left. Lowest line is the longest pipe.', 80, 170);
  // Staff: six lines, lowest = longest (lowest) pipe.
  const top = 260;
  const gap = 70;
  ctx.strokeStyle = '#3a2a1c';
  ctx.lineWidth = 3;
  for (let l = 0; l < 6; l++) {
    ctx.beginPath();
    ctx.moveTo(80, top + l * gap);
    ctx.lineTo(W - 80, top + l * gap);
    ctx.stroke();
  }
  solution.melody.forEach((n, k) => {
    const x = 220 + k * 180;
    const y = top + (5 - n) * gap;
    ctx.beginPath();
    ctx.ellipse(x, y, 30, 22, -0.3, 0, Math.PI * 2);
    ctx.fillStyle = '#20140c';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 27, y - 4);
    ctx.lineTo(x + 27, y - 120);
    ctx.lineWidth = 4;
    ctx.stroke();
  });
  ctx.font = `30px ${HAND}`;
  ctx.fillStyle = '#5a3d22';
  ctx.fillText('Wind the box to hear it. Theo always played it a little too fast.', 80, 730);
  return cv;
}

/** A readable note with a title and body. */
export function noteCanvas(title, body, { seed = 3, sign = '— E.' } = {}) {
  const W = 1000;
  const H = 1300;
  const cv = paper(W, H, [238, 228, 204], seed);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#2a1c10';
  ctx.font = `600 60px ${SERIF}`;
  ctx.fillText(title, 80, 140);
  ctx.font = `44px ${HAND}`;
  let y = 240;
  for (const para of body.split('\n')) {
    y = wrapText(ctx, para, 80, y, W - 160, 58) + 24;
  }
  ctx.font = `52px ${HAND}`;
  ctx.fillText(sign, W - 260, Math.min(H - 80, y + 40));
  return cv;
}

// ---------- surfaces with drawings ----------

/** A gauge face: scale 0-12 with a brass target mark. The needle is a separate mesh. */
export function gaugeFaceCanvas(target, ringColor) {
  const S = 512;
  const cv = canvas(S);
  const ctx = cv.getContext('2d');
  const c = S / 2;
  const g = ctx.createRadialGradient(c, c * 0.8, 10, c, c, c);
  g.addColorStop(0, '#f6efdc');
  g.addColorStop(1, '#cbbf9e');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(c, c, c - 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 26;
  ctx.strokeStyle = ringColor;
  ctx.beginPath();
  ctx.arc(c, c, c - 18, 0, Math.PI * 2);
  ctx.stroke();
  // Scale from -135deg to +135deg
  const ang = (v) => (-225 + (v / 12) * 270) * (Math.PI / 180);
  // Target band
  ctx.lineWidth = 34;
  ctx.strokeStyle = '#3f8f4a';
  ctx.beginPath();
  ctx.arc(c, c, c - 80, ang(target - 0.4), ang(target + 0.4));
  ctx.stroke();
  ctx.fillStyle = '#1a140e';
  ctx.strokeStyle = '#1a140e';
  ctx.font = `600 40px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let v = 0; v <= 12; v++) {
    const a = ang(v);
    ctx.lineWidth = v % 2 ? 3 : 6;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * (c - 60), c + Math.sin(a) * (c - 60));
    ctx.lineTo(c + Math.cos(a) * (c - (v % 2 ? 85 : 100)), c + Math.sin(a) * (c - (v % 2 ? 85 : 100)));
    ctx.stroke();
    if (v % 2 === 0) ctx.fillText(String(v), c + Math.cos(a) * (c - 140), c + Math.sin(a) * (c - 140));
  }
  ctx.font = `italic 34px ${SERIF}`;
  ctx.fillText('BAR', c, c + 120);
  return cv;
}

/** The brass glyph ring on one dial of the study door. */
export function glyphStripCanvas() {
  // 8 glyphs around a dial: a texture wrapped on a cylinder.
  const W = 2048;
  const H = 256;
  const cv = canvas(W, H);
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#5e4520');
  g.addColorStop(0.5, '#c9a55a');
  g.addColorStop(1, '#5e4520');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (let k = 0; k < 8; k++) {
    const cx = (k + 0.5) * (W / 8);
    ctx.save();
    ctx.translate(cx, H / 2);
    ctx.rotate(Math.PI / 2);
    drawGlyph(ctx, k, 0, 0, 200, '#2a1a08', 16);
    ctx.restore();
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(k * (W / 8), 0, 4, H);
  }
  return cv;
}

export function fuseLabelCanvas(sym) {
  const S = 256;
  const cv = canvas(S);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#e8dfc6';
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = '#3b2a18';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, S - 20, S - 20);
  drawFuseSymbol(ctx, sym, S / 2, S / 2, 200, '#1d140a', true);
  return cv;
}

/** A soft painting for the frames: hills, lake and a moon. */
export function paintingCanvas(seed = 1, mood = 'dusk') {
  const W = 768;
  const H = 576;
  const cv = canvas(W, H);
  const ctx = cv.getContext('2d');
  let s = seed * 9973;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const skies = {
    dusk: ['#2a2445', '#8a4a52', '#e0a06a'],
    night: ['#0b1426', '#1f3550', '#4b6a80'],
    day: ['#6f93b5', '#b9cbd6', '#e8dcc0'],
  };
  const sky = skies[mood] || skies.dusk;
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.65);
  g.addColorStop(0, sky[0]);
  g.addColorStop(0.6, sky[1]);
  g.addColorStop(1, sky[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,240,210,0.85)';
  ctx.beginPath();
  ctx.arc(W * (0.2 + rnd() * 0.6), H * (0.15 + rnd() * 0.15), 26 + rnd() * 20, 0, Math.PI * 2);
  ctx.fill();
  for (let layer = 0; layer < 4; layer++) {
    const y0 = H * (0.42 + layer * 0.08);
    const shade = 30 + layer * 12;
    ctx.fillStyle = `rgb(${shade * 0.6 + 10},${shade * 0.8 + 10},${shade * 0.7 + 14})`;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 16) {
      const y = y0 - Math.sin(x * 0.006 + layer * 2 + rnd() * 0.05) * 40 - Math.sin(x * 0.017 + layer) * 18;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.fill();
  }
  // Lake reflection
  const lg = ctx.createLinearGradient(0, H * 0.78, 0, H);
  lg.addColorStop(0, sky[1]);
  lg.addColorStop(1, sky[0]);
  ctx.fillStyle = lg;
  ctx.globalAlpha = 0.8;
  ctx.fillRect(0, H * 0.8, W, H * 0.2);
  ctx.globalAlpha = 1;
  // Brush texture
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = `rgba(${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 220 : 0},${rnd() * 160},0.04)`;
    ctx.fillRect(rnd() * W, rnd() * H, 6 + rnd() * 14, 2 + rnd() * 3);
  }
  return cv;
}

/** A sepia photograph of two children with an old man and a woman: the family. */
export function photoCanvas() {
  const W = 600;
  const H = 760;
  const cv = canvas(W, H);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#efe6d2';
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 40, 0, H - 120);
  g.addColorStop(0, '#9c8466');
  g.addColorStop(1, '#5b4632');
  ctx.fillStyle = g;
  ctx.fillRect(40, 40, W - 80, H - 180);
  const fig = (x, h, w, head) => {
    ctx.fillStyle = 'rgba(40,28,18,0.85)';
    ctx.beginPath();
    ctx.ellipse(x, H - 140 - h + head, head, head * 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - w, H - 140);
    ctx.quadraticCurveTo(x - w * 0.8, H - 140 - h + head * 2.2, x, H - 140 - h + head * 2);
    ctx.quadraticCurveTo(x + w * 0.8, H - 140 - h + head * 2.2, x + w, H - 140);
    ctx.fill();
  };
  fig(170, 460, 85, 38);
  fig(400, 430, 80, 36);
  fig(250, 260, 50, 30);
  fig(330, 230, 45, 28);
  ctx.fillStyle = '#3b2a1a';
  ctx.font = `38px ${HAND}`;
  ctx.fillText('Elias, Rose, Mira & Theo. Hollowmere.', 50, H - 60);
  return cv;
}
