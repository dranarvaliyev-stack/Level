// Mira and Theo as real, animated people.
//
// The body is Mixamo's X Bot (rigged, with motion-captured idle, walk and run clips, shipped with
// the three.js examples). It is a mannequin, so we dress it: every garment is cut from the body's
// own skinned surface, the triangles that belong to the right bones, pushed out along the normals.
// The clothes keep the body's skin weights, so coats, scarves and boots bend with the animation.
//
// The same dressed rig gives you your own arms in first person (FirstPersonArms): only the sleeves
// and gloves are kept, and a two-bone IK puts the hands where the radio and the torch are held.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { canvas } from './textures.js';

let asset = null;

let handData = null;

export async function loadCharacterAsset(url = 'assets/models/xbot.glb') {
  if (asset) return asset;
  const [gltf, hands, props] = await Promise.all([
    new GLTFLoader().loadAsync(new URL(url, document.baseURI).href),
    fetch(new URL('assets/models/hands.json', document.baseURI).href)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    new GLTFLoader().loadAsync(new URL('assets/models/props.glb', document.baseURI).href).catch(() => null),
  ]);
  handData = hands;
  propParts = props ? props.scene : null;
  asset = { scene: gltf.scene, clips: Object.fromEntries(gltf.animations.map((a) => [a.name, a])) };
  return asset;
}

/**
 * Real hands: MakeHuman's hand mesh (CC0, see tools/build-hands.mjs), rebuilt on this rig's own
 * finger joints and skinned to its finger bones. Each vertex was stored relative to the MakeHuman
 * bones that move it; here the same coordinates are laid on the matching Mixamo bones.
 */
function makeHands(surface, bp, material) {
  if (!handData) return [];
  const V = THREE.Vector3;
  const index = new Map(surface.skeleton.bones.map((b, i) => [bname(b), i]));
  const out = [];
  for (const side of ['Left', 'Right']) {
    const H = handData[side];
    const hand = bp(`${side}Hand`);
    const size = bp(`${side}HandMiddle1`).distanceTo(hand);
    const palm = new V().subVectors(bp(`${side}HandIndex1`), hand).cross(new V().subVectors(bp(`${side}HandPinky1`), hand)).normalize();
    const frames = H.specs.map((sp) => {
      const a = bp(sp.a);
      const b = bp(sp.b);
      const y = b.clone().sub(a).normalize();
      const z = palm.clone().addScaledVector(y, -palm.dot(y)).normalize();
      return { a, L: a.distanceTo(b), x: new V().crossVectors(y, z), y, z, skin: index.get(sp.skin) };
    });
    const n = H.verts.length;
    const P = new Float32Array(n * 3);
    const SI = new Uint16Array(n * 4);
    const SW = new Float32Array(n * 4);
    const p = new V();
    H.verts.forEach((inf, k) => {
      const acc = new V();
      const byBone = new Map();
      for (const [si, w, lx, ly, lz] of inf) {
        const f = frames[si];
        p.copy(f.a).addScaledVector(f.x, lx * size).addScaledVector(f.y, ly * f.L).addScaledVector(f.z, lz * size);
        acc.addScaledVector(p, w);
        byBone.set(f.skin, (byBone.get(f.skin) || 0) + w);
      }
      P.set([acc.x, acc.y, acc.z], k * 3);
      const top = [...byBone].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const tw = top.reduce((a, [, w]) => a + w, 0);
      top.forEach(([bi, w], j) => {
        SI[k * 4 + j] = bi;
        SW[k * 4 + j] = w / tw;
      });
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
    geo.setIndex(H.tris);
    geo.computeVertexNormals();
    geo.setAttribute('color', new THREE.BufferAttribute(handShading(geo, side, bp), 3));
    const m = new THREE.SkinnedMesh(geo, material);
    m.name = `${side}HandSkin`;
    m.position.copy(surface.position);
    m.quaternion.copy(surface.quaternion);
    m.scale.copy(surface.scale);
    surface.parent.add(m);
    m.bind(surface.skeleton, surface.bindMatrix);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    out.push(m);
  }
  return out;
}

/**
 * Per-vertex tint for a hand, baked once in the rest pose:
 * - creases (between the fingers, across the palm, at the knuckles) go darker, the way little
 *   light reaches into them, from how far each vertex sits below its neighbours;
 * - fingertips get nails: the back of each end joint, paler and pinker than the skin.
 * At rest the palms face down, so the backs of the fingers face up (+y).
 */
function handShading(geo, side, bp) {
  const P = geo.attributes.position;
  const N = geo.attributes.normal;
  const n = P.count;
  const sum = new Float32Array(n * 3);
  const cnt = new Uint16Array(n);
  const edge = new Float32Array(n);
  const idx = geo.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e];
      const b = idx[t + ((e + 1) % 3)];
      for (const [u, v] of [[a, b], [b, a]]) {
        sum[u * 3] += P.getX(v);
        sum[u * 3 + 1] += P.getY(v);
        sum[u * 3 + 2] += P.getZ(v);
        cnt[u]++;
        edge[u] += Math.hypot(P.getX(v) - P.getX(u), P.getY(v) - P.getY(u), P.getZ(v) - P.getZ(u));
      }
    }
  }
  const at = (name) => {
    try {
      return bp(name);
    } catch {
      return null;
    }
  };
  const tips = [];
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
    const a = at(`${side}Hand${f}3`);
    const a2 = at(`${side}Hand${f}2`);
    if (!a || !a2) continue;
    const b = at(`${side}Hand${f}4`) || a.clone().add(a.clone().sub(a2).multiplyScalar(0.8));
    tips.push({ a, d: b.clone().sub(a), L: a.distanceTo(b) });
  }
  const C = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    let r = 1;
    let g = 1;
    let b = 1;
    if (cnt[i]) {
      const k = 1 / cnt[i];
      const dx = sum[i * 3] * k - P.getX(i);
      const dy = sum[i * 3 + 1] * k - P.getY(i);
      const dz = sum[i * 3 + 2] * k - P.getZ(i);
      const depth = (dx * N.getX(i) + dy * N.getY(i) + dz * N.getZ(i)) / (edge[i] * k || 1);
      // Above zero the neighbours stand out past the vertex: it sits in a crease.
      const ao = THREE.MathUtils.clamp(1 - Math.max(0, depth) * 2.2, 0.6, 1);
      r = ao;
      g = ao * ao * 0.97 + 0.03 * ao; // creases go a little redder as well as darker
      b = ao * ao;
    }
    v.fromBufferAttribute(P, i);
    for (const tip of tips) {
      const along = v.clone().sub(tip.a).dot(tip.d) / (tip.L * tip.L);
      if (along < 0.35 || along > 1.15) continue;
      const off = v.clone().sub(tip.a).addScaledVector(tip.d, -along).length();
      if (off > tip.L * 0.9 || N.getY(i) < 0.45) continue;
      const w = THREE.MathUtils.smoothstep(N.getY(i), 0.45, 0.75) * THREE.MathUtils.smoothstep(along, 0.35, 0.55);
      r = THREE.MathUtils.lerp(r, 1.12, w);
      g = THREE.MathUtils.lerp(g, 1.08, w);
      b = THREE.MathUtils.lerp(b, 1.12, w);
    }
    C[i * 3] = r;
    C[i * 3 + 1] = g;
    C[i * 3 + 2] = b;
  }
  return C;
}

