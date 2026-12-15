// Furniture and fittings, modelled from primitives.
// Each builder returns a THREE.Group positioned at the origin, facing +Z (its front) unless noted.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvas } from './textures.js';
import { leafShellGeometry, leafMaterial, leafDepthMaterial, leafDistanceMaterial } from './vegetation.js';

const geoCache = new Map();
function cached(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}

export function rbox(w, h, d, r = 0.02, seg = 2) {
  const key = `rb${w.toFixed(3)}_${h.toFixed(3)}_${d.toFixed(3)}_${r}`;
  return cached(key, () => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01)));
}

export function mesh(geo, mat, x = 0, y = 0, z = 0, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

export function box(g, w, h, d, mat, x, y, z, r = 0.015) {
  const m = mesh(rbox(w, h, d, r), mat, x, y, z);
  g.add(m);
  return m;
}

export function cyl(g, rt, rb, h, mat, x, y, z, seg = 24) {
  const geo = cached(`cy${rt}_${rb}_${h}_${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
  const m = mesh(geo, mat, x, y, z);
  g.add(m);
  return m;
}

export function sphere(g, r, mat, x, y, z, seg = 24) {
  const geo = cached(`sp${r}_${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(8, seg * 0.6)));
  const m = mesh(geo, mat, x, y, z);
  g.add(m);
  return m;
}

// A lumpy clump of leaves: a displaced icosphere with smooth normals,
// projected UVs and vertex colours that darken the underside.
export function foliageGeometry(r, seed = 1, detail = 4) {
  return cached(`fol${r}_${seed}_${detail}`, () => {
    let g = new THREE.IcosahedronGeometry(r, detail);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    g = mergeVertices(g);
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    const n = (x, y, z) =>
      Math.sin(x * 3.1 + seed) * Math.sin(y * 2.7 + seed * 1.7) * Math.sin(z * 3.3 + seed * 0.6) +
      0.5 * Math.sin(x * 7.3 - seed) * Math.sin(y * 6.1 + seed) * Math.sin(z * 8.2) +
      0.25 * Math.sin(x * 17 + y * 13) * Math.sin(z * 15 - y * 11);
    const uv = new Float32Array(p.count * 2);
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const d = v.clone().normalize();
      const k = 1 + 0.22 * n(d.x / 1, d.y / 1, d.z / 1);
      v.multiplyScalar(k);
      p.setXYZ(i, v.x, v.y, v.z);
      uv[i * 2] = (v.x + v.z) * 1.6;
      uv[i * 2 + 1] = v.y * 1.6;
      const shade = 0.55 + 0.45 * (d.y * 0.5 + 0.5) * (0.8 + 0.2 * k);
      col[i * 3] = shade * 0.95;
      col[i * 3 + 1] = shade;
      col[i * 3 + 2] = shade * 0.9;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  });
}

export function foliage(g, r, mat, x, y, z, seed = 1) {
  // A dense lumpy core, and a shell of leaf cards around it so the outline is made of leaves.
  const m = mesh(foliageGeometry(r * 0.86, seed), mat, x, y, z);
  const shell = mesh(leafShellGeometry(r, seed), leafMaterial());
  shell.customDepthMaterial = leafDepthMaterial();
  shell.customDistanceMaterial = leafDistanceMaterial();
  m.add(shell);
  g.add(m);
  return m;
}

function lathe(points, seg = 32) {
  return new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg);
}

// ---------- books ----------

let spineTex = null;
function spineTexture() {
  if (spineTex) return spineTex;
  const cv = canvas(64, 256);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 64, 256);
  ctx.fillStyle = '#d9b45a';
  for (const y of [18, 26, 222, 230]) ctx.fillRect(0, y, 64, 4);
  ctx.fillRect(14, 90, 36, 50);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 0, 4, 256);
  ctx.fillRect(60, 0, 4, 256);
  spineTex = new THREE.CanvasTexture(cv);
  spineTex.colorSpace = THREE.SRGBColorSpace;
  return spineTex;
}

const BOOK_COLORS = ['#5a1a1a', '#1f3b2c', '#23324f', '#6b4a1f', '#3b1f3b', '#7a6a4a', '#2a2a2a', '#4a2a14', '#8a2f22', '#1d4a4a', '#5c5530'];

/**
 * Fill shelves with instanced books.
 * shelves: [{ x0, x1, y, depth, z }] in group-local coordinates. Books stand along x.
 */
