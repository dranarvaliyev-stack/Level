(function (Level) {
  'use strict';

  // 3D garments for the mirror.
  //
  // Each top is a real 3D mesh (a torso shell, two sleeves and a collar) that is
  // rebuilt every frame from the tracked body: shoulders, elbows, wrists and
  // hips, each with a depth. Because the mesh has a front, sides and a back,
  // turning side-on shows the side of the shirt, and turning away shows its
  // back. Fabric, pattern and trims are painted procedurally from the
  // catalogue entry, or from a photo the visitor uploads.
  //
  // Three.js is loaded on demand from a CDN. If it can't load, the mirror falls
  // back to the flat 2D drawing in garments.js.

  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
  let T = null;
  let loading = null;

  function loadThree() {
    loading ??= import(THREE_URL).then((m) => {
      T = m;
      return m;
    });
    return loading;
  }

  /* ---------------------------------------------------------------- vectors */

  const V = (x = 0, y = 0, z = 0) => ({ x, y, z });
  const add = (a, b) => V(a.x + b.x, a.y + b.y, a.z + b.z);
  const sub = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z);
  const mul = (a, k) => V(a.x * k, a.y * k, a.z * k);
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  const len = (a) => Math.hypot(a.x, a.y, a.z);
  const norm = (a, fb = V(0, 1, 0)) => {
    const l = len(a);
    return l > 1e-9 ? mul(a, 1 / l) : fb;
  };
  const lerp = (a, b, t) => V(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
  const mid = (a, b) => lerp(a, b, 0.5);
  const dist = (a, b) => len(sub(a, b));
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  /** `a` with its component along unit `n` removed, normalised. */
  const ortho = (a, n, fb) => norm(sub(a, mul(n, dot(a, n))), fb);

  /** Smooth interpolation through [x, y] keys. */
  function keyed(keys, x) {
    if (x <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (x <= keys[i][0]) {
        const [x0, y0] = keys[i - 1];
        const [x1, y1] = keys[i];
        return y0 + (y1 - y0) * smooth(x0, x1, x);
      }
    }
    return keys[keys.length - 1][1];
  }

  /* ----------------------------------------------------------------- colour */

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function shade(hex, amt) {
    const target = amt > 0 ? 255 : 0;
    const k = Math.min(1, Math.abs(amt));
    const [r, g, b] = hexToRgb(hex).map((v) => Math.round(v + (target - v) * k));
    return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  }
  function luminance(hex) {
    const [r, g, b] = hexToRgb(hex);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------------- cuts */

  // Lengths are in shoulder widths (sw) or fractions of the torso.
  // hem: how far below the hips the hem falls, as a fraction of the torso.
  const CUTS = {
    tee: { sleeve: 'short', sleeveLen: 0.52, hem: 0.12, bulk: 1, neck: 'crew', dip: 0.09, cuff: null, knit: 'jersey' },
    polo: { sleeve: 'short', sleeveLen: 0.5, hem: 0.12, bulk: 1.02, neck: 'polo', dip: 0.05, cuff: 'rib', placket: 0.42, buttons: 2, knit: 'pique' },
    long: { sleeve: 'long', hem: 0.16, bulk: 1, neck: 'crew', dip: 0.09, cuff: 'rib', knit: 'jersey' },
    rugby: { sleeve: 'long', hem: 0.16, bulk: 1.07, neck: 'polo', dip: 0.05, cuff: 'rib', placket: 0.4, buttons: 3, knit: 'jersey' },
    shirt: { sleeve: 'long', hem: 0.2, bulk: 1.04, neck: 'shirt', dip: 0.07, cuff: 'shirt', placket: 'full', buttons: 7, knit: 'weave' },
    sweater: { sleeve: 'long', hem: 0.12, bulk: 1.08, neck: 'crew', dip: 0.07, cuff: 'rib', hemRib: true, knit: 'knit' },
    quarterzip: { sleeve: 'long', hem: 0.12, bulk: 1.08, neck: 'stand', dip: 0.03, cuff: 'rib', hemRib: true, zip: 0.5, knit: 'knit' },
    jacket: { sleeve: 'long', hem: 0.22, bulk: 1.14, neck: 'stand', dip: 0.03, cuff: 'plain', zip: 'full', knit: 'twill' },
  };

  function cutFor(product) {
    const cut = { ...(CUTS[product.kind] || CUTS.tee) };
    if (product.rib) {
      cut.hemRib = true;
      cut.cuff = 'rib';
    }
    if (/fleece/i.test(product.material || '')) cut.knit = 'fleece';
    if (product.knit) cut.knit = product.knit;
    return cut;
  }

  // Nominal proportions used to lay out textures (in shoulder widths).
  const NOMINAL_TORSO = 1.36;
  const CAP_LEN = 0.3;
  const CIRCUMFERENCE = 2.8;
  const STITCH = 0.05; // one tile of the knit normal map

  /* ----------------------------------------------------------- body frame */

  // Grid sizes.
  const NCAP = 9;
  const NBODY = 44;
  const NU = 88;
  const SLEEVE_COLS = 36;
  const SLEEVE_HEAD = 0.13;

  /**
   * Build the torso frame from body points. Input points are canvas pixels with
   * y down and z towards the viewer; the scene uses y up.
   */
  function makeFrame(body, cut, fit) {
    const P = (p) => V(p.x, -p.y, p.z || 0);
    const Ls0 = P(body.ls);
    const Rs0 = P(body.rs);
    const Lh = P(body.lh);
    const Rh = P(body.rh);
    const Sm0 = mid(Ls0, Rs0);
    const Hm = mid(Lh, Rh);
    const tv = sub(Sm0, Hm);
    const torso = len(tv);
    if (!(torso > 10)) return null;
    const up = mul(tv, 1 / torso);
    const sideS = ortho(sub(Rs0, Ls0), up, V(1, 0, 0));
    let sideH = ortho(sub(Rh, Lh), up, sideS);
    if (dot(sideH, sideS) < 0.3) sideH = sideS;
    const fwdS = cross(sideS, up);
    const sw = clamp(dist(Ls0, Rs0), torso * 0.55, torso * 1.0);
    const hw = clamp(dist(Lh, Rh), sw * 0.45, sw * 0.85);
    const lift = mul(up, (fit.lift || 0) * sw);
    const Sm = add(Sm0, lift);
    const bulk = cut.bulk * (fit.width || 1);
    const hemC = add(Sm, mul(sub(Hm, Sm0), (1 + cut.hem) * (fit.length || 1)));

    const neckR = (cut.neck === 'polo' || cut.neck === 'shirt' ? 0.215 : cut.neck === 'stand' ? 0.22 : 0.2) * sw;
    const a0 = 0.5 * sw * bulk;
    const aC = 0.5 * sw * bulk;
    const aH = Math.max(hw * 0.76, sw * 0.445) * bulk;
    const aW = ((aC + aH) / 2) * 0.96;

    const P2 = (p, fb) => (p ? P(p) : fb);
    const Ls = add(Ls0, lift);
    const Rs = add(Rs0, lift);
    const le = P2(body.le, add(Ls, mul(up, -0.75 * sw)));
    const re = P2(body.re, add(Rs, mul(up, -0.75 * sw)));
    const lw = P2(body.lw, add(le, mul(up, -0.7 * sw)));
    const rw = P2(body.rw, add(re, mul(up, -0.7 * sw)));

    return {
      Ls, Rs, Lh, Rh, Sm, Hm, up, sideS, sideH, fwdS, sw, hw, torso, bulk, hemC,
      arms: [
        { s: Ls, e: le, w: lw, hand: P2(body.lhand, null), sign: -1 },
        { s: Rs, e: re, w: rw, hand: P2(body.rhand, null), sign: 1 },
      ],
      head: body.earL && body.earR ? { l: P(body.earL), r: P(body.earR) } : null,
      edgeLift: 0.13 * sw,
      capH: 0.12 * sw,
      neckR,
      neckBack: 0.035 * sw,
      dip: (cut.dip || 0) * sw,
      a0, aC, aW, aH,
      b0: a0 * 0.52,
    };
  }

  /** A horizontal ring of the shoulder cap; al runs 0 (neck) to π/2 (shoulder edge). */
  function capRing(F, al) {
    const s = Math.sin(al);
    const c = Math.cos(al);
    return {
      c: add(F.Sm, add(mul(F.up, F.edgeLift + F.capH * c), mul(F.fwdS, -F.neckBack * c))),
      side: F.sideS,
      fwd: F.fwdS,
      a: F.neckR + (F.a0 - F.neckR) * s,
      b: F.neckR * 0.92 + (F.b0 - F.neckR * 0.92) * s,
      n: 2 + 0.4 * s,
      v: 0,
    };
  }

  /** A ring of the body, v from 0 (shoulder line) to 1 (hem). */
  function bodyRing(F, v) {
    const top = add(F.Sm, mul(F.up, F.edgeLift));
    const chest = smooth(0, 0.15, v) * (1 - smooth(0.3, 0.75, v));
    let c = add(lerp(top, F.hemC, v), mul(F.fwdS, 0.035 * F.sw * chest));
    let side = ortho(lerp(F.sideS, F.sideH, smooth(0.15, 1, v)), F.up, F.sideS);
    // Secondary motion: the lower body of the garment lags a turn (twist) and
    // a step (sway), then settles, the way loose cloth does.
    const lagW = smooth(0.25, 1, v) * v;
    if (F.twist) {
      const th = F.twist * lagW;
      side = add(mul(side, Math.cos(th)), mul(cross(F.up, side), Math.sin(th)));
    }
    if (F.sway) c = add(c, mul(F.sway, lagW));
    return {
      c,
      side,
      fwd: cross(side, F.up),
      a: keyed([[0, F.a0], [0.13, F.aC], [0.55, F.aW], [1, F.aH]], v),
      b: keyed([[0, F.b0], [0.13, F.aC * 0.6], [0.55, F.aW * 0.6], [1, F.aH * 0.64]], v),
      n: keyed([[0, 2.4], [0.3, 2.25], [1, 2.2]], v),
      v,
    };
  }

  function torsoRing(F, r) {
    if (r < NCAP) {
      const R = capRing(F, (r / NCAP) * (Math.PI / 2));
      R.dip = r === 0 ? F.dip : r === 1 ? F.dip * 0.4 : 0;
      return R;
    }
    const R = bodyRing(F, (r - NCAP) / NBODY);
    R.dip = 0;
    return R;
  }

  /** A point on a ring at angle phi (0 = centre front, +π/2 = the body's right). */
  function ringPoint(F, R, phi, scale = 1, lift = 0, dip = 0, wobble = 0) {
    const s = Math.sin(phi);
    const c = Math.cos(phi);
    const e = 2 / R.n;
    const sx = Math.sign(s) * Math.pow(Math.abs(s), e);
    const sz = Math.sign(c) * Math.pow(Math.abs(c), e);
    const m = scale * (1 + wobble);
    const ax = R.a * m * sx;
    const bz = R.b * m * sz;
    const dy = lift - (dip ? dip * Math.pow(Math.max(0, c), 3) : 0);
    return V(
      R.c.x + R.side.x * ax + R.fwd.x * bz + F.up.x * dy,
      R.c.y + R.side.y * ax + R.fwd.y * bz + F.up.y * dy,
      R.c.z + R.side.z * ax + R.fwd.z * bz + F.up.z * dy,
    );
  }

  /* --------------------------------------------------------------- geometry */

  function gridGeometry(rows, cols, uvAt) {
    const n = (rows + 1) * (cols + 1);
    const pos = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    let k = 0;
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const [u, v] = uvAt(r, c);
        uv[k++] = u;
        uv[k++] = v;
      }
    }
    const idx = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c;
        const b = a + 1;
        const d = a + cols + 1;
        const e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.userData = { rows, cols };
    return g;
  }

  function writePoint(arr, i, p) {
    arr[i * 3] = p.x;
    arr[i * 3 + 1] = p.y;
    arr[i * 3 + 2] = p.z;
  }

  function finish(g, seam = true) {
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
    if (!seam) return;
    // The first and last columns are the same seam: share their normals so
    // no shading line shows down the back or along the sleeve.
    const n = g.attributes.normal.array;
    const { rows, cols } = g.userData;
    for (let r = 0; r <= rows; r++) {
      const a = r * (cols + 1) * 3;
      const b = a + cols * 3;
      for (let k = 0; k < 3; k++) {
        const m = (n[a + k] + n[b + k]) / 2;
        n[a + k] = n[b + k] = m;
      }
    }
    g.attributes.normal.needsUpdate = true;
  }

  function addColors(g) {
    const n = g.attributes.position.count;
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    return g;
  }

  /**
   * Cloth folds as a change in radius: soft drape flutes towards the hem,
   * compression ripples above the waist, and drag lines from the armpits.
   */
  function fold(phi, v, r) {
    if (r < NCAP) return 0;
    const ap = Math.abs(phi);
    const drape = 0.016 * Math.pow(v, 2.2) * Math.sin(9 * phi + 1.1 + 2 * Math.sin(3 * phi));
    const waist = 0.005 * Math.sin(v * 62 + Math.sin(phi * 4) * 1.5) * smooth(0.5, 0.65, v) * (1 - smooth(0.82, 0.95, v));
    const drag = 0.012 * Math.sin(10 * ap - 26 * v) * smooth(0.04, 0.12, v) * (1 - smooth(0.3, 0.45, v)) * smooth(0.35, 0.6, ap) * (1 - smooth(1.25, 1.5, ap));
    return drape + waist + drag;
  }

  function fillTorso(F, g, cloth) {
    const pos = g.attributes.position.array;
    const col = g.attributes.color?.array;
    const arms = cloth && col ? F.arms.flatMap((a) => [[a.s, a.e], [a.e, a.w]]) : [];
    const armR = 0.09 * F.sw;
    const reach = 0.22 * F.sw;
    let i = 0;
    for (let r = 0; r <= NCAP + NBODY; r++) {
      const R = torsoRing(F, r);
      const v = r < NCAP ? 0 : R.v;
      for (let c = 0; c <= NU; c++) {
        const phi = (c / NU - 0.5) * 2 * Math.PI;
        // The back hangs a little lower than the front, like a cut hem.
        const hemDrop = cloth ? -0.05 * F.sw * Math.pow(v, 6) * (1 - Math.cos(phi)) * 0.5 : 0;
        const p = ringPoint(F, R, phi, 1, hemDrop, R.dip, cloth ? fold(phi, v, r) : 0);
        writePoint(pos, i, p);
        if (col) {
          // Contact shadow where an arm lies close to the body.
          let ao = 1;
          for (const [a, b] of arms) {
            const d = Math.max(0, segDist(p, a, b) - armR);
            ao -= 0.32 * Math.exp(-(d * d) / (reach * reach));
          }
          // A little darker right under the collar.
          if (r < 3) ao -= 0.12 * (1 - r / 3);
          ao = clamp(ao, 0.45, 1);
          col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;
        }
        i++;
      }
    }
    if (col) g.attributes.color.needsUpdate = true;
    finish(g);
  }

  function segDist(p, a, b) {
    const ab = sub(b, a);
    const t = clamp(dot(sub(p, a), ab) / Math.max(1e-6, dot(ab, ab)), 0, 1);
    return dist(p, add(a, mul(ab, t)));
  }

  /** A dense polyline for an arm: shoulder → elbow → wrist, rounded at the elbow. */
  function armPath(F, arm, cut) {
    const sw = F.sw;
    const inward = mul(F.sideS, -arm.sign);
    // The sleeve head: the tube starts a little behind the shoulder joint and
    // swells from a dome, so it rounds over the shoulder like a set-in sleeve.
    const head = SLEEVE_HEAD * sw;
    const joint = add(arm.s, mul(inward, 0.03 * sw));
    const d1 = norm(sub(arm.e, joint));
    const p0 = sub(joint, mul(d1, head));
    const pts = [];
    if (cut.sleeve === 'short') {
      const end = add(joint, mul(sub(arm.e, arm.s), cut.sleeveLen));
      for (let i = 0; i <= 12; i++) pts.push(lerp(p0, end, i / 12));
      return { pts, elbowAt: Infinity };
    }
    const d2 = norm(sub(arm.w, arm.e), d1);
    const wx = add(arm.w, mul(d2, 0.03 * sw));
    const l1 = dist(arm.e, p0);
    const l2 = dist(wx, arm.e);
    const b = Math.min(l1, l2) * 0.28;
    const A = sub(arm.e, mul(d1, b));
    const B = add(arm.e, mul(d2, b));
    for (let i = 0; i <= 14; i++) pts.push(lerp(p0, A, i / 14));
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      // Quadratic Bézier A → E → B.
      pts.push(add(add(mul(A, (1 - t) * (1 - t)), mul(arm.e, 2 * (1 - t) * t)), mul(B, t * t)));
    }
    for (let i = 1; i <= 14; i++) pts.push(lerp(B, wx, i / 14));
    return { pts, elbowAt: l1 };
  }

  /** Resample a polyline at `n + 1` evenly spaced points. */
  function resample(pts, n, from = 0, to = 1) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]));
    const total = cum[cum.length - 1] || 1;
    const out = [];
    let j = 1;
    for (let k = 0; k <= n; k++) {
      const s = total * (from + (to - from) * (k / n));
      while (j < cum.length - 1 && cum[j] < s) j++;
      const seg = cum[j] - cum[j - 1] || 1;
      out.push({ p: lerp(pts[j - 1], pts[j], clamp((s - cum[j - 1]) / seg, 0, 1)), s });
    }
    return { out, total };
  }

  /** Sweep rings along samples; radius(s, total) gives the ring size. */
  function fillTube(F, g, samples, radius, total, opts = {}) {
    const pos = g.attributes.position.array;
    const col = g.attributes.color?.array;
    const { rows, cols } = g.userData;
    const sw = F.sw;
    const toBody = opts.inward || null;
    let i = 0;
    let n = null;
    for (let r = 0; r <= rows; r++) {
      const a = samples[Math.max(0, r - 1)].p;
      const b = samples[Math.min(rows, r + 1)].p;
      const t = norm(sub(b, a), F.up);
      // Parallel transport keeps the seam from twisting.
      n = n ? ortho(n, t, ortho(F.fwdS, t, F.sideS)) : ortho(F.fwdS, t, ortho(F.sideS, t));
      const bn = cross(t, n);
      const sAt = samples[r].s;
      const rad = radius(sAt, total);
      const c = samples[r].p;
      const u = sAt / sw;
      // Stacked folds towards the cuff of a long sleeve, soft ripples elsewhere.
      const stack = opts.folds === 'long' ? smooth(total * 0.6, total * 0.78, sAt) * (1 - smooth(total * 0.82, total * 0.88, sAt)) : 0;
      for (let k = 0; k <= cols; k++) {
        const th = (k / cols) * Math.PI * 2;
        let rr = rad;
        if (opts.folds) {
          rr *= 1 + 0.022 * Math.sin(5 * th + 9 * u) * smooth(0.1, 0.3, u) + 0.05 * stack * Math.max(0, Math.sin(u * 38 + Math.sin(th * 2)));
        }
        const dx = Math.cos(th);
        const dy = Math.sin(th);
        const ox = n.x * dx + bn.x * dy;
        const oy = n.y * dx + bn.y * dy;
        const oz = n.z * dx + bn.z * dy;
        pos[i * 3] = c.x + ox * rr;
        pos[i * 3 + 1] = c.y + oy * rr;
        pos[i * 3 + 2] = c.z + oz * rr;
        if (col) {
          // Ambient occlusion: the underarm side near the body, and the inside.
          let ao = 1;
          if (toBody) {
            const facing = Math.max(0, ox * toBody.x + oy * toBody.y + oz * toBody.z);
            ao -= 0.3 * facing * (1 - smooth(0, total * 0.6, sAt));
          }
          ao -= 0.18 * (1 - smooth(0, SLEEVE_HEAD * sw * 1.4, sAt));
          col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = clamp(ao, 0.5, 1);
        }
        i++;
      }
    }
    if (col) g.attributes.color.needsUpdate = true;
    finish(g);
  }

  function sleeveRadius(F, cut, elbowAt) {
    const sw = F.sw;
    const k = F.bulk;
    return (s, total) => {
      const h = SLEEVE_HEAD * sw;
      const head = s < h ? 0.3 + 0.7 * Math.sin((Math.PI / 2) * (s / h)) : 1;
      if (cut.sleeve === 'short') return (0.205 - 0.03 * (s / total)) * sw * k * head;
      const r = s < elbowAt
        ? 0.188 - 0.035 * (s / elbowAt)
        : 0.155 - 0.03 * ((s - elbowAt) / Math.max(1, total - elbowAt));
      return r * sw * k * head;
    };
  }

  /* --------------------------------------------------------------- textures */

  /** One shoulder-width square of fabric pattern, tileable. */
  function patternTile(product, size = 512) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = product.color;
    ctx.fillRect(0, 0, size, size);
    const accent = product.accent || shade(product.color, -0.2);
    const { pattern } = product;
    if (pattern === 'stripe') {
      const period = size / 9;
      ctx.fillStyle = accent;
      for (let i = 0; i < 9; i++) ctx.fillRect(0, i * period, size, period * 0.42);
    } else if (pattern === 'pinstripe') {
      const period = size / 25;
      ctx.fillStyle = accent;
      for (let i = 0; i < 25; i++) ctx.fillRect(i * period, 0, Math.max(1.5, size * 0.006), size);
    } else if (pattern === 'plaid') {
      const period = size / 4;
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = accent;
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(0, i * period, size, period * 0.36);
        ctx.fillRect(i * period, 0, period * 0.36, size);
      }
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(0, i * period + period * 0.68, size, size * 0.008);
        ctx.fillRect(i * period + period * 0.68, 0, size * 0.008, size);
      }
      ctx.globalAlpha = 1;
    } else if (pattern === 'gingham') {
      const period = size / 10;
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.5;
      for (let i = 0; i < 10; i++) {
        ctx.fillRect(0, i * period, size, period / 2);
        ctx.fillRect(i * period, 0, period / 2, size);
      }
      ctx.globalAlpha = 1;
    } else if (pattern === 'hoop') {
      const period = size / 3;
      ctx.fillStyle = accent;
      for (let i = 0; i < 3; i++) ctx.fillRect(0, i * period, size, period / 2);
    } else if (pattern === 'chambray') {
      // Indigo warp, white weft: a fine twill with slubs.
      const rand = rng(11);
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1.2;
      for (let x = -size; x < size; x += 4) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + size, size);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (let i = 0; i < size * 2; i++) {
        ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,30,0.1)';
        ctx.fillRect(rand() * size, rand() * size, 4 + rand() * 14, 1);
      }
    } else if (pattern === 'cable') {
      const cols = 5;
      const period = size / cols;
      const twist = size / 6;
      for (let i = 0; i < cols; i++) {
        const x0 = i * period + period / 2;
        for (const [col, off, w] of [['rgba(0,0,0,0.16)', 1.5, 0.11], ['rgba(255,255,255,0.18)', -1.5, 0.07]]) {
          ctx.strokeStyle = col;
          ctx.lineWidth = period * w;
          for (const dir of [1, -1]) {
            ctx.beginPath();
            for (let y = -twist; y <= size + twist; y += 4) {
              const x = x0 + off + dir * Math.sin((y / twist) * Math.PI) * period * 0.16;
              if (y === -twist) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }
        }
        ctx.fillStyle = 'rgba(0,0,0,0.1)';
        ctx.fillRect(i * period, 0, period * 0.06, size);
      }
    }
    // Heather: a faint fleck that keeps flat colour from looking printed.
    const rand = rng(hexToRgb(product.color).reduce((a, b) => a * 31 + b, 7));
    const dark = luminance(product.color) > 0.5;
    for (let i = 0; i < size * 6; i++) {
      ctx.fillStyle = rand() < 0.5 ? `rgba(0,0,0,${dark ? 0.05 : 0.08})` : `rgba(255,255,255,${dark ? 0.06 : 0.04})`;
      ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1);
    }
    return cv;
  }

  const HEIGHT = {
    jersey: (x, y) => 0.6 * Math.abs(Math.sin(Math.PI * 6 * x + 0.7 * Math.sin(Math.PI * 2 * 6 * y))) + 0.4 * Math.abs(Math.sin(Math.PI * 12 * y)),
    pique: (x, y) => {
      // Honeycomb of small cells.
      const gx = x * 8;
      const gy = y * 8;
      const row = Math.floor(gy);
      const ox = row % 2 ? 0.5 : 0;
      const dx = ((gx + ox) % 1) - 0.5;
      const dy = (gy % 1) - 0.5;
      return smooth(0.08, 0.45, Math.hypot(dx, dy * 1.2));
    },
    rib: (x) => Math.pow(Math.abs(Math.sin(Math.PI * 8 * x)), 0.6),
    weave: (x, y) => {
      const gx = x * 16;
      const gy = y * 16;
      const over = (Math.floor(gx) + Math.floor(gy)) % 2;
      return over ? Math.sin(Math.PI * (gx % 1)) : Math.sin(Math.PI * (gy % 1));
    },
    knit: (x, y) => {
      const gx = x * 5;
      const gy = y * 7;
      const v = Math.abs((gy % 1) - 0.5) * 2;
      return Math.pow(Math.abs(Math.sin(Math.PI * gx + (gx % 1 < 0.5 ? 1 : -1) * v * 0.9)), 0.7);
    },
    twill: (x, y) => 0.5 + 0.5 * Math.sin(Math.PI * 2 * (x * 12 + y * 12)),
    fleece: (x, y) => 0.5 + 0.25 * Math.sin(Math.PI * 2 * (x * 3 + Math.sin(y * 9) * 0.3)) * Math.sin(Math.PI * 2 * y * 4) + 0.25 * Math.sin(Math.PI * 2 * x * 11) * Math.sin(Math.PI * 2 * y * 7),
  };

  const normalCache = new Map();
  /** A tileable normal map for a knit or weave, as a canvas. */
  function normalTile(kind) {
    if (normalCache.has(kind)) return normalCache.get(kind);
    const size = 128;
    const h = HEIGHT[kind] || HEIGHT.jersey;
    const field = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) field[y * size + x] = h(x / size, y / size);
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(size, size);
    const at = (x, y) => field[((y + size) % size) * size + ((x + size) % size)];
    const strength = 2.2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
        const ny = (at(x, y - 1) - at(x, y + 1)) * strength;
        const l = Math.hypot(nx, ny, 1);
        const i = (y * size + x) * 4;
        img.data[i] = ((nx / l) * 0.5 + 0.5) * 255;
        img.data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255;
        img.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    normalCache.set(kind, cv);
    return cv;
  }

  /** The torso's own texture: fabric plus everything sewn onto it. */
  function torsoCanvas(product, cut) {
    const W = 1536;
    const texH = CAP_LEN + NOMINAL_TORSO * (1 + cut.hem);
    const PX = W / CIRCUMFERENCE; // pixels per shoulder width
    const H = Math.round(texH * PX);
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    const tile = patternTile(product);
    const pat = ctx.createPattern(tile, 'repeat');
    pat.setTransform(new DOMMatrix().scale(PX / tile.width));
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);

    const X0 = W / 2;
    const X = (sw) => X0 + sw * PX;
    const Y = (sw) => sw * PX;
    const dark = luminance(product.color) < 0.35;
    const stitch = dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.2)';
    const lineW = Math.max(1.2, PX * 0.004);

    if (product.panel) {
      // A visitor's photo: across the front, feathered into the garment colour.
      const pw = 0.38 * W;
      const tmp = document.createElement('canvas');
      tmp.width = Math.round(pw);
      tmp.height = H;
      const t = tmp.getContext('2d');
      t.drawImage(product.panel, 0, 0, tmp.width, tmp.height);
      t.globalCompositeOperation = 'destination-in';
      const g = t.createLinearGradient(0, 0, tmp.width, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.07, 'rgba(0,0,0,1)');
      g.addColorStop(0.93, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      t.fillStyle = g;
      t.fillRect(0, 0, tmp.width, tmp.height);
      ctx.drawImage(tmp, X0 - pw / 2, 0);
    }

    // Side seams.
    ctx.strokeStyle = dark ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.16)';
    ctx.lineWidth = lineW * 1.4;
    for (const x of [W * 0.25, W * 0.75]) {
      ctx.beginPath();
      ctx.moveTo(x, Y(CAP_LEN + 0.15));
      ctx.lineTo(x, H);
      ctx.stroke();
    }

    // Hem: a rib band or a stitched turn-up.
    if (cut.hemRib) {
      const bh = Y(0.13);
      if (product.trim) {
        ctx.fillStyle = product.trim;
        ctx.fillRect(0, H - bh, W, bh);
      }
      if (product.tipping) {
        ctx.fillStyle = product.tipping;
        ctx.fillRect(0, H - bh * 0.72, W, bh * 0.1);
        ctx.fillRect(0, H - bh * 0.5, W, bh * 0.1);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(0, H - bh, W, bh);
      ctx.strokeStyle = 'rgba(0,0,0,0.16)';
      ctx.lineWidth = lineW;
      for (let x = 0; x < W; x += PX * 0.022) {
        ctx.beginPath();
        ctx.moveTo(x, H - bh);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
    } else {
      ctx.setLineDash([PX * 0.012, PX * 0.008]);
      ctx.strokeStyle = stitch;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(0, H - Y(0.04));
      ctx.lineTo(W, H - Y(0.04));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Placket and buttons.
    if (cut.placket) {
      const full = cut.placket === 'full';
      const plen = full ? H / PX : cut.placket;
      const half = 0.038;
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.025)';
      ctx.fillRect(X(-half), 0, X(half) - X(-half), Y(plen));
      ctx.setLineDash([PX * 0.01, PX * 0.007]);
      ctx.strokeStyle = stitch;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(X(-half), 0);
      ctx.lineTo(X(-half), Y(plen));
      ctx.moveTo(X(half), 0);
      ctx.lineTo(X(half), Y(plen));
      if (!full) {
        ctx.lineTo(X(-half), Y(plen));
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = dark ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.moveTo(X(0.004), Y(0.02));
      ctx.lineTo(X(0.004), Y(plen - 0.01));
      ctx.stroke();

      const n = cut.buttons || 3;
      const first = full ? 0.12 : 0.12;
      const gap = full ? 0.2 : (plen - 0.2) / Math.max(1, n - 1);
      const btn = product.button || (dark ? '#ece7dc' : '#f7f5f0');
      for (let i = 0; i < n; i++) {
        const cy = Y(first + i * gap);
        if (cy > H - Y(0.1)) break;
        const r = PX * 0.017;
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath();
        ctx.arc(X0 + r * 0.15, cy + r * 0.25, r * 1.05, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createRadialGradient(X0 - r * 0.3, cy - r * 0.3, r * 0.1, X0, cy, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(1, btn);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(X0, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = lineW * 0.8;
        ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        for (const dx of [-0.35, 0.35]) {
          ctx.beginPath();
          ctx.arc(X0 + dx * r, cy, r * 0.16, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Zip.
    if (cut.zip) {
      const zlen = cut.zip === 'full' ? H / PX : cut.zip;
      ctx.fillStyle = 'rgba(20,20,20,0.75)';
      ctx.fillRect(X(-0.012), 0, X(0.012) - X(-0.012), Y(zlen));
      ctx.fillStyle = 'rgba(220,220,215,0.8)';
      for (let y = 0; y < Y(zlen); y += PX * 0.012) {
        ctx.fillRect(X(-0.008), y, PX * 0.008, PX * 0.005);
        ctx.fillRect(X(0), y + PX * 0.006, PX * 0.008, PX * 0.005);
      }
      const py = cut.zip === 'full' ? Y(0.06) : Y(zlen);
      ctx.fillStyle = '#c9c9c4';
      ctx.fillRect(X(-0.014), py, PX * 0.028, PX * 0.075);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = lineW;
      ctx.strokeRect(X(-0.014), py, PX * 0.028, PX * 0.075);
    }

    // Chest pockets.
    if (product.pockets) {
      for (const side of [-1, 1]) {
        const cx = X(side * 0.24);
        const top = Y(CAP_LEN + 0.12);
        const pw = PX * 0.22;
        const ph = PX * 0.25;
        ctx.fillStyle = 'rgba(0,0,0,0.06)';
        ctx.fillRect(cx - pw / 2, top, pw, ph);
        ctx.setLineDash([PX * 0.01, PX * 0.007]);
        ctx.strokeStyle = stitch;
        ctx.lineWidth = lineW;
        ctx.strokeRect(cx - pw / 2 + 4, top + 4, pw - 8, ph - 8);
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(cx - pw / 2, top, pw, ph * 0.3);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.strokeRect(cx - pw / 2, top, pw, ph * 0.3);
      }
    }

    // Baked ambient occlusion: the shade under the collar and in the armpits,
    // where light can't reach in a real garment.
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    const under = ctx.createLinearGradient(0, 0, 0, Y(0.16));
    under.addColorStop(0, 'rgb(150,150,150)');
    under.addColorStop(1, 'rgb(255,255,255)');
    ctx.fillStyle = under;
    ctx.fillRect(0, 0, W, Y(0.16));
    for (const x of [W * 0.25, W * 0.75]) {
      const g = ctx.createRadialGradient(x, Y(CAP_LEN + 0.04), 0, x, Y(CAP_LEN + 0.04), PX * 0.32);
      g.addColorStop(0, 'rgb(165,165,165)');
      g.addColorStop(1, 'rgb(255,255,255)');
      ctx.fillStyle = g;
      ctx.fillRect(x - PX * 0.4, Y(CAP_LEN + 0.04) - PX * 0.4, PX * 0.8, PX * 0.8);
    }
    const hemShade = ctx.createLinearGradient(0, H - Y(0.05), 0, H);
    hemShade.addColorStop(0, 'rgb(255,255,255)');
    hemShade.addColorStop(1, 'rgb(205,205,205)');
    ctx.fillStyle = hemShade;
    ctx.fillRect(0, H - Y(0.05), W, Y(0.05));
    ctx.restore();

    // A small embroidered crest on the wearer's left chest (the left of the
    // texture's front, which the mirror shows on the left too).
    if (product.emblem) {
      const cx = X(-0.2);
      const cy = Y(0.36);
      const w = PX * 0.085;
      const h = PX * 0.038;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = PX * 0.004;
      ctx.shadowOffsetY = PX * 0.002;
      ctx.strokeStyle = product.emblem;
      ctx.lineWidth = PX * 0.0075;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
      ctx.moveTo(-w * 0.17, -h * 0.42);
      ctx.lineTo(-w * 0.17, h * 0.42);
      ctx.moveTo(w * 0.17, -h * 0.42);
      ctx.lineTo(w * 0.17, h * 0.42);
      ctx.stroke();
      ctx.fillStyle = product.emblemDot || product.emblem;
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.24, 0, Math.PI * 2);
      ctx.fill();
      // Satin-stitch sheen.
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = PX * 0.002;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
      ctx.stroke();
      ctx.restore();
    }

    return cv;
  }

  /** The collar's texture: fabric plus a zip down the centre front if there is one. */
  function collarCanvas(product, cut) {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 64;
    const ctx = cv.getContext('2d');
    const rib = cut.neck === 'crew' || cut.neck === 'polo' || (cut.neck === 'stand' && cut.knit !== 'twill' && cut.knit !== 'fleece');
    ctx.fillStyle = product.trim || (rib && !product.panel && cut.neck === 'crew' ? shade(product.color, -0.07) : product.color);
    ctx.fillRect(0, 0, 512, 64);
    if (product.tipping) {
      // Tipped collar: two thin stripes near the edge.
      ctx.fillStyle = product.tipping;
      ctx.fillRect(0, 50, 512, 4);
      ctx.fillRect(0, 57, 512, 3);
    }
    if (cut.zip) {
      ctx.fillStyle = 'rgba(20,20,20,0.8)';
      ctx.fillRect(250, 0, 12, 64);
    }
    return { cv, rib };
  }

  /* --------------------------------------------------------------- the rig */

  const TMP = {};

  /** A soft studio for reflections: a dim room with a big softbox overhead. */
  function studioEnvironment(renderer) {
    const room = new T.Scene();
    const box = new T.Mesh(new T.BoxGeometry(10, 10, 10), new T.MeshBasicMaterial({ color: 0x5a5650, side: T.BackSide }));
    room.add(box);
    const panel = (w, h, x, y, z, ry, rx, c) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: c, side: T.DoubleSide }));
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, 0);
      room.add(m);
    };
    panel(6, 3, 0, 4.9, 1, 0, Math.PI / 2, 0xffffff); // overhead softbox
    panel(3, 5, -4.9, 1, 2, Math.PI / 2, 0, 0xfff2e0); // warm key, left
    panel(2, 5, 4.9, 0.5, -1, -Math.PI / 2, 0, 0xd8e4ff); // cool fill, right
    panel(8, 2, 0, -4.9, 0, 0, -Math.PI / 2, 0x3a352f); // floor bounce
    const pmrem = new T.PMREMGenerator(renderer);
    const tex = pmrem.fromScene(room, 0.04).texture;
    pmrem.dispose();
    return tex;
  }

  /** A critically-ish damped spring, per component. */
  function spring(state, target, dt, omega = 9, zeta = 0.42) {
    const k = omega * omega;
    const c = 2 * zeta * omega;
    for (const ax of ['x', 'y', 'z']) {
      const a = -k * (state.p[ax] - target[ax]) - c * state.v[ax];
      state.v[ax] += a * dt;
      state.p[ax] += state.v[ax] * dt;
    }
  }

  class Wear3D {
    static load() {
      return loadThree();
    }

    static get ready() {
      return Boolean(T);
    }

    constructor() {
      if (!T) throw new Error('Three.js is not loaded');
      TMP.a = new T.Vector3();
      TMP.y = new T.Vector3(0, 1, 0);

      this.renderer = new T.WebGLRenderer({ alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(1);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.toneMapping = T.NeutralToneMapping ?? T.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.18;
      this.canvas = this.renderer.domElement;
      this.maxAniso = this.renderer.capabilities.getMaxAnisotropy();

      this.scene = new T.Scene();
      this.scene.environment = studioEnvironment(this.renderer);
      this.camera = new T.OrthographicCamera(0, 1, 0, -1, -1e5, 1e5);
      this.camera.position.set(0, 0, 0);

      // Key light from above-left, a sky/ground fill, a cool rim from behind.
      this.lights = {
        hemi: new T.HemisphereLight(0xfffaf0, 0x4a443c, 0.55),
        key: new T.DirectionalLight(0xffffff, 1.55),
        rim: new T.DirectionalLight(0xdfe8ff, 0.45),
      };
      this.lights.key.position.set(-0.35, 0.6, 1);
      this.lights.rim.position.set(0.8, 0.3, -0.7);
      for (const l of Object.values(this.lights)) this.scene.add(l);
      this.light = { gain: 1, tint: new T.Color(1, 1, 1) };

      this.garment = null;
      this.key = '';
      this.dyn = null;
      this._buildOccluders();
      this._buildMannequin();
    }

    /**
     * Match the room: gain ~1 for normal light, lower for a dim room; tint is
     * the room's average colour, which gently colours the lights.
     */
    setLighting(gain, rgb) {
      this.light.gain = clamp(gain, 0.45, 1.4);
      if (rgb) {
        const m = Math.max(rgb[0], rgb[1], rgb[2], 1);
        this.light.tint.setRGB(0.7 + 0.3 * (rgb[0] / m), 0.7 + 0.3 * (rgb[1] / m), 0.7 + 0.3 * (rgb[2] / m));
      } else {
        this.light.tint.setRGB(1, 1, 1);
      }
      const { hemi, key, rim } = this.lights;
      const g = this.light.gain;
      hemi.intensity = 0.55 * g;
      key.intensity = 1.55 * g;
      rim.intensity = 0.45 * g;
      key.color.copy(this.light.tint);
      hemi.color.copy(this.light.tint);
      this.scene.environmentIntensity = 0.9 * g;
    }

    /* ---------------------------------------------------------- garment */

    setProduct(product) {
      const key = product ? `${product.id}|${product.kind}|${product._v || 0}` : '';
      if (key === this.key) return;
      this.key = key;
      this.dyn = null;
      if (this.garment) this._disposeGarment();
      if (product) this.garment = this._buildGarment(product);
    }

    _tex(canvas, color = true) {
      const t = new T.CanvasTexture(canvas);
      t.flipY = false;
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.anisotropy = this.maxAniso;
      if (color) t.colorSpace = T.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    }

    _fabric(map, normalKind, normalRepeat, extra = {}) {
      const nmap = this._tex(normalTile(normalKind), false);
      nmap.repeat.set(normalRepeat[0], normalRepeat[1]);
      const matte = normalKind === 'fleece' || normalKind === 'knit';
      return new T.MeshPhysicalMaterial({
        map,
        normalMap: nmap,
        normalScale: new T.Vector2(0.6, 0.6),
        roughness: matte ? 0.98 : 0.86,
        metalness: 0,
        sheen: matte ? 1 : 0.7,
        sheenRoughness: 0.55,
        sheenColor: new T.Color(0xffffff).multiplyScalar(0.4),
        envMapIntensity: 0.8,
        side: T.DoubleSide,
        ...extra,
      });
    }

    _buildGarment(product) {
      const cut = cutFor(product);
      const texH = CAP_LEN + NOMINAL_TORSO * (1 + cut.hem);
      const capV = CAP_LEN / texH;
      const textures = [];
      const materials = [];
      const keep = (x, list) => (list.push(x), x);

      // Torso.
      const torsoMap = keep(this._tex(torsoCanvas(product, cut)), textures);
      const torsoMat = keep(this._fabric(torsoMap, cut.knit, [CIRCUMFERENCE / STITCH, texH / STITCH], { vertexColors: true }), materials);
      const torsoGeo = addColors(gridGeometry(NCAP + NBODY, NU, (r, c) => [
        c / NU,
        r < NCAP ? (r / NCAP) * capV : capV + (1 - capV) * ((r - NCAP) / NBODY),
      ]));
      const torso = new T.Mesh(torsoGeo, torsoMat);

      // Sleeves share one tileable fabric texture.
      const tileProduct = product.panel ? { color: product.color, accent: product.accent } : product;
      const sleeveTile = patternTile(tileProduct);
      const sleeveLen = cut.sleeve === 'short' ? 0.4 : 1.7;
      const sleeveMap = keep(this._tex(sleeveTile), textures);
      sleeveMap.repeat.set(1.26, sleeveLen);
      const sleeveMat = keep(this._fabric(sleeveMap, cut.knit, [1.26 / STITCH, sleeveLen / STITCH], { vertexColors: true }), materials);
      const rows = cut.sleeve === 'short' ? 16 : 44;
      const sleeves = [0, 1].map(() => new T.Mesh(addColors(gridGeometry(rows, SLEEVE_COLS, (r, c) => [c / SLEEVE_COLS, r / rows])), sleeveMat));

      // Cuffs or armbands.
      let cuffs = [];
      if (cut.cuff && cut.cuff !== 'plain') {
        const rib = cut.cuff === 'rib';
        const cuffTile = document.createElement('canvas');
        cuffTile.width = cuffTile.height = 8;
        const cctx = cuffTile.getContext('2d');
        cctx.fillStyle = product.trim || (rib ? shade(product.color, -0.08) : product.color);
        cctx.fillRect(0, 0, 8, 8);
        const cuffMap = keep(this._tex(cuffTile), textures);
        const cuffMat = keep(this._fabric(cuffMap, rib ? 'rib' : cut.knit, [rib ? 1.26 / 0.04 : 20, 2]), materials);
        cuffs = [0, 1].map(() => new T.Mesh(gridGeometry(3, SLEEVE_COLS, (r, c) => [c / SLEEVE_COLS, r / 3]), cuffMat));
      }

      // Collar.
      let collar = null;
      if (cut.neck) {
        const { cv, rib } = collarCanvas(product, cut);
        const collarMap = keep(this._tex(cv), textures);
        const collarMat = keep(this._fabric(collarMap, rib ? 'rib' : cut.knit, [rib ? 40 : 20, 3]), materials);
        const folded = cut.neck === 'polo' || cut.neck === 'shirt';
        const cols = 72;
        const rowsN = folded ? 4 : 2;
        collar = new T.Mesh(gridGeometry(rowsN, cols, (r, c) => [c / cols, r / rowsN]), collarMat);
        collar.geometry.userData.folded = folded;
      }

      const group = new T.Group();
      for (const m of [torso, ...sleeves, ...cuffs, collar].filter(Boolean)) {
        m.frustumCulled = false;
        group.add(m);
      }
      this.scene.add(group);
      return { product, cut, group, torso, sleeves, cuffs, collar, textures, materials };
    }

    _disposeGarment() {
      const g = this.garment;
      this.scene.remove(g.group);
      g.group.traverse((o) => o.geometry?.dispose());
      for (const t of g.textures) t.dispose();
      for (const m of g.materials) {
        m.normalMap?.dispose();
        m.dispose();
      }
      this.garment = null;
    }

    /** Secondary motion: how far the hem lags behind a turn and a step. */
    _dynamics(F, now) {
      const yaw = Math.atan2(F.fwdS.x, F.fwdS.z);
      const hip = F.hemC;
      const d = this.dyn;
      const dt = d ? (now - d.t) / 1000 : 0;
      if (!d || dt > 0.25 || dt <= 0) {
        this.dyn = { t: now, yaw: { p: V(yaw), v: V() }, pos: { p: { ...hip }, v: V() } };
        return;
      }
      d.t = now;
      // Unwrap the yaw so a spin past ±180° doesn't snap.
      let target = yaw;
      while (target - d.yaw.p.x > Math.PI) target -= 2 * Math.PI;
      while (target - d.yaw.p.x < -Math.PI) target += 2 * Math.PI;
      const steps = Math.ceil(dt / (1 / 120));
      for (let i = 0; i < steps; i++) {
        spring(d.yaw, V(target), dt / steps, 8, 0.38);
        spring(d.pos, hip, dt / steps, 10, 0.4);
      }
      F.twist = clamp(d.yaw.p.x - target, -0.55, 0.55);
      const sway = sub(d.pos.p, hip);
      sway.y *= 0.2;
      const m = len(sway);
      const max = 0.12 * F.sw;
      F.sway = m > max ? mul(sway, max / m) : sway;
    }

    _updateGarment(F) {
      const g = this.garment;
      const { cut } = g;
      fillTorso(F, g.torso.geometry, true);

      F.arms.forEach((arm, i) => {
        const { pts, elbowAt } = armPath(F, arm, cut);
        const sleeve = g.sleeves[i].geometry;
        const { out, total } = resample(pts, sleeve.userData.rows);
        const radius = sleeveRadius(F, cut, elbowAt);
        const inward = mul(F.sideS, -arm.sign);
        fillTube(F, sleeve, out, radius, total, { folds: cut.sleeve, inward });
        arm.sleeveEnd = out[out.length - 1].p;
        if (g.cuffs[i]) {
          const cuff = g.cuffs[i].geometry;
          const band = cut.sleeve === 'short' ? 0.06 : cut.cuff === 'shirt' ? 0.17 : 0.12;
          const from = clamp(1 - (band * F.sw) / total, 0, 1);
          const { out: cOut } = resample(pts, cuff.userData.rows, from, 1);
          fillTube(F, cuff, cOut, (s, t) => radius(s, t) * 1.07, total);
        }
      });

      if (g.collar) this._updateCollar(F, cut, g.collar.geometry);
    }

    _updateCollar(F, cut, geo) {
      const pos = geo.attributes.position.array;
      const { cols } = geo.userData;
      const R0 = capRing(F, 0);
      const sw = F.sw;
      let i = 0;
      if (geo.userData.folded) {
        // Rows: neckline, fold line on top of the stand, a rounded roll, and
        // the outer edge lying on the shoulders, ending in points at the front.
        const gap = cut.neck === 'polo' ? 0.2 : 0.09;
        const standH = (cut.neck === 'polo' ? 0.085 : 0.095) * sw;
        const rowsPts = [[], [], [], [], []];
        for (let c = 0; c <= cols; c++) {
          const phi = gap + ((2 * Math.PI - 2 * gap) * c) / cols;
          const fromFront = Math.min(phi, 2 * Math.PI - phi);
          const front = 1 - smooth(gap, gap + 1.2, fromFront);
          const base = ringPoint(F, R0, phi, 1.02, 0, F.dip);
          const fold = ringPoint(F, R0, phi, 1.01, standH, F.dip * 0.6);
          const al = 0.52 + (cut.neck === 'shirt' ? 0.36 : 0.3) * front;
          const Rc = capRing(F, al);
          const out = ringPoint(F, Rc, phi, 1.02, 0.028 * sw, F.dip * (1 - smooth(0, 0.6, al)));
          const radial = ortho(sub(out, R0.c), F.up, F.fwdS);
          const roll = add(add(lerp(fold, out, 0.35), mul(radial, 0.03 * sw)), mul(F.up, 0.012 * sw));
          const mid2 = add(lerp(fold, out, 0.72), mul(radial, 0.012 * sw));
          rowsPts[0].push(base);
          rowsPts[1].push(fold);
          rowsPts[2].push(roll);
          rowsPts[3].push(mid2);
          rowsPts[4].push(out);
        }
        for (const row of rowsPts) for (const p of row) writePoint(pos, i++, p);
        finish(geo, false);
        return;
      }
      const stand = cut.neck === 'stand';
      const rowsN = geo.userData.rows;
      for (let r = 0; r <= rowsN; r++) {
        const t = r / rowsN;
        for (let c = 0; c <= cols; c++) {
          const phi = (c / cols - 0.5) * 2 * Math.PI;
          // A rib band that rolls slightly outward at its top edge.
          const scale = stand ? 1 - 0.07 * t : 1 + 0.03 * Math.sin(Math.PI * t) - 0.05 * t;
          const p = ringPoint(F, R0, phi, scale, (stand ? 0.14 : 0.055) * sw * t, F.dip * (1 - (stand ? 0.7 : 0.1) * t));
          writePoint(pos, i++, p);
        }
      }
      finish(geo);
    }

    /* -------------------------------------------------------- occluders */

    // Invisible shapes for the parts of the body that should hide the shirt:
    // the head and neck behind the collar, and forearms and hands in front of
    // the body. They write depth only, so the camera image shows through.
    _buildOccluders() {
      const mat = new T.MeshBasicMaterial({ colorWrite: false });
      const cyl = new T.CylinderGeometry(1, 1, 1, 16, 1, true);
      const sph = new T.SphereGeometry(1, 16, 12);
      this.occ = { group: new T.Group(), cyls: [], sphs: [] };
      for (let i = 0; i < 6; i++) this.occ.cyls.push(new T.Mesh(cyl, mat));
      for (let i = 0; i < 8; i++) this.occ.sphs.push(new T.Mesh(sph, mat));
      for (const m of [...this.occ.cyls, ...this.occ.sphs]) {
        m.renderOrder = -1;
        m.frustumCulled = false;
        this.occ.group.add(m);
      }
      this.scene.add(this.occ.group);
    }

    _placeCyl(mesh, a, b, r) {
      const d = sub(b, a);
      const l = len(d);
      mesh.visible = l > 1e-3 && r > 0;
      if (!mesh.visible) return;
      const m = mid(a, b);
      mesh.position.set(m.x, m.y, m.z);
      mesh.scale.set(r, l, r);
      TMP.a.set(d.x / l, d.y / l, d.z / l);
      mesh.quaternion.setFromUnitVectors(TMP.y, TMP.a);
    }

    _placeSph(mesh, c, r, sx = 1, sy = 1, sz = 1) {
      mesh.visible = r > 0;
      mesh.position.set(c.x, c.y, c.z);
      mesh.scale.set(r * sx, r * sy, r * sz);
    }

    /** Orient a mesh by a body frame (side, up, forward). */
    _orient(mesh, F) {
      TMP.m ??= new T.Matrix4();
      TMP.m.makeBasis(
        new T.Vector3(F.sideS.x, F.sideS.y, F.sideS.z),
        new T.Vector3(F.up.x, F.up.y, F.up.z),
        new T.Vector3(F.fwdS.x, F.fwdS.y, F.fwdS.z),
      );
      mesh.quaternion.setFromRotationMatrix(TMP.m);
    }

    _updateOccluders(F) {
      const { cyls, sphs } = this.occ;
      for (const m of [...cyls, ...sphs]) m.visible = false;
      const sw = F.sw;
      let ci = 0;
      let si = 0;
      if (F.head) {
        const hc = mid(F.head.l, F.head.r);
        const hr = Math.max(0.29 * sw, dist(F.head.l, F.head.r) * 0.62);
        this._placeSph(sphs[si++], hc, hr);
        const neckBase = add(F.Sm, add(mul(F.up, 0.12 * sw), mul(F.fwdS, -0.05 * sw)));
        this._placeCyl(cyls[ci++], neckBase, hc, 0.13 * sw);
      }
      const short = this.garment?.cut.sleeve === 'short';
      for (const arm of F.arms) {
        const r = 0.09 * sw;
        if (short && arm.sleeveEnd) {
          this._placeCyl(cyls[ci++], arm.sleeveEnd, arm.e, 0.1 * sw);
        }
        this._placeCyl(cyls[ci++], arm.e, arm.w, r);
        this._placeSph(sphs[si++], arm.e, r);
        this._placeSph(sphs[si++], arm.w, r * 0.9);
        if (arm.hand) this._placeSph(sphs[si++], mid(arm.w, arm.hand), 0.12 * sw);
      }
    }

    /* -------------------------------------------------------- mannequin */

    _buildMannequin() {
      // A matte, slightly warm display form with tapered limbs.
      const skin = new T.MeshPhysicalMaterial({
        color: 0xd8cebd, roughness: 0.55, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.5, envMapIntensity: 0.9,
      });
      const taper = (top, bottom) => new T.CylinderGeometry(top, bottom, 1, 32, 1, false);
      const sph = new T.SphereGeometry(1, 40, 28);
      const mk = (g) => {
        const m = new T.Mesh(g, skin);
        m.frustumCulled = false;
        return m;
      };
      const torsoGeo = gridGeometry(NCAP + NBODY, NU, (r, c) => [c / NU, r / (NCAP + NBODY)]);
      this.manq = {
        group: new T.Group(),
        torso: mk(torsoGeo),
        neck: mk(taper(0.86, 1)),
        upper: [mk(taper(1, 0.78)), mk(taper(1, 0.78))],
        fore: [mk(taper(1, 0.72)), mk(taper(1, 0.72))],
        legs: [mk(taper(1, 0.62)), mk(taper(1, 0.62))],
        sphs: Array.from({ length: 12 }, () => mk(sph)),
      };
      const M = this.manq;
      M.group.add(M.torso, M.neck, ...M.upper, ...M.fore, ...M.legs, ...M.sphs);
      M.group.visible = false;
      this.scene.add(M.group);
    }

    _updateMannequin(body) {
      const M = makeFrame(body, { bulk: 0.9, hem: 0.12, dip: 0, neck: 'mannequin' }, { width: 1, length: 1, lift: 0 });
      if (!M) return null;
      M.neckR = 0.15 * M.sw;
      fillTorso(M, this.manq.torso.geometry, false);
      const Q = this.manq;
      const sw = M.sw;
      let si = 0;
      // Cylinders run from their +y end (top radius) to -y: place a→b with a at the top.
      const limb = (mesh, a, b, r) => this._placeCyl(mesh, b, a, r);
      const head = M.head ? mid(M.head.l, M.head.r) : add(M.Sm, mul(M.up, 0.62 * sw));
      limb(Q.neck, add(head, mul(M.up, -0.12 * sw)), add(M.Sm, mul(M.up, 0.08 * sw)), 0.15 * sw);
      const hs = Q.sphs[si++];
      this._placeSph(hs, add(head, mul(M.up, 0.05 * sw)), sw, 0.245, 0.33, 0.29);
      this._orient(hs, M);
      M.arms.forEach((arm, i) => {
        this._placeSph(Q.sphs[si++], arm.s, 0.1 * sw);
        limb(Q.upper[i], arm.s, arm.e, 0.105 * sw);
        this._placeSph(Q.sphs[si++], arm.e, 0.082 * sw);
        limb(Q.fore[i], arm.e, arm.w, 0.085 * sw);
        const hand = arm.hand ? mid(arm.w, arm.hand) : add(arm.w, mul(norm(sub(arm.w, arm.e)), 0.1 * sw));
        const hm = Q.sphs[si++];
        this._placeSph(hm, hand, 0.1 * sw, 0.62, 1.2, 0.42);
        this._orient(hm, M);
      });
      // Legs, running off the bottom of the frame.
      [M.Lh, M.Rh].forEach((h, i) => {
        const top = add(add(h, mul(M.up, 0.02 * sw)), mul(M.sideS, (i ? -1 : 1) * 0.03 * sw));
        limb(Q.legs[i], top, add(h, mul(M.up, -4 * sw)), 0.175 * sw);
        this._placeSph(Q.sphs[si++], top, 0.175 * sw);
      });
      for (; si < Q.sphs.length; si++) Q.sphs[si].visible = false;
      return M;
    }

    /* ----------------------------------------------------------- render */

    /**
     * Draw the garment for a body.
     * body: points in canvas pixels (y down, z towards the viewer).
     * opts.mannequin: also draw a mannequin wearing it.
     * opts.time: a timestamp in ms, for the cloth's secondary motion.
     * Returns the WebGL canvas, or null if there was nothing to draw.
     */
    render(body, W, H, opts = {}) {
      const fit = opts.fit || {};
      const mannequin = Boolean(opts.mannequin);
      if (!this.garment && !mannequin) return null;

      const scale = Math.min(1, (opts.maxSize || 1600) / Math.max(W, H));
      const rw = Math.max(1, Math.round(W * scale));
      const rh = Math.max(1, Math.round(H * scale));
      const size = this.renderer.getSize(TMP.size || (TMP.size = new T.Vector2()));
      if (size.x !== rw || size.y !== rh) this.renderer.setSize(rw, rh, false);
      const cam = this.camera;
      if (cam.right !== W || cam.bottom !== -H) {
        cam.left = 0;
        cam.right = W;
        cam.top = 0;
        cam.bottom = -H;
        cam.updateProjectionMatrix();
      }

      let drew = false;
      this.manq.group.visible = mannequin;
      this.occ.group.visible = !mannequin;
      if (mannequin) drew = Boolean(this._updateMannequin(body));

      if (this.garment) {
        const F = makeFrame(body, this.garment.cut, fit);
        this.garment.group.visible = Boolean(F);
        if (F) {
          this._dynamics(F, opts.time ?? performance.now());
          this._updateGarment(F);
          if (!mannequin) this._updateOccluders(F);
          drew = true;
        }
      }
      if (!drew) return null;
      this.renderer.render(this.scene, cam);
      return this.canvas;
    }
  }

  Level.Wear3D = Wear3D;
})((window.Level = window.Level || {}));