/** Drop the X Bot's own mitten hands from a body surface (its geometry is shared by every clone). */
function removeHandSkin(surface, info) {
  const g = surface.geometry;
  if (g.userData.handless || !g.index) return;
  const idx = g.index.array;
  const keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t];
    const b = idx[t + 1];
    const c = idx[t + 2];
    if (HAND.test(info[a].bone) && HAND.test(info[b].bone) && HAND.test(info[c].bone)) continue;
    keep.push(a, b, c);
  }
  g.setIndex(keep);
  g.userData.handless = true;
}

export const OUTFITS = {
  mira: {
    height: 1.7,
    skin: 0xc9967a,
    coat: 0x8c5b26, // ochre wool coat, knee length
    coatLong: true,
    lining: 0x3a2416,
    trousers: 0x25262c,
    boots: 0x2b1d14,
    gloves: 0x3b2518,
    scarf: 0x6e1c22,
    hair: 0x24160e,
    style: 'bun',
  },
  theo: {
    height: 1.82,
    skin: 0xb98462,
    coat: 0x1f5556, // teal waxed anorak, hip length
    coatLong: false,
    lining: 0x1a2a2a,
    trousers: 0x4a4434,
    boots: 0x1d1712,
    gloves: 0x1d1d1d,
    scarf: 0x6a6052,
    hair: 0x3a2818,
    hat: 0x8c2f1c,
    style: 'beanie',
  },
};

// ---------- fabric ----------

let weaveTex = null;
function weave() {
  if (weaveTex) return weaveTex;
  // A fine knit/twill height pattern turned into a normal map.
  const N = 128;
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const a = Math.sin(((x + y) / N) * Math.PI * 2 * 16) * 0.5 + 0.5;
      const b = Math.sin(((x - y) / N) * Math.PI * 2 * 16 + 1.3) * 0.5 + 0.5;
      h[y * N + x] = (y >> 2) % 2 ? a : b;
      h[y * N + x] += (Math.random() - 0.5) * 0.25;
    }
  const cv = canvas(N, N);
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)];
      const dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
      const v = new THREE.Vector3(-dx * 1.2, -dy * 1.2, 1).normalize();
      const i = (y * N + x) * 4;
      img.data[i] = (v.x * 0.5 + 0.5) * 255;
      img.data[i + 1] = (v.y * 0.5 + 0.5) * 255;
      img.data[i + 2] = (v.z * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  weaveTex = new THREE.CanvasTexture(cv);
  weaveTex.wrapS = weaveTex.wrapT = THREE.RepeatWrapping;
  weaveTex.repeat.set(6, 6);
  return weaveTex;
}

function cloth(color, { sheen = 0.7, rough = 0.85, normal = 0.5 } = {}) {
  const c = new THREE.Color(color);
  return new THREE.MeshPhysicalMaterial({
    color: c,
    roughness: rough,
    sheen,
    sheenRoughness: 0.75,
    // Wool and cotton catch the light in their own colour, a shade lighter.
    sheenColor: c.clone().multiplyScalar(1.25).lerp(new THREE.Color(1, 1, 1), 0.08),
    normalMap: weave(),
    normalScale: new THREE.Vector2(normal, normal),
  });
}

// ---------- cutting garments from the body ----------

const bname = (b) => b.name.replace(/^mixamorig:?/, '');

/** Per-vertex facts used to decide which garment a triangle belongs to. */
function vertexInfo(mesh) {
  const g = mesh.geometry;
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const bones = mesh.skeleton.bones;
  const out = [];
  for (let i = 0; i < pos.count; i++) {
    let best = 0;
    let bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > bw) {
        bw = w;
        best = si.getComponent(i, k);
      }
    }
    out.push({ bone: bname(bones[best]), x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i), ny: nor.getY(i), nz: nor.getZ(i), nx: nor.getX(i) });
  }
  return out;
}

/**
 * Build a skinned garment from the triangles of `src` meshes that pass `keep(v0, v1, v2)`,
 * inflated by `inflate(v)` metres along the normal.
 */
function cut(srcs, keep, inflate, material, name) {
  const parts = [];
  for (const { mesh, info } of srcs) {
    const g = mesh.geometry;
    const idx = g.index ? g.index.array : Array.from({ length: g.attributes.position.count }, (_, i) => i);
    const map = new Map();
    const tris = [];
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t];
      const b = idx[t + 1];
      const c = idx[t + 2];
      if (!keep(info[a], info[b], info[c])) continue;
      for (const v of [a, b, c]) {
        if (!map.has(v)) map.set(v, map.size);
        tris.push(map.get(v));
      }
    }
    if (!tris.length) continue;
    const n = map.size;
    const P = new Float32Array(n * 3);
    const N = new Float32Array(n * 3);
    const UV = new Float32Array(n * 2);
    const SI = new Uint16Array(n * 4);
    const SW = new Float32Array(n * 4);
    const A = g.attributes;
    for (const [o, k] of map) {
      const v = info[o];
      const d = inflate(v);
      P[k * 3] = v.x + v.nx * d;
      P[k * 3 + 1] = v.y + v.ny * d;
      P[k * 3 + 2] = v.z + v.nz * d;
      N[k * 3] = v.nx;
      N[k * 3 + 1] = v.ny;
      N[k * 3 + 2] = v.nz;
      if (A.uv) {
        UV[k * 2] = A.uv.getX(o) * 3;
        UV[k * 2 + 1] = A.uv.getY(o) * 3;
      }
      for (let j = 0; j < 4; j++) {
        SI[k * 4 + j] = A.skinIndex.getComponent(o, j);
        SW[k * 4 + j] = A.skinWeight.getComponent(o, j);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
    geo.setIndex(tris);
    geo.computeVertexNormals();
    const m = new THREE.SkinnedMesh(geo, material);
    m.name = name;
    m.position.copy(mesh.position);
    m.quaternion.copy(mesh.quaternion);
    m.scale.copy(mesh.scale);
    mesh.parent.add(m);
    m.bind(mesh.skeleton, mesh.bindMatrix);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    parts.push(m);
  }
  return parts;
}

