(function (Level) {
  'use strict';

  // The fitting engine.
  //
  // Each top was sewn from flat pattern pieces and draped over a body with a
  // cloth simulation, in six arm poses (tools/drape). Here that drape is bent
  // to the tracked skeleton: bones carry the cloth, and as the arms move the
  // folds blend between the simulated poses, so a raised arm really pulls the
  // hem up and a bent elbow really creases the sleeve. A body of the same shape
  // moves underneath, unseen, so your neck, arms and hands hide what they should.
  //
  // Three.js and the garment files load on demand. If they can't, the mirror
  // falls back to the flat drawing in garments.js.

  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
  const DATA_URL = new URL('data/', document.currentScript?.src || document.baseURI).href;
  let T = null;
  let loading = null;

  const files = new Map();
  /** Load one packed file from js/data (a plain script, so it works offline too). */
  function loadData(name) {
    if (!files.has(name)) {
      const job = new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = `${DATA_URL}${name}.js`;
        el.onload = () => {
          const raw = Level.drape?.[name];
          if (!raw) return reject(new Error(`${name} is empty`));
          const bin = atob(raw.data);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          raw.data = null;
          const Types = { i16: Int16Array, u16: Uint16Array, u8: Uint8Array, i8: Int8Array, f32: Float32Array };
          const a = {};
          for (const [k, [t, off, n]] of Object.entries(raw.meta.arrays)) a[k] = new Types[t](bytes.buffer, off, n);
          const rest = new Float32Array(raw.meta.points * 3);
          for (let i = 0; i < rest.length; i++) rest[i] = a.p[i] / raw.meta.pos + (i % 3 === 1 ? 100 : 0);
          resolve({ name, meta: raw.meta, ...a, rest });
        };
        el.onerror = () => reject(new Error(`Could not load ${name}`));
        document.head.append(el);
      });
      job.catch(() => files.delete(name));
      files.set(name, job);
    }
    return files.get(name);
  }

  let BODY = null;
  function load() {
    loading ??= Promise.all([import(THREE_URL), loadData('body')]).then(([m, body]) => {
      T = m;
      BODY = body;
      setupRig();
      return m;
    });
    loading.catch(() => (loading = null));
    return loading;
  }

  const fileFor = (p) => (p.kind === 'jacket' && p.rib ? 'bomber' : p.kind);

  /* --------------------------------------------------------------- maths */

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const unit = (a, fb = [0, 1, 0]) => {
    const l = len(a);
    return l > 1e-9 ? mul(a, 1 / l) : fb;
  };
  const mid = (a, b) => mul(add(a, b), 0.5);
  /** `a` with its part along unit `n` removed, normalised. */
  const across = (a, n, fb) => unit(sub(a, mul(n, dot(a, n))), fb);

  // 3×3 matrices, row-major.
  const mm = (a, b) => {
    const o = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    return o;
  };
  const mv = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  const cols = (x, y, z) => [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  const tr = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  const diag = (x, y, z) => [x, 0, 0, 0, y, 0, 0, 0, z];
  const axisRot = (axis, ang) => {
    const [x, y, z] = axis;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const t = 1 - c;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  };
  /** The smallest turn that takes unit `a` to unit `b`. */
  const turnTo = (a, b) => {
    const d = dot(a, b);
    const x = cross(a, b);
    const l = len(x);
    if (l < 1e-6) return d > 0 ? diag(1, 1, 1) : axisRot([0, 0, 1], Math.PI);
    return axisRot(mul(x, 1 / l), Math.atan2(l, d));
  };
  /** Scale by `k` along unit `n` and by `r` across it. */
  const stretch = (n, k, r) => {
    const d = k - r;
    return [r + d * n[0] * n[0], d * n[0] * n[1], d * n[0] * n[2], d * n[1] * n[0], r + d * n[1] * n[1], d * n[1] * n[2], d * n[2] * n[0], d * n[2] * n[1], r + d * n[2] * n[2]];
  };
  /** An affine map (12 numbers) with linear part `A` that takes `from` to `to`. */
  const affine = (A, from, to) => {
    const q = mv(A, from);
    return [A[0], A[1], A[2], to[0] - q[0], A[3], A[4], A[5], to[1] - q[1], A[6], A[7], A[8], to[2] - q[2]];
  };
  const mixA = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const apply = (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]];

  /* ----------------------------------------------------------- skeleton */

  let RIG = null;
  function setupRig() {
    const J = BODY.meta.joints;
    const S = mid(J.shL, J.shR);
    const Hp = mid(J.hipL, J.hipR);
    // Ear height, from the widest part of the head.
    RIG = {
      J, S, Hp,
      ears: [0, 168, 5],
      eyes: [0, 169.4, 14.6],
      earSpan: 15.4,
      width: J.shL[0] - J.shR[0],
      hip: J.hipL[0] - J.hipR[0],
      torso: len(sub(S, Hp)),
      up: { L: sub(J.elL, J.shL), R: sub(J.elR, J.shR) },
      fo: { L: sub(J.wrL, J.elL), R: sub(J.wrR, J.elR) },
      dirs: BODY.meta.dirs,
    };
  }

  const FLEX_REST = 0.12;

  /**
   * Bone maps from the fitting body (cm) to the canvas (px, y up, z to the
   * viewer) for a tracked body. The mirror shows a reflection, so these flip
   * handedness: the wearer's left is on the left.
   */
  function solve(body, fit) {
    const P = (p) => [p.x, -p.y, p.z || 0];
    const Ls = P(body.ls);
    const Rs = P(body.rs);
    const Lh = P(body.lh);
    const Rh = P(body.rh);
    const Sm = mid(Ls, Rs);
    const Hm = mid(Lh, Rh);
    const tv = sub(Sm, Hm);
    const tl = len(tv);
    if (!(tl > 10)) return null;
    const up = mul(tv, 1 / tl);
    const sideS = across(sub(Ls, Rs), up, [-1, 0, 0]);
    let sideH = across(sub(Lh, Rh), up, sideS);
    if (dot(sideH, sideS) < 0.3) sideH = sideS;
    const fwd = cross(up, sideS); // reflected space: up × left points forward
    const fwdH = cross(up, sideH);
    const C = cols(sideS, up, fwd);
    const Ch = cols(sideH, up, fwdH);
    const Ct = tr(C);
    const w = fit.width || 1;
    const ln = fit.length || 1;

    // Arms first: raising one lifts the collarbone, and the shoulder with it.
    const arms = {};
    for (const s of ['L', 'R']) {
      const lower = s.toLowerCase();
      const g = s === 'L' ? 1 : -1;
      const sh = s === 'L' ? Ls : Rs;
      const e0 = body[`${lower}e`];
      const w0 = body[`${lower}w`];
      const el = e0 ? P(e0) : add(sh, mul(up, -0.55 * tl));
      const wr = w0 ? P(w0) : add(el, mul(up, -0.55 * tl));
      const r1 = unit(RIG.up[s]);
      const u = unit(mv(Ct, sub(el, sh)), r1);
      const f = unit(mv(Ct, sub(wr, el)), u);
      const rise = clamp(u[1] - r1[1], -0.4, 1.6) * 0.28;
      const reach = clamp(u[2], -0.3, 1) * 0.22;
      const Rc = mm(axisRot([0, 0, 1], g * rise), axisRot([0, 1, 0], -g * reach));
      const joint = RIG.J[`cla${s}`];
      const at = add(joint, mv(Rc, sub(RIG.J[`sh${s}`], joint)));
      arms[s] = { sh, el, wr, r1, u, f, Rc, at };
    }
    const Srig = mid(arms.L.at, arms.R.at);
    const ky = tl / (Srig[1] - RIG.Hp[1]);
    const sw = clamp(len(sub(Ls, Rs)), tl * 0.62, tl * 1.12);
    const kx = clamp(sw / RIG.width, ky * 0.8, ky * 1.25);
    const kh = clamp(len(sub(Lh, Rh)) / RIG.hip, kx * 0.92, kx * 1.08);
    const lift = mul(up, (fit.lift || 0) * sw);
    const S0 = add(Sm, lift);

    const M = {};
    // Depth follows width, so a broad body is a deep one.
    const Kc = mm(C, diag(kx * w, ky, kx * w));
    M.chest = affine(Kc, Srig, S0);
    M.pelvis = affine(mm(Ch, diag(kh * w, ky * ln, kh * w)), RIG.Hp, add(S0, mul(sub(Hm, Sm), ln)));
    M.spine1 = mixA(M.pelvis, M.chest, 0.33);
    M.spine2 = mixA(M.pelvis, M.chest, 0.66);

    const pose = { L: null, R: null };
    for (const s of ['L', 'R']) {
      const { r1, u, f, Rc } = arms[s];
      const sh = add(arms[s].sh, lift);
      const el = add(arms[s].el, lift);
      const wr = add(arms[s].wr, lift);
      const r2 = unit(RIG.fo[s]);
      M[`cla${s}`] = affine(mm(Kc, Rc), RIG.J[`sh${s}`], sh);
      const Ru = turnTo(r1, u);
      const k1 = clamp(len(sub(el, sh)) / len(RIG.up[s]), kx * 0.45, kx * 1.7);
      const k2 = clamp(len(sub(wr, el)) / len(RIG.fo[s]), kx * 0.4, kx * 1.7);
      M[`ua${s}`] = affine(mm(mm(C, Ru), stretch(r1, k1, kx * w)), RIG.J[`sh${s}`], sh);
      const Rf = mm(turnTo(unit(mv(Ru, r2)), f), Ru);
      M[`fa${s}`] = affine(mm(mm(C, Rf), stretch(r2, k2, kx * w)), RIG.J[`el${s}`], el);
      M[`ha${s}`] = affine(mm(mm(C, Rf), diag(kx, kx, kx)), RIG.J[`wr${s}`], wr);
      pose[s] = blend(s === 'L' ? u : [-u[0], u[1], u[2]], s === 'L' ? f : [-f[0], f[1], f[2]]);
    }

    // Head: turned by the ears, nodded by the eyes. With no face in view it
    // simply sits on the neck.
    const ears = body.earL && body.earR ? [P(body.earL), P(body.earR)] : null;
    if (ears) {
      const E = mid(ears[0], ears[1]);
      let x = unit(sub(ears[0], ears[1]), sideS);
      if (dot(x, sideS) < -0.2) x = sideS;
      const kh1 = clamp(len(sub(ears[0], ears[1])) / RIG.earSpan, kx * 0.9, kx * 1.18);
      let f = across(fwd, x, fwd);
      let eyes = null;
      if (body.eyeL && body.eyeR) {
        eyes = mid(P(body.eyeL), P(body.eyeR));
        const r = sub(RIG.eyes, RIG.ears);
        const pitch = Math.atan2(r[1], r[2]);
        const seen = across(sub(eyes, E), x, f);
        // Undo the rest angle between the ears and the eyes.
        const u0 = cross(seen, mul(x, -1));
        f = across(add(mul(seen, Math.cos(pitch)), mul(u0, -Math.sin(pitch) * Math.sign(dot(u0, up) || 1))), x, f);
        if (dot(f, fwd) < -0.2) f = across(fwd, x, fwd);
      }
      let u = cross(f, mul(x, -1));
      if (dot(u, up) < 0) u = mul(u, -1);
      const A = mm(cols(x, u, f), diag(kh1, kh1, kh1));
      M.head = affine(A, RIG.ears, E);
      if (eyes) {
        // Glasses are judged by the eyes: line them up exactly.
        const at = apply(M.head, RIG.eyes);
        M.head[3] += (eyes[0] - at[0]) * 0.8;
        M.head[7] += (eyes[1] - at[1]) * 0.8;
      }
    } else {
      M.head = affine(mm(C, diag(kx, kx, kx)), RIG.J.neck, apply(M.chest, RIG.J.neck));
    }
    M.neck = mixA(M.chest, M.head, 0.5);
    return { M, pose, kx, ky, up, fwd, S: S0, H: Hm, sw };
  }

  /** How much of each simulated pose an arm is in, from its direction and bend. */
  function blend(u, f) {
    const D = RIG.dirs;
    const near = {};
    let sum = 0;
    for (const k of ['rest', 'down', 'side', 'up', 'front']) {
      const a = Math.acos(clamp(dot(u, D[k][0]), -1, 1));
      near[k] = Math.exp(-((a / 0.52) ** 2)) + 1e-5;
      sum += near[k];
    }
    for (const k in near) near[k] /= sum;
    const bend = smooth(FLEX_REST + 0.2, 1.5, Math.acos(clamp(dot(u, f), -1, 1)));
    near.bend = (near.down + near.rest * 0.5) * bend;
    near.down *= 1 - bend;
    near.rest *= 1 - bend * 0.5;
    return near;
  }

  /* ------------------------------------------------------------ skinning */

  /** Rest points plus pose folds, carried by the bones. Writes px into `out`. */
  function skin(piece, maps, pose, out, shrink, grow) {
    const { rest, bi, bw } = piece;
    const n = piece.meta.points;
    const B = piece.bmat;
    piece.meta.bones.forEach((b, i) => B.set(maps[b], i * 12));
    const act = [];
    if (pose && piece.d) {
      piece.meta.poses.forEach((k, i) => {
        const l = pose.L[k] || 0;
        const r = pose.R[k] || 0;
        if (l > 0.004 || r > 0.004) act.push([i * n * 3, l, r]);
      });
    }
    const q = 1 / (piece.meta.del_ || 1);
    const { sideL } = piece;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      let x = rest[i3];
      let y = rest[i3 + 1];
      let z = rest[i3 + 2];
      if (act.length) {
        const sl = sideL[i];
        for (let a = 0; a < act.length; a++) {
          const [o, l, r] = act[a];
          const w = (sl * l + (1 - sl) * r) * q;
          if (w === 0) continue;
          x += piece.d[o + i3] * w;
          y += piece.d[o + i3 + 1] * w;
          z += piece.d[o + i3 + 2] * w;
        }
      }
      if (shrink && (shrink[i] || (grow && grow[i]))) {
        // Stored normals run to 127; shrink is in tenths of a millimetre, grow in cm.
        const s = shrink[i] / 12700 - (grow ? (grow[i] / 127) * Math.max(0, 1 - shrink[i] / 2) : 0);
        x -= piece.n[i3] * s;
        y -= piece.n[i3 + 1] * s;
        z -= piece.n[i3 + 2] * s;
      }
      let ox = 0;
      let oy = 0;
      let oz = 0;
      const i4 = i * 4;
      for (let k = 0; k < 4; k++) {
        const w = bw[i4 + k];
        if (!w) continue;
        const b = bi[i4 + k] * 12;
        const v = w / 255;
        ox += v * (B[b] * x + B[b + 1] * y + B[b + 2] * z + B[b + 3]);
        oy += v * (B[b + 4] * x + B[b + 5] * y + B[b + 6] * z + B[b + 7]);
        oz += v * (B[b + 8] * x + B[b + 9] * y + B[b + 10] * z + B[b + 11]);
      }
      out[i3] = ox;
      out[i3 + 1] = oy;
      out[i3 + 2] = oz;
    }
  }

  /** Smooth normals of a reflected mesh (hence the sign). */
  function normalsOf(P, tri, count, N) {
    N.fill(0);
    for (let t = 0; t < count; t += 3) {
      const a = tri[t] * 3;
      const b = tri[t + 1] * 3;
      const c = tri[t + 2] * 3;
      const ux = P[b] - P[a];
      const uy = P[b + 1] - P[a + 1];
      const uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a];
      const vy = P[c + 1] - P[a + 1];
      const vz = P[c + 2] - P[a + 2];
      const nx = uz * vy - uy * vz;
      const ny = ux * vz - uz * vx;
      const nz = uy * vx - ux * vy;
      N[a] += nx; N[a + 1] += ny; N[a + 2] += nz;
      N[b] += nx; N[b + 1] += ny; N[b + 2] += nz;
      N[c] += nx; N[c + 1] += ny; N[c + 2] += nz;
    }
    for (let i = 0; i < N.length; i += 3) {
      const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
      N[i] /= l;
      N[i + 1] /= l;
      N[i + 2] /= l;
    }
  }

  /** Working buffers and a mesh for one garment or body. */
  function makePiece(src, material, isBody) {
    const { meta } = src;
    const n = meta.points;
    const nv = isBody ? n : meta.verts;
    const p = {
      ...src,
      bmat: new Float32Array(meta.bones.length * 12),
      P: new Float32Array(n * 3),
      N: new Float32Array(n * 3),
      sideL: new Float32Array(n),
    };
    for (let i = 0; i < n; i++) p.sideL[i] = smooth(-14, 14, src.rest[i * 3]);
    const geo = new T.BufferGeometry();
    p.pos = isBody ? p.P : new Float32Array(nv * 3);
    p.nor = isBody ? p.N : new Float32Array(nv * 3);
    const dyn = (arr, k) => new T.BufferAttribute(arr, k).setUsage(T.DynamicDrawUsage);
    geo.setAttribute('position', dyn(p.pos, 3));
    geo.setAttribute('normal', dyn(p.nor, 3));
    // Reflection turns every triangle inside out; wind them back.
    const idx = new Uint16Array(src.t.length);
    for (let i = 0; i < idx.length; i += 3) {
      idx[i] = src.t[i];
      idx[i + 1] = src.t[i + 2];
      idx[i + 2] = src.t[i + 1];
    }
    geo.setIndex(new T.BufferAttribute(idx, 1));
    if (isBody) {
      p.tri = src.t;
      p.triCount = src.t.length;
    } else {
      const uv = new Float32Array(nv * 2);
      for (let i = 0; i < uv.length; i++) uv[i] = src.uv[i] / 65535;
      geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
      p.col = new Float32Array(nv * 3).fill(1);
      geo.setAttribute('color', dyn(p.col, 3));
      p.tri = new Uint16Array(src.t.length);
      let flat = 0;
      for (let i = 0; i < src.t.length; i += 3) {
        const [a, b, c] = [src.t[i], src.t[i + 1], src.t[i + 2]];
        // Folded edges come last and don't shape the normals.
        if (src.sg[a] > 0 && src.sg[b] > 0 && src.sg[c] > 0 && !src.off[a] && flat === i) flat = i + 3;
        p.tri[i] = src.src[a];
        p.tri[i + 1] = src.src[b];
        p.tri[i + 2] = src.src[c];
      }
      p.triCount = flat;
      p.shade = new Float32Array(n);
    }
    p.mesh = new T.Mesh(geo, material);
    p.mesh.frustumCulled = false;
    return p;
  }

  /* -------------------------------------------------------------- studio */

  function studioEnvironment(renderer) {
    const room = new T.Scene();
    room.add(new T.Mesh(new T.BoxGeometry(10, 10, 10), new T.MeshBasicMaterial({ color: 0x4c4945, side: T.BackSide })));
    const panel = (w, h, x, y, z, ry, rx, c) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: c, side: T.DoubleSide }));
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, 0);
      room.add(m);
    };
    panel(7, 4, 0, 4.9, 1, 0, Math.PI / 2, 0xffffff);
    panel(4, 6, -4.9, 1, 1.5, Math.PI / 2, 0, 0xfff4e6);
    panel(2, 6, 4.9, 0.5, -1, -Math.PI / 2, 0, 0xc9d6ee);
    panel(8, 2, 0, -4.9, 0, 0, -Math.PI / 2, 0x3a352f);
    const pmrem = new T.PMREMGenerator(renderer);
    const tex = pmrem.fromScene(room, 0.04).texture;
    pmrem.dispose();
    return tex;
  }

  /** Turn a height canvas into a normal map on the GPU. */
  function normalMap(renderer, heightCanvas, cmWide) {
    const src = new T.CanvasTexture(heightCanvas);
    src.flipY = false;
    src.generateMipmaps = false;
    src.minFilter = T.LinearFilter;
    const w = heightCanvas.width;
    const h = heightCanvas.height;
    const rt = new T.WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, depthBuffer: false });
    const mat = new T.ShaderMaterial({
      uniforms: { h: { value: src }, px: { value: new T.Vector2(1 / w, 1 / h) }, k: { value: (0.42 * w) / cmWide / 2 } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D h; uniform vec2 px; uniform float k;
        float H(float x, float y){ return texture2D(h, u + px * vec2(x, y)).r; }
        void main(){
          float dx = (H(1.,0.) - H(-1.,0.)) * .6 + (H(1.,1.) - H(-1.,1.) + H(1.,-1.) - H(-1.,-1.)) * .2;
          float dy = (H(0.,1.) - H(0.,-1.)) * .6 + (H(1.,1.) - H(1.,-1.) + H(-1.,1.) - H(-1.,-1.)) * .2;
          gl_FragColor = vec4(normalize(vec3(-dx * k, -dy * k, 1.)) * .5 + .5, 1.);
        }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const scene = new T.Scene();
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    scene.add(quad);
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.render(scene, new T.Camera());
    renderer.setRenderTarget(was);
    quad.geometry.dispose();
    mat.dispose();
    src.dispose();
    rt.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return rt;
  }

  const small = () => Math.min(screen.width, screen.height) < 600;

  class Wear3D {
    static load() {
      return load();
    }

    /** The packed garment a product is cut from. */
    static garment(product) {
      return loadData(fileFor(product));
    }

    static get ready() {
      return Boolean(T && BODY);
    }

    /** opts.texture: texture size; opts.shadow: shadow map size. */
    constructor(opts = {}) {
      if (!T) throw new Error('Three.js is not loaded');
      this.texSize = opts.texture || (small() ? 2048 : 3072);
      this.renderer = new T.WebGLRenderer({ alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
      const R = this.renderer;
      R.setPixelRatio(1);
      R.setClearColor(0x000000, 0);
      R.toneMapping = T.LinearToneMapping;
      R.toneMappingExposure = 0.92;
      R.shadowMap.enabled = true;
      R.shadowMap.type = T.PCFSoftShadowMap;
      this.texSize = Math.min(this.texSize, R.capabilities.maxTextureSize);
      this.canvas = R.domElement;

      this.scene = new T.Scene();
      this.scene.environment = studioEnvironment(R);
      this.camera = new T.OrthographicCamera(0, 1, 0, -1, -1e5, 1e5);
      const key = new T.DirectionalLight(0xffffff, 2.1);
      key.castShadow = true;
      key.shadow.mapSize.setScalar(opts.shadow || (small() ? 1024 : 2048));
      key.shadow.intensity = 0.8;
      this.lights = { hemi: new T.HemisphereLight(0xfffaf2, 0x6b6258, 0.35), key, rim: new T.DirectionalLight(0xdfe8ff, 0.7) };
      this.scene.add(this.lights.hemi, key, key.target, this.lights.rim);
      this.light = { gain: 1, tint: new T.Color(1, 1, 1) };
      this.setLighting(1, null);

      this.ghost = new T.MeshBasicMaterial({ colorWrite: false });
      this.form = new T.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.62, sheen: 0.3, sheenRoughness: 0.6, envMapIntensity: 0.85 });
      this.body = makePiece(BODY, this.ghost, true);
      this.body.mesh.renderOrder = -1;
      this.body.mesh.castShadow = this.body.mesh.receiveShadow = true;
      this.body.shrink = new Uint8Array(BODY.meta.points);
      this._dressForm();
      this.scene.add(this.body.mesh);

      this.garment = null;
      this.key = '';
      this.dyn = null;
    }

    /**
     * Match the room: gain ~1 for normal light, lower for a dim room; tint is
     * the room's average colour, which gently colours the lights.
     */
    setLighting(gain, rgb) {
      const L = this.light;
      L.gain = clamp(gain, 0.45, 1.4);
      if (rgb) {
        const m = Math.max(rgb[0], rgb[1], rgb[2], 1);
        L.tint.setRGB(0.7 + 0.3 * (rgb[0] / m), 0.7 + 0.3 * (rgb[1] / m), 0.7 + 0.3 * (rgb[2] / m));
      } else {
        L.tint.setRGB(1, 1, 1);
      }
      const { hemi, key, rim } = this.lights;
      hemi.intensity = 0.35 * L.gain;
      key.intensity = 2.3 * L.gain;
      rim.intensity = 0.7 * L.gain;
      key.color.copy(L.tint);
      hemi.color.copy(L.tint);
      this.scene.environmentIntensity = 0.74 * L.gain;
    }

    /** The mannequin wears plain dark trousers under whatever you pick. */
    _dressForm() {
      const n = BODY.meta.points;
      const col = new Float32Array(n * 3);
      const skinTone = new T.Color(0xd9d2c6);
      const cloth = new T.Color(0x2b3036);
      const pelvis = BODY.meta.bones.indexOf('pelvis');
      this.body.trouser = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (BODY.bi[i * 4 + k] === pelvis) w += BODY.bw[i * 4 + k] / 255;
        const on = w > 0.5 && BODY.rest[i * 3 + 1] < 102;
        (on ? cloth : skinTone).toArray(col, i * 3);
        this.body.trouser[i] = on ? 0.9 : 0;
      }
      this.body.mesh.geometry.setAttribute('color', new T.BufferAttribute(col, 3));
    }

    /* ---------------------------------------------------------- garment */

    /** Put a top on. Resolves once it is ready; the last one stays on until then. */
    setProduct(product) {
      const key = product ? `${product.id}|${product._v || 0}` : '';
      if (key === this.key) return this.pending || Promise.resolve();
      this.key = key;
      if (!product) {
        this._swap(null);
        return Promise.resolve();
      }
      this.pending = loadData(fileFor(product)).then((src) => {
        if (this.key === key) this._swap(this._build(product, src));
      });
      this.pending.catch((err) => {
        console.warn(err);
        if (this.key === key) this.key = '';
      });
      return this.pending;
    }

    _build(product, src) {
      const art = Level.cloth.paint(product, src.meta, this.texSize);
      const map = new T.CanvasTexture(art.color);
      map.flipY = false;
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const rt = normalMap(this.renderer, art.height, src.meta.size[0]);
      const { rough, sheen } = art.cloth;
      const c = new T.Color(product.color);
      const dark = 1 - Math.min(1, Level.cloth.luminance(product.color) / 0.4);
      const material = new T.MeshPhysicalMaterial({
        map,
        normalMap: rt.texture,
        normalScale: new T.Vector2(1, 1),
        roughness: rough,
        sheen: Math.min(1, sheen + 0.35 * dark),
        sheenRoughness: 0.5,
        sheenColor: c.clone().lerp(new T.Color(1, 1, 1), 0.3 - 0.12 * dark),
        specularIntensity: rough > 0.8 ? 0.35 : 0.8,
        vertexColors: true,
        side: T.DoubleSide,
        shadowSide: T.DoubleSide,
      });
      const g = makePiece(src, material, false);
      g.mesh.castShadow = g.mesh.receiveShadow = true;
      g.free = () => {
        map.dispose();
        rt.dispose();
        material.dispose();
        g.mesh.geometry.dispose();
      };
      return g;
    }

    /** Hats and glasses: { eyewear, hat }, each a product or null. */
    setExtras(layers) {
      this.extras ??= {};
      for (const slot of ['eyewear', 'hat']) {
        const p = layers[slot] || null;
        const was = this.extras[slot];
        if ((was?.id || null) === (p?.id || null)) continue;
        if (was) {
          this.scene.remove(was.group);
          was.group.traverse((o) => {
            o.geometry?.dispose();
            o.material?.dispose();
          });
        }
        this.extras[slot] = null;
        if (!p) continue;
        const group = new T.Group();
        for (const part of Level.extras.build(p)) {
          const geo = new T.BufferGeometry();
          geo.setAttribute('position', new T.Float32BufferAttribute(part.pos, 3));
          geo.setAttribute('color', new T.Float32BufferAttribute(part.col, 3));
          geo.setIndex(part.idx);
          geo.computeVertexNormals();
          const m = part.mat;
          const solid = (m.opacity ?? 1) >= 1;
          const mesh = new T.Mesh(geo, new T.MeshPhysicalMaterial({
            vertexColors: true, side: T.DoubleSide, roughness: m.rough, metalness: m.metal, sheen: m.sheen || 0, sheenRoughness: 0.5,
            clearcoat: m.coat || 0, clearcoatRoughness: 0.08, transparent: !solid, opacity: m.opacity ?? 1,
          }));
          mesh.castShadow = solid;
          mesh.receiveShadow = Boolean(m.sheen);
          mesh.frustumCulled = false;
          mesh.renderOrder = solid ? 0 : 2;
          group.add(mesh);
        }
        group.matrixAutoUpdate = false;
        this.scene.add(group);
        this.extras[slot] = { id: p.id, group };
      }
    }

    get dressed() {
      return Boolean(this.garment || this.extras?.eyewear || this.extras?.hat);
    }

    _swap(g) {
      if (this.garment) {
        this.scene.remove(this.garment.mesh);
        this.garment.free();
      }
      this.garment = g;
      this.dyn = null;
      const sh = this.body.shrink.fill(0);
      if (g) {
        this.scene.add(g.mesh);
        // Pull the hidden body in a little wherever cloth covers it.
        for (let i = 0; i < sh.length; i++) sh[i] = g.cover[i] ? Math.max(g.cover[i], 40) : 0;
      }
      // Over the camera the unseen neck is slimmer still, because yours won't
      // sit exactly where this one does and must not bite into the collar.
      const slim = (this.body.slim = Uint8Array.from(sh));
      const neck = ['neck', 'chest', 'head'].map((b) => BODY.meta.bones.indexOf(b));
      for (let i = 0; i < slim.length; i++) {
        const y = BODY.rest[i * 3 + 1];
        if (y < 145 || y > 166 || Math.abs(BODY.rest[i * 3]) > 10 || !neck.includes(BODY.bi[i * 4])) continue;
        slim[i] = Math.max(slim[i], 170 * smooth(145, 150, y) * (1 - smooth(160, 166, y)));
      }
    }

    /** Loose cloth lags behind the body, overshoots a little and settles. */
    _swing(g, now, kx) {
      const { P } = g;
      const n = P.length;
      const d = this.dyn;
      const dt = d ? (now - d.t) / 1000 : 0;
      if (!d || d.X.length !== n || dt > 0.25 || dt <= 0) {
        this.dyn = { t: now, X: Float32Array.from(P), V: new Float32Array(n) };
        return;
      }
      d.t = now;
      const steps = Math.max(1, Math.ceil(dt * 90));
      const h = dt / steps;
      const { X, V } = d;
      const max = 4.5 * kx;
      for (let i = 0; i < n; i += 3) {
        const a = g.loose[i / 3] / 255;
        // Tight cloth is stiffer: it catches up sooner.
        const om = 17 - 7 * a;
        const k = om * om;
        const c = 2 * 0.42 * om;
        for (let j = i; j < i + 3; j++) {
          let x = X[j];
          let v = V[j];
          for (let s = 0; s < steps; s++) {
            v += (-k * (x - P[j]) - c * v) * h;
            x += v * h;
          }
          X[j] = x;
          V[j] = v;
          P[j] += clamp((x - P[j]) * a * 0.9, -max, max);
        }
      }
    }

    _updateGarment(F, now) {
      const g = this.garment;
      skin(g, F.M, F.pose, g.P);
      this._swing(g, now, F.kx);
      normalsOf(g.P, g.tri, g.triCount, g.N);
      const n = g.meta.points;
      // Baked soft shadow, for the pose the arms are in.
      const { shade, ao, sideL } = g;
      const poses = ['rest', ...g.meta.poses];
      const act = poses.map((k, i) => [i * n, F.pose.L[k] || 0, F.pose.R[k] || 0]).filter((a) => a[1] + a[2] > 0.01);
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (const [o, l, r] of act) v += ao[o + i] * (sideL[i] * l + (1 - sideL[i]) * r);
        shade[i] = 0.24 + 0.76 * Math.pow(Math.min(1, v / 230), 1.1);
      }
      const { src, off, sg, pos, nor, col, P, N } = g;
      const k = F.kx / 200;
      for (let i = 0, i3 = 0; i < src.length; i++, i3 += 3) {
        const s = src[i] * 3;
        const o = off[i] * k;
        const m = sg[i];
        pos[i3] = P[s] + N[s] * o;
        pos[i3 + 1] = P[s + 1] + N[s + 1] * o;
        pos[i3 + 2] = P[s + 2] + N[s + 2] * o;
        nor[i3] = N[s] * m;
        nor[i3 + 1] = N[s + 1] * m;
        nor[i3 + 2] = N[s + 2] * m;
        col[i3] = col[i3 + 1] = col[i3 + 2] = m < 0 ? shade[src[i]] * 0.6 : shade[src[i]];
      }
      const at = g.mesh.geometry.attributes;
      at.position.needsUpdate = at.normal.needsUpdate = at.color.needsUpdate = true;
    }

    /* ----------------------------------------------------------- render */

    /**
     * Draw the garment for a body.
     * body: points in canvas pixels (y down, z towards the viewer).
     * opts.mannequin: also show the body, as a shop mannequin.
     * opts.hollow: no body at all, so you can see inside the collar.
     * opts.time: a timestamp in ms, for the cloth's swing.
     * Returns the WebGL canvas, or null if there was nothing to draw.
     */
    render(body, W, H, opts = {}) {
      const mannequin = Boolean(opts.mannequin);
      if (!this.dressed && !mannequin) return null;
      const scale = Math.min(1, (opts.maxSize || 1600) / Math.max(W, H));
      const rw = Math.max(1, Math.round(W * scale));
      const rh = Math.max(1, Math.round(H * scale));
      const size = this.renderer.getSize((this._size ??= new T.Vector2()));
      if (size.x !== rw || size.y !== rh) this.renderer.setSize(rw, rh, false);
      const cam = this.camera;
      if (cam.right !== W || cam.bottom !== -H) {
        cam.right = W;
        cam.bottom = -H;
        cam.updateProjectionMatrix();
      }

      const bare = solve(body, {});
      if (!bare) return null;
      const B = this.body;
      skin(B, bare.M, null, B.P, mannequin ? B.shrink : B.slim || B.shrink, mannequin ? B.trouser : null);
      B.mesh.visible = !opts.hollow;
      B.mesh.material = mannequin ? this.form : this.ghost;
      if (mannequin) normalsOf(B.P, B.tri, B.triCount, B.N);
      B.mesh.geometry.attributes.position.needsUpdate = B.mesh.geometry.attributes.normal.needsUpdate = true;

      const h = bare.M.head;
      for (const x of Object.values(this.extras || {})) {
        if (!x) continue;
        x.group.visible = Boolean(body.earL && body.earR);
        x.group.matrix.set(h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8], h[9], h[10], h[11], 0, 0, 0, 1);
      }

      if (this.garment) this._updateGarment(solve(body, opts.fit || {}), opts.time ?? performance.now());

      // Light from the upper left, framed tightly so shadows stay crisp.
      const { key, rim } = this.lights;
      const c = mid(bare.S, bare.H);
      const r = 95 * bare.kx;
      key.target.position.set(c[0], c[1], c[2]);
      key.position.set(c[0] - 0.62 * r * 2, c[1] + 0.85 * r * 2, c[2] + 1.05 * r * 2);
      rim.position.set(0.9, 0.35, -0.8);
      const sc = key.shadow.camera;
      if (Math.abs(sc.right - r) > r * 0.04) {
        sc.left = sc.bottom = -r;
        sc.right = sc.top = r;
        sc.near = r * 0.6;
        sc.far = r * 6;
        sc.updateProjectionMatrix();
      }
      key.shadow.normalBias = 0.35 * bare.kx;
      key.shadow.bias = -0.0012;
      this.renderer.render(this.scene, cam);
      return this.canvas;
    }
  }

  Level.Wear3D = Wear3D;
})((window.Level = window.Level || {}));