export function bookRows(shelves, seed = 1) {
  let s = seed * 7919;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const placements = [];
  for (const sh of shelves) {
    let x = sh.x0 + 0.01;
    while (x < sh.x1 - 0.03) {
      if (rnd() < 0.06) {
        x += 0.05 + rnd() * 0.12; // gap
        continue;
      }
      const w = 0.025 + rnd() * 0.045;
      if (x + w > sh.x1) break;
      const h = sh.maxH ? sh.maxH * (0.72 + rnd() * 0.26) : 0.2 + rnd() * 0.12;
      const d = Math.min(sh.depth * 0.92, 0.14 + rnd() * 0.08);
      const lean = rnd() < 0.05 ? (rnd() - 0.5) * 0.35 : 0;
      placements.push({ x: x + w / 2, y: sh.y + h / 2, z: sh.z + (sh.depth - d) * 0.5 * (rnd() * 0.6), w, h, d, lean, c: BOOK_COLORS[Math.floor(rnd() * BOOK_COLORS.length)], k: 0.7 + rnd() * 0.5 });
      x += w + 0.002;
    }
  }
  const geo = new THREE.BoxGeometry(1, 1, 1);
  // Map the spine texture to the +z face only; other faces use a plain strip.
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    if (face !== 4) uv.setXY(i, 0.02, 0.5);
  }
  const mat = new THREE.MeshStandardMaterial({ map: spineTexture(), roughness: 0.75, metalness: 0 });
  const im = new THREE.InstancedMesh(geo, mat, placements.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  placements.forEach((p, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), p.lean);
    m4.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.w, p.h, p.d));
    im.setMatrixAt(i, m4);
    col.set(p.c).multiplyScalar(p.k);
    im.setColorAt(i, col);
  });
  im.castShadow = true;
  im.receiveShadow = true;
  return im;
}

// ---------- furniture ----------

export function bookshelf(M, w = 2, h = 2.6, d = 0.4, seed = 1, { books = true } = {}) {
  const g = new THREE.Group();
  const t = 0.04;
  box(g, t, h, d, M.wood, -w / 2 + t / 2, h / 2, 0);
  box(g, t, h, d, M.wood, w / 2 - t / 2, h / 2, 0);
  box(g, w, t * 1.5, d + 0.04, M.wood, 0, h - t * 0.75, 0.02);
  box(g, w + 0.08, 0.08, d + 0.08, M.wood, 0, h + 0.04, 0.02); // cornice
  box(g, w, 0.12, d, M.wood, 0, 0.06, 0); // plinth
  const back = mesh(rbox(w - 2 * t, h - 0.1, 0.02, 0.005), M.woodDark, 0, h / 2, -d / 2 + 0.01);
  g.add(back);
  const n = Math.max(3, Math.round(h / 0.38));
  const shelves = [];
  for (let k = 0; k < n; k++) {
    const y = 0.12 + k * ((h - 0.2) / n);
    box(g, w - 2 * t, 0.025, d - 0.02, M.wood, 0, y, 0, 0.005);
    shelves.push({ x0: -w / 2 + t, x1: w / 2 - t, y: y + 0.0125, depth: d - 0.04, z: -d / 2 + 0.03 + (d - 0.04) / 2 - 0.02, maxH: (h - 0.2) / n - 0.05 });
  }
  if (books) {
    const b = bookRows(shelves, seed);
    g.add(b);
  }
  return g;
}

export function desk(M) {
  const g = new THREE.Group();
  box(g, 1.7, 0.05, 0.85, M.woodRed, 0, 0.77, 0, 0.02);
  box(g, 1.62, 0.006, 0.7, M.leatherTop, 0, 0.797, 0.02, 0.002);
  for (const sx of [-1, 1]) {
    box(g, 0.48, 0.72, 0.78, M.woodRed, sx * 0.58, 0.37, 0, 0.015);
    for (let k = 0; k < 3; k++) {
      box(g, 0.42, 0.2, 0.02, M.wood, sx * 0.58, 0.14 + k * 0.23, 0.395, 0.01);
      cyl(g, 0.012, 0.012, 0.05, M.brass, sx * 0.58, 0.16 + k * 0.23, 0.42, 10).rotation.x = Math.PI / 2;
    }
  }
  box(g, 0.68, 0.12, 0.02, M.wood, 0, 0.68, 0.36, 0.01);
  return g;
}

export function chair(M, fabric) {
  const g = new THREE.Group();
  box(g, 0.48, 0.06, 0.46, M.woodRed, 0, 0.46, 0);
  box(g, 0.44, 0.05, 0.42, fabric, 0, 0.5, 0.01, 0.02);
  for (const [x, z] of [
    [-0.21, -0.19],
    [0.21, -0.19],
    [-0.21, 0.19],
    [0.21, 0.19],
  ]) {
    cyl(g, 0.022, 0.018, 0.46, M.woodRed, x, 0.23, z, 10);
  }
  for (const x of [-0.21, 0.21]) cyl(g, 0.02, 0.02, 0.55, M.woodRed, x, 0.76, -0.2, 10);
  box(g, 0.46, 0.32, 0.03, M.woodRed, 0, 0.82, -0.2, 0.015);
  box(g, 0.38, 0.26, 0.02, fabric, 0, 0.82, -0.18, 0.01);
  return g;
}

