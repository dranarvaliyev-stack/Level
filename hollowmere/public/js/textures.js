// Procedural PBR textures, painted on canvases at load time.
// Every surface gets a colour map, a height-derived normal map and a roughness map,
// so nothing in the house needs an image download.

import * as THREE from 'three';

let RES = 1024;
export function setTextureResolution(r) {
  RES = r;
}

// ---------- tileable noise ----------

function hash2(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const p = period;
  const w = (v) => ((v % p) + p) % p;
  const a = hash2(w(xi), w(yi), seed);
  const b = hash2(w(xi + 1), w(yi), seed);
  const c = hash2(w(xi), w(yi + 1), seed);
  const d = hash2(w(xi + 1), w(yi + 1), seed);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Tileable fractal noise in [0,1]. u,v in [0,1). */
export function fbm(u, v, { freq = 4, oct = 4, seed = 1 } = {}) {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let f = freq;
  for (let o = 0; o < oct; o++) {
    sum += amp * valueNoise(u * f, v * f, f, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// A cheaper fbm for which x and y periods differ (stretched grain).
function fbmXY(u, v, fx, fy, oct, seed) {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    const m = 1 << o;
    const px = fx * m;
    const py = fy * m;
    const x = u * px;
    const y = v * py;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const wx = (q) => ((q % px) + px) % px;
    const wy = (q) => ((q % py) + py) % py;
    const s = seed + o * 31;
    const a = hash2(wx(xi), wy(yi), s);
    const b = hash2(wx(xi + 1), wy(yi), s);
    const c = hash2(wx(xi), wy(yi + 1), s);
    const d = hash2(wx(xi + 1), wy(yi + 1), s);
    const uu = xf * xf * (3 - 2 * xf);
    const vv = yf * yf * (3 - 2 * yf);
    sum += amp * (a + (b - a) * uu + (c - a) * vv + (a - b - c + d) * uu * vv);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

// ---------- canvas helpers ----------

export function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  // These canvases are read back pixel by pixel while the textures are made: keep them on the CPU.
  const get = c.getContext.bind(c);
  c.getContext = (type, opts) => get(type, type === '2d' ? { willReadFrequently: true, ...opts } : opts);
  return c;
}

function pixelPass(cv, fn) {
  const ctx = cv.getContext('2d');
  const { width: w, height: h } = cv;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      fn(x, y, d, i, w, h);
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Turn a grayscale height canvas into a tangent-space normal map canvas. */
function heightToNormal(hc, strength = 2) {
  const w = hc.width;
  const h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = canvas(w, h);
  const octx = out.getContext('2d');
  const img = octx.createImageData(w, h);
  const d = img.data;
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      let nx = -dx;
      let ny = dy;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const i = (y * w + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * 0.5 + 0.5) * 255;
      d[i + 2] = (nz * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function tex(cv, { srgb = false, repeat = [1, 1], aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function set(pbr, repeat) {
  return {
    map: tex(pbr.color, { srgb: true, repeat }),
    normalMap: pbr.height ? tex(heightToNormal(pbr.height, pbr.normalStrength || 2), { repeat }) : null,
    roughnessMap: pbr.rough ? tex(pbr.rough, { repeat }) : null,
  };
}

const clamp = (v, a = 0, b = 255) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;

function rgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// ---------- surfaces ----------

function woodFloor(seed = 3, tint = ['#5a3820', '#8a5a34', '#3d2414']) {
  const S = RES;
  const color = canvas(S);
  const height = canvas(S);
  const rough = canvas(S);
  const planks = 6; // planks across the texture
  const lengths = 2;
  const [c0, c1, c2] = tint.map(rgb);
  const plankInfo = [];
  for (let p = 0; p < planks; p++) {
    for (let l = 0; l < lengths + 1; l++) {
      plankInfo.push({
        off: hash2(p, l, seed),
        hue: hash2(p, l, seed + 9),
        knot: hash2(p, l, seed + 5),
      });
    }
  }
  const hctx = height.getContext('2d');
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);
  pixelPass(color, (x, y, d, i) => {
    const u = x / S;
    const v = y / S;
    const p = Math.floor(u * planks);
    const stagger = hash2(p, 0, seed) * 1;
    const vv = (v + stagger) % 1;
    const l = Math.floor(vv * lengths);
    const info = plankInfo[p * (lengths + 1) + l];
    const lu = u * planks - p; // 0..1 across plank
    const lv = vv * lengths - l; // 0..1 along plank
    // Grain: stretched noise along the plank.
    const g = fbmXY(u + info.off, v, 3 * planks, 1, 5, seed + p * 7 + l * 13);
    const rings = Math.sin((lu * 6 + g * 7 + info.off * 10) * Math.PI) * 0.5 + 0.5;
    let t = 0.35 + 0.35 * g + 0.25 * rings * rings + (info.hue - 0.5) * 0.35;
    // Knots
    const kx = (lu - 0.5) * 2.2;
    const ky = (lv - info.knot) * 8;
    const kd = Math.hypot(kx, ky);
    if (info.knot > 0.6 && kd < 1) t -= (1 - kd) * 0.45;
    t = Math.max(0, Math.min(1, t));
    const base = t < 0.5 ? [mix(c2[0], c0[0], t * 2), mix(c2[1], c0[1], t * 2), mix(c2[2], c0[2], t * 2)] : [mix(c0[0], c1[0], (t - 0.5) * 2), mix(c0[1], c1[1], (t - 0.5) * 2), mix(c0[2], c1[2], (t - 0.5) * 2)];
    // Seams darken
    const edge = Math.min(lu, 1 - lu) * S / planks;
    const endEdge = Math.min(lv, 1 - lv) * S / lengths;
    const seam = Math.min(edge, endEdge) < 1.6 ? 0.35 : 1;
    d[i] = clamp(base[0] * seam);
    d[i + 1] = clamp(base[1] * seam);
    d[i + 2] = clamp(base[2] * seam);
    d[i + 3] = 255;
  });
  pixelPass(height, (x, y, d, i) => {
    const u = x / S;
    const v = y / S;
    const p = Math.floor(u * planks);
    const vv = (v + hash2(p, 0, seed)) % 1;
    const lu = u * planks - p;
    const lv = vv * lengths - Math.floor(vv * lengths);
    const edge = Math.min(lu, 1 - lu) * S / planks;
    const endEdge = Math.min(lv, 1 - lv) * S / lengths;
    const g = fbmXY(u, v, 3 * planks, 1, 3, seed + 99);
    let hgt = 0.6 + g * 0.15;
    const e = Math.min(edge, endEdge);
    if (e < 3) hgt *= e / 3;
    const val = clamp(hgt * 255);
    d[i] = d[i + 1] = d[i + 2] = val;
    d[i + 3] = 255;
  });
  pixelPass(rough, (x, y, d, i) => {
    const u = x / S;
    const v = y / S;
    const n = fbm(u, v, { freq: 8, oct: 3, seed: seed + 50 });
    const val = clamp((0.42 + n * 0.3) * 255);
    d[i] = d[i + 1] = d[i + 2] = val;
    d[i + 3] = 255;
  });
  return { color, height, rough, normalStrength: 3 };
}

function damask(base = '#20352c', ink = '#2f4c3e', gold = '#8c7642', seed = 4) {
  const S = RES;
  const color = canvas(S);
  const ctx = color.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  const motif = (cx, cy, sc) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.fillStyle = ink;
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2.2;
    // Symmetric fleur shape
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.beginPath();
      ctx.moveTo(0, -90);
      ctx.bezierCurveTo(30, -70, 55, -40, 40, -5);
      ctx.bezierCurveTo(70, 0, 85, 40, 55, 60);
      ctx.bezierCurveTo(35, 75, 20, 60, 10, 45);
      ctx.bezierCurveTo(15, 70, 8, 85, 0, 95);
      ctx.lineTo(0, -90);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -60);
      ctx.bezierCurveTo(20, -40, 30, -20, 18, 5);
      ctx.moveTo(25, 15);
      ctx.bezierCurveTo(50, 20, 55, 40, 40, 50);
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fillStyle = gold;
    ctx.fill();
    ctx.restore();
  };
  const step = S / 2;
  for (let y = 0; y <= 2; y++) {
    for (let x = 0; x <= 2; x++) {
      motif(x * step, y * step, S / 512);
      motif(x * step + step / 2, y * step + step / 2, S / 900);
    }
  }
  // Fine vertical stripes and age.
  pixelPass(color, (x, y, d, i) => {
    const u = x / S;
    const v = y / S;
    const n = fbm(u, v, { freq: 6, oct: 4, seed });
    const stripe = Math.sin(u * Math.PI * 2 * 48) * 0.04;
    const k = 0.82 + n * 0.3 + stripe;
    d[i] = clamp(d[i] * k);
    d[i + 1] = clamp(d[i + 1] * k);
    d[i + 2] = clamp(d[i + 2] * k * 0.97);
  });
  const height = canvas(S);
  pixelPass(height, (x, y, d, i) => {
    const u = x / S;
    const v = y / S;
    const n = fbm(u, v, { freq: 32, oct: 2, seed: seed + 3 });
    const val = clamp(128 + (n - 0.5) * 30 + Math.sin(u * Math.PI * 2 * 48) * 6);
    d[i] = d[i + 1] = d[i + 2] = val;
    d[i + 3] = 255;
  });
  const rough = canvas(64);
  const r = rough.getContext('2d');
  r.fillStyle = '#c8c8c8';
  r.fillRect(0, 0, 64, 64);
  return { color, height, rough, normalStrength: 1.2 };
}

function panelWood(base = '#3b2414', seed = 8) {
  // Wainscot: raised panels in dark stained wood.
  const S = RES;
  const color = canvas(S);
  const height = canvas(S);
  const c = rgb(base);
  const panelW = S / 2;
  pixelPass(color, (x, y, d, i) => {
    const u = x / S;
    const v = y / S;
    const g = fbmXY(u, v, 2, 24, 5, seed);
    const t = 0.7 + g * 0.6;
    d[i] = clamp(c[0] * t);
    d[i + 1] = clamp(c[1] * t);
    d[i + 2] = clamp(c[2] * t);
    d[i + 3] = 255;
  });
  pixelPass(height, (x, y, d, i) => {
    const px = x % panelW;
    const inset = 40 * (S / 1024);
    const bevel = 18 * (S / 1024);
    const dx = Math.min(px, panelW - px);
    const dy = Math.min(y, S - y);
    const e = Math.min(dx, dy);
    let hgt;
    if (e < inset * 0.35) hgt = 0.9; // frame
    else if (e < inset) hgt = 0.55; // groove
    else if (e < inset + bevel) hgt = 0.55 + ((e - inset) / bevel) * 0.4;
    else hgt = 0.95;
    const val = clamp(hgt * 255);
    d[i] = d[i + 1] = d[i + 2] = val;
    d[i + 3] = 255;
  });
  // Shade grooves in the colour map too.
  const hd = height.getContext('2d').getImageData(0, 0, S, S).data;
  pixelPass(color, (x, y, d, i) => {
    const k = 0.55 + (hd[i] / 255) * 0.5;
    d[i] = clamp(d[i] * k);
    d[i + 1] = clamp(d[i + 1] * k);
    d[i + 2] = clamp(d[i + 2] * k);
  });
  const rough = canvas(S / 4);
  pixelPass(rough, (x, y, d, i) => {
    const n = fbm(x / (S / 4), y / (S / 4), { freq: 6, oct: 3, seed: seed + 1 });
    const val = clamp((0.35 + n * 0.25) * 255);
    d[i] = d[i + 1] = d[i + 2] = val;
    d[i + 3] = 255;
  });
  return { color, height, rough, normalStrength: 6 };
}

function plaster(base = '#d9d0bf', seed = 11) {
  const S = RES / 2;
  const color = canvas(S);
  const height = canvas(S);
  const c = rgb(base);
  pixelPass(color, (x, y, d, i) => {
    const u = x / S;
    const v = y / S;
    const n = fbm(u, v, { freq: 4, oct: 5, seed });
    const stain = fbm(u, v, { freq: 2, oct: 3, seed: seed + 4 });
    const k = 0.86 + n * 0.2 - Math.max(0, stain - 0.62) * 0.9;
    d[i] = clamp(c[0] * k);
    d[i + 1] = clamp(c[1] * k);
    d[i + 2] = clamp(c[2] * k * 0.98);
    d[i + 3] = 255;
  });
  pixelPass(height, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 16, oct: 4, seed: seed + 2 });
    const val = clamp(n * 255);
    d[i] = d[i + 1] = d[i + 2] = val;
    d[i + 3] = 255;
  });
  return { color, height, rough: null, normalStrength: 1.5 };
}

function brick(seed = 21) {
  const S = RES;
  const color = canvas(S);
  const height = canvas(S);
  const rough = canvas(S / 2);
  const rows = 12;
  const cols = 4;
  const bh = S / rows;
  const bw = S / cols;
  const mortar = 7 * (S / 1024);
  const cell = (x, y) => {
    const r = Math.floor(y / bh);
    const off = r % 2 ? bw / 2 : 0;
    const xx = (x + off) % S;
    const cIdx = Math.floor(xx / bw);
    const lx = xx - cIdx * bw;
    const ly = y - r * bh;
    const e = Math.min(lx, bw - lx, ly, bh - ly);
    return { r, c: cIdx, e };
  };
  pixelPass(color, (x, y, d, i) => {
    const { r, c, e } = cell(x, y);
    const u = x / S;
    const v = y / S;
    const n = fbm(u, v, { freq: 16, oct: 4, seed });
    const tone = hash2(r, c, seed);
    let col;
    if (e < mortar) {
      const m = 0.55 + n * 0.25;
      col = [150 * m, 140 * m, 125 * m];
    } else {
      const k = 0.65 + n * 0.45;
      const base = tone < 0.33 ? [118, 52, 36] : tone < 0.66 ? [138, 66, 44] : [96, 44, 34];
      const soot = fbm(u, v, { freq: 3, oct: 3, seed: seed + 7 });
      const s = soot > 0.6 ? 1 - (soot - 0.6) * 1.6 : 1;
      col = [base[0] * k * s, base[1] * k * s, base[2] * k * s];
    }
    d[i] = clamp(col[0]);
    d[i + 1] = clamp(col[1]);
    d[i + 2] = clamp(col[2]);
    d[i + 3] = 255;
  });
  pixelPass(height, (x, y, d, i) => {
    const { e } = cell(x, y);
    const n = fbm(x / S, y / S, { freq: 32, oct: 3, seed: seed + 2 });
    let hgt = e < mortar ? 0.2 + n * 0.1 : Math.min(1, 0.6 + (e - mortar) / 10) * (0.8 + n * 0.2);
    const val = clamp(hgt * 255);
    d[i] = d[i + 1] = d[i + 2] = val;
    d[i + 3] = 255;
  });
  pixelPass(rough, (x, y, d, i) => {
    d[i] = d[i + 1] = d[i + 2] = 225;
    d[i + 3] = 255;
  });
  return { color, height, rough, normalStrength: 5 };
}

function stoneFloor(seed = 31) {
  const S = RES;
  const color = canvas(S);
  const height = canvas(S);
  const rough = canvas(S / 2);
  const tiles = 4;
  const ts = S / tiles;
  const gap = 5 * (S / 1024);
  pixelPass(color, (x, y, d, i) => {
    const tx = Math.floor(x / ts);
    const ty = Math.floor(y / ts);
    const lx = x - tx * ts;
    const ly = y - ty * ts;
    const e = Math.min(lx, ts - lx, ly, ts - ly);
    const n = fbm(x / S, y / S, { freq: 8, oct: 5, seed });
    const tone = hash2(tx, ty, seed) * 0.25;
    let k = 0.45 + n * 0.35 + tone;
    if (e < gap) k *= 0.45;
    const wet = fbm(x / S, y / S, { freq: 2, oct: 3, seed: seed + 9 });
    d[i] = clamp(112 * k);
    d[i + 1] = clamp(108 * k);
    d[i + 2] = clamp(100 * k + (wet > 0.6 ? 6 : 0));
    d[i + 3] = 255;
  });
  pixelPass(height, (x, y, d, i) => {
    const tx = Math.floor(x / ts);
    const ty = Math.floor(y / ts);
    const lx = x - tx * ts;
    const ly = y - ty * ts;
    const e = Math.min(lx, ts - lx, ly, ts - ly);
    const n = fbm(x / S, y / S, { freq: 24, oct: 3, seed: seed + 1 });
    const hgt = e < gap ? 0.15 : Math.min(1, 0.55 + e / 25) * (0.75 + n * 0.25);
    const val = clamp(hgt * 255);
    d[i] = d[i + 1] = d[i + 2] = val;
    d[i + 3] = 255;
  });
  pixelPass(rough, (x, y, d, i) => {
    const wet = fbm((x * 2) / S, (y * 2) / S, { freq: 2, oct: 3, seed: seed + 9 });
    d[i] = d[i + 1] = d[i + 2] = clamp((wet > 0.6 ? 0.35 : 0.85) * 255);
    d[i + 3] = 255;
  });
  return { color, height, rough, normalStrength: 4 };
}

function rug(seed = 41, palette = ['#5c1a1b', '#c9a45c', '#1f2f4a', '#e8dcc0', '#3a0f10']) {
  const S = RES;
  const color = canvas(S);
  const ctx = color.getContext('2d');
  const [red, gold, navy, cream, dark] = palette;
  ctx.fillStyle = red;
  ctx.fillRect(0, 0, S, S);
  const border = S * 0.1;
  ctx.fillStyle = navy;
  ctx.fillRect(0, 0, S, border);
  ctx.fillRect(0, S - border, S, border);
  ctx.fillRect(0, 0, border, S);
  ctx.fillRect(S - border, 0, border, S);
  ctx.strokeStyle = gold;
  ctx.lineWidth = S * 0.008;
  ctx.strokeRect(border * 0.3, border * 0.3, S - border * 0.6, S - border * 0.6);
  ctx.strokeRect(border, border, S - border * 2, S - border * 2);
  // Border motifs
  ctx.fillStyle = cream;
  for (let k = 0; k < 14; k++) {
    const t = (k + 0.5) / 14;
    for (const [x, y] of [
      [t * S, border / 2],
      [t * S, S - border / 2],
      [border / 2, t * S],
      [S - border / 2, t * S],
    ]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-S * 0.012, -S * 0.012, S * 0.024, S * 0.024);
      ctx.restore();
    }
  }
  // Central medallion
  ctx.save();
  ctx.translate(S / 2, S / 2);
  for (let r = 6; r >= 1; r--) {
    ctx.beginPath();
    const rad = (S * 0.3 * r) / 6;
    for (let a = 0; a <= 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const rr = rad * (a % 2 ? 0.82 : 1);
      ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr * 0.75);
    }
    ctx.closePath();
    ctx.fillStyle = [gold, navy, cream, dark, red, gold][r - 1];
    ctx.fill();
  }
  ctx.restore();
  // Corner pieces
  ctx.fillStyle = navy;
  for (const [x, y] of [
    [border, border],
    [S - border, border],
    [border, S - border],
    [S - border, S - border],
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, S * 0.11, 0, Math.PI * 2);
    ctx.fill();
  }
  // Pile and wear
  pixelPass(color, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 64, oct: 2, seed });
    const wear = fbm(x / S, y / S, { freq: 3, oct: 3, seed: seed + 3 });
    const k = 0.78 + n * 0.3 + (wear > 0.6 ? (wear - 0.6) * 0.8 : 0);
    d[i] = clamp(d[i] * k);
    d[i + 1] = clamp(d[i + 1] * k);
    d[i + 2] = clamp(d[i + 2] * k);
  });
  const height = canvas(S / 2);
  pixelPass(height, (x, y, d, i) => {
    const n = fbm((2 * x) / S, (2 * y) / S, { freq: 96, oct: 1, seed: seed + 5 });
    d[i] = d[i + 1] = d[i + 2] = clamp(n * 255);
    d[i + 3] = 255;
  });
  return { color, height, rough: null, normalStrength: 1 };
}