const all3 = (f) => (a, b, c) => f(a) && f(b) && f(c);
const any3 = (f) => (a, b, c) => f(a) || f(b) || f(c);

const HAND = /Hand/;
const LEGS = new Set(['LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg']);
const FEET = new Set(['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftToe_End', 'RightToe_End']);

/**
 * A tailored tube along a chain of points (bind pose, model space): at each ring the body's
 * cross-section is sampled (vertices passing `filter`), turned into a smooth radius profile and
 * pushed out by `inflate(t)`. Each tube vertex takes the skin weights of the nearest body vertex,
 * or `weights(t, nearest)` when given.
 */
function tube(body, { axis, rings = 20, seg = 24, filter, slab = 0.03, inflate = () => 0.02, minR = 0.03, weights, smooth = 3, drape = 0, material, name, parent }) {
  const pts = body.verts.filter(filter);
  // Arc-length parametrised polyline
  const lens = [0];
  for (let i = 1; i < axis.length; i++) lens.push(lens[i - 1] + axis[i].distanceTo(axis[i - 1]));
  const L = lens[lens.length - 1];
  const at = (t) => {
    const d = t * L;
    let i = 1;
    while (i < axis.length - 1 && lens[i] < d) i++;
    const k = (d - lens[i - 1]) / Math.max(1e-6, lens[i] - lens[i - 1]);
    return { p: axis[i - 1].clone().lerp(axis[i], THREE.MathUtils.clamp(k, 0, 1)), dir: axis[i].clone().sub(axis[i - 1]).normalize() };
  };
  const radii = [];
  const frames = [];
  let prevU = null;
  for (let r = 0; r < rings; r++) {
    const t = r / (rings - 1);
    const { p, dir } = at(t);
    // A stable frame: u perpendicular to the axis, carried along the chain.
    let u = prevU ? prevU.clone() : Math.abs(dir.y) > 0.7 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    u.sub(dir.clone().multiplyScalar(u.dot(dir))).normalize();
    const w = new THREE.Vector3().crossVectors(dir, u).normalize();
    prevU = u;
    frames.push({ p, dir, u, w });
    const bins = new Array(seg).fill(-1);
    const tmp = new THREE.Vector3();
    for (const v of pts) {
      tmp.set(v.x - p.x, v.y - p.y, v.z - p.z);
      const along = tmp.dot(dir);
      if (Math.abs(along) > slab) continue;
      const x = tmp.dot(u);
      const y = tmp.dot(w);
      const rr = Math.hypot(x, y);
      let k = Math.round(((Math.atan2(y, x) / (Math.PI * 2)) * seg + seg) % seg) % seg;
      if (rr > bins[k]) bins[k] = rr;
    }
    // Fill gaps around the ring by interpolation.
    const known = bins.map((b, k) => (b >= 0 ? k : -1)).filter((k) => k >= 0);
    if (!known.length) bins.fill(minR);
    else
      for (let k = 0; k < seg; k++) {
        if (bins[k] >= 0) continue;
        let a = k;
        let b = k;
        while (bins[(a + seg) % seg] < 0) a--;
        while (bins[b % seg] < 0) b++;
        const f = (k - a) / (b - a);
        bins[k] = bins[(a + seg) % seg] * (1 - f) + bins[b % seg] * f;
      }
    radii.push(bins.map((x) => Math.max(minR, x)));
  }
  // Cloth hangs: each ring is at least as wide as the rings just above it.
  if (drape) {
    const copy = radii.map((r) => r.slice());
    for (let r = 0; r < rings; r++) for (let k = 0; k < seg; k++) for (let j = r + 1; j <= Math.min(rings - 1, r + drape); j++) radii[r][k] = Math.max(radii[r][k], copy[j][k] * (1 - (j - r) * 0.02));
  }
  // Smooth around and along, so the cloth does not follow every bump of the mannequin.
  for (let it = 0; it < smooth; it++) {
    const next = radii.map((row, r) =>
      row.map((x, k) => {
        const around = (row[(k + seg - 1) % seg] + 2 * x + row[(k + 1) % seg]) / 4;
        const up = radii[Math.max(0, r - 1)][k];
        const dn = radii[Math.min(rings - 1, r + 1)][k];
        return Math.max(x * 0.8, around * 0.6 + (up + dn) * 0.2);
      }),
    );
    radii.splice(0, radii.length, ...next);
  }
  const n = rings * (seg + 1);
  const P = new Float32Array(n * 3);
  const UV = new Float32Array(n * 2);
  const SI = new Uint16Array(n * 4);
  const SW = new Float32Array(n * 4);
  const tmp = new THREE.Vector3();
  let vi = 0;
  for (let r = 0; r < rings; r++) {
    const t = r / (rings - 1);
    const F = frames[r];
    for (let k = 0; k <= seg; k++) {
      const ang = ((k % seg) / seg) * Math.PI * 2;
      const rad = radii[r][k % seg] + inflate(t, ang);
      tmp.copy(F.p).addScaledVector(F.u, Math.cos(ang) * rad).addScaledVector(F.w, Math.sin(ang) * rad);
      P.set([tmp.x, tmp.y, tmp.z], vi * 3);
      UV.set([(k / seg) * 4, t * 4], vi * 2);
      // Nearest body vertex for skinning.
      let best = null;
      let bd = Infinity;
      for (const v of pts) {
        const d = (v.x - tmp.x) ** 2 + (v.y - tmp.y) ** 2 + (v.z - tmp.z) ** 2;
        if (d < bd) {
          bd = d;
          best = v;
        }
      }
      const wts = weights ? weights(t, best, tmp) : best ? best.skin : [[0, 1]];
      for (let j = 0; j < 4; j++) {
        SI[vi * 4 + j] = wts[j] ? wts[j][0] : 0;
        SW[vi * 4 + j] = wts[j] ? wts[j][1] : 0;
      }
      vi++;
    }
  }
  const idx = [];
  for (let r = 0; r < rings - 1; r++)
    for (let k = 0; k < seg; k++) {
      const a = r * (seg + 1) + k;
      const b = a + seg + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // Make sure normals face outward (the winding depends on the frame's handedness).
  const nrm = geo.attributes.normal;
  const mid = Math.floor(rings / 2) * (seg + 1);
  tmp.set(P[mid * 3], P[mid * 3 + 1], P[mid * 3 + 2]).sub(frames[Math.floor(rings / 2)].p);
  if (tmp.dot(new THREE.Vector3(nrm.getX(mid), nrm.getY(mid), nrm.getZ(mid))) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = name;
  const src = body.surface;
  mesh.position.copy(src.position);
  mesh.quaternion.copy(src.quaternion);
  mesh.scale.copy(src.scale);
  (parent || src.parent).add(mesh);
  mesh.bind(src.skeleton, src.bindMatrix);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** Body vertices in bind-pose model space, with dominant bone and skin weights. */
function bodyInfo(surface, joints) {
  const verts = [];
  const toSurface = surface.bindMatrixInverse.clone();
  for (const mesh of [surface, joints]) {
    const g = mesh.geometry;
    const info = vertexInfo(mesh);
    const si = g.attributes.skinIndex;
    const sw = g.attributes.skinWeight;
    // Bring the joint rings into the surface's bind space so both can be sampled together.
    const m = mesh === surface ? null : toSurface.clone().multiply(mesh.bindMatrix);
    const tmp = new THREE.Vector3();
    info.forEach((v, i) => {
      if (m) {
        tmp.set(v.x, v.y, v.z).applyMatrix4(m);
        v.x = tmp.x;
        v.y = tmp.y;
        v.z = tmp.z;
      }
      v.skin = [0, 1, 2, 3].map((k) => [si.getComponent(i, k), sw.getComponent(i, k)]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
      verts.push(v);
    });
  }
  return { verts, surface };
}

/** Attach a rigid mesh to a bone at a model-space position (bind pose). */
function attach(bone, mesh, pos, rotY = 0, rotX = 0) {
  bone.updateWorldMatrix(true, false);
  const p = bone.worldToLocal(pos.clone());
  mesh.position.copy(p);
  const wq = bone.getWorldQuaternion(new THREE.Quaternion()).invert();
  mesh.quaternion.copy(wq).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, 0)));
  // The armature is scaled (Mixamo works in centimetres): undo it so sizes stay in metres.
  mesh.scale.divideScalar(bone.getWorldScale(new THREE.Vector3()).x);
  mesh.castShadow = true;
  bone.add(mesh);
  return mesh;
}

/** Clone the rig and dress it as Mira or Theo. `only` limits it to the first-person arms. */
export function dress(character, { only } = {}) {
  const O = OUTFITS[character];
  const root = SkeletonUtils.clone(asset.scene);
  const meshes = [];
  root.traverse((o) => {
    if (o.isSkinnedMesh) meshes.push(o);
  });
  // The larger mesh is the body surface; the other holds the dark joint rings between limbs.
  meshes.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
  const [surface, joints] = meshes;
  const srcs = meshes.map((mesh) => ({ mesh, info: vertexInfo(mesh) }));
  const skeleton = surface.skeleton;
  const bones = Object.fromEntries(skeleton.bones.map((b) => [bname(b), b]));
  root.updateMatrixWorld(true);
  // Skinned vertices are stored in bind space, which is world space at rest (the root is still
  // at the origin, unscaled), so bone positions compare directly with vertex positions.
  const bp = (name) => bones[name].getWorldPosition(new THREE.Vector3());
  const body = bodyInfo(surface, joints);

  const M = {
    skin: new THREE.MeshPhysicalMaterial({ color: O.skin, roughness: 0.5, sheen: 0.3, sheenColor: new THREE.Color(0xffc8a8), sheenRoughness: 0.5 }),
    coat: cloth(O.coat, { normal: O.coatLong ? 0.6 : 0.25, rough: O.coatLong ? 0.9 : 0.55, sheen: O.coatLong ? 0.8 : 0.2 }),
    trousers: cloth(O.trousers, { normal: 0.4 }),
    boots: new THREE.MeshStandardMaterial({ color: O.boots, roughness: 0.45, metalness: 0.05 }),
    gloves: new THREE.MeshStandardMaterial({ color: O.gloves, roughness: 0.5 }),
    // Bare hands: skin with a soft, warm sheen at grazing angles (a cheap stand-in for light
    // scattering under the skin), a little rougher than the face.
    hands: new THREE.MeshPhysicalMaterial({ color: O.skin, vertexColors: true, roughness: 0.58, sheen: 0.25, sheenColor: new THREE.Color(0xd9785a), sheenRoughness: 0.45 }),
    scarf: cloth(O.scarf, { normal: 1.2, sheen: 1 }),
    hair: new THREE.MeshStandardMaterial({ color: O.hair, roughness: 0.6 }),
    hat: O.hat ? cloth(O.hat, { normal: 1.4, sheen: 1 }) : null,
    eye: new THREE.MeshStandardMaterial({ color: 0x140c08, roughness: 0.12 }),
    pack: new THREE.MeshStandardMaterial({ color: 0x3a3226, roughness: 0.8 }),
  };
  M.coat.side = THREE.DoubleSide;

  const parts = { sleeves: [], gloves: [] };
  const sleeve = (side, inflate, flare = 0.12, end = 0.015) => {
    const A = bp(`${side}Arm`);
    const F = bp(`${side}ForeArm`);
    const H = bp(`${side}Hand`);
    const inward = A.clone().sub(F).normalize().multiplyScalar(0.07);
    const wrist = H.clone().add(F.clone().sub(H).normalize().multiplyScalar(end));
    return tube(body, {
      name: `${side}Sleeve`,
      axis: [A.clone().add(inward), A, F, wrist],
      rings: 22,
      seg: 18,
      slab: 0.025,
      filter: (v) => v.bone === `${side}Arm` || v.bone === `${side}ForeArm`,
      inflate: (t) => inflate + (t > 0.9 ? (t - 0.9) * flare : 0),
      material: M.coat,
    });
  };
  const glove = (v) => HAND.test(v.bone);
  if (only === 'arms') {
    // Sleeves come down to the wrist and open into a cuff the hand turns inside.
    parts.sleeves = [sleeve('Left', 0.016, 0.16, 0.012), sleeve('Right', 0.016, 0.16, 0.012)];
    parts.gloves = handData ? makeHands(surface, bp, M.hands) : cut(srcs, any3(glove), () => 0.005, M.gloves, 'gloves');
    surface.visible = false;
    joints.visible = false;
  } else {
    const hem = O.coatLong ? 0.5 : 0.86;
    const hips = bp('Hips');
    const neck = bp('Neck');
    const torsoBones = new Set(['Hips', 'Spine', 'Spine1', 'Spine2']);
    tube(body, {
      name: 'coat',
      axis: [new THREE.Vector3(hips.x, hem, hips.z), hips, bp('Spine'), bp('Spine1'), bp('Spine2'), neck.clone().add(new THREE.Vector3(0, -0.02, 0))],
      rings: 30,
      seg: 32,
      slab: 0.03,
      drape: O.coatLong ? 6 : 4,
      filter: (v) => torsoBones.has(v.bone) || ((v.bone === 'LeftShoulder' || v.bone === 'RightShoulder') && Math.abs(v.x) < 0.16) || (LEGS.has(v.bone) && v.y > hem - 0.05) || v.bone === 'Neck',
      inflate: (t) => {
        const y = hem + t * (neck.y - hem);
        return 0.028 + (y < 0.98 ? (0.98 - y) * (O.coatLong ? 0.16 : 0.05) : 0);
      },
      // Below the waist the coat hangs mostly from the hips, so it sways instead of tearing.
      weights: (t, v, p) => {
        const y = p.y;
        if (y > 0.95 || !v) return v ? v.skin : [[0, 1]];
        const hipsI = skeleton.bones.indexOf(bones.Hips);
        const k = THREE.MathUtils.clamp((0.95 - y) / 0.45, 0, 1) * 0.55;
        const leg = v.skin.find((s) => /UpLeg|Leg/.test(bname(skeleton.bones[s[0]]))) || v.skin[0];
        return [
          [hipsI, 1 - k],
          [leg[0], k],
        ];
      },
      material: M.coat,
    });
    sleeve('Left', 0.026);
    sleeve('Right', 0.026);
    for (const side of ['Left', 'Right']) {
      const U = bp(`${side}UpLeg`);
      const K = bp(`${side}Leg`);
      const Fo = bp(`${side}Foot`);
      tube(body, {
        name: `${side}Trouser`,
        axis: [U.clone().add(new THREE.Vector3(0, 0.1, 0)), U, K, Fo.clone().add(new THREE.Vector3(0, 0.06, 0))],
        rings: 26,
        seg: 18,
        slab: 0.025,
        filter: (v) => v.bone === `${side}UpLeg` || v.bone === `${side}Leg`,
        inflate: (t) => 0.014 + (t > 0.85 ? (t - 0.85) * 0.06 : 0),
        material: M.trousers,
      });
    }
    cut(srcs, all3((v) => FEET.has(v.bone) || (LEGS.has(v.bone) && v.y < 0.3)), (v) => (v.y > 0.09 ? 0.034 : 0.018) + (v.y < 0.04 ? 0.004 : 0), M.boots, 'boots');
    if (handData) {
      removeHandSkin(surface, srcs[0].info);
      makeHands(surface, bp, M.hands);
    } else cut(srcs, any3(glove), () => 0.006, M.gloves, 'gloves');
    // Hair: the back and top of the head, fuller at the crown.
    const headFront = (v) => v.nz > 0.3 && v.y < 1.74;
    cut(srcs, all3((v) => v.bone === 'Head' && v.y > 1.56 && !headFront(v)), (v) => 0.01 + Math.max(0, v.y - 1.62) * 0.09, M.hair, 'hair');
    surface.material = M.skin;
    joints.visible = false;
    surface.castShadow = true;
    surface.frustumCulled = false;

    // Rigid pieces on single bones.
    // Scarf: two thick wraps around the neck.
    for (const [dy, r, tb] of [
      [0.0, 0.082, 0.04],
      [0.045, 0.07, 0.034],
    ]) {
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(r, tb, 14, 30), M.scarf);
      attach(bones.Neck, wrap, neck.clone().add(new THREE.Vector3(0, dy, 0.012)), 0, Math.PI / 2 - 0.1);
    }
    if (O.style === 'bun') {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.056, 18, 14), M.hair);
      attach(bones.Head, bun, new THREE.Vector3(0, 1.75, -0.1));
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.09, 28, 1, true), M.coat);
      attach(bones.Spine2, collar, neck.clone().add(new THREE.Vector3(0, -0.06, -0.005)));
    }
    if (O.style === 'beanie') {
      const hat = new THREE.Mesh(new THREE.SphereGeometry(0.118, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), M.hat);
      hat.scale.set(1, 1.12, 1.12);
      attach(bones.Head, hat, new THREE.Vector3(0, 1.71, -0.02), 0, -0.25);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.024, 10, 28), M.hat);
      cuff.scale.set(1, 1.1, 1);
      attach(bones.Head, cuff, new THREE.Vector3(0, 1.725, -0.02), 0, Math.PI / 2 - 0.25);
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.13), M.pack);
      attach(bones.Spine1, pack, new THREE.Vector3(0, 1.22, -0.19));
      const hood = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.045, 10, 24, Math.PI), M.coat);
      attach(bones.Spine2, hood, neck.clone().add(new THREE.Vector3(0, -0.05, -0.06)), 0, Math.PI / 2 + 0.3);
    }
    // A face: eyes, brows and a nose, placed on the front of the head.
    const head = bones.Head;
    const front = (x, y) => {
      let z = -Infinity;
      for (const v of body.verts) if (v.bone === 'Head' && Math.abs(v.x - x) < 0.012 && Math.abs(v.y - y) < 0.012 && v.z > z) z = v.z;
      return z;
    };
    for (const sx of [-1, 1]) {
      const x = 0.033 * sx;
      const y = 1.692;
      const z = front(x, y);
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 10), M.eye);
      e.scale.set(1.15, 0.75, 0.45);
      attach(head, e, new THREE.Vector3(x, y, z - 0.002));
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.0045, 0.022, 3, 6), M.hair);
      attach(head, brow, new THREE.Vector3(x, y + 0.02, front(x, y + 0.02) - 0.001), 0, 0).rotateZ(Math.PI / 2 + sx * 0.12);
    }
    const nz = front(0, 1.665);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.035, 8), M.skin);
    attach(head, nose, new THREE.Vector3(0, 1.664, nz + 0.004), 0, -0.25);
  }
  root.updateMatrixWorld(true);
  const s = O.height / 1.8;
  root.scale.setScalar(s);
  return { root, skeleton, bones, materials: M, parts, surface, joints };
}