export function armchair(M, fabric) {
  const g = new THREE.Group();
  box(g, 0.9, 0.36, 0.85, fabric, 0, 0.3, 0, 0.08);
  box(g, 0.68, 0.16, 0.66, fabric, 0, 0.52, 0.06, 0.07);
  box(g, 0.9, 0.8, 0.2, fabric, 0, 0.72, -0.34, 0.09);
  for (const sx of [-1, 1]) {
    box(g, 0.16, 0.34, 0.82, fabric, sx * 0.39, 0.6, 0.01, 0.07);
    const roll = cyl(g, 0.09, 0.09, 0.82, fabric, sx * 0.39, 0.78, 0.01, 16);
    roll.rotation.x = Math.PI / 2;
  }
  for (const [x, z] of [
    [-0.36, -0.34],
    [0.36, -0.34],
    [-0.36, 0.34],
    [0.36, 0.34],
  ])
    cyl(g, 0.03, 0.02, 0.12, M.woodRed, x, 0.06, z, 10);
  return g;
}

export function sideTable(M, r = 0.32, h = 0.62) {
  const g = new THREE.Group();
  cyl(g, r, r, 0.035, M.woodRed, 0, h, 0, 32);
  const leg = mesh(lathe([[0.0, 0], [0.05, 0.02], [0.04, 0.1], [0.025, 0.2], [0.04, 0.35], [0.025, 0.5], [0.03, h], [0, h]], 20), M.woodRed);
  g.add(leg);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const foot = box(g, 0.26, 0.04, 0.05, M.woodRed, Math.cos(a) * 0.12, 0.03, Math.sin(a) * 0.12, 0.015);
    foot.rotation.y = -a;
  }
  return g;
}

export function table(M, w = 1.8, d = 1, h = 0.78, mat = M.woodRed) {
  const g = new THREE.Group();
  box(g, w, 0.06, d, mat, 0, h - 0.03, 0, 0.02);
  box(g, w - 0.16, 0.1, d - 0.16, mat, 0, h - 0.1, 0, 0.01);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const leg = mesh(lathe([[0.0, 0], [0.04, 0], [0.035, 0.08], [0.05, 0.16], [0.03, 0.3], [0.04, h - 0.25], [0.035, h - 0.12], [0, h - 0.12]], 16), mat);
      leg.position.set(sx * (w / 2 - 0.1), 0, sz * (d / 2 - 0.1));
      g.add(leg);
    }
  return g;
}

export function rugMesh(mat, w, d) {
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  const m = mesh(geo, mat, 0, 0.006, 0, { cast: false, receive: true });
  return m;
}

/** Green banker's lamp. Returns { group, bulbPos }. */
export function deskLamp(M) {
  const g = new THREE.Group();
  box(g, 0.24, 0.03, 0.14, M.brass, 0, 0.015, 0, 0.01);
  cyl(g, 0.012, 0.012, 0.3, M.brass, 0, 0.18, -0.02, 10);
  const shade = mesh(new THREE.CylinderGeometry(0.06, 0.14, 0.12, 24, 1, true, 0, Math.PI), M.greenGlass);
  shade.rotation.z = Math.PI / 2;
  shade.rotation.y = Math.PI / 2;
  shade.position.set(0, 0.34, 0.02);
  shade.scale.set(1, 1, 0.9);
  g.add(shade);
  const bulb = mesh(new THREE.CapsuleGeometry(0.02, 0.18, 4, 8), M.bulb, 0, 0.32, 0.02, { cast: false });
  bulb.rotation.z = Math.PI / 2;
  g.add(bulb);
  return { group: g, bulb, bulbPos: new THREE.Vector3(0, 0.3, 0.05) };
}

export function floorLamp(M) {
  const g = new THREE.Group();
  cyl(g, 0.16, 0.18, 0.03, M.brass, 0, 0.015, 0, 24);
  cyl(g, 0.015, 0.015, 1.5, M.brass, 0, 0.78, 0, 10);
  const shade = mesh(new THREE.CylinderGeometry(0.16, 0.26, 0.28, 24, 1, true), M.shade, 0, 1.58, 0, { cast: false });
  g.add(shade);
  const bulb = sphere(g, 0.04, M.bulb, 0, 1.52, 0, 12);
  bulb.castShadow = false;
  return { group: g, bulb, shade, bulbPos: new THREE.Vector3(0, 1.5, 0) };
}

export function candle(M, h = 0.18) {
  const g = new THREE.Group();
  cyl(g, 0.018, 0.02, h, M.wax, 0, h / 2, 0, 12);
  const flame = mesh(cached('flame', () => {
    const geo = new THREE.SphereGeometry(0.012, 10, 8);
    geo.scale(1, 2.4, 1);
    return geo;
  }), M.flame, 0, h + 0.025, 0, { cast: false, receive: false });
  g.add(flame);
  g.userData.flame = flame;
  return g;
}

