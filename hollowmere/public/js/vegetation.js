// Trees and leaves: alpha-tested cards with painted needles and leaves, instanced, swaying in the wind.
//
// Firs are a tapered trunk, a dark inner core for density, and whorls of drooping branch cards
// (one horizontal spray per branch, plus a crossing card on every other one so they hold up from the
// side). Bushes keep their lumpy core and get a shell of leaf cards, so their outline breaks up.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvas } from './textures.js';

const wind = { uTime: { value: 0 }, uGust: { value: 1 } };
export function tickVegetation(t, gust = 1) {
  wind.uTime.value = t;
  wind.uGust.value = gust;
}

function rng(seed) {
  let s = (seed * 9301 + 49297) % 233280 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// ---------- textures ----------

let needleTex = null;
/** A fir spray: a stem running left to right, twigs off it, short needles off the twigs. */
export function needleTexture() {
  if (needleTex) return needleTex;
  const W = 512;
  const H = 256;
  const cv = canvas(W, H);
  const c = cv.getContext('2d');
  const r = rng(11);
  const stemY = (x) => H / 2 + Math.sin(x / W * 3) * 6;
  // A soft fill underneath keeps the card's coverage when the texture is far away (small mips).
  const fill = c.createLinearGradient(0, 0, W, 0);
  fill.addColorStop(0, 'rgba(22,40,24,0.0)');
  fill.addColorStop(0.08, 'rgba(24,42,26,0.9)');
  fill.addColorStop(0.9, 'rgba(24,42,26,0.9)');
  fill.addColorStop(1, 'rgba(22,40,24,0.0)');
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(0, H / 2 - 14);
  c.quadraticCurveTo(W * 0.42, H * 0.0, W, H / 2);
  c.quadraticCurveTo(W * 0.42, H * 1.0, 0, H / 2 + 14);
  c.closePath();
  c.fill();
  const needle = (x, y, a, len, col) => {
    c.strokeStyle = col;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    c.stroke();
  };
  const greens = (k) => {
    const h = 95 + r() * 30;
    const l = 14 + r() * 16 + k * 6;
    return `hsl(${h}, ${30 + r() * 25}%, ${l}%)`;
  };
  // Twigs, spreading forward off the stem, shorter towards the tip.
  for (let x = 10; x < W - 20; x += 13 + r() * 8) {
    const tipK = 1 - x / W;
    for (const side of [-1, 1]) {
      const len = (40 + r() * 50) * (0.35 + tipK * 0.75);
      const a = side * (0.75 + r() * 0.35);
      const sx = x;
      const sy = stemY(x);
      const ex = sx + Math.cos(a) * len;
      const ey = sy + Math.sin(a) * len;
      c.lineWidth = 1.6;
      c.strokeStyle = '#3a2a1a';
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(ex, ey);
      c.stroke();
      // needles along the twig
      c.lineWidth = 1.5;
      const n = Math.floor(len / 2.4);
      for (let k = 0; k < n; k++) {
        const t = k / n;
        const px = sx + (ex - sx) * t;
        const py = sy + (ey - sy) * t;
        const nl = 6 + r() * 7;
        needle(px, py, a - 0.9 - r() * 0.3, nl, greens(r() < 0.3 ? 1 : 0));
        needle(px, py, a + 0.9 + r() * 0.3, nl, greens(r() < 0.3 ? 1 : 0));
      }
    }
  }
  // The stem itself, and needles on it.
  c.lineWidth = 3;
  c.strokeStyle = '#3d2b1b';
  c.beginPath();
  c.moveTo(0, stemY(0));
  for (let x = 0; x <= W; x += 16) c.lineTo(x, stemY(x));
  c.stroke();
  c.lineWidth = 1.5;
  for (let x = 0; x < W; x += 2.2) {
    needle(x, stemY(x), -1.2 - r() * 0.5, 7 + r() * 6, greens(1));
    needle(x, stemY(x), 1.2 + r() * 0.5, 7 + r() * 6, greens(0));
  }
  needleTex = new THREE.CanvasTexture(cv);
  needleTex.colorSpace = THREE.SRGBColorSpace;
  needleTex.anisotropy = 4;
  return needleTex;
}

let leafTex = null;
/** A cluster of small rounded leaves for bushes, hedges and the conservatory plants. */
export function leafTexture() {
  if (leafTex) return leafTex;
  const S = 256;
  const cv = canvas(S, S);
  const c = cv.getContext('2d');
  const r = rng(5);
  c.fillStyle = 'rgba(30,44,24,0.6)';
  c.beginPath();
  c.arc(S / 2, S / 2, S * 0.36, 0, Math.PI * 2);
  c.fill();
  for (let i = 0; i < 46; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * S * 0.38;
    const x = S / 2 + Math.cos(a) * d;
    const y = S / 2 + Math.sin(a) * d;
    const len = 20 + r() * 18;
    const rot = a + (r() - 0.5) * 1.2;
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    const l = 18 + r() * 22;
    const g = c.createLinearGradient(0, -len / 3, 0, len / 3);
    g.addColorStop(0, `hsl(${80 + r() * 30}, 28%, ${l + 6}%)`);
    g.addColorStop(1, `hsl(${90 + r() * 25}, 32%, ${l - 5}%)`);
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(len / 2, 0, len / 2, len / 4.2, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(20,35,15,0.5)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(1, 0);
    c.lineTo(len - 2, 0);
    c.stroke();
    c.restore();
  }
  leafTex = new THREE.CanvasTexture(cv);
  leafTex.colorSpace = THREE.SRGBColorSpace;
  leafTex.anisotropy = 4;
  return leafTex;
}

let barkTex = null;
function barkTexture() {
  if (barkTex) return barkTex;
  const cv = canvas(128, 256);
  const c = cv.getContext('2d');
  const r = rng(3);
  c.fillStyle = '#2b2018';
  c.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 160; i++) {
    c.fillStyle = `rgba(${r() < 0.5 ? '15,10,8' : '70,55,40'},${0.2 + r() * 0.4})`;
    const x = r() * 128;
    c.fillRect(x, r() * 256, 2 + r() * 5, 10 + r() * 40);
  }
  barkTex = new THREE.CanvasTexture(cv);
  barkTex.colorSpace = THREE.SRGBColorSpace;
  barkTex.wrapS = barkTex.wrapT = THREE.RepeatWrapping;
  return barkTex;
}

// ---------- wind ----------

/** Sway the whole tree from the ground up, and flutter the branch tips (uv.x runs from trunk to tip). */
function addWind(mat, { sway = 1, flutter = 1 } = {}) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind.uTime;
    shader.uniforms.uGust = wind.uGust;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uGust;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = instanceMatrix[3].xyz;
          #endif
          vec4 wp = modelMatrix * vec4(ip, 1.0);
          float ph = wp.x * 0.11 + wp.z * 0.07;
          float h = max(position.y, 0.0);
          float s = (sin(uTime * 0.9 + ph) * 0.6 + sin(uTime * 2.1 + ph * 1.7) * 0.25) * uGust;
          transformed.x += s * ${(0.0022 * sway).toFixed(5)} * h * h;
          transformed.z += s * ${(0.0014 * sway).toFixed(5)} * h * h;
          #ifdef USE_UV
            float tip = uv.x * uv.x;
            transformed.y += sin(uTime * 3.1 + ph * 3.0 + position.y * 1.7 + position.x) * ${(0.05 * flutter).toFixed(4)} * tip * uGust;
          #endif
        }`,
      );
  };
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      'diffuseColor.a = clamp(diffuseColor.a * (1.0 + clamp((1.0 / gl_FragCoord.w) * 0.035, 0.0, 1.4)), 0.0, 1.0);\n#include <alphatest_fragment>',
    );
  };
  mat.customProgramCacheKey = () => `wind${sway}_${flutter}`;
  return mat;
}

function windDistance(map, alphaTest, opts) {
  return addWind(new THREE.MeshDistanceMaterial({ map, alphaTest, side: THREE.DoubleSide }), opts);
}

function windDepth(map, alphaTest, opts) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest, side: THREE.DoubleSide });
  return addWind(m, opts);
}

// ---------- fir trees ----------

/** One fir, about 14 m tall: { trunk, core, branches } geometries in metres, base at the origin. */
function firGeometries(seed = 1) {
  const r = rng(seed);
  const H = 14;
  const trunk = new THREE.CylinderGeometry(0.03, 0.3, H, 8, 4, true);
  trunk.translate(0, H / 2, 0);
  const tuv = trunk.attributes.uv;
  for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getX(i) * 2, tuv.getY(i) * 6);
  // A dark core inside the crown hides the gaps between branches.
  const core = new THREE.ConeGeometry(1.5, H - 3.2, 10, 1, true);
  core.translate(0, 2.9 + (H - 3.2) / 2, 0);
  core.deleteAttribute('uv');

  const cards = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  let az = r() * 6;
  let k = 0;
  for (let y = 2.0; y < H - 0.4; y += 0.62 + r() * 0.14) {
    const per = y > H - 3 ? 3 : 5;
    for (let b = 0; b < per; b++) {
      az += golden + (r() - 0.5) * 0.3;
      const L = Math.max(0.5, (H - y) * 0.34 + 0.35) * (0.85 + r() * 0.3);
      const w = L * 0.62;
      const yy = y + (r() - 0.5) * 0.25;
      const droop = 0.25 + r() * 0.2;
      for (const cross of k++ % 2 ? [0, 1] : [0]) {
        const seg = 3;
        const g = new THREE.PlaneGeometry(1, 1, seg, 1);
        const p = g.attributes.position;
        const n = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) {
          const t = p.getX(i) + 0.5; // 0 at trunk, 1 at tip
          const v = p.getY(i); // -0.5..0.5 across
          const along = t * L;
          const across = v * w * (0.45 + 0.55 * Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5));
          const lift = L * (0.12 * t - droop * t * t);
          // Horizontal spray, or a vertical one for the crossing card.
          const lx = along;
          const ly = cross ? lift + across * 0.6 : lift + across * 0.12;
          const lz = cross ? across * 0.25 : across;
          const ca = Math.cos(az);
          const sa = Math.sin(az);
          p.setXYZ(i, lx * ca - lz * sa, yy + ly, lx * sa + lz * ca);
          // Normals point out from the trunk and up: the crown lights like a soft cone.
          const nx = ca * 0.7;
          const nz = sa * 0.7;
          const ny = 0.7;
          const nl = Math.hypot(nx, ny, nz);
          n.set([nx / nl, ny / nl, nz / nl], i * 3);
        }
        g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
        cards.push(g);
      }
    }
  }
  const branches = mergeGeometries(cards);
  return { trunk, core, branches };
}

/**
 * A forest of instanced firs. spots: [{ x, z, s, w, shadow }] where s scales the 14 m tree and
 * w widens it. Trees with shadow set cast shadows (keep those to the ones near the house).
 */
export function forest(spots) {
  const geo = [firGeometries(1), firGeometries(7)];
  const tex = needleTexture();
  const branchMat = addWind(new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.9, color: 0xd4dccb }), { sway: 1, flutter: 1 });
  const coreMat = addWind(new THREE.MeshStandardMaterial({ color: 0x0f1a10, roughness: 1, side: THREE.DoubleSide }), { sway: 1, flutter: 0 });
  const trunkMat = addWind(new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 1, color: 0x9a8a7a }), { sway: 1, flutter: 0 });
  const depth = windDepth(tex, 0.38, { sway: 1, flutter: 1 });
  const dist = windDistance(tex, 0.38, { sway: 1, flutter: 1 });
  const group = new THREE.Group();
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  const r = rng(21);
  for (const s of spots) s.rot ??= r() * 6.28;
  for (const shadow of [true, false]) {
    for (let v = 0; v < geo.length; v++) {
      const list = spots.filter((s, i) => !!s.shadow === shadow && i % geo.length === v);
      if (!list.length) continue;
      const parts = [
        [geo[v].trunk, trunkMat],
        [geo[v].core, coreMat],
        [geo[v].branches, branchMat],
      ];
      for (const [g, mat] of parts) {
        const im = new THREE.InstancedMesh(g, mat, list.length);
        list.forEach((s, i) => {
          q.setFromAxisAngle(up, s.rot);
          m4.compose(new THREE.Vector3(s.x, s.y ?? -0.05, s.z), q, new THREE.Vector3(s.s * (s.w ?? 1), s.s, s.s * (s.w ?? 1)));
          im.setMatrixAt(i, m4);
          if (mat === branchMat) {
            tint.setHSL(0.27 + r() * 0.06, 0.25 + r() * 0.2, 0.62 + r() * 0.18);
            im.setColorAt(i, tint);
          }
        });
        im.castShadow = shadow && mat !== coreMat;
        im.receiveShadow = mat !== coreMat;
        if (mat === branchMat) {
          im.customDepthMaterial = depth;
          im.customDistanceMaterial = dist;
        }
        im.computeBoundingSphere();
        group.add(im);
      }
    }
  }
  return group;
}

// ---------- leaf shells for bushes ----------

let leafMat = null;
let leafDepth = null;
let leafDist = null;
export function leafMaterial() {
  if (leafMat) return leafMat;
  const tex = leafTexture();
  leafMat = addWind(new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, color: 0xcfd6c2 }), { sway: 0.4, flutter: 0.35 });
  leafDepth = windDepth(tex, 0.45, { sway: 0.4, flutter: 0.35 });
  leafDist = windDistance(tex, 0.45, { sway: 0.4, flutter: 0.35 });
  return leafMat;
}
export function leafDepthMaterial() {
  leafMaterial();
  return leafDepth;
}
export function leafDistanceMaterial() {
  leafMaterial();
  return leafDist;
}

const shellCache = new Map();
/** Leaf cards scattered over a sphere of radius r, with normals pointing outwards. */
export function leafShellGeometry(r, seed = 1) {
  const key = `${r.toFixed(2)}_${seed}`;
  if (shellCache.has(key)) return shellCache.get(key);
  const rand = rng(seed + 100);
  const count = Math.round(THREE.MathUtils.clamp(70 * r * r, 18, 150));
  const cards = [];
  const v = new THREE.Vector3();
  const o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    // Even-ish spread over the sphere (Fibonacci), jittered; fewer on the underside.
    const y = 1 - ((i + 0.5) / count) * 1.7;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * 2.39996 + rand() * 0.5;
    v.set(Math.cos(a) * rad, y, Math.sin(a) * rad).normalize();
    const size = r * (0.55 + rand() * 0.35);
    const g = new THREE.PlaneGeometry(size, size);
    o.position.copy(v).multiplyScalar(r * (0.82 + rand() * 0.22));
    o.lookAt(v.clone().multiplyScalar(r * 3));
    o.rotateZ(rand() * 6.28);
    o.rotateX((rand() - 0.5) * 0.9);
    o.updateMatrix();
    g.applyMatrix4(o.matrix);
    const n = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < g.attributes.position.count; k++) {
      const pv = new THREE.Vector3().fromBufferAttribute(g.attributes.position, k).normalize();
      n.set([pv.x, pv.y * 0.8 + 0.2, pv.z], k * 3);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    cards.push(g);
  }
  const merged = mergeGeometries(cards);
  shellCache.set(key, merged);
  return merged;
}

// ---------- grass ----------

/** One clump: a tuft of tapered, curving blades, roots spread over a small disc. Normals lean up so
 * the tuft is lit like the lawn it stands in, whichever side you see it from. */
function grassClump(seed, blades = 11) {
  const r = rng(seed);
  const pos = [];
  const nor = [];
  const col = [];
  const uv = [];
  const idx = [];
  const SEG = 3;
  for (let b = 0; b < blades; b++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.13;
    const bx = Math.cos(a) * d;
    const bz = Math.sin(a) * d;
    const h = 0.14 + r() * 0.3;
    const w = 0.011 + r() * 0.01;
    const face = r() * Math.PI; // the blade's flat side
    const fx = Math.cos(face);
    const fz = Math.sin(face);
    const lean = a + (r() - 0.5) * 1.2; // blades lean outward, roughly
    const bend = 0.25 + r() * 0.45;
    const shade = 0.75 + r() * 0.35;
    const dry = r() < 0.18; // a few straw-coloured blades
    const base = pos.length / 3;
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG;
      const off = bend * t * t * h;
      const cx = bx + Math.cos(lean) * off;
      const cz = bz + Math.sin(lean) * off;
      const y = h * t * (1 - bend * 0.25 * t);
      const hw = w * (1 - t * 0.75); // blunt tips: needle-thin ones shimmer
      for (const sd of [-1, 1]) {
        pos.push(cx + fx * hw * sd, y, cz + fz * hw * sd);
        // Mostly up, a little toward the blade's face: soft, two-sided lighting.
        nor.push(-fz * 0.35, 1, fx * 0.35);
        // Linear colours: dark at the root, a deep green toward the tip.
        const g = (0.3 + t * 0.7) * shade;
        if (dry) col.push(0.2 * g, 0.15 * g, 0.06 * g);
        else col.push(0.055 * g, 0.105 * g, 0.03 * g);
        uv.push(t, sd > 0 ? 1 : 0);
      }
      if (s < SEG) {
        const i = base + s * 2;
        idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.normalizeNormals();
  return g;
}

let grassMat = null;
function grassMaterial() {
  if (grassMat) return grassMat;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.35, side: THREE.DoubleSide });
  addWind(m, { sway: 160, flutter: 0 });
  const withWind = m.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    withWind(shader, r);
    // Keep the up-leaning normal on both faces (three flips it for back faces).
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );');
  };
  m.customProgramCacheKey = () => 'grass';
  grassMat = m;
  return m;
}

/**
 * Instanced grass over a rectangle, in cells so off-screen patches are culled.
 * `keep(x, z)` returns false where grass must not grow (paths, beds, walls).
 */
export function meadow({ x0, x1, z0, z1, density = 8, cell = 8, keep = () => true, seed = 7 }) {
  const group = new THREE.Group();
  group.name = 'grass';
  const variants = [grassClump(seed), grassClump(seed + 1), grassClump(seed + 2, 9)];
  const mat = grassMaterial();
  const r = rng(seed * 13 + 5);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  let k = 0;
  for (let cx = x0; cx < x1; cx += cell)
    for (let cz = z0; cz < z1; cz += cell) {
      // One draw per cell: a single tuft shape, varied by turn and scale, so cells stay cheap
      // and patches off screen are culled.
      const w = Math.min(cell, x1 - cx);
      const d = Math.min(cell, z1 - cz);
      const n = Math.round(w * d * density);
      const list = [];
      for (let i = 0; i < n; i++) {
        const x = cx + r() * w;
        const z = cz + r() * d;
        const v = keep(x, z);
        if (!v) continue;
        // Shorter grass where it is trodden (keep returns a vigour from 0 to 1 there).
        const s = (0.7 + r() * 0.6) * (v === true ? 1 : 0.55 + 0.45 * v);
        q.setFromAxisAngle(up, r() * Math.PI * 2);
        m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * (0.8 + r() * 0.4), s));
        list.push(m4.clone());
      }
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(variants[k++ % variants.length], mat, list.length);
      list.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.receiveShadow = true;
      im.castShadow = false;
      im.userData.dynamic = true; // never merged into the static batches
      im.computeBoundingSphere();
      group.add(im);
    }
  return group;
}