function metal(base = '#b87333', seed = 51, scratches = true, roughBase = 0.25) {
  const S = RES / 2;
  const color = canvas(S);
  const rough = canvas(S);
  const c = rgb(base);
  pixelPass(color, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 6, oct: 4, seed });
    const pat = fbm(x / S, y / S, { freq: 3, oct: 3, seed: seed + 2 });
    const verd = pat > 0.66 ? (pat - 0.66) * 2.4 : 0; // patina
    const k = 0.8 + n * 0.35;
    d[i] = clamp(mix(c[0] * k, 70, verd));
    d[i + 1] = clamp(mix(c[1] * k, 130, verd));
    d[i + 2] = clamp(mix(c[2] * k, 110, verd));
    d[i + 3] = 255;
  });
  pixelPass(rough, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 8, oct: 4, seed: seed + 6 });
    let r = roughBase + n * 0.35;
    if (scratches) {
      const s = fbmXY(x / S, y / S, 64, 2, 2, seed + 9);
      if (s > 0.72) r -= 0.12;
    }
    d[i] = d[i + 1] = d[i + 2] = clamp(r * 255);
    d[i + 3] = 255;
  });
  return { color, height: null, rough };
}

function concrete(seed = 61) {
  const S = RES / 2;
  const color = canvas(S);
  const height = canvas(S);
  pixelPass(color, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 6, oct: 5, seed });
    const s = fbm(x / S, y / S, { freq: 2, oct: 3, seed: seed + 1 });
    const k = 0.55 + n * 0.35 - (s > 0.6 ? (s - 0.6) * 0.8 : 0);
    d[i] = clamp(120 * k);
    d[i + 1] = clamp(116 * k);
    d[i + 2] = clamp(108 * k);
    d[i + 3] = 255;
  });
  pixelPass(height, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 32, oct: 3, seed: seed + 2 });
    d[i] = d[i + 1] = d[i + 2] = clamp(n * 255);
    d[i + 3] = 255;
  });
  return { color, height, rough: null, normalStrength: 2 };
}