// ---------- props held in the hands ----------

// The radio and the torch are modelled in Forma (tools/forma/props.forma → props.glb): a
// chamfered housing with grille slots, buttons and a whip antenna; a knurled, finned torch.
// Its parts are named r_* and t_*. If the file is missing, the simple shapes below stand in.
let propParts = null;

function fromForma(prefix, place) {
  if (!propParts) return null;
  const g = new THREE.Group();
  const inner = new THREE.Group();
  for (const n of propParts.children) {
    if (!n.name.startsWith(prefix) || !n.isMesh) continue;
    const m = new THREE.Mesh(n.geometry, n.material);
    m.name = n.name;
    m.position.copy(n.position);
    m.quaternion.copy(n.quaternion);
    m.scale.copy(n.scale);
    m.castShadow = true;
    inner.add(m);
  }
  if (!inner.children.length) return null;
  place(inner);
  g.add(inner);
  return { g, inner };
}

export function radioProp() {
  // Forma's model stands on y=0 with its front to +z: centre it on the hand like the old box.
  const f = fromForma('r_', (inner) => (inner.position.y = -0.065));
  if (f) {
    const led = f.inner.getObjectByName('r_led');
    if (led) led.material = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a10, emissiveIntensity: 0, roughness: 0.3 });
    f.g.userData.led = led || new THREE.Mesh();
    return f.g;
  }
  const g = new THREE.Group();
  const olive = new THREE.MeshStandardMaterial({ color: 0x343a2a, roughness: 0.62 });
  const black = new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.13, 0.032), olive);
  g.add(body);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.08, 8), black);
  ant.position.set(0.018, 0.1, 0);
  g.add(ant);
  g.userData.led = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a10, emissiveIntensity: 0 }));
  g.userData.led.position.set(-0.018, 0.058, 0.017);
  g.add(g.userData.led);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