export function candelabra(M) {
  const g = new THREE.Group();
  const base = mesh(lathe([[0, 0], [0.09, 0], [0.08, 0.02], [0.03, 0.05], [0.02, 0.25], [0.035, 0.27], [0.015, 0.3], [0, 0.3]]), M.brass);
  g.add(base);
  const flames = [];
  for (const [x, h] of [
    [-0.13, 0.26],
    [0, 0.33],
    [0.13, 0.26],
  ]) {
    if (x !== 0) {
      const arm = mesh(new THREE.TorusGeometry(0.065, 0.008, 8, 16, Math.PI), M.brass, x / 2, 0.24, 0);
      g.add(arm);
    }
    cyl(g, 0.025, 0.02, 0.02, M.brass, x, h - 0.01, 0, 12);
    const c = candle(M, 0.14);
    c.position.set(x, h, 0);
    g.add(c);
    flames.push(c.userData.flame);
  }
  g.userData.flames = flames;
  return g;
}

export function grandfatherClock(M, faceTex) {
  const g = new THREE.Group();
  box(g, 0.56, 0.3, 0.36, M.woodRed, 0, 0.15, 0);
  box(g, 0.44, 1.3, 0.28, M.woodRed, 0, 0.95, 0);
  box(g, 0.56, 0.6, 0.36, M.woodRed, 0, 1.9, 0);
  box(g, 0.6, 0.12, 0.4, M.wood, 0, 2.26, 0);
  const face = mesh(new THREE.CircleGeometry(0.18, 40), new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.4 }), 0, 1.92, 0.181, { cast: false });
  g.add(face);
  const ring = mesh(new THREE.TorusGeometry(0.185, 0.012, 8, 40), M.brass, 0, 1.92, 0.182);
  g.add(ring);
  const glass = mesh(new THREE.PlaneGeometry(0.3, 0.9), M.glass, 0, 0.95, 0.141, { cast: false });
  g.add(glass);
  const pend = new THREE.Group();
  pend.position.set(0, 1.42, 0.1);
  const rod = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.7, 6), M.brass, 0, -0.35, 0);
  const bob = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.015, 24), M.brass, 0, -0.72, 0);
  bob.rotation.x = Math.PI / 2;
  pend.add(rod, bob);
  g.add(pend);
  const hands = [];
  for (const [len, wdt] of [
    [0.12, 0.012],
    [0.15, 0.008],
  ]) {
    const hnd = new THREE.Group();
    hnd.position.set(0, 1.92, 0.19);
    const bar = mesh(new THREE.PlaneGeometry(wdt, len), M.black, 0, len / 2 - 0.01, 0, { cast: false });
    hnd.add(bar);
    g.add(hnd);
    hands.push(hnd);
  }
  g.userData = { pendulum: pend, hands };
  return g;
}

export function clockFaceTexture() {
  const S = 256;
  const cv = canvas(S);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#efe5cc';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#1a120a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 26px Georgia, serif';
  const romans = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  romans.forEach((r, k) => {
    const a = (k / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(r, S / 2 + Math.cos(a) * 96, S / 2 + Math.sin(a) * 96);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function frame(M, tex, w, h) {
  const g = new THREE.Group();
  const b = 0.06;
  box(g, w + b * 2, b, 0.05, M.gilt, 0, h / 2 + b / 2, 0, 0.012);
  box(g, w + b * 2, b, 0.05, M.gilt, 0, -h / 2 - b / 2, 0, 0.012);
  box(g, b, h, 0.05, M.gilt, -w / 2 - b / 2, 0, 0, 0.012);
  box(g, b, h, 0.05, M.gilt, w / 2 + b / 2, 0, 0, 0.012);
  const pic = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }), 0, 0, 0.005, { cast: false });
  g.add(pic);
  return g;
}

export function crate(M, s = 0.6) {
  const g = new THREE.Group();
  box(g, s, s, s, M.crate, 0, s / 2, 0, 0.01);
  for (const y of [0.05, s - 0.05]) {
    box(g, s + 0.02, 0.06, s + 0.02, M.woodLight, 0, y, 0, 0.005);
  }
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) box(g, 0.06, s, 0.06, M.woodLight, (sx * (s - 0.04)) / 2, s / 2, (sz * (s - 0.04)) / 2, 0.005);
  return g;
}

export function barrel(M) {
  const g = new THREE.Group();
  const pts = [];
  for (let k = 0; k <= 12; k++) {
    const y = (k / 12) * 0.9;
    const r = 0.28 + Math.sin((k / 12) * Math.PI) * 0.05;
    pts.push([r, y]);
  }
  const body = mesh(lathe([[0, 0], ...pts, [0, 0.9]], 28), M.barrel);
  g.add(body);
  for (const y of [0.12, 0.45, 0.78]) {
    const r = 0.28 + Math.sin((y / 0.9) * Math.PI) * 0.05 + 0.005;
    const hoop = mesh(new THREE.TorusGeometry(r, 0.012, 6, 32), M.iron, 0, y, 0);
    hoop.rotation.x = Math.PI / 2;
    g.add(hoop);
  }
  return g;
}