function leather(base = '#5b2418', seed = 71) {
  const S = RES / 2;
  const color = canvas(S);
  const height = canvas(S);
  const c = rgb(base);
  pixelPass(height, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 48, oct: 2, seed });
    const cr = Math.abs(fbm(x / S, y / S, { freq: 12, oct: 3, seed: seed + 3 }) - 0.5);
    d[i] = d[i + 1] = d[i + 2] = clamp((n * 0.6 + (cr < 0.03 ? 0 : 0.4)) * 255);
    d[i + 3] = 255;
  });
  pixelPass(color, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 4, oct: 4, seed: seed + 5 });
    const k = 0.7 + n * 0.5;
    d[i] = clamp(c[0] * k);
    d[i + 1] = clamp(c[1] * k);
    d[i + 2] = clamp(c[2] * k);
    d[i + 3] = 255;
  });
  return { color, height, rough: null, normalStrength: 2 };
}

function fabric(base = '#2d3a52', seed = 81) {
  const S = RES / 4;
  const color = canvas(S);
  const height = canvas(S);
  const c = rgb(base);
  pixelPass(height, (x, y, d, i) => {
    const w = (Math.sin((x / S) * Math.PI * 2 * 64) * Math.sin((y / S) * Math.PI * 2 * 64)) * 0.5 + 0.5;
    d[i] = d[i + 1] = d[i + 2] = clamp(w * 255);
    d[i + 3] = 255;
  });
  pixelPass(color, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 4, oct: 3, seed });
    const k = 0.8 + n * 0.35;
    d[i] = clamp(c[0] * k);
    d[i + 1] = clamp(c[1] * k);
    d[i + 2] = clamp(c[2] * k);
    d[i + 3] = 255;
  });
  return { color, height, rough: null, normalStrength: 1.2 };
}