export function torchProp() {
  // Forma's torch runs up y from its tail; the game's points down +z with the lens at the front.
  const f = fromForma('t_', (inner) => {
    inner.rotation.x = Math.PI / 2;
    inner.position.z = -0.077;
  });
  if (f) {
    f.g.userData.lens = new THREE.Mesh(new THREE.CircleGeometry(0.0216, 32), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff2d0, emissiveIntensity: 0 }));
    f.g.userData.lens.position.z = 0.1095;
    f.g.add(f.g.userData.lens);
    return f.g;
  }
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a3c40, metalness: 0.85, roughness: 0.35 });
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.015, 0.15, 14), metal);
  b.rotation.x = Math.PI / 2;
  g.add(b);
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.017, 0.04, 16), metal);
  h.rotation.x = Math.PI / 2;
  h.position.z = 0.09;
  g.add(h);
  g.userData.lens = new THREE.Mesh(new THREE.CircleGeometry(0.022, 16), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff2d0, emissiveIntensity: 0 }));
  g.userData.lens.position.z = 0.111;
  g.add(g.userData.lens);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

// ---------- posing ----------

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _pq = new THREE.Quaternion();

/** Rotate `bone` so the direction to `child` points along `dir` (world space), blended by w. */
export function aim(bone, child, dir, w = 1) {
  bone.updateWorldMatrix(true, false);
  child.updateWorldMatrix(false, false);
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  const cur = _b.sub(_a).normalize();
  _q.setFromUnitVectors(cur, _a.copy(dir).normalize());
  bone.getWorldQuaternion(_q2);
  _q.multiply(_q2); // desired world rotation
  bone.parent.getWorldQuaternion(_pq).invert();
  _q.premultiply(_pq);
  bone.quaternion.slerp(_q, w);
  bone.updateWorldMatrix(false, true);
}