export function shelfUnit(M, w = 1.6, h = 2, d = 0.45, seed = 1) {
  // Metal-framed cellar shelving with jars and tins.
  const g = new THREE.Group();
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) box(g, 0.04, h, 0.04, M.iron, (sx * (w - 0.04)) / 2, h / 2, (sz * (d - 0.04)) / 2, 0.005);
  let s = seed * 101;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 4; k++) {
    const y = 0.1 + k * ((h - 0.2) / 3);
    box(g, w, 0.03, d, M.woodLight, 0, y, 0, 0.005);
    let x = -w / 2 + 0.1;
    while (x < w / 2 - 0.1) {
      const kind = rnd();
      if (kind < 0.45) {
        const r = 0.05 + rnd() * 0.03;
        const hh = 0.12 + rnd() * 0.1;
        const jar = cyl(g, r, r, hh, M.jarGlass, x, y + hh / 2 + 0.015, (rnd() - 0.5) * 0.15, 16);
        jar.castShadow = false;
        cyl(g, r * 0.8, r * 0.8, hh * 0.7, rnd() > 0.5 ? M.preserveA : M.preserveB, x, y + hh * 0.35 + 0.02, jar.position.z, 12);
        cyl(g, r * 1.02, r * 1.02, 0.02, M.brass, x, y + hh + 0.02, jar.position.z, 16);
        x += r * 2 + 0.03;
      } else if (kind < 0.7) {
        const hh = 0.14 + rnd() * 0.08;
        cyl(g, 0.06, 0.06, hh, M.tin, x, y + hh / 2 + 0.015, (rnd() - 0.5) * 0.15, 16);
        x += 0.15;
      } else if (kind < 0.85) {
        const bw = 0.22 + rnd() * 0.2;
        box(g, bw, 0.16, 0.3, M.cardboard, x + bw / 2, y + 0.095, 0, 0.01);
        x += bw + 0.04;
      } else x += 0.12;
    }
  }
  return g;
}

export function workbench(M) {
  const g = new THREE.Group();
  box(g, 2.4, 0.08, 0.9, M.woodLight, 0, 0.92, 0, 0.01);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) box(g, 0.08, 0.9, 0.08, M.woodLight, sx * 1.1, 0.45, sz * 0.38, 0.01);
  box(g, 2.3, 0.03, 0.75, M.woodLight, 0, 0.2, 0, 0.005);
  // Vise
  box(g, 0.2, 0.1, 0.18, M.iron, -0.9, 1.01, 0.38, 0.01);
  cyl(g, 0.012, 0.012, 0.3, M.iron, -0.9, 1.0, 0.55, 8).rotation.x = Math.PI / 2;
  // Tools scattered
  const hammer = new THREE.Group();
  box(hammer, 0.03, 0.03, 0.3, M.woodLight, 0, 0, 0, 0.008);
  box(hammer, 0.1, 0.035, 0.035, M.iron, 0, 0, -0.15, 0.008);
  hammer.position.set(0.3, 0.98, 0.1);
  hammer.rotation.y = 0.6;
  g.add(hammer);
  box(g, 0.25, 0.12, 0.15, M.tin, 0.75, 1.02, -0.2, 0.01);
  for (let k = 0; k < 6; k++) cyl(g, 0.005, 0.005, 0.08, M.copper, -0.3 + k * 0.05, 0.97, 0.25, 6).rotation.z = Math.PI / 2;
  // Coil of wire
  const coil = mesh(new THREE.TorusGeometry(0.1, 0.025, 10, 24), M.copper, -0.4, 0.985, -0.15);
  coil.rotation.x = Math.PI / 2;
  g.add(coil);
  return g;
}

