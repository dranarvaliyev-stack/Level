(function (Level) {
  'use strict';

  // Hats and glasses, modelled in centimetres around the fitting body's head.
  // Plain numbers only, so the mirror (three.js) and the product shoot
  // (tools/drape) build exactly the same thing.
  //
  // build(product) returns parts: { pos, idx, col, mat }, where mat is
  // { rough, metal, sheen, coat, opacity }.

  const EYE_Y = 169.3;
  const HEAD = { cy: 172, z: 5.2, a: 7.75, b: 10.15, top: 181 };

  const rgb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    // sRGB to linear, which is what vertex colours are.
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.pow(v / 255, 2.2));
  };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const bump = (d, w) => Math.exp(-((d / w) ** 2));
  const noise = (x, y, z) => 0.5 + 0.25 * (Math.sin(x * 2.1 + Math.sin(y * 1.7) * 2) + Math.sin(y * 2.7 + z * 1.9 + Math.sin(x * 1.3) * 1.6));

  function surface(rows, cols, at, color, closeU = false) {
    const pos = [];
    const col = [];
    const idx = [];
    const n = cols + 1;
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const p = at(r / rows, closeU && c === cols ? 0 : c / cols);
        pos.push(...p);
        col.push(...(typeof color === 'function' ? color(p, r / rows, c / cols) : color));
      }
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) idx.push(r * n + c, (r + 1) * n + c, r * n + c + 1, r * n + c + 1, (r + 1) * n + c, (r + 1) * n + c + 1);
    return { pos, col, idx };
  }

  /** A filled disc: one centre point, then rings out to the edge. */
  function disc(rings, cols, at, color) {
    const c = at(0, 0);
    const pos = [...c];
    const col = [...color(c)];
    const idx = [];
    for (let r = 1; r <= rings; r++) {
      for (let i = 0; i < cols; i++) {
        const p = at(r / rings, i / cols);
        pos.push(...p);
        col.push(...color(p));
      }
    }
    const v = (r, i) => 1 + (r - 1) * cols + (i % cols);
    for (let i = 0; i < cols; i++) {
      idx.push(0, v(1, i), v(1, i + 1));
      for (let r = 1; r < rings; r++) idx.push(v(r, i), v(r + 1, i), v(r, i + 1), v(r, i + 1), v(r + 1, i), v(r + 1, i + 1));
    }
    return { pos, col, idx };
  }

  /** Sweep a rounded-rectangle section along `pts`; `out` gives each point's width direction. */
  function sweep(pts, out, hw, hd, color, closed) {
    const k = 14;
    const sec = [];
    for (let i = 0; i < k; i++) {
      const t = (i / k) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      sec.push([Math.sign(c) * Math.pow(Math.abs(c), 0.62), Math.sign(s) * Math.pow(Math.abs(s), 0.62)]);
    }
    const n = pts.length;
    const at = (v, u) => {
      const i = closed ? Math.round(v * n) % n : Math.round(v * (n - 1));
      const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
      const b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const o = out(i);
      let d = [t[1] * o[2] - t[2] * o[1], t[2] * o[0] - t[0] * o[2], t[0] * o[1] - t[1] * o[0]];
      const l = Math.hypot(...d) || 1;
      d = d.map((x) => x / l);
      const w = typeof hw === 'function' ? hw(i / (n - 1)) : hw;
      const h = typeof hd === 'function' ? hd(i / (n - 1)) : hd;
      const [q, r] = sec[Math.round(u * k) % k];
      return [0, 1, 2].map((j) => pts[i][j] + o[j] * q * w + d[j] * r * h);
    };
    return surface(closed ? n : n - 1, k, at, color, true);
  }

  /* ------------------------------------------------------------- glasses */

  const LENS = {
    square: { cx: 3.35, dy: -0.15, f: (t) => { const c = Math.cos(t), s = Math.sin(t); const r = Math.pow(Math.pow(Math.abs(c / 2.7), 4.2) + Math.pow(Math.abs(s / 2.02), 4.2), -1 / 4.2); return [r * c * (1 + 0.045 * s), r * s]; } },
    round: { cx: 3.25, dy: -0.1, f: (t) => [2.42 * Math.cos(t), 2.36 * Math.sin(t)] },
    aviator: { cx: 3.4, dy: -0.5, f: (t) => { const c = Math.cos(t), s = Math.sin(t); const low = Math.max(0, -s); return [2.95 * c * (1 - 0.14 * low) + 0.42 * low * low, s > 0 ? 1.95 * Math.pow(s, 0.8) : 2.85 * s]; } },
  };
  const wrap = (x) => 17.15 - 0.021 * x * x;

  function glasses(p) {
    const L = LENS[p.kind] || LENS.square;
    const metal = /metal/i.test(p.material);
    const base = rgb(p.color);
    const tortoise = /tortoise/i.test(p.colorName || '');
    const frame = tortoise
      ? (q) => { const n = noise(q[0] * 1.9 + 3, q[1] * 1.7, q[2] * 1.2); return mix(rgb('#1d0f08'), rgb('#a5622a'), Math.min(1, Math.max(0, (n - 0.35) * 2.2))); }
      : base;
    const clear = /clear/i.test(p.colorName || '');
    const mat = metal ? { rough: 0.22, metal: 1 } : { rough: 0.22, metal: 0, coat: 0.8, opacity: clear ? 0.62 : 1 };
    const rim = metal ? 0.075 : 0.26;
    const deep = metal ? 0.075 : 0.2;
    const parts = [];
    const n = 120;
    const lens = rgb(p.accent);
    for (const g of [1, -1]) {
      const pts = [];
      for (let i = 0; i < n; i++) {
        const [x, y] = L.f((i / n) * Math.PI * 2);
        const X = g * (L.cx + x);
        pts.push([X, EYE_Y + L.dy + y, wrap(X)]);
      }
      const c = [g * L.cx, EYE_Y + L.dy];
      const out = (i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n]; let o = [b[1] - a[1], -(b[0] - a[0]), 0]; const l = Math.hypot(o[0], o[1]); o = o.map((v) => v / l); return (pts[i][0] - c[0]) * o[0] + (pts[i][1] - c[1]) * o[1] < 0 ? o.map((v) => -v) : o; };
      parts.push({ ...sweep(pts, out, rim, deep, frame, true), mat });
      // Lens: darker at the top, like a gradient tint.
      const tint = (q) => mix(lens, lens.map((v) => v * 0.35), Math.min(1, Math.max(0, (q[1] - EYE_Y + 2.4) / 4.4)));
      parts.push({
        ...disc(8, n, (r, u) => {
          const q = pts[Math.round(u * n) % n];
          const X = c[0] + (q[0] - c[0]) * r;
          return [X, c[1] + (q[1] - c[1]) * r, wrap(X) + 0.16 * (1 - r * r)];
        }, tint),
        mat: { rough: 0.05, metal: 0, coat: 1, opacity: clear ? 0.6 : 0.84 },
      });
      // Temple, over the ear.
      const hx = g * (L.cx + L.f(0)[0] + (metal ? 0.1 : 0.2));
      const hy = EYE_Y + (p.kind === 'round' ? 0.35 : 0.95);
      const T = [[hx, hy, wrap(hx)], [g * 7.35, hy, 14.4], [g * 7.95, hy - 0.1, 9], [g * 8.0, hy - 0.45, 4.6], [g * 7.9, hy - 1.7, 2.5], [g * 7.7, hy - 3.6, 1.2]];
      const path = [];
      for (let i = 0; i <= 50; i++) {
        const u = (i / 50) * (T.length - 1);
        const k = Math.min(T.length - 2, Math.floor(u));
        const f = u - k;
        const [a, b, d, e] = [T[Math.max(0, k - 1)], T[k], T[k + 1], T[Math.min(T.length - 1, k + 2)]];
        path.push([0, 1, 2].map((j) => 0.5 * (2 * b[j] + (d[j] - a[j]) * f + (2 * a[j] - 5 * b[j] + 4 * d[j] - e[j]) * f * f + (3 * b[j] - a[j] - 3 * d[j] + e[j]) * f * f * f)));
      }
      parts.push({ ...sweep(path, () => [g, 0, 0], metal ? 0.06 : 0.13, metal ? 0.09 : (u) => 0.32 - 0.1 * u, frame, false), mat });
    }
    // Bridge.
    const inner = L.cx + L.f(Math.PI)[0];
    const bar = (y0, up, hw, hd) => {
      const pts = [];
      for (let i = 0; i <= 16; i++) {
        const u = i / 8 - 1;
        const x = u * (inner + 0.05);
        pts.push([x, EYE_Y + y0 + up * (1 - u * u), wrap(x) + 0.05]);
      }
      return { ...sweep(pts, () => [0, 1, 0], hw, hd, frame, false), mat };
    };
    parts.push(metal ? bar(0.35, 0.25, 0.08, 0.08) : bar(0.45, 0.32, 0.26, 0.17));
    if (p.kind === 'aviator') {
      const pts = [];
      for (let i = 0; i <= 20; i++) { const x = (i / 10 - 1) * 2.4; pts.push([x, EYE_Y + 1.42 + 0.05 * (1 - (x / 2.4) ** 2), wrap(x) + 0.1]); }
      parts.push({ ...sweep(pts, () => [0, 1, 0], 0.075, 0.075, frame, false), mat });
    }
    return parts;
  }

  /* ---------------------------------------------------------------- hats */

  function ring(u, a, b, e = 2) {
    const c = Math.cos(u);
    const s = Math.sin(u);
    const r = Math.pow(Math.pow(Math.abs(s), e) + Math.pow(Math.abs(c), e), -1 / e);
    return [a * r * s, b * r * c]; // u = 0 faces forward
  }
  const fabric = { rough: 0.95, metal: 0, sheen: 0.6 };

  function beanie(p) {
    const base = rgb(p.color);
    const cuff = rgb(p.accent || p.color);
    const ribs = 52;
    const cols = ribs * 6;
    const tilt = (y, z) => y + (z - HEAD.z) * 0.17;
    const dome = surface(46, cols, (v, u) => {
      const t = u * Math.PI * 2;
      const f = v * Math.PI / 2;
      const r = Math.pow(Math.cos(f), 0.72) * (1 + 0.02 * Math.sin(v * Math.PI));
      const [x, z] = ring(t, HEAD.a + 0.85, HEAD.b + 0.8);
      const rib = 1 + 0.013 * Math.cos(ribs * t) * Math.min(1, (1 - v) * 6);
      const y = 171.5 + 12.6 * Math.pow(Math.sin(f), 0.94);
      const Z = HEAD.z + z * r * rib - 0.9 * v * v;
      return [x * r * rib, tilt(y, Z), Z];
    }, (q, v, u) => mix(base.map((c) => c * 0.62), base, 0.5 + 0.5 * Math.cos(ribs * u * Math.PI * 2)), true);
    // The cuff is folded up over the outside.
    const prof = [[0.55, 175.9], [0.95, 176.1], [1.42, 175.8], [1.58, 174.6], [1.6, 173], [1.58, 171.4], [1.45, 170.4], [1.05, 170], [0.6, 170.3]];
    const band = surface(prof.length - 1, cols, (v, u) => {
      const [d, y] = prof[Math.round(v * (prof.length - 1))];
      const t = u * Math.PI * 2;
      const [x, z] = ring(t, HEAD.a + d, HEAD.b + d);
      const k = 1 + 0.016 * Math.cos(ribs * t);
      return [x * k, tilt(y, HEAD.z + z * k), HEAD.z + z * k];
    }, (q, v, u) => mix(cuff.map((c) => c * 0.6), cuff, 0.5 + 0.5 * Math.cos(ribs * u * Math.PI * 2)), true);
    return [{ ...dome, mat: fabric }, { ...band, mat: fabric }];
  }

  function cap(p) {
    const base = rgb(p.color);
    const brimC = rgb(p.accent || p.color);
    const tilt = (y, z) => y + (z - HEAD.z) * 0.1;
    const A = HEAD.a + 0.75;
    const B = HEAD.b + 0.75;
    const seam = (t) => { const d = ((t / (Math.PI / 3) + 0.5) % 1 + 1) % 1 - 0.5; return bump(d, 0.03); };
    const crown = (v, u) => {
      const t = u * Math.PI * 2;
      const f = v * Math.PI / 2;
      const r = Math.pow(Math.cos(f), 0.62);
      const [x, z] = ring(t, A, B, 2.15);
      const k = 1 - 0.011 * seam(t) * Math.min(1, (1 - v) * 5);
      const Z = HEAD.z + z * r * k;
      return [x * r * k, tilt(172.2 + 10.9 * Math.pow(Math.sin(f), 0.9), Z), Z];
    };
    const dome = surface(40, 240, crown, (q, v, u) => mix(base, base.map((c) => c * 0.5), 0.75 * seam(u * Math.PI * 2) + (v < 0.03 ? 0.4 : 0)), true);
    const edge = (s) => { const t = s * 1.12; const [x, z] = ring(t, A - 0.1, B - 0.1, 2.15); return [x, 172.5, HEAD.z + z]; };
    const brim = (off) => (t, u) => {
      const s = u * 2 - 1;
      const e = edge(s);
      const reach = 7.4 * Math.pow(Math.max(0, Math.cos((s * Math.PI) / 2)), 0.62) * t;
      const x = e[0] * (1 + 0.06 * t * (1 - s * s));
      const z = e[2] + reach;
      return [x, tilt(e[1], e[2]) - 0.12 * reach - 0.024 * x * x * Math.pow(t, 0.7) + off * (1 - Math.pow(t, 12)), z];
    };
    const rows = (q, t) => mix(brimC, brimC.map((c) => c * 0.62), bump(((t * 7) % 1) - 0.5, 0.07) * (t > 0.08 && t < 0.95 ? 1 : 0));
    const btn = surface(8, 24, (v, u) => { const f = v * Math.PI / 2; const t = u * Math.PI * 2; return [0.62 * Math.cos(f) * Math.sin(t), tilt(183.1 + 0.4 * Math.sin(f), HEAD.z), HEAD.z + 0.62 * Math.cos(f) * Math.cos(t)]; }, brimC, true);
    return [
      { ...dome, mat: fabric },
      { ...surface(42, 60, brim(0.14), rows), mat: fabric },
      { ...surface(20, 60, brim(-0.14), brimC.map((c) => c * 0.8)), mat: fabric },
      { ...btn, mat: fabric },
    ];
  }

  function bucket(p) {
    const base = rgb(p.color);
    const prof = [[-8.2, 182.5], [-5, 182.6], [-1.8, 182.4], [-0.35, 181.7], [0.15, 180.2], [0.45, 177], [0.72, 173.6], [0.85, 172.4], [1.3, 171.6], [2.4, 170.5], [3.7, 169.2], [5.0, 167.9], [5.05, 167.7], [4.9, 167.65]];
    const steps = [];
    for (let i = 0; i < prof.length - 1; i++) for (let k = 0; k < 7; k++) steps.push([0, 1].map((j) => prof[i][j] + ((prof[i + 1][j] - prof[i][j]) * k) / 7));
    steps.push(prof[prof.length - 1]);
    const tilt = (y, z) => y + (z - HEAD.z) * 0.08;
    const g = surface(steps.length - 1, 160, (v, u) => {
      const [d, y] = steps[Math.round(v * (steps.length - 1))];
      const t = u * Math.PI * 2;
      const [x, z] = d < -0.5 ? ring(t, (HEAD.a * (8.2 + d)) / 8.2 + 0.02, (HEAD.b * (8.2 + d)) / 8.2 + 0.02) : ring(t, HEAD.a + d, HEAD.b + d);
      const wave = d > 1 ? 0.35 * Math.sin(3 * t + 0.6) * ((d - 1) / 4) : 0;
      return [x, tilt(y + 1.4 + wave, HEAD.z + z), HEAD.z + z];
    }, (q, v) => {
      const [d, y] = steps[Math.round(v * (steps.length - 1))];
      const row = d > 1.2 ? bump(((d * 1.7) % 1) - 0.5, 0.09) * 0.3 : 0;
      return mix(base, base.map((c) => c * 0.4), row + (Math.abs(y - 172.4) < 0.2 || Math.abs(y - 181.7) < 0.15 ? 0.5 : 0));
    }, true);
    return [{ ...g, mat: fabric }];
  }

  const build = (p) => (p.slot === 'eyewear' ? glasses(p) : p.kind === 'beanie' ? beanie(p) : p.kind === 'cap' ? cap(p) : bucket(p));

  Level.extras = { build };
})((window.Level = window.Level || {}));