/** Two-bone IK: put `hand` (child of `fore`, child of `upper`) at `target`, elbow toward `pole`. */
export function reach(upper, fore, hand, target, pole, w = 1) {
  upper.updateWorldMatrix(true, true);
  const S = upper.getWorldPosition(new THREE.Vector3());
  const E = fore.getWorldPosition(new THREE.Vector3());
  const H = hand.getWorldPosition(new THREE.Vector3());
  const a = S.distanceTo(E);
  const b = E.distanceTo(H);
  const toT = target.clone().sub(S);
  const d = THREE.MathUtils.clamp(toT.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  toT.normalize();
  // Elbow on the circle: distance along the S→T line, and up toward the pole.
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const side = pole.clone().sub(S);
  side.sub(toT.clone().multiplyScalar(side.dot(toT))).normalize();
  const elbow = S.clone().add(toT.clone().multiplyScalar(x)).add(side.multiplyScalar(h));
  aim(upper, fore, elbow.clone().sub(S), w);
  const E2 = fore.getWorldPosition(new THREE.Vector3());
  const T2 = S.clone().add(toT.multiplyScalar(d));
  aim(fore, hand, T2.sub(E2), w);
}

// In this rig every bone is world-aligned at rest: fingers point along +x (left hand) or -x
// (right hand), palms face down (-y) and thumbs point forward (+z). That makes hand poses easy
// to state in world terms.
const REST = {
  Left: { f: new THREE.Vector3(1, 0, 0), n: new THREE.Vector3(0, -1, 0), t: new THREE.Vector3(0, 0, 1) },
  Right: { f: new THREE.Vector3(-1, 0, 0), n: new THREE.Vector3(0, -1, 0), t: new THREE.Vector3(0, 0, 1) },
};

/** Curl the fingers of one hand into a grip (0 open .. 1 fist). */
export function grip(bones, side, amount, thumb = 0.6) {
  const sgn = side === 'Left' ? -1 : 1;
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) {
    for (let k = 1; k <= 3; k++) {
      const b = bones[`${side}Hand${f}${k}`];
      if (!b) continue;
      if (f === 'Thumb') _q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), thumb * (k === 1 ? 0.5 : 0.35)).multiply(_q2.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -sgn * thumb * 0.25 * (k === 1 ? 1 : 0)));
      else _q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), sgn * amount * (k === 1 ? 1.25 : 1.45) * (1 + (f === 'Pinky' ? 0.1 : 0)));
      b.quaternion.copy(_q);
    }
  }
}