/** Old linen: a fine weave with faint stains and creases. */
function linenTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  c.fillStyle = '#d9d3c6';
  c.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    c.fillStyle = `rgba(90,80,60,${0.04 + Math.random() * 0.05})`;
    c.fillRect(0, y, 256, 1);
  }
  for (let x = 0; x < 256; x += 2) {
    c.fillStyle = `rgba(90,80,60,${0.03 + Math.random() * 0.04})`;
    c.fillRect(x, 0, 1, 256);
  }
  for (let k = 0; k < 14; k++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 10 + Math.random() * 40;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(120,100,60,${0.06 + Math.random() * 0.08})`);
    g.addColorStop(1, 'rgba(120,100,60,0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  c.strokeStyle = 'rgba(70,60,45,0.12)';
  for (let k = 0; k < 18; k++) {
    c.lineWidth = 1 + Math.random() * 2;
    c.beginPath();
    const x = Math.random() * 256;
    c.moveTo(x, 0);
    c.bezierCurveTo(x + Math.random() * 30 - 15, 80, x + Math.random() * 30 - 15, 170, x + Math.random() * 20 - 10, 256);
    c.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function sheetCovered(M, w = 1.2, h = 1, d = 0.8) {
  // Furniture under a dust sheet: a flat top over a boxy shape, a rolled edge, and a skirt that
  // hangs to the floor in folds that deepen and flare towards the hem.
  const RINGS = 28;
  const SEG = 72;
  const pos = [];
  const uv = [];
  const idx = [];
  const corner = (a) => {
    // Superellipse radius: square-ish with softened corners.
    const c = Math.abs(Math.cos(a));
    const s = Math.abs(Math.sin(a));
    return 1 / Math.pow(Math.pow(c, 5) + Math.pow(s, 5), 1 / 5);
  };
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    let r;
    let y;
    if (t < 0.35) {
      // Top: nearly flat, sagging a touch between the corners.
      r = (t / 0.35) * 0.9;
      y = 1 - 0.015 * Math.sin((t / 0.35) * Math.PI);
    } else {
      const u = (t - 0.35) / 0.65;
      r = 0.9 + 0.1 * Math.sin(Math.min(1, u * 3) * Math.PI / 2) + 0.06 * u * u;
      y = u < 0.2 ? 1 - 0.06 * Math.sin((u / 0.2) * Math.PI / 2) : 0.94 * (1 - (u - 0.2) / 0.8);
    }
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      const k = corner(a);
      const u = Math.max(0, (t - 0.45) / 0.55);
      const fold = (Math.sin(a * 11 + Math.sin(a * 3) * 2.2) * 0.5 + Math.sin(a * 23 + 1.3) * 0.2) * 0.05 * u * u;
      const rr = r * k + fold;
      // Something under the sheet: soft lumps on the top, a hem that lifts here and there.
      // The lumps fade out at the very centre, where every ring vertex meets at one point:
      // with heights that differed by angle there, the top pinched into a little whorl.
      const centre = Math.min(1, t / 0.14);
      const lump = t < 0.5 ? (Math.sin(a * 2 + 0.7) * Math.cos(t * 9) * 0.035 + Math.sin(a * 5 + t * 6) * 0.012) * (1 - t) * centre * centre : 0;
      const hem = i === RINGS ? 0.012 + 0.02 * Math.max(0, Math.sin(a * 3 + 1.1)) : 0;
      const px = Math.cos(a) * rr;
      const pz = Math.sin(a) * rr;
      const py = Math.max(0, y + lump) + hem;
      pos.push(px, py, pz);
      // Linen weave in metres: laid flat across the top (a polar wrap there converged to a
      // point), and running round and down the skirt.
      if (t <= 0.35) uv.push(px * (w / 2) * 1.6, pz * (d / 2) * 1.6);
      else uv.push((j / SEG) * (w + d) * 2 * 1.6, (0.9 + (1 - py)) * h * 1.6);
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = i * (SEG + 1) + j;
      const b = a + SEG + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.scale(w / 2, h, d / 2);
  geo.computeVertexNormals();
  if (!M.sheet.map) {
    M.sheet.map = linenTexture();
    M.sheet.needsUpdate = true;
  }
  const m = mesh(geo, M.sheet);
  const g = new THREE.Group();
  g.add(m);
  return g;
}

export function pottedPlant(M, size = 1, seed = 1) {
  const g = new THREE.Group();
  const pot = mesh(lathe([[0, 0], [0.16 * size, 0], [0.2 * size, 0.3 * size], [0.22 * size, 0.32 * size], [0.2 * size, 0.33 * size], [0, 0.33 * size]], 24), M.terracotta);
  g.add(pot);
  let s = seed * 31;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const leaves = 14;
  const leafGeo = cached('leaf', () => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.quadraticCurveTo(0.09, 0.25, 0, 0.6);
    shape.quadraticCurveTo(-0.09, 0.25, 0, 0);
    const geo = new THREE.ShapeGeometry(shape, 6);
    // Curve the leaf.
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setZ(i, y * y * 0.6);
    }
    geo.computeVertexNormals();
    return geo;
  });
  for (let k = 0; k < leaves; k++) {
    const leaf = mesh(leafGeo, M.leaf, 0, 0.3 * size, 0);
    leaf.scale.setScalar(size * (0.8 + rnd() * 0.7));
    leaf.rotation.order = 'YXZ';
    leaf.rotation.y = rnd() * Math.PI * 2;
    leaf.rotation.x = -0.2 - rnd() * 0.7;
    g.add(leaf);
  }
  return g;
}

export function tapeRecorder(M) {
  const g = new THREE.Group();
  box(g, 0.34, 0.08, 0.22, M.bakelite, 0, 0.04, 0, 0.015);
  box(g, 0.3, 0.005, 0.12, M.black, 0, 0.083, -0.03, 0.002);
  for (const x of [-0.07, 0.07]) {
    const reel = cyl(g, 0.045, 0.045, 0.012, M.reel, x, 0.092, -0.03, 20);
    reel.userData.spin = true;
    cyl(g, 0.012, 0.012, 0.02, M.brass, x, 0.095, -0.03, 8);
  }
  for (let k = 0; k < 4; k++) box(g, 0.035, 0.02, 0.03, M.cream, -0.075 + k * 0.05, 0.09, 0.07, 0.006);
  const led = sphere(g, 0.008, M.ledOff, 0.13, 0.085, 0.07, 8);
  g.userData.led = led;
  return g;
}

export function oldRadio(M) {
  // A tabletop valve radio.
  const g = new THREE.Group();
  box(g, 0.5, 0.34, 0.26, M.woodRed, 0, 0.17, 0, 0.05);
  const grille = mesh(new THREE.CircleGeometry(0.1, 32), M.grille, -0.1, 0.19, 0.131, { cast: false });
  g.add(grille);
  const dial = mesh(new THREE.PlaneGeometry(0.16, 0.07), M.dial, 0.12, 0.22, 0.131, { cast: false });
  g.add(dial);
  for (const x of [0.07, 0.17]) cyl(g, 0.022, 0.022, 0.03, M.bakelite, x, 0.1, 0.14, 16).rotation.x = Math.PI / 2;
  g.userData.dial = dial;
  return g;
}

export function chandelier(M) {
  const g = new THREE.Group();
  cyl(g, 0.008, 0.008, 0.8, M.brass, 0, -0.4, 0, 6);
  const body = mesh(lathe([[0, 0], [0.06, -0.02], [0.08, -0.1], [0.04, -0.2], [0.07, -0.25], [0, -0.28]]), M.brass, 0, -0.8, 0);
  g.add(body);
  const bulbs = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const x = Math.cos(a) * 0.38;
    const z = Math.sin(a) * 0.38;
    const arm = mesh(new THREE.TorusGeometry(0.19, 0.01, 6, 16, Math.PI * 0.6), M.brass);
    arm.position.set(Math.cos(a) * 0.19, -0.95, Math.sin(a) * 0.19);
    arm.rotation.y = -a;
    arm.rotation.z = Math.PI;
    g.add(arm);
    cyl(g, 0.03, 0.025, 0.04, M.brass, x, -0.93, z, 12);
    const c = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.1, 10), M.wax, x, -0.86, z);
    g.add(c);
    const b = mesh(cached('cbulb', () => {
      const geo = new THREE.SphereGeometry(0.02, 10, 8);
      geo.scale(1, 1.8, 1);
      return geo;
    }), M.bulb, x, -0.79, z, { cast: false });
    g.add(b);
    bulbs.push(b);
  }
  g.userData.bulbs = bulbs;
  return g;
}

export function hangingBulb(M, drop = 0.6) {
  const g = new THREE.Group();
  cyl(g, 0.004, 0.004, drop, M.black, 0, -drop / 2, 0, 4);
  cyl(g, 0.025, 0.02, 0.05, M.bakelite, 0, -drop - 0.02, 0, 12);
  // The bulb sits inside the shade, closer than a shadow map can resolve: as a shadow caster
  // the shade threw a star of light and dark across the ceiling along the shadow cube's seams.
  const shade = mesh(new THREE.ConeGeometry(0.16, 0.12, 24, 1, true), M.enamel, 0, -drop - 0.06, 0, { cast: false });
  g.add(shade);
  const b = sphere(g, 0.035, M.bulb, 0, -drop - 0.1, 0, 12);
  b.castShadow = false;
  g.userData.bulb = b;
  return g;
}

export function globe(M) {
  const g = new THREE.Group();
  const stand = mesh(lathe([[0, 0], [0.16, 0], [0.15, 0.03], [0.03, 0.06], [0.025, 0.7], [0, 0.7]]), M.woodRed);
  g.add(stand);
  const ring = mesh(new THREE.TorusGeometry(0.26, 0.01, 8, 40), M.brass, 0, 0.95, 0);
  ring.rotation.y = Math.PI / 2;
  g.add(ring);
  const ball = sphere(g, 0.24, M.globe, 0, 0.95, 0, 32);
  ball.rotation.z = 0.4;
  g.userData.ball = ball;
  return g;
}

export function fireplace(M) {
  // Faces +Z. Opening at the centre, firebox recessed.
  const g = new THREE.Group();
  box(g, 2.4, 0.12, 0.6, M.marble, 0, 1.35, 0.1, 0.02); // mantel shelf
  box(g, 0.4, 1.3, 0.45, M.marble, -0.95, 0.65, 0.05, 0.02);
  box(g, 0.4, 1.3, 0.45, M.marble, 0.95, 0.65, 0.05, 0.02);
  box(g, 1.5, 0.35, 0.45, M.marble, 0, 1.12, 0.05, 0.02);
  box(g, 2.6, 0.06, 0.9, M.marble, 0, 0.03, 0.2, 0.01); // hearth
  box(g, 1.5, 1.3, 0.1, M.sootBrick, 0, 0.65, -0.3, 0.005); // back
  box(g, 0.1, 0.95, 0.5, M.sootBrick, -0.72, 0.5, -0.05, 0.005);
  box(g, 0.1, 0.95, 0.5, M.sootBrick, 0.72, 0.5, -0.05, 0.005);
  // Chimney breast above
  box(g, 2.2, 3.2, 0.5, M.chimney, 0, 3.0, -0.05, 0.01);
  // Logs and grate
  for (const [x, rz] of [
    [-0.18, 0.1],
    [0.15, -0.1],
    [0, 0],
  ]) {
    const log = cyl(g, 0.07, 0.08, 0.7, M.log, x, 0.16 + (x === 0 ? 0.11 : 0), -0.05, 10);
    log.rotation.z = Math.PI / 2 + rz;
    log.rotation.y = x * 2;
  }
  box(g, 0.9, 0.03, 0.4, M.iron, 0, 0.08, -0.05, 0.005);
  const embers = mesh(new THREE.PlaneGeometry(0.8, 0.35), M.embers, 0, 0.065, -0.05, { cast: false });
  embers.rotation.x = -Math.PI / 2;
  g.add(embers);
  // Fender
  box(g, 1.6, 0.12, 0.02, M.brass, 0, 0.12, 0.5, 0.008);
  return g;
}

export function lever(M, handleMat) {
  // A floor-standing brass lever on a plinth. The handle group rotates about X.
  const g = new THREE.Group();
  box(g, 0.5, 0.9, 0.5, M.iron, 0, 0.45, 0, 0.03);
  box(g, 0.56, 0.06, 0.56, M.brass, 0, 0.92, 0, 0.01);
  const slot = box(g, 0.08, 0.02, 0.36, M.black, 0, 0.955, 0, 0.005);
  slot.castShadow = false;
  const pivot = new THREE.Group();
  pivot.position.set(0, 0.95, 0);
  const arm = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.75, 12), M.brass, 0, 0.375, 0);
  const knob = mesh(new THREE.SphereGeometry(0.07, 20, 14), handleMat, 0, 0.78, 0);
  pivot.add(arm, knob);
  pivot.rotation.x = -0.6;
  g.add(pivot);
  g.userData.pivot = pivot;
  return g;
}

export function boiler(M) {
  // A riveted boiler lying on its side with a firebox, chimney pipe and pressure dome.
  const g = new THREE.Group();
  const body = cyl(g, 0.9, 0.9, 3.0, M.boilerIron, 0, 1.2, 0, 40);
  body.rotation.z = Math.PI / 2;
  for (const x of [-1.5, -0.75, 0, 0.75, 1.5]) {
    const band = mesh(new THREE.TorusGeometry(0.905, 0.03, 8, 48), M.iron, x, 1.2, 0);
    band.rotation.y = Math.PI / 2;
    g.add(band);
  }
  for (const sx of [-1, 1]) {
    const cap = sphere(g, 0.9, M.boilerIron, sx * 1.5, 1.2, 0, 32);
    cap.scale.set(0.25, 1, 1);
  }
  box(g, 2.6, 0.35, 1.4, M.brick, 0, 0.17, 0, 0.02);
  const door = box(g, 0.5, 0.4, 0.06, M.iron, -1.66, 0.9, 0, 0.02);
  door.rotation.y = Math.PI / 2;
  const glow = mesh(new THREE.PlaneGeometry(0.34, 0.12), M.embers, -1.7, 0.85, 0, { cast: false });
  glow.rotation.y = -Math.PI / 2;
  g.add(glow);
  cyl(g, 0.22, 0.25, 0.3, M.copper, 0.5, 2.15, 0, 24);
  sphere(g, 0.22, M.copper, 0.5, 2.3, 0, 24).scale.set(1, 0.6, 1);
  cyl(g, 0.12, 0.12, 2, M.iron, -0.9, 2.8, 0, 16);
  g.userData.glow = glow;
  return g;
}

/** A run of pipe between two points. */
export function pipe(M, a, b, r = 0.05, mat = M.copper) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = mesh(cached(`pipe${r}`, () => new THREE.CylinderGeometry(r, r, 1, 14)), mat);
  m.scale.y = len;
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const g = new THREE.Group();
  g.add(m);
  for (const p of [a, b]) {
    const j = mesh(cached(`joint${r}`, () => new THREE.SphereGeometry(r * 1.3, 12, 10)), mat);
    j.position.copy(p);
    g.add(j);
  }
  return g;
}