function grass(seed = 91) {
  const S = RES / 2;
  const color = canvas(S);
  pixelPass(color, (x, y, d, i) => {
    const n = fbm(x / S, y / S, { freq: 8, oct: 5, seed });
    const k = 0.4 + n * 0.6;
    d[i] = clamp(22 * k);
    d[i + 1] = clamp(38 * k);
    d[i + 2] = clamp(24 * k);
    d[i + 3] = 255;
  });
  return { color, height: null, rough: null };
}

/** Builds the whole texture library. Yields between surfaces so the loading bar can move. */
export async function buildTextureLibrary(progress = () => {}) {
  const jobs = [
    ['floorWood', () => set(woodFloor(3), [1, 1])],
    ['floorWoodDark', () => set(woodFloor(7, ['#3a2214', '#5e3a20', '#22130a']), [1, 1])],
    ['wallStudy', () => set(damask('#1d3329', '#2a4a3b', '#8f7a45', 4), [1, 1])],
    ['wallLibrary', () => set(damask('#3d1518', '#55202a', '#a3884f', 12), [1, 1])],
    ['wainscot', () => set(panelWood('#3a2313', 8), [1, 1])],
    ['plaster', () => set(plaster('#d8cfbe', 11), [1, 1])],
    ['brick', () => set(brick(21), [1, 1])],
    ['stone', () => set(stoneFloor(31), [1, 1])],
    ['rug', () => set(rug(41), [1, 1])],
    ['rug2', () => set(rug(43, ['#1f3a3a', '#c9a45c', '#4a1f1f', '#e3d6b8', '#122424']), [1, 1])],
    ['copper', () => set(metal('#b0683a', 51), [1, 1])],
    // Old, handled brass is satin, not mirror: polished, a flat brass top caught the moon and
    // bloomed into a glowing square.
    ['brass', () => set(metal('#b8954a', 53, false, 0.5), [1, 1])],
    ['iron', () => set(metal('#4a4642', 55), [1, 1])],
    ['concrete', () => set(concrete(61), [1, 1])],
    ['leather', () => set(leather('#5b2418', 71), [1, 1])],
    ['fabricBlue', () => set(fabric('#2c3b56', 81), [1, 1])],
    ['fabricGreen', () => set(fabric('#2f4a33', 83), [1, 1])],
    ['velvet', () => set(fabric('#5a1820', 85), [1, 1])],
    ['grass', () => set(grass(91), [1, 1])],
  ];
  const lib = {};
  for (let k = 0; k < jobs.length; k++) {
    const [name, fn] = jobs[k];
    lib[name] = fn();
    progress((k + 1) / jobs.length, name);
    await new Promise((r) => setTimeout(r, 0));
  }
  return lib;
}

/** Clone a texture set with a different repeat, sharing the image data. */
export function repeatSet(s, rx, ry) {
  const out = {};
  for (const k of Object.keys(s)) {
    if (!s[k]) {
      out[k] = null;
      continue;
    }
    const t = s[k].clone();
    t.repeat.set(rx, ry);
    t.needsUpdate = true;
    out[k] = t;
  }
  return out;
}
