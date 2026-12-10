// Builds public/assets/models/hands.json from the MakeHuman base mesh (CC0).
//
//   node tools/build-hands.mjs <path to makehuman/data>
//
// Each hand is cut out of MakeHuman's body mesh with its skin weights. Every vertex is stored
// relative to the MakeHuman bones that move it (along the bone, and across it in the palm's frame),
// so the game can rebuild the hand on any rig's finger joints and skin it to the matching bones.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const data = process.argv[2];
if (!data) throw new Error('usage: node tools/build-hands.mjs <makehuman/data>');
const out = new URL('../public/assets/models/hands.json', import.meta.url);

// ---- mesh ----
const V = [];
const faces = [];
let group = '';
for (const line of readFileSync(join(data, '3dobjs/base.obj'), 'utf8').split('\n')) {
  if (line.startsWith('v ')) V.push(line.split(/\s+/).slice(1, 4).map(Number));
  else if (line.startsWith('g ')) group = line.slice(2).trim();
  else if (line.startsWith('f ') && group === 'body') faces.push(line.split(/\s+/).slice(1).filter(Boolean).map((t) => parseInt(t, 10) - 1));
}
const skel = JSON.parse(readFileSync(join(data, 'rigs/default.mhskel'), 'utf8'));
const weights = JSON.parse(readFileSync(join(data, 'rigs/default_weights.mhw'), 'utf8')).weights;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a);
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const norm = (a) => scale(a, 1 / len(a));
const joint = (name) => {
  const ids = skel.joints[name];
  const p = [0, 0, 0];
  for (const i of ids) for (let k = 0; k < 3; k++) p[k] += V[i][k] / ids.length;
  return p;
};
const head = (b) => joint(skel.bones[b].head);
const tail = (b) => joint(skel.bones[b].tail);

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];

function buildSide(mh, mx) {
  // mh: 'L' | 'R' (MakeHuman suffix), mx: 'Left' | 'Right' (Mixamo prefix)
  const B = (n) => `${n}.${mh}`;
  const M = (n) => `${mx}${n}`;
  // Bone specs: a pair of points on the MakeHuman hand, the same pair on a Mixamo hand, and the
  // Mixamo bone the skin follows.
  const specs = [];
  const add = (mhBone, p0, p1, a, b, skin) => specs.push({ mhBone, p0, p1, a, b, skin });
  // The lower forearm comes too, so the cut edge sits well inside the sleeve.
  const fa0 = head(B('lowerarm01'));
  const fa1 = tail(B('lowerarm02'));
  add(B('lowerarm01'), fa0, fa1, M('ForeArm'), M('Hand'), M('ForeArm'));
  add(B('lowerarm02'), fa0, fa1, M('ForeArm'), M('Hand'), M('ForeArm'));
  add(B('wrist'), head(B('wrist')), head(B('finger3-1')), M('Hand'), M('HandMiddle1'), M('Hand'));
  for (let k = 1; k <= 4; k++) add(B(`metacarpal${k}`), head(B(`metacarpal${k}`)), head(B(`finger${k + 1}-1`)), M('Hand'), M(`Hand${FINGERS[k]}1`), M('Hand'));
  for (let f = 1; f <= 5; f++)
    for (let n = 1; n <= 3; n++) {
      const b = B(`finger${f}-${n}`);
      add(b, head(b), tail(b), M(`Hand${FINGERS[f - 1]}${n}`), M(`Hand${FINGERS[f - 1]}${n + 1}`), M(`Hand${FINGERS[f - 1]}${n}`));
    }
  const byBone = new Map(specs.map((s, i) => [s.mhBone, i]));

  // Palm frame and hand size on the MakeHuman side.
  const wrist = head(B('wrist'));
  const palmN = norm(cross(sub(head(B('finger2-1')), wrist), sub(head(B('finger5-1')), wrist)));
  const size = len(sub(head(B('finger3-1')), wrist));

  // Per-vertex hand weights.
  const vw = new Map();
  for (const s of specs)
    for (const [vi, w] of weights[s.mhBone] || []) {
      if (!vw.has(vi)) vw.set(vi, []);
      vw.get(vi).push([byBone.get(s.mhBone), w]);
    }
  const weightOf = (vi, pred) => (vw.get(vi) || []).reduce((a, [si, w]) => a + (pred(specs[si].mhBone) ? w : 0), 0);
  // Keep the hand and the wrist half of the forearm (anything not mostly on the upper forearm).
  const keepV = (vi) => weightOf(vi, (b) => b !== B('lowerarm01')) >= 0.5;

  const index = new Map();
  const verts = [];
  const tris = [];
  const vid = (vi) => {
    if (index.has(vi)) return index.get(vi);
    const inf = vw.get(vi).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = inf.reduce((a, [, w]) => a + w, 0);
    const p = V[vi];
    const rec = inf.map(([si, w]) => {
      const s = specs[si];
      const L = len(sub(s.p1, s.p0));
      const y = norm(sub(s.p1, s.p0));
      const z = norm(sub(palmN, scale(y, dot(palmN, y))));
      const x = cross(y, z);
      const d = sub(p, s.p0);
      const r = (v) => Math.round(v * 10000) / 10000;
      return [si, r(w / total), r(dot(d, x) / size), r(dot(d, y) / L), r(dot(d, z) / size)];
    });
    index.set(vi, verts.length);
    verts.push(rec);
    return verts.length - 1;
  };
  for (const f of faces) {
    if (!f.every(keepV)) continue;
    const ids = f.map(vid);
    for (let k = 1; k + 1 < ids.length; k++) tris.push(ids[0], ids[k], ids[k + 1]);
  }
  return { specs: specs.map(({ a, b, skin }) => ({ a, b, skin })), verts, tris };
}

const hands = {
  source: 'MakeHuman base mesh and default skeleton weights (CC0 1.0), makehumancommunity/makehuman',
  frame: 'local = [across palm, along bone, palm normal]; across/normal in hand lengths (wrist to middle knuckle), along in bone lengths',
  Left: buildSide('L', 'Left'),
  Right: buildSide('R', 'Right'),
};
writeFileSync(out, JSON.stringify(hands));
for (const s of ['Left', 'Right']) console.log(s, hands[s].verts.length, 'verts', hands[s].tris.length / 3, 'tris');