/**
 * Turn a hand in world space: thumb along `t`, palm facing `n` (the fingers follow).
 * Blended by w from whatever pose it has.
 */
export function pointHand(hand, side, t, n, w = 1) {
  const T = t.clone().normalize();
  const N = n.clone().sub(T.clone().multiplyScalar(n.dot(T))).normalize();
  const F = side === 'Left' ? new THREE.Vector3().crossVectors(T, N) : new THREE.Vector3().crossVectors(N, T);
  const r = REST[side];
  const B = new THREE.Matrix4().makeBasis(F, N, T);
  const B0 = new THREE.Matrix4().makeBasis(r.f, r.n, r.t);
  const world = new THREE.Quaternion().setFromRotationMatrix(B.multiply(B0.transpose()));
  hand.parent.updateWorldMatrix(true, false);
  world.premultiply(hand.parent.getWorldQuaternion(_pq).invert());
  hand.quaternion.slerp(world, w);
  hand.updateWorldMatrix(false, true);
}

/** Put a prop in a hand. `at` is in the hand's rest frame (metres); `basis` orients it there. */
export function hold(hand, prop, at, basis) {
  const k = 1 / hand.getWorldScale(new THREE.Vector3()).x;
  prop.position.copy(at).multiplyScalar(k);
  prop.scale.setScalar(k);
  prop.quaternion.copy(basis);
  hand.add(prop);
}

// Props in the rest frame: the torch shines along the thumb; the radio stands along the thumb
// with its face away from the fingers.
const Q_TORCH = new THREE.Quaternion();
const Q_RADIO_L = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)));
const Q_RADIO_R = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));

// ---------- the other sibling, walking around ----------

export class CharacterRig {
  constructor(character) {
    this.character = character;
    const d = dress(character);
    Object.assign(this, d);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.actions = {};
    for (const name of ['idle', 'walk', 'run']) {
      const a = this.mixer.clipAction(asset.clips[name]);
      a.play();
      a.setEffectiveWeight(name === 'idle' ? 1 : 0);
      this.actions[name] = a;
    }
    this.radio = radioProp();
    this.torch = torchProp();
    hold(this.bones.RightHand, this.radio, new THREE.Vector3(-0.065, -0.035, 0.005), Q_RADIO_R);
    hold(this.bones.LeftHand, this.torch, new THREE.Vector3(0.07, -0.035, 0), Q_TORCH);
    this.beam = new THREE.SpotLight(0xfff0d8, 0, 14, Math.PI / 8, 0.5, 1.6);
    // The beam lives at the scene root (the owner adds it) and follows the torch each frame.
    // Inside the body it would drop out of the light list whenever the body is hidden, and
    // every material would recompile when it came back.
    this.beamTarget = new THREE.Object3D();
    this.beam.target = this.beamTarget;
    this.speed = 0;
    this.talk = 0;
    this.torchOn = 0;
    this.look = 0;
    this.time = Math.random() * 10;
  }

  /** speed in m/s; talking and torch are 0..1 blends. */
  update(dt, { speed = 0, talking = false, torch = false, pitch = 0 } = {}) {
    this.speed += (speed - this.speed) * Math.min(1, dt * 6);
    const s = this.speed;
    const wWalk = THREE.MathUtils.clamp(s / 1.6, 0, 1) * (1 - THREE.MathUtils.clamp((s - 2.6) / 1.4, 0, 1));
    const wRun = THREE.MathUtils.clamp((s - 2.6) / 1.4, 0, 1);
    this.actions.idle.setEffectiveWeight(1 - wWalk - wRun);
    this.actions.walk.setEffectiveWeight(wWalk);
    this.actions.run.setEffectiveWeight(wRun);
    // Mocap walk covers ~1.4 m/s at speed 1.
    this.actions.walk.timeScale = THREE.MathUtils.clamp(s / 1.35, 0.6, 1.6);
    this.actions.run.timeScale = THREE.MathUtils.clamp(s / 3.6, 0.7, 1.4);
    this.mixer.update(dt);

    this.talk += ((talking ? 1 : 0) - this.talk) * Math.min(1, dt * 7);
    this.torchOn += ((torch ? 1 : 0) - this.torchOn) * Math.min(1, dt * 7);
    this.look += (pitch - this.look) * Math.min(1, dt * 8);
    const B = this.bones;
    this.root.updateMatrixWorld(true);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()));
    const right = new THREE.Vector3(-1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()));
    // Radio to the mouth while talking.
    if (this.talk > 0.01) {
      const head = B.Head.getWorldPosition(new THREE.Vector3());
      const target = head.clone().add(fwd.clone().multiplyScalar(0.13)).add(right.clone().multiplyScalar(0.06)).add(new THREE.Vector3(0, -0.1, 0));
      const pole = B.RightArm.getWorldPosition(new THREE.Vector3()).add(right.clone().multiplyScalar(0.4)).add(new THREE.Vector3(0, -0.5, 0));
      reach(B.RightArm, B.RightForeArm, B.RightHand, target, pole, this.talk);
    }
    // Torch held out in front when it is on.
    if (this.torchOn > 0.01) {
      const sh = B.LeftArm.getWorldPosition(new THREE.Vector3());
      const target = sh.clone().add(fwd.clone().multiplyScalar(0.42)).add(new THREE.Vector3(0, -0.22 - this.look * 0.3, 0)).add(right.clone().multiplyScalar(0.12));
      const pole = sh.clone().add(right.clone().multiplyScalar(-0.5)).add(new THREE.Vector3(0, -0.6, 0));
      reach(B.LeftArm, B.LeftForeArm, B.LeftHand, target, pole, this.torchOn);
      // Point the torch where they look, palm turned in.
      const dir = fwd.clone().add(new THREE.Vector3(0, -0.25 + this.look, 0)).normalize();
      pointHand(B.LeftHand, 'Left', dir, right.clone().negate(), this.torchOn);
    }
    if (this.talk > 0.01) pointHand(B.RightHand, 'Right', new THREE.Vector3(0, 1, 0).add(fwd.clone().multiplyScalar(-0.3)), right.clone(), this.talk);
    grip(B, 'Right', 0.95, 0.8);
    grip(B, 'Left', 0.95, 0.8);
    // Head follows where they look.
    _q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -this.look * 0.7);
    B.Head.quaternion.multiply(_q);
    this.beam.intensity = this.torchOn > 0.5 ? 14 : 0;
    if (this.beam.intensity > 0) {
      this.torch.updateWorldMatrix(true, false);
      this.beam.position.set(0, 0, 0.11).applyMatrix4(this.torch.matrixWorld);
      this.beamTarget.position.set(0, 0, 4).applyMatrix4(this.torch.matrixWorld);
      this.beamTarget.updateMatrixWorld();
    }
  }
}

// ---------- your own arms in first person ----------

/** Where the first-person arms sit, in camera space (metres). Shoulders sit low and a little
 * forward so the forearms enter from the bottom corners instead of filling the lens. */
export const FP = {
  shoulder: [0, -0.5, -0.1],
  left: [-0.2, -0.24, -0.5],
  leftTalk: [0.1, 0.12, 0.14],
  right: [0.215, -0.25, -0.5],
  dim: 0.5,
  skinDim: 0.85,
};

export class FirstPersonArms {
  constructor(camera) {
    this.camera = camera;
    this.root = new THREE.Group();
    camera.add(this.root);
    this.rigs = {};
    this.character = null;
    this.radio = radioProp();
    this.torch = torchProp();
    this.talk = 0;
    this.recv = 0;
    this.swayX = 0;
    this.swayY = 0;
  }

  setCharacter(c) {
    if (this.character === c) return;
    this.character = c;
    if (!this.rigs[c]) {
      const d = dress(c, { only: 'arms' });
      d.root.scale.setScalar(1);
      d.root.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = false;
          o.receiveShadow = false;
          o.renderOrder = 10;
          o.frustumCulled = false;
          // Up against the lens the cloth reads too bright: take it down a little.
          o.material = o.material.clone();
          // Cloth up against the lens reads too bright; skin only a touch.
          if (o.material.color) o.material.color.multiplyScalar(/HandSkin$/.test(o.name) ? FP.skinDim : FP.dim);
          if (o.material.sheen !== undefined) o.material.sheen = 0.25;
          // Close up, a smooth sleeve reads as plastic: rough it up and deepen the weave.
          if (o.material.normalMap) {
            o.material.roughness = 0.9;
            o.material.normalScale.setScalar(0.9);
          }
          if (o.name === 'gloves' || o.material.name === 'gloves') o.material.roughness = 0.82;
        }
      });
      // Sit the rig so the shoulders are just below and behind the eye.
      d.root.rotation.y = Math.PI; // the rig faces +z; the camera looks down -z
      d.root.updateMatrixWorld(true);
      d.neck = d.bones.Neck.getWorldPosition(new THREE.Vector3());
      this.rigs[c] = d;
      this.root.add(d.root);
    }
    for (const [k, r] of Object.entries(this.rigs)) r.root.visible = k === c;
    const B = this.rigs[c].bones;
    hold(B.LeftHand, this.radio, new THREE.Vector3(0.06, -0.034, 0.004), Q_RADIO_L);
    hold(B.RightHand, this.torch, new THREE.Vector3(-0.07, -0.035, 0), Q_TORCH);
  }

  sway(dx, dy) {
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00008, -0.02, 0.02);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00008, -0.02, 0.02);
  }

  update(dt, bob, amt, torchLevel) {
    if (!this.character) return;
    const d = this.rigs[this.character];
    const B = d.bones;
    d.root.position.set(FP.shoulder[0] - d.neck.x, FP.shoulder[1] - d.neck.y, FP.shoulder[2] - d.neck.z);
    this.swayX *= 1 - Math.min(1, dt * 6);
    this.swayY *= 1 - Math.min(1, dt * 6);
    const bx = Math.cos(bob * Math.PI * 0.5) * 0.008 * amt;
    const by = Math.abs(Math.sin(bob * Math.PI * 0.5)) * 0.008 * amt;
    this.root.position.set(this.swayX + bx, this.swayY - by, 0);
    this.root.updateMatrixWorld(true);
    const cam = this.camera;
    const toWorld = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(cam.matrixWorld);
    const R = this.talk;
    // Left hand: the radio, low at the side; raised toward the mouth while you talk.
    const lt = toWorld(FP.left[0] + R * FP.leftTalk[0], FP.left[1] + R * FP.leftTalk[1], FP.left[2] + R * FP.leftTalk[2]);
    reach(B.LeftArm, B.LeftForeArm, B.LeftHand, lt, toWorld(-0.9, -0.6, 0.1));
    // Right hand: the torch, out in front and a little to the right.
    const rt = toWorld(FP.right[0], FP.right[1], FP.right[2]);
    reach(B.RightArm, B.RightForeArm, B.RightHand, rt, toWorld(1.1, -0.7, 0.1));
    // Hands: the torch fist points where we look; the radio stands up in the left palm and
    // tips toward the mouth while we talk.
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    const right = new THREE.Vector3(1, 0, 0).transformDirection(cam.matrixWorld);
    pointHand(B.RightHand, 'Right', fwd.clone().add(right.clone().multiplyScalar(-0.04)), right.clone().negate().add(up.clone().multiplyScalar(-0.3)));
    pointHand(B.LeftHand, 'Left', up.clone().add(fwd.clone().multiplyScalar(-0.15 - R * 0.5)).add(right.clone().multiplyScalar(0.15)), right.clone().add(fwd.clone().multiplyScalar(0.35)));
    grip(B, 'Left', 0.85, 0.7);
    grip(B, 'Right', 1.0, 0.9);
    this.recv = Math.max(0, this.recv - dt * 2);
    const led = this.radio.userData.led.material;
    led.emissive.set(this.talk > 0.5 ? 0xff2a10 : 0x30ff60);
    led.emissiveIntensity = Math.max(this.talk, this.recv) * 4;
    this.torch.userData.lens.material.emissiveIntensity = torchLevel * 6;
  }
}
