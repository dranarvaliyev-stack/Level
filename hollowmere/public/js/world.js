// The house: rooms, fittings, lights, weather and the night outside.
//
// Layout (metres, +y up). Mira's wing is on the ground floor, Theo's is the cellar below.
//   Study        x[-24.4,-16.4] z[-5,5]  y 0      (Mira starts here)
//   Library      x[-16,-2]      z[-7,7]  y 0
//   Conservatory x[-1.6,12]     z[-7,7]  y 0      (glass; where they meet)
//   Boiler room  x[-1.6,12]     z[-7,7]  y -4.2   (under the conservatory)
//   Workshop     x[12.4,24]     z[-6,6]  y -4.2
//   Store room   x[24.4,32]     z[-5,5]  y -4.2   (Theo starts here)

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as P from './props.js';
import { repeatSet, canvas } from './textures.js';
import { paintingCanvas, photoCanvas } from './docs.js';
import { forest, meadow, tickVegetation } from './vegetation.js';
import { skyMaterial, fireMaterial, shaftMaterial, rainMaterial, dustMaterial, emberMaterial } from './shaders.js';

export const T = 0.2; // wall thickness
export const CELLAR_Y = -4.2;
export const MOON_DIR = new THREE.Vector3(-0.55, 0.62, 0.56).normalize();

export const ROOMS = {
  study: { x0: -24.4, x1: -16.4, z0: -5, z1: 5, y: 0, h: 3.4, zone: 'mira', surface: 'wood' },
  library: { x0: -16, x1: -2, z0: -7, z1: 7, y: 0, h: 4.4, zone: 'mira', surface: 'wood' },
  conservatory: { x0: -1.6, x1: 12, z0: -7, z1: 7, y: 0, h: 5.2, zone: 'cons', surface: 'stone' },
  boiler: { x0: -1.6, x1: 12, z0: -7, z1: 7, y: CELLAR_Y, h: 3.2, zone: 'theo', surface: 'stone' },
  workshop: { x0: 12.4, x1: 24, z0: -6, z1: 6, y: CELLAR_Y, h: 3.2, zone: 'theo', surface: 'stone' },
  store: { x0: 24.4, x1: 32, z0: -5, z1: 5, y: CELLAR_Y, h: 3.2, zone: 'theo', surface: 'stone' },
};

// The cellar stair rises west from x=10.4 (floor) to x=3.4 (conservatory floor).
export const STAIR = { x0: 3.4, x1: 10.4, z0: 4.9, z1: 6.9, yTop: 0, yBottom: CELLAR_Y };
export const HOLE = { x0: 3.4, x1: 9.0, z0: 4.8, z1: 7 };

export const SPAWNS = {
  mira: { pos: new THREE.Vector3(-22.6, 0, 2.6), yaw: -Math.PI * 0.62 },
  theo: { pos: new THREE.Vector3(30.6, CELLAR_Y, 3.2), yaw: Math.PI * 0.6 },
};

/** Give a BoxGeometry UVs in metres / tile so textures keep their scale on any size. */
export function uvBox(w, h, d, tile = 1) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++)
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
    }
  return g;
}

function uvPlane(w, h, tile = 1, ox = 0, oy = 0) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile + ox, (uv.getY(i) * h) / tile + oy);
  return g;
}

function std(opts) {
  const m = new THREE.MeshStandardMaterial(opts);
  m.shadowSide = THREE.DoubleSide;
  return m;
}

export function makeMaterials(lib) {
  const s = (set, extra = {}) => std({ map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, roughness: 1, ...extra });
  const M = {};
  M.floorStudy = s(lib.floorWood, { roughness: 0.85, envMapIntensity: 0.7 });
  M.floorLibrary = s(lib.floorWoodDark, { roughness: 0.8, envMapIntensity: 0.7 });
  M.wallStudy = s(lib.wallStudy, { roughness: 0.9 });
  M.wallLibrary = s(lib.wallLibrary, { roughness: 0.9 });
  M.wainscot = s(lib.wainscot, { roughness: 0.75, envMapIntensity: 0.6 });
  M.ceiling = s(lib.plaster, { roughness: 0.95 });
  M.brick = s(lib.brick, { roughness: 0.95 });
  M.stone = s(lib.stone, { roughness: 1 });
  M.concrete = s(lib.concrete, { roughness: 0.95 });
  // Rugs lie a few millimetres over the floor: pull them forward in depth as well, so the two
  // never fight (that shows as a shimmering carpet on GPUs with less depth precision).
  const flat = { roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
  M.rug = s(lib.rug, flat);
  M.rug2 = s(lib.rug2, flat);
  M.copper = std({ map: lib.copper.map, roughnessMap: lib.copper.roughnessMap, metalness: 1, roughness: 1 });
  M.brass = std({ map: lib.brass.map, roughnessMap: lib.brass.roughnessMap, metalness: 1, roughness: 1 });
  M.iron = std({ map: lib.iron.map, roughnessMap: lib.iron.roughnessMap, metalness: 0.85, roughness: 1 });
  M.boilerIron = std({ map: lib.iron.map, roughnessMap: lib.iron.roughnessMap, metalness: 0.7, roughness: 1, color: 0x6a5a4e });
  M.gilt = std({ color: 0xb38a3e, metalness: 1, roughness: 0.35 });
  M.wood = s(lib.floorWoodDark, { roughness: 0.6, color: 0xb08a70 });
  M.woodDark = std({ color: 0x24160c, roughness: 0.8 });
  M.woodRed = s(lib.floorWood, { color: 0x8a4a30, roughness: 0.45, envMapIntensity: 0.9 });
  M.woodLight = s(lib.floorWood, { color: 0xc9a080, roughness: 0.8 });
  M.crate = s(lib.floorWood, { color: 0xb09070, roughness: 0.9 });
  M.barrel = s(lib.floorWoodDark, { color: 0xc09a7a, roughness: 0.8 });
  M.leather = s(lib.leather, { roughness: 0.55 });
  M.leatherTop = std({ color: 0x1f3a2a, roughness: 0.6 });
  M.fabricBlue = s(lib.fabricBlue, { roughness: 1 });
  M.fabricGreen = s(lib.fabricGreen, { roughness: 1 });
  M.velvet = s(lib.velvet, { roughness: 0.9 });
  M.marble = std({ color: 0xd9d2c4, roughness: 0.25, metalness: 0 });
  M.sootBrick = s(lib.brick, { color: 0x3a3030, roughness: 1 });
  M.chimney = s(lib.wallLibrary, { roughness: 0.9 });
  M.log = std({ color: 0x2a1a10, roughness: 1 });
  M.embers = std({ color: 0x000000, emissive: 0xff5a18, emissiveIntensity: 2.2 });
  M.black = std({ color: 0x0c0c0c, roughness: 0.6 });
  M.bakelite = std({ color: 0x2a1a10, roughness: 0.35 });
  M.cream = std({ color: 0xe8dcc0, roughness: 0.5 });
  M.reel = std({ color: 0x1a1a1a, roughness: 0.3, metalness: 0.3 });
  M.glass = std({ color: 0x0a1016, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.18, envMapIntensity: 2 });
  M.glass.shadowSide = null;
  M.jarGlass = std({ color: 0x9fb5a6, roughness: 0.1, transparent: true, opacity: 0.35 });
  M.preserveA = std({ color: 0x7a1e1e, roughness: 0.4 });
  M.preserveB = std({ color: 0xb87a1e, roughness: 0.4 });
  M.tin = std({ color: 0x8a8070, metalness: 0.8, roughness: 0.5 });
  M.cardboard = std({ color: 0x8a6a48, roughness: 1 });
  M.sheet = std({ color: 0x9d968a, roughness: 0.95, side: THREE.DoubleSide });
  M.terracotta = std({ color: 0x9a4a2e, roughness: 0.9 });
  M.leaf = std({ color: 0x2f5a2a, roughness: 0.7, side: THREE.DoubleSide });
  M.foliage = std({ normalMap: lib.grass.normalMap, normalScale: new THREE.Vector2(1.6, 1.6), color: 0x2a4422, vertexColors: true, roughness: 0.85 });
  M.wax = std({ color: 0xefe6cf, roughness: 0.5, emissive: 0x3a2a10, emissiveIntensity: 0.3 });
  M.flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.65, 0.25).multiplyScalar(4) });
  M.bulb = std({ color: 0x222222, emissive: 0xffc27a, emissiveIntensity: 0 });
  M.shade = std({ color: 0xe6d2a8, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffb060, emissiveIntensity: 0 });
  M.greenGlass = std({ color: 0x1d5a34, roughness: 0.15, metalness: 0.1, side: THREE.DoubleSide, emissive: 0x0f3a1e, emissiveIntensity: 0 });
  M.enamel = std({ color: 0x2c4a3c, roughness: 0.4, side: THREE.DoubleSide });
  M.grille = std({ color: 0x5a4a30, roughness: 1 });
  M.dial = std({ color: 0xe8d8a8, emissive: 0xffa040, emissiveIntensity: 0.0 });
  M.globe = std({ color: 0xb8a070, roughness: 0.4 });
  M.ledOff = std({ color: 0x401010, emissive: 0xff2010, emissiveIntensity: 0 });
  M.paper = std({ color: 0xe8dcc0, roughness: 0.9 });
  M.red = std({ color: 0x8a1f1a, roughness: 0.4 });
  M.blue = std({ color: 0x1f3f7a, roughness: 0.4 });
  M.green = std({ color: 0x1f6a2f, roughness: 0.4 });
  return M;
}

export class World {
  constructor(scene, lib, quality) {
    this.scene = scene;
    this.lib = lib;
    this.q = quality;
    this.M = makeMaterials(lib);
    this.zones = { mira: new THREE.Group(), theo: new THREE.Group(), cons: new THREE.Group(), outside: new THREE.Group() };
    for (const [k, g] of Object.entries(this.zones)) {
      g.name = k;
      scene.add(g);
    }
    this.colliders = [];
    this.floors = [];
    this.ramps = [];
    this.doors = {};
    this.anchors = {};
    this.powered = []; // { light, on }
    this.flickers = []; // { light, base, speed }
    this.flames = [];
    this.shaders = []; // materials with uTime
    this.animated = []; // fn(dt, t)
    this.shadowLights = []; // point lights with shadows, refreshed in turn
    this.frame = 0;
    this.power = 0;
    this.powerTarget = 0;
    this.flash = 0;
    this.nextLightning = 6;
    this.lightning = null;
  }

  add(zone, obj, x = 0, y = 0, z = 0, ry = 0) {
    obj.position.set(x, y, z);
    obj.rotation.y = ry;
    this.zones[zone].add(obj);
    return obj;
  }

  collider(x0, x1, z0, z1, y0 = -10, y1 = 10, tag) {
    const c = { minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY: y0, maxY: y1, enabled: true, tag };
    this.colliders.push(c);
    return c;
  }

  /** A collider for a footprint w x d centred at (x,z), rotated by ry (multiples of 90deg). */
  footprint(x, z, w, d, ry = 0, y0 = -10, y1 = 10) {
    const r = Math.abs(Math.round(ry / (Math.PI / 2))) % 2;
    const hw = (r ? d : w) / 2;
    const hd = (r ? w : d) / 2;
    return this.collider(x - hw, x + hw, z - hd, z + hd, y0, y1);
  }

  floor(x0, x1, z0, z1, y, surface) {
    const f = { minX: x0, maxX: x1, minZ: z0, maxZ: z1, y, surface, enabled: true };
    this.floors.push(f);
    return f;
  }

  // ---------- structure ----------

  wall(zone, { axis, fixed, from, to, y, h, inward, openings = [], mat, tile = 1.4, wainscot = null, base = null, crown = true, outerMat = null }) {
    const segs = [];
    const ops = [...openings].sort((a, b) => a.at - b.at);
    let cur = from;
    for (const o of ops) {
      const a = o.at - o.w / 2;
      const b = o.at + o.w / 2;
      if (a > cur) segs.push({ a: cur, b: a, y0: 0, y1: h });
      if (o.bottom > 0) segs.push({ a, b, y0: 0, y1: o.bottom, under: true });
      if (o.top < h) segs.push({ a, b, y0: o.top, y1: h });
      cur = b;
    }
    if (cur < to) segs.push({ a: cur, b: to, y0: 0, y1: h });
    const perp = fixed - (inward * T) / 2;
    for (const s of segs) {
      const len = s.b - s.a;
      const hh = s.y1 - s.y0;
      const c = (s.a + s.b) / 2;
      const geo = uvBox(axis === 'x' ? len : T, hh, axis === 'x' ? T : len, tile);
      const m = P.mesh(geo, outerMat ? [mat, mat, mat, mat, mat, mat] : mat);
      if (axis === 'x') m.position.set(c, y + s.y0 + hh / 2, perp);
      else m.position.set(perp, y + s.y0 + hh / 2, c);
      this.zones[zone].add(m);
      if (s.y0 < 2) {
        if (axis === 'x') this.collider(s.a, s.b, perp - T / 2, perp + T / 2, y + s.y0 - 0.1, y + s.y1);
        else this.collider(perp - T / 2, perp + T / 2, s.a, s.b, y + s.y0 - 0.1, y + s.y1);
      }
      // Wainscot panelling and skirting on the inner face.
      if (wainscot && s.y0 === 0) {
        const wh = Math.min(1.0, s.y1);
        const geoW = uvBox(axis === 'x' ? len : 0.03, wh, axis === 'x' ? 0.03 : len, 1.0);
        const wm = P.mesh(geoW, wainscot);
        const off = fixed + inward * 0.015;
        if (axis === 'x') wm.position.set(c, y + wh / 2, off);
        else wm.position.set(off, y + wh / 2, c);
        this.zones[zone].add(wm);
        const rail = P.mesh(P.rbox(axis === 'x' ? len : 0.06, 0.05, axis === 'x' ? 0.06 : len, 0.01), this.M.wood);
        if (axis === 'x') rail.position.set(c, y + wh, fixed + inward * 0.03);
        else rail.position.set(fixed + inward * 0.03, y + wh, c);
        this.zones[zone].add(rail);
      }
      if (base && s.y0 === 0) {
        const sk = P.mesh(P.rbox(axis === 'x' ? len : 0.05, 0.16, axis === 'x' ? 0.05 : len, 0.01), base);
        if (axis === 'x') sk.position.set(c, y + 0.08, fixed + inward * 0.03);
        else sk.position.set(fixed + inward * 0.03, y + 0.08, c);
        this.zones[zone].add(sk);
      }
    }
    if (crown) {
      const len = to - from;
      const cr = P.mesh(P.rbox(axis === 'x' ? len : 0.1, 0.12, axis === 'x' ? 0.1 : len, 0.02), this.M.ceilingTrim || this.M.ceiling);
      const c = (from + to) / 2;
      if (axis === 'x') cr.position.set(c, y + h - 0.06, fixed + inward * 0.05);
      else cr.position.set(fixed + inward * 0.05, y + h - 0.06, c);
      cr.castShadow = false;
      this.zones[zone].add(cr);
    }
    // Casings around openings
    for (const o of ops) {
      if (o.noCasing) continue;
      const cm = o.casing || this.M.wood;
      const make = (w, hh, d, px, py, pz) => {
        const m = P.mesh(P.rbox(w, hh, d, 0.01), cm);
        m.position.set(px, py, pz);
        this.zones[zone].add(m);
      };
      const face = fixed + inward * 0.025;
      const top = Math.min(o.top, h);
      for (const sgn of [-1, 1]) {
        const along = o.at + sgn * (o.w / 2 + 0.05);
        const hh = top - o.bottom + 0.1;
        if (axis === 'x') make(0.1, hh, 0.05, along, y + o.bottom + hh / 2 - 0.05, face);
        else make(0.05, hh, 0.1, face, y + o.bottom + hh / 2 - 0.05, along);
      }
      if (axis === 'x') make(o.w + 0.3, 0.12, 0.06, o.at, y + top + 0.06, face);
      else make(0.06, 0.12, o.w + 0.3, face, y + top + 0.06, o.at);
      if (o.bottom > 0) {
        if (axis === 'x') make(o.w + 0.2, 0.05, 0.16, o.at, y + o.bottom, fixed + inward * 0.05);
        else make(0.16, 0.05, o.w + 0.2, fixed + inward * 0.05, y + o.bottom, o.at);
      }
      // Lintel/jamb faces inside the wall thickness
      const jambT = T * 2 + 0.02;
      const jambOff = fixed - inward * T;
      if (o.door) {
        for (const sgn of [-1, 1]) {
          const along = o.at + sgn * (o.w / 2 + 0.01);
          if (axis === 'x') make(0.02, top - o.bottom, jambT, along, y + (top + o.bottom) / 2, jambOff);
          else make(jambT, top - o.bottom, 0.02, jambOff, y + (top + o.bottom) / 2, along);
        }
        if (axis === 'x') make(o.w, 0.02, jambT, o.at, y + top, jambOff);
        else make(jambT, 0.02, o.w, jambOff, y + top, o.at);
      }
      // Neighbouring rooms stand 2T apart (two walls back to back). A doorway needs floor
      // across that gap, or there is nothing to stand on and nobody can walk through.
      if (o.door && o.bottom === 0) {
        const a = fixed + inward * 0.06;
        const b = fixed - inward * (T * 2 + 0.06);
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        const w = o.w + 0.04;
        if (axis === 'x') this.floor(o.at - w / 2, o.at + w / 2, lo, hi, y, 'wood');
        else this.floor(lo, hi, o.at - w / 2, o.at + w / 2, y, 'wood');
        const sill = P.mesh(P.rbox(axis === 'x' ? w : hi - lo, 0.03, axis === 'x' ? hi - lo : w, 0.008), o.sill || this.M.wood);
        sill.position.set(axis === 'x' ? o.at : (lo + hi) / 2, y + 0.006, axis === 'x' ? (lo + hi) / 2 : o.at);
        sill.castShadow = false;
        this.zones[zone].add(sill);
      }
    }
  }

  floorPlane(zone, x0, x1, z0, z1, y, mat, tile, surface) {
    const w = x1 - x0;
    const d = z1 - z0;
    const geo = uvPlane(w, d, tile);
    geo.rotateX(-Math.PI / 2);
    const m = P.mesh(geo, mat, (x0 + x1) / 2, y, (z0 + z1) / 2, { cast: false });
    m.castShadow = true;
    this.zones[zone].add(m);
    this.floor(x0, x1, z0, z1, y, surface);
    return m;
  }

  ceilingPlane(zone, x0, x1, z0, z1, y, mat, tile) {
    const w = x1 - x0;
    const d = z1 - z0;
    const geo = uvPlane(w, d, tile);
    geo.rotateX(Math.PI / 2);
    const m = P.mesh(geo, mat, (x0 + x1) / 2, y, (z0 + z1) / 2);
    // The ceiling itself casts no shadow: a lamp hanging under it sees it edge-on, and it
    // shadowed itself in blotchy crosses along the shadow cube's seams.
    m.castShadow = false;
    m.receiveShadow = true;
    this.zones[zone].add(m);
    // Light from above still has to be stopped, and a thin plane is too close to what hangs
    // under it (crown mouldings, tall shelves): within the moon's shadow bias, moonlight leaks
    // through as bright slivers. A shadow-only slab above it does both, unseen.
    if (!this.shadowSlabMat) this.shadowSlabMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), this.shadowSlabMat);
    slab.position.set((x0 + x1) / 2, y + 0.3, (z0 + z1) / 2);
    slab.castShadow = true;
    slab.receiveShadow = false;
    this.zones[zone].add(slab);
    return m;
  }

  /** Glass pane with a rain-streak overlay, inside an opening. */
  windowGlass(zone, axis, fixed, inward, at, bottom, top, w, y) {
    const g = new THREE.Group();
    const h = top - bottom;
    const glass = P.mesh(new THREE.PlaneGeometry(w, h), this.M.glass, 0, 0, 0, { cast: false, receive: false });
    g.add(glass);
    const streak = P.mesh(new THREE.PlaneGeometry(w, h), this.rainGlass, 0, 0, 0.005, { cast: false, receive: false });
    g.add(streak);
    // Mullions
    const fm = this.M.woodDark;
    const mull = (mw, mh, px, py) => g.add(P.mesh(P.rbox(mw, mh, 0.05, 0.005), fm, px, py, 0));
    mull(0.05, h, 0, 0);
    mull(w, 0.05, 0, 0);
    mull(w, 0.04, 0, h / 4);
    mull(w, 0.04, 0, -h / 4);
    const px = axis === 'x' ? at : fixed - (inward * T) / 2;
    const pz = axis === 'x' ? fixed - (inward * T) / 2 : at;
    g.position.set(px, y + bottom + h / 2, pz);
    // Face the room
    if (axis === 'x') g.rotation.y = inward > 0 ? 0 : Math.PI;
    else g.rotation.y = inward > 0 ? Math.PI / 2 : -Math.PI / 2;
    this.zones[zone].add(g);
    return g;
  }

  curtains(zone, axis, fixed, inward, at, w, y, top, mat) {
    for (const sgn of [-1, 1]) {
      const geo = new THREE.PlaneGeometry(0.55, top + 0.25, 12, 1);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 28) * 0.04);
      geo.computeVertexNormals();
      const m = P.mesh(geo, mat);
      m.material.side = THREE.DoubleSide;
      const along = at + sgn * (w / 2 + 0.2);
      const off = fixed + inward * 0.12;
      if (axis === 'x') {
        m.position.set(along, y + (top + 0.25) / 2, off);
      } else {
        m.position.set(off, y + (top + 0.25) / 2, along);
        m.rotation.y = Math.PI / 2;
      }
      this.zones[zone].add(m);
    }
    const rod = P.mesh(new THREE.CylinderGeometry(0.02, 0.02, w + 1.2, 8), this.M.brass);
    rod.rotation.z = Math.PI / 2;
    if (axis === 'x') rod.position.set(at, y + top + 0.22, fixed + inward * 0.14);
    else {
      rod.rotation.set(Math.PI / 2, 0, 0);
      rod.position.set(fixed + inward * 0.14, y + top + 0.22, at);
    }
    this.zones[zone].add(rod);
  }

  /** A beam of moonlight from a window: extrude the window rectangle along the moon direction. */
  lightShaft(zone, corners, dir, length, strength = 0.1) {
    const geo = new THREE.BufferGeometry();
    const pos = [];
    const uv = [];
    const idx = [];
    const far = corners.map((c) => c.clone().addScaledVector(dir, -length));
    for (let k = 0; k < 4; k++) {
      const a = corners[k];
      const b = corners[(k + 1) % 4];
      const fa = far[k];
      const fb = far[(k + 1) % 4];
      const base = pos.length / 3;
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, fb.x, fb.y, fb.z, fa.x, fa.y, fa.z);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mat = shaftMaterial(new THREE.Color(0.5, 0.6, 0.85), strength);
    this.shaders.push(mat);
    this.shaftMats = this.shaftMats || [];
    this.shaftMats.push(mat);
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 5;
    m.frustumCulled = false;
    this.zones[zone].add(m);
    return m;
  }

  windowShaft(zone, axis, fixed, at, y, bottom, top, w, length, strength) {
    const c = [];
    if (axis === 'x') {
      c.push(new THREE.Vector3(at - w / 2, y + bottom, fixed), new THREE.Vector3(at + w / 2, y + bottom, fixed), new THREE.Vector3(at + w / 2, y + top, fixed), new THREE.Vector3(at - w / 2, y + top, fixed));
    } else {
      c.push(new THREE.Vector3(fixed, y + bottom, at - w / 2), new THREE.Vector3(fixed, y + bottom, at + w / 2), new THREE.Vector3(fixed, y + top, at + w / 2), new THREE.Vector3(fixed, y + top, at - w / 2));
    }
    return this.lightShaft(zone, c, MOON_DIR, length, strength);
  }

  pointLight(zone, color, intensity, distance, x, y, z, { shadow = false, mapSize = 512, powered = false, flicker = 0, decay = 2 } = {}) {
    const l = new THREE.PointLight(color, powered ? 0 : intensity, distance, decay);
    l.position.set(x, y, z);
    if (shadow) {
      l.castShadow = true;
      l.shadow.mapSize.set(mapSize, mapSize);
      l.shadow.bias = -0.002;
      l.shadow.normalBias = 0.02;
      l.shadow.radius = 4;
      l.shadow.camera.near = 0.1;
      l.shadow.camera.far = distance || 20;
      // Static rooms: redraw this shadow a few times a second, not every frame (see update()).
      l.shadow.autoUpdate = false;
      l.shadow.needsUpdate = true;
      this.shadowLights.push(l);
    }
    this.zones[zone].add(l);
    if (powered) this.powered.push({ light: l, on: intensity });
    if (flicker) this.flickers.push({ light: l, base: intensity, amount: flicker, seed: Math.random() * 100, powered });
    return l;
  }

  // ---------- build ----------

  build() {
    const M = this.M;
    const Q = this.q;
    M.ceilingTrim = M.ceiling;

    // Rain streak texture for windows
    this.rainGlass = this.makeRainGlass();

    this.buildStudy();
    this.buildLibrary();
    this.buildConservatory();
    this.buildBoiler();
    this.buildWorkshop();
    this.buildStore();
    this.buildOutside();
    this.buildGarden();
    this.buildLights();
    this.buildDust();
    this.batchStatic();
    // The conservatory's meshes go in a body of their own, apart from its lights, so they can be
    // skipped when walls hide them without changing the light count (which recompiles shaders).
    const cons = this.zones.cons;
    this.consBody = new THREE.Group();
    this.consBody.name = 'consBody';
    for (const o of [...cons.children]) this.toBody(o);
    cons.add(this.consBody);
    return this;
  }

  /** Move a conservatory object into the hideable body, leaving any light inside it outside. */
  toBody(o) {
    if (o.isLight || o === this.consBody) return;
    const lights = [];
    o.traverse((c) => c.isLight && lights.push(c));
    for (const l of lights) this.zones.cons.attach(l);
    this.consBody.add(o);
  }

  /**
   * Shadow maps are redrawn when something that casts a shadow moves near the light, that same
   * frame, so moving shadows never stutter; otherwise rarely (lamps) or at a steady rate for the
   * swaying trees (the moon). Redrawing every shadow map every frame was most of a frame's cost;
   * redrawing them on a fixed rhythm instead made moving shadows trail and jump.
   */
  updateShadows(dt = 1 / 60) {
    const f = this.frame;
    const k1 = Math.min(1, dt * 1.5);
    const p = this._sp || (this._sp = new THREE.Vector3());
    const shown = (o) => {
      for (; o; o = o.parent) if (!o.visible) return false;
      return true;
    };
    // Every two seconds, pick up shadow casters added since (people, props the puzzles add).
    if (!this.movers || f % 120 === 1) {
      const known = new Set((this.movers || []).map((m) => m.o));
      this.movers ||= [];
      this.scene.traverse((o) => {
        if (o.isMesh && o.castShadow && !o.userData.merged && !known.has(o)) this.movers.push({ o, m: new Float32Array(16), skin: o.isSkinnedMesh, streak: 0 });
      });
    }
    // A point light's shadow is six renders of everything near it (hundreds of draws), the moon's
    // a few hundred more, so they are redrawn only when something near them moves: at 30 Hz for
    // people and doors (smooth to the eye), every eighth frame for things that never stop (a
    // pendulum, the orrery's rings), and now and then otherwise. The moon also keeps a steady
    // rate for the trees, which sway in the shader.
    let moon = f % 3 === 0;
    const near = new Set();
    for (const mv of this.movers) {
      const o = mv.o;
      if (!o.parent) continue;
      // A skinned body moves its bones, not its own matrix: watch the hips.
      const src = mv.skin && o.skeleton ? o.skeleton.bones[0].matrixWorld : o.matrixWorld;
      const e = src.elements;
      const m = mv.m;
      let moved = false;
      for (let k = 0; k < 16; k++)
        if (Math.abs(e[k] - m[k]) > 1e-5) {
          moved = true;
          break;
        }
      // How much of the time it has been moving lately (a pendulum pausing at each end still
      // reads as always moving; a door that swung once settles back to zero).
      mv.streak += ((moved ? 1 : 0) - mv.streak) * k1;
      if (!moved && !mv.skin) continue;
      m.set(e);
      if (!shown(o)) continue;
      const constant = !mv.skin && mv.streak > 0.8;
      if (constant && f % 8 !== 0) continue;
      p.setFromMatrixPosition(src);
      if (p.y > -1 && f % 2 === 0) moon = true;
      for (const l of this.shadowLights) if (l.position.distanceToSquared(p) < (l.distance + 1) ** 2) near.add(l);
    }
    if (this.moon && moon) this.moon.shadow.needsUpdate = true;
    this.shadowLights.forEach((l, i) => {
      if ((near.has(l) && (f + i) % 2 === 0) || (f + i * 7) % 45 === 0) l.shadow.needsUpdate = true;
    });
  }

  /**
   * Cheap occlusion. From the study the conservatory shows only through two doorways on one line
   * (the study's east door and the bookcase door, both at z = 0); anywhere else in the study, walls
   * hide its few hundred draws.
   */
  occlude(eye) {
    let hide = false;
    const S = ROOMS.study;
    if (eye.y > -1 && eye.x < S.x1 - 0.05 && eye.x > S.x0) {
      const t = (ROOMS.conservatory.x0 - eye.x) / (S.x1 - eye.x);
      const a = eye.z + (-0.6 - eye.z) * t;
      const b = eye.z + (0.6 - eye.z) * t;
      hide = Math.max(a, b) < -0.8 || Math.min(a, b) > 0.8;
    }
    if (this.consBody.visible === !hide) return;
    // Props the puzzles add later join the body too.
    if (hide) for (const o of [...this.zones.cons.children]) this.toBody(o);
    this.consBody.visible = !hide;
    if (!hide) {
      // Shadow maps drawn while it was hidden lack it: redraw them now.
      if (this.moon) this.moon.shadow.needsUpdate = true;
      for (const l of this.shadowLights) l.shadow.needsUpdate = true;
    }
  }

  /**
   * Furniture is modelled from many small parts, which made thousands of draw calls. Merge the
   * static, opaque meshes of each zone into one mesh per material. Anything that moves later is
   * either built by puzzles.js (after this) or marked userData.dynamic.
   */
  batchStatic() {
    const inv = new THREE.Matrix4();
    const rel = new THREE.Matrix4();
    let before = 0;
    let after = 0;
    for (const zone of Object.values(this.zones)) {
      zone.updateMatrixWorld(true);
      inv.copy(zone.matrixWorld).invert();
      const buckets = new Map();
      zone.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.children.length) return;
        for (let p = o; p && p !== zone; p = p.parent) if (p.userData.dynamic || !p.visible) return;
        const m = o.material;
        const g = o.geometry;
        if (!m || Array.isArray(m) || m.transparent || m.isShaderMaterial || o.renderOrder || o.customDepthMaterial) return;
        if (!(m.isMeshStandardMaterial || m.isMeshBasicMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial)) return;
        if (Object.keys(g.morphAttributes || {}).length) return;
        const sig = Object.keys(g.attributes).sort().join(',') + (g.index ? ':i' : ':n');
        // Merge within 4 m cells so frustum culling (and each lamp's shadow faces) still cull.
        if (!g.boundingSphere) g.computeBoundingSphere();
        const c = g.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
        const big = g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis() > 3;
        const cell = big ? 'big' : `${Math.floor(c.x / 4)},${Math.floor(c.y / 3)},${Math.floor(c.z / 4)}`;
        const key = `${m.uuid}|${sig}|${o.castShadow}|${o.receiveShadow}|${m.side}|${cell}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(o);
      });
      for (const list of buckets.values()) {
        if (list.length < 2) continue;
        const geos = list.map((o) => {
          rel.multiplyMatrices(inv, o.matrixWorld);
          const g = o.geometry.clone();
          g.clearGroups(); // one material: box face groups do not matter
          g.applyMatrix4(rel);
          return g;
        });
        const merged = mergeGeometries(geos, false);
        geos.forEach((g) => g.dispose());
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, list[0].material);
        mesh.castShadow = list[0].castShadow;
        mesh.receiveShadow = list[0].receiveShadow;
        mesh.matrixAutoUpdate = false;
        mesh.userData.merged = true;
        for (const o of list) o.parent.remove(o);
        zone.add(mesh);
        before += list.length;
        after++;
      }
    }
    this.batchStats = { before, after };
  }

  makeRainGlass() {
    const W = 256;
    const H = 512;
    const cv = canvas(W, H);
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    for (let i = 0; i < 140; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H;
      const r = 1 + Math.random() * 3;
      const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.9)');
      g.addColorStop(1, 'rgba(160,190,220,0.15)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(190,210,235,0.35)';
    for (let i = 0; i < 22; i++) {
      const x = Math.random() * W;
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      let y = Math.random() * H;
      ctx.moveTo(x, y);
      for (let k = 0; k < 10; k++) {
        y += 12 + Math.random() * 20;
        ctx.lineTo(x + (Math.random() - 0.5) * 3, y);
      }
      ctx.stroke();
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    this.rainTex = t;
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, color: 0x8899aa });
  }

  room(name, { floorMat, floorTile, wallMat, wallTile = 1.4, wainscot = true, ceiling = true, ceilMat, walls }) {
    const r = ROOMS[name];
    const { x0, x1, z0, z1, y, h, zone, surface } = r;
    this.floorPlane(zone, x0, x1, z0, z1, y, floorMat, floorTile, surface);
    if (ceiling) this.ceilingPlane(zone, x0 - T, x1 + T, z0 - T, z1 + T, y + h, ceilMat || this.M.ceiling, 2.5);
    const base = wainscot ? this.M.woodDark : null;
    const wk = wainscot ? this.M.wainscot : null;
    // north (z0), south (z1), west (x0), east (x1)
    this.wall(zone, { axis: 'x', fixed: z0, from: x0 - T, to: x1 + T, y, h, inward: 1, openings: walls.n || [], mat: wallMat, tile: wallTile, wainscot: wk, base });
    this.wall(zone, { axis: 'x', fixed: z1, from: x0 - T, to: x1 + T, y, h, inward: -1, openings: walls.s || [], mat: wallMat, tile: wallTile, wainscot: wk, base });
    this.wall(zone, { axis: 'z', fixed: x0, from: z0, to: z1, y, h, inward: 1, openings: walls.w || [], mat: wallMat, tile: wallTile, wainscot: wk, base });
    this.wall(zone, { axis: 'z', fixed: x1, from: z0, to: z1, y, h, inward: -1, openings: walls.e || [], mat: wallMat, tile: wallTile, wainscot: wk, base });
  }

  // ---------- Mira: study ----------

  buildStudy() {
    const M = this.M;
    const r = ROOMS.study;
    const win = (at) => ({ at, w: 1.3, bottom: 0.85, top: 2.65 });
    this.room('study', {
      floorMat: M.floorStudy,
      floorTile: 3,
      wallMat: M.wallStudy,
      walls: {
        w: [win(-2.4), win(2.4)],
        e: [{ at: 0, w: 1.2, bottom: 0, top: 2.35, door: true }],
      },
    });
    for (const at of [-2.4, 2.4]) {
      this.windowGlass('mira', 'z', r.x0, 1, at, 0.85, 2.65, 1.3, 0);
      this.curtains('mira', 'z', r.x0, 1, at, 1.3, 0, 2.65, M.velvet);
      this.windowShaft('mira', 'z', r.x0 - 0.05, at, 0, 0.85, 2.65, 1.3, 7, 0.09);
    }

    // Desk under a painting on the north wall
    const desk = this.add('mira', P.desk(M), -20.4, 0, -4.35);
    this.footprint(-20.4, -4.35, 1.75, 0.9, 0, 0, 1.2);
    const ch = this.add('mira', P.chair(M, M.leather), -20.4, 0, -3.35, Math.PI + 0.15);
    this.footprint(-20.4, -3.35, 0.5, 0.5, 0, 0, 1);
    this.anchors.blueprint = { pos: new THREE.Vector3(-20.35, 0.805, -4.25), zone: 'mira' };
    const cand = this.add('mira', P.candelabra(M), -21.0, 0.8, -4.55);
    this.flames.push(...cand.userData.flames);
    const lamp = P.deskLamp(M);
    this.add('mira', lamp.group, -19.7, 0.8, -4.55, -0.25);
    this.studyLampPos = new THREE.Vector3(-19.7, 1.12, -4.45);
    const photo = P.frame(M, new THREE.CanvasTexture(photoCanvas()), 0.16, 0.2);
    photo.children.at(-1).material.map.colorSpace = THREE.SRGBColorSpace;
    this.add('mira', photo, -21.5, 0.92, -4.55, 0.25);
    photo.rotation.x = -0.25;
    this.paint('mira', -20.4, 2.05, r.z0 + 0.03, 0, 1.3, 0.95, 2, 'dusk');

    // South wall bookshelves
    this.add('mira', P.bookshelf(M, 2.2, 2.7, 0.4, 3), -22.2, 0, r.z1 - 0.22, Math.PI);
    this.add('mira', P.bookshelf(M, 2.2, 2.7, 0.4, 4), -19.6, 0, r.z1 - 0.22, Math.PI);
    this.collider(-23.4, -18.4, r.z1 - 0.45, r.z1, 0, 3);

    // Reading corner
    const rug = P.rugMesh(M.rug, 3.6, 2.6);
    this.add('mira', rug, -20.4, 0, 0.6);
    this.add('mira', P.armchair(M, M.fabricGreen), -21.9, 0, 1.6, Math.PI * 0.8);
    this.footprint(-21.9, 1.6, 0.9, 0.9, 0, 0, 1);
    this.add('mira', P.sideTable(M), -22.9, 0, 0.5);
    this.footprint(-22.9, 0.5, 0.6, 0.6, 0, 0, 1);
    this.anchors.tapeStudy = { pos: new THREE.Vector3(-22.9, 0.655, 0.5), ry: 0.6, zone: 'mira' };
    const c2 = P.candle(M, 0.22);
    this.add('mira', c2, -22.75, 0.655, 0.3);
    this.flames.push(c2.userData.flame);

    // The radio on a cabinet between the windows
    const cab = new THREE.Group();
    P.box(cab, 0.9, 0.85, 0.45, M.woodRed, 0, 0.425, 0, 0.02);
    for (const x of [-0.22, 0.22]) P.box(cab, 0.4, 0.7, 0.02, M.wood, x, 0.43, 0.23, 0.01);
    this.add('mira', cab, r.x0 + 0.25, 0, 0, Math.PI / 2);
    this.footprint(r.x0 + 0.25, 0, 0.9, 0.5, Math.PI / 2, 0, 1);
    const radio = P.oldRadio(M);
    this.add('mira', radio, r.x0 + 0.25, 0.85, 0, Math.PI / 2);
    radio.userData.dynamic = true; // puzzles.js makes it usable
    this.anchors.studyRadio = { obj: radio, pos: new THREE.Vector3(r.x0 + 0.3, 1.05, 0) };

    // Grandfather clock in the corner by the door
    const clock = P.grandfatherClock(M, P.clockFaceTexture());
    this.add('mira', clock, r.x1 - 0.45, 0, r.z0 + 0.35, -Math.PI / 4);
    this.footprint(r.x1 - 0.45, r.z0 + 0.35, 0.6, 0.6, 0, 0, 2.4);
    clock.userData.dynamic = true; // pendulum and hands move
    this.anchors.clock = { obj: clock, pos: new THREE.Vector3(r.x1 - 0.45, 1.9, r.z0 + 0.35) };
    this.animated.push((dt, t) => {
      clock.userData.pendulum.rotation.z = Math.sin(t * Math.PI) * 0.12;
      const now = new Date();
      clock.userData.hands[0].rotation.z = -((now.getHours() % 12) / 12 + now.getMinutes() / 720) * Math.PI * 2;
      clock.userData.hands[1].rotation.z = -(now.getMinutes() / 60) * Math.PI * 2;
    });

    this.add('mira', P.pottedPlant(M, 1.4, 3), r.x0 + 0.5, 0, r.z1 - 0.9);
    this.paint('mira', r.x0 + 0.03, 1.9, 0, Math.PI / 2, 0.5, 0.65, 5, 'night'); // small one between windows (above radio)

    const chand = P.chandelier(M);
    this.add('mira', chand, -20.4, r.h, 0.3);
    this.studyChandelier = new THREE.Vector3(-20.4, r.h - 0.95, 0.3);

    const sconce = new THREE.Group();
    P.box(sconce, 0.12, 0.2, 0.05, M.brass, 0, 0, 0, 0.02);
    const arm = P.cyl(sconce, 0.012, 0.012, 0.16, M.brass, 0, -0.06, 0.08, 8);
    arm.rotation.x = Math.PI / 2;
    P.cyl(sconce, 0.04, 0.03, 0.03, M.brass, 0, -0.06, 0.16, 12);
    const sc = P.candle(M, 0.16);
    sc.position.set(0, -0.045, 0.16);
    sconce.add(sc);
    this.flames.push(sc.userData.flame);
    this.add('mira', sconce, r.x1 - 0.03, 1.6, 1.85, -Math.PI / 2);

    // The study door (to the library) and its lock anchor
    this.anchors.studyDoor = { pos: new THREE.Vector3(r.x1 + T / 2, 0, 0), zone: 'mira' };
    this.anchors.glyphLock = { pos: new THREE.Vector3(r.x1 - 0.02, 1.35, 1.15), zone: 'mira' };
  }

  paint(zone, x, y, z, ry, w, h, seed, mood) {
    const tex = new THREE.CanvasTexture(paintingCanvas(seed, mood));
    tex.colorSpace = THREE.SRGBColorSpace;
    const f = P.frame(this.M, tex, w, h);
    this.add(zone, f, x, y, z, ry);
    return f;
  }

  // ---------- Mira: library ----------

  buildLibrary() {
    const M = this.M;
    const r = ROOMS.library;
    const win = (at) => ({ at, w: 1.6, bottom: 0.8, top: 3.4 });
    this.room('library', {
      floorMat: M.floorLibrary,
      floorTile: 3,
      wallMat: M.wallLibrary,
      walls: {
        s: [win(-13.2), win(-4.8)],
        w: [{ at: 0, w: 1.2, bottom: 0, top: 2.35, door: true }],
        e: [{ at: 0, w: 1.3, bottom: 0, top: 2.5, noCasing: true }],
      },
    });
    for (const at of [-13.2, -4.8]) {
      this.windowGlass('mira', 'x', r.z1, -1, at, 0.8, 3.4, 1.6, 0);
      this.curtains('mira', 'x', r.z1, -1, at, 1.6, 0, 3.4, M.velvet);
      this.windowShaft('mira', 'x', r.z1 + 0.05, at, 0, 0.8, 3.4, 1.6, 8, 0.11);
    }

    // Fireplace on the north wall
    this.add('mira', P.fireplace(M), -9, 0, r.z0 + 0.3);
    this.collider(-10.3, -7.7, r.z0, r.z0 + 0.65, 0, 4);
    const fire = new THREE.Group();
    const fm = fireMaterial();
    this.shaders.push(fm);
    for (let k = 0; k < 3; k++) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.85), fm);
      pl.rotation.y = (k / 3) * Math.PI;
      pl.position.y = 0.48;
      fire.add(pl);
    }
    fire.renderOrder = 4;
    this.add('mira', fire, -9, 0, r.z0 + 0.25);
    this.fireLibrary = fire;
    const emb = this.embers(0.6, 0.25);
    this.add('mira', emb, -9, 0.15, r.z0 + 0.25);
    // At the mouth of the firebox: further out, it sat right in front of the white marble
    // jambs and burned them out to flat white.
    this.fireLight = new THREE.Vector3(-9, 0.75, r.z0 + 0.62);
    this.anchors.fireAudio = new THREE.Vector3(-9, 0.6, r.z0 + 0.4);
    this.add('mira', P.rugMesh(M.rug2, 4.2, 3), -9, 0, -3.8);
    this.add('mira', P.armchair(M, M.leather), -10.4, 0, -4.1, Math.PI - 0.5);
    this.add('mira', P.armchair(M, M.leather), -7.6, 0, -4.1, Math.PI + 0.5);
    this.footprint(-10.4, -4.1, 0.95, 0.95, 0, 0, 1);
    this.footprint(-7.6, -4.1, 0.95, 0.95, 0, 0, 1);
    this.add('mira', P.sideTable(M, 0.28, 0.55), -9, 0, -4.6);
    this.footprint(-9, -4.6, 0.55, 0.55, 0, 0, 1);
    this.paint('mira', -9, 3.0, r.z0 + 0.56, 0, 1.4, 1.0, 9, 'day');
    for (const x of [-10.1, -7.9]) {
      const c = P.candle(M, 0.25);
      this.add('mira', c, x, 1.41, r.z0 + 0.35);
      this.flames.push(c.userData.flame);
    }

    // Shelves floor to ceiling on the west and east walls
    const tall = 3.8;
    const shelfW = (z0, z1, seed, x, ry) => {
      const w = z1 - z0;
      this.add('mira', P.bookshelf(M, w, tall, 0.45, seed), x, 0, (z0 + z1) / 2, ry);
    };
    shelfW(-6.9, -0.9, 11, r.x0 + 0.24, Math.PI / 2);
    shelfW(0.9, 6.9, 12, r.x0 + 0.24, Math.PI / 2);
    shelfW(-6.9, -0.95, 13, r.x1 - 0.24, -Math.PI / 2);
    shelfW(0.95, 6.9, 14, r.x1 - 0.24, -Math.PI / 2);
    this.collider(r.x0, r.x0 + 0.48, -7, -0.85, 0, 4);
    this.collider(r.x0, r.x0 + 0.48, 0.85, 7, 0, 4);
    this.collider(r.x1 - 0.48, r.x1, -7, -0.9, 0, 4);
    this.collider(r.x1 - 0.48, r.x1, 0.9, 7, 0, 4);
    this.anchors.bookcaseDoor = { pos: new THREE.Vector3(r.x1 + T, 0, 0), zone: 'mira' };

    // Reading table with the music box
    this.add('mira', P.table(M, 2.6, 1.2), -9, 0, 1.0);
    this.footprint(-9, 1.0, 2.6, 1.2, 0, 0, 1);
    this.add('mira', P.chair(M, M.velvet), -9.8, 0, 2.0, Math.PI);
    this.add('mira', P.chair(M, M.velvet), -8.2, 0, 0.0, 0.1);
    this.anchors.musicBox = { pos: new THREE.Vector3(-9.3, 0.78, 0.95), zone: 'mira' };
    this.anchors.tapeLibrary = { pos: new THREE.Vector3(-8.0, 0.78, 1.25), ry: -0.4, zone: 'mira' };
    const lamp = P.deskLamp(M);
    this.add('mira', lamp.group, -10.1, 0.78, 0.6, 0.3);
    this.libTableLamp = new THREE.Vector3(-10.1, 1.1, 0.7);
    const book = new THREE.Group();
    P.box(book, 0.35, 0.05, 0.25, M.red, 0, 0.025, 0, 0.01);
    this.add('mira', book, -8.6, 0.78, 0.7, 0.3);

    // Gauges go on the south wall between the windows; pipes rise from the floor to them.
    this.anchors.gauges = { pos: new THREE.Vector3(-9, 1.75, r.z1 - 0.04), zone: 'mira' };
    for (const x of [-9.7, -9, -8.3]) {
      this.zones.mira.add(P.pipe(M, new THREE.Vector3(x, 0, r.z1 - 0.12), new THREE.Vector3(x, 1.25, r.z1 - 0.12), 0.035));
    }
    this.collider(-10.2, -7.8, r.z1 - 0.3, r.z1, 0, 3);

    this.add('mira', P.globe(M), -3.6, 0, -5.4);
    this.footprint(-3.6, -5.4, 0.6, 0.6, 0, 0, 1.3);
    const fl1 = P.floorLamp(M);
    this.add('mira', fl1.group, -11.6, 0, -5.4);
    this.footprint(-11.6, -5.4, 0.4, 0.4);
    const fl2 = P.floorLamp(M);
    this.add('mira', fl2.group, -3.4, 0, 5.8);
    this.footprint(-3.4, 5.8, 0.4, 0.4);
    this.libLamps = [new THREE.Vector3(-11.6, 1.5, -5.4), new THREE.Vector3(-3.4, 1.5, 5.8)];
    this.add('mira', P.pottedPlant(M, 1.6, 8), -15.2, 0, 6.3);
    this.add('mira', P.pottedPlant(M, 1.3, 9), -2.9, 0, 3.4);
    this.add('mira', P.chandelier(M), -9, r.h, 1.0);
    this.libChandelier = new THREE.Vector3(-9, r.h - 0.95, 1.0);
  }

  embers(w, d) {
    const n = 40;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * w;
      pos[i * 3 + 1] = 0;
      pos[i * 3 + 2] = (Math.random() - 0.5) * d;
      seed[i] = Math.random();
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const mat = emberMaterial();
    this.shaders.push(mat);
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  // ---------- conservatory ----------

  buildConservatory() {
    const M = this.M;
    const r = ROOMS.conservatory;
    const zone = 'cons';
    // Floor around the stair hole
    const tile = 1.6;
    this.floorPlane(zone, r.x0, r.x1, r.z0, HOLE.z0, 0, M.stone, tile, 'stone');
    this.floorPlane(zone, r.x0, HOLE.x0, HOLE.z0, r.z1, 0, M.stone, tile, 'stone');
    this.floorPlane(zone, HOLE.x1, r.x1, HOLE.z0, r.z1, 0, M.stone, tile, 'stone');
    // Slab edge around the hole, seen from the stair
    for (const [x0, x1, z0, z1] of [
      [HOLE.x0, HOLE.x1, HOLE.z0 - 0.02, HOLE.z0],
      [HOLE.x1, HOLE.x1 + 0.02, HOLE.z0, HOLE.z1],
    ]) {
      const m = P.mesh(uvBox(x1 - x0, 1.0, z1 - z0, 2), M.concrete, (x0 + x1) / 2, -0.5, (z0 + z1) / 2);
      this.zones.cons.add(m);
    }
    // West wall is brick, shared with the library (opening for the bookcase door).
    this.wall(zone, { axis: 'z', fixed: r.x0, from: r.z0 - T, to: r.z1 + T, y: 0, h: r.h, inward: 1, mat: M.brick, tile: 2, openings: [{ at: 0, w: 1.3, bottom: 0, top: 2.5, door: true, casing: M.iron }], crown: false });

    // Knee walls in brick, then glass panes in an iron frame.
    const knee = 0.6;
    const eaves = 3.6;
    const ridge = r.h;
    const sides = [
      { axis: 'x', fixed: r.z0, inward: 1, from: r.x0, to: r.x1 + T },
      { axis: 'x', fixed: r.z1, inward: -1, from: r.x0, to: r.x1 + T },
      { axis: 'z', fixed: r.x1, inward: -1, from: r.z0 - T, to: r.z1 + T, door: true },
    ];
    // The garden door sits in the middle bay of the east wall.
    const DW = 1.05;
    this.anchors.gardenDoor = { pos: new THREE.Vector3(r.x1 - T / 2, 0, -DW / 2), w: DW, zone: 'cons' };
    const frame = M.iron;
    for (const s of sides) {
      this.wall(zone, { axis: s.axis, fixed: s.fixed, from: s.from, to: s.to, y: 0, h: knee, inward: s.inward, mat: M.brick, tile: 2, crown: false, openings: s.door ? [{ at: 0, w: DW + 0.04, bottom: 0, top: knee + 0.01, noCasing: true }] : [] });
      // Colliders up to head height for the glass
      if (s.axis === 'x') this.collider(s.from, s.to, s.fixed - (s.inward > 0 ? T : 0), s.fixed + (s.inward > 0 ? 0 : T), 0, 4);
      else if (s.door) {
        this.collider(s.fixed - T, s.fixed, s.from, -DW / 2, 0, 4);
        this.collider(s.fixed - T, s.fixed, DW / 2, s.to, 0, 4);
        this.floor(s.fixed - 0.4, s.fixed + 0.6, -DW / 2, DW / 2, 0, 'stone');
      } else this.collider(s.fixed - (s.inward > 0 ? T : 0), s.fixed + (s.inward > 0 ? 0 : T), s.from, s.to, 0, 4);
      const len = s.to - s.from;
      const n = Math.round(len / 1.15);
      const step = len / n;
      const perp = s.fixed - (s.inward * T) / 2;
      const gh = eaves - knee;
      for (let k = 0; k < n; k++) {
        const c = s.from + step * (k + 0.5);
        // The door bay only gets a transom pane above the door.
        const isDoor = s.door && Math.abs(c) < step / 2;
        const ph = isDoor ? eaves - 2.5 : gh;
        const pane = P.mesh(new THREE.PlaneGeometry(step - 0.06, ph - 0.06), M.glass, 0, 0, 0, { cast: false, receive: false });
        const streak = P.mesh(new THREE.PlaneGeometry(step - 0.06, ph - 0.06), this.rainGlass, 0, 0, 0.01, { cast: false, receive: false });
        const g = new THREE.Group();
        g.add(pane, streak);
        if (isDoor) {
          g.position.set(perp, 2.5 + ph / 2, c);
          g.rotation.y = -Math.PI / 2;
          this.zones.cons.add(g);
          const head = P.mesh(P.rbox(0.09, 0.09, step, 0.01), frame);
          head.position.set(perp, 2.5, c);
          this.zones.cons.add(head);
          continue;
        }
        if (s.axis === 'x') {
          g.position.set(c, knee + gh / 2, perp);
          g.rotation.y = s.inward > 0 ? 0 : Math.PI;
        } else {
          g.position.set(perp, knee + gh / 2, c);
          g.rotation.y = s.inward > 0 ? Math.PI / 2 : -Math.PI / 2;
        }
        this.zones.cons.add(g);
      }
      for (let k = 0; k <= n; k++) {
        const c = s.from + step * k;
        const mul = P.mesh(P.rbox(0.07, gh, 0.07, 0.01), frame);
        if (s.axis === 'x') mul.position.set(c, knee + gh / 2, perp);
        else mul.position.set(perp, knee + gh / 2, c);
        this.zones.cons.add(mul);
      }
      for (const yy of [knee, eaves, knee + gh * 0.7]) {
        const rail = P.mesh(P.rbox(s.axis === 'x' ? len : 0.08, 0.06, s.axis === 'x' ? 0.08 : len, 0.01), frame);
        if (s.axis === 'x') rail.position.set((s.from + s.to) / 2, yy, perp);
        else rail.position.set(perp, yy, (s.from + s.to) / 2);
        this.zones.cons.add(rail);
      }
    }
    // Pitched glass roof along x: two slopes from the eaves at z0/z1 up to the ridge at z=0.
    const roofLenX = r.x1 - r.x0 + T;
    const cx = (r.x0 + r.x1 + T) / 2;
    const half = (r.z1 - r.z0) / 2 + T;
    const rise = ridge - eaves;
    const slope = Math.hypot(half, rise);
    const ang = Math.atan2(rise, half);
    for (const sgn of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(cx, (eaves + ridge) / 2, (sgn * half) / 2);
      g.rotation.x = sgn * ang;
      const pane = P.mesh(new THREE.PlaneGeometry(roofLenX, slope), M.glass, 0, 0, 0, { cast: false, receive: false });
      pane.rotation.x = -Math.PI / 2;
      g.add(pane);
      const st = P.mesh(new THREE.PlaneGeometry(roofLenX, slope), this.rainGlass, 0, -0.01, 0, { cast: false, receive: false });
      st.rotation.x = Math.PI / 2;
      g.add(st);
      const nR = 11;
      for (let k = 0; k <= nR; k++) {
        const x = -roofLenX / 2 + (roofLenX * k) / nR;
        g.add(P.mesh(P.rbox(0.07, 0.07, slope, 0.01), frame, x, 0, 0));
      }
      this.zones.cons.add(g);
    }
    const ridgeBeam = P.mesh(P.rbox(roofLenX, 0.14, 0.14, 0.02), frame, cx, ridge, 0);
    this.zones.cons.add(ridgeBeam);
    // Gable glass at the east end
    const shape = new THREE.Shape();
    shape.moveTo(-half, 0);
    shape.lineTo(half, 0);
    shape.lineTo(0, rise);
    shape.closePath();
    const gable = P.mesh(new THREE.ShapeGeometry(shape), M.glass, r.x1 + T / 2, eaves, 0, { cast: false, receive: false });
    gable.rotation.y = -Math.PI / 2;
    this.zones.cons.add(gable);
    const gableB = P.mesh(new THREE.ShapeGeometry(shape), M.brick, r.x0 - 0.01, eaves, 0);
    gableB.rotation.y = Math.PI / 2;
    this.zones.cons.add(gableB);

    // Stair balustrade around the hole
    const rail = new THREE.Group();
    const posts = 8;
    for (let k = 0; k <= posts; k++) {
      const x = HOLE.x0 + ((HOLE.x1 - HOLE.x0) * k) / posts;
      P.cyl(rail, 0.025, 0.025, 1.0, M.iron, x, 0.5, HOLE.z0 + 0.05, 8);
    }
    P.box(rail, HOLE.x1 - HOLE.x0 + 0.1, 0.06, 0.08, M.brass, (HOLE.x0 + HOLE.x1) / 2, 1.02, HOLE.z0 + 0.05, 0.02);
    for (let k = 0; k <= 3; k++) P.cyl(rail, 0.025, 0.025, 1.0, M.iron, HOLE.x1 + 0.05, 0.5, HOLE.z0 + ((HOLE.z1 - HOLE.z0) * k) / 3, 8);
    P.box(rail, 0.08, 0.06, HOLE.z1 - HOLE.z0, M.brass, HOLE.x1 + 0.05, 1.02, (HOLE.z0 + HOLE.z1) / 2, 0.02);
    this.zones.cons.add(rail);
    this.collider(HOLE.x1, HOLE.x1 + 0.12, HOLE.z0, HOLE.z1, -0.5, 1.1);
    this.collider(STAIR.x0, STAIR.x1, 4.72, 4.9, CELLAR_Y, 1.1);
    this.anchors.hatch = { zone: 'cons' };

    // Plants and benches
    const plantSpots = [
      [-0.9, -6.3, 2.2, 21],
      [11.3, -6.3, 2.0, 22],
      [11.3, 3.6, 1.8, 23],
      [-0.9, 3.8, 1.6, 24],
      [3.0, -6.4, 1.3, 25],
      [7.0, -6.4, 1.4, 26],
    ];
    for (const [x, z, s, seed] of plantSpots) {
      this.add('cons', P.pottedPlant(M, s, seed), x, 0, z);
      this.footprint(x, z, 0.5 * s, 0.5 * s, 0, 0, 1.5);
    }
    // Lemon tree in a big tub
    const tree = new THREE.Group();
    P.box(tree, 0.9, 0.7, 0.9, M.crate, 0, 0.35, 0, 0.03);
    P.cyl(tree, 0.07, 0.1, 1.4, M.log, 0, 1.3, 0, 10);
    const crown = new THREE.Group();
    for (let k = 0; k < 9; k++) {
      P.foliage(crown, 0.45 + (k % 3) * 0.1, M.foliage, (Math.random() - 0.5) * 0.9, 2.1 + Math.random() * 0.6, (Math.random() - 0.5) * 0.9, k + 3).rotation.set(Math.random() * 3, Math.random() * 3, 0);
    }
    const lemonMat = new THREE.MeshStandardMaterial({ color: 0xe8c830, roughness: 0.5 });
    for (let k = 0; k < 14; k++) {
      const a = Math.random() * Math.PI * 2;
      const lm = P.sphere(crown, 0.06, lemonMat, Math.cos(a) * 0.7, 1.9 + Math.random() * 0.9, Math.sin(a) * 0.7, 10);
      lm.scale.set(1, 1.25, 1);
    }
    tree.add(crown);
    this.add('cons', tree, 0.4, 0, 1.8);
    this.footprint(0.4, 1.8, 0.95, 0.95, 0, 0, 2);
    const bench = new THREE.Group();
    P.box(bench, 1.8, 0.06, 0.45, M.woodLight, 0, 0.45, 0, 0.02);
    for (const x of [-0.8, 0.8]) P.box(bench, 0.08, 0.45, 0.4, M.iron, x, 0.22, 0, 0.01);
    this.add('cons', bench, 0.0, 0, -0.6, Math.PI / 2);
    this.footprint(0.0, -0.6, 1.8, 0.45, Math.PI / 2, 0, 0.6);
    this.anchors.tapeCons = { pos: new THREE.Vector3(0.0, 0.48, -0.1), ry: 1.2, zone: 'cons' };
    this.anchors.resonator = { pos: new THREE.Vector3(5.2, 0, -1.2), zone: 'cons' };
    this.anchors.leverMira = { pos: new THREE.Vector3(0.6, 0, -5.4), zone: 'cons' };
    this.anchors.leverTheo = { pos: new THREE.Vector3(9.8, 0, -5.4), zone: 'cons' };
    this.collider(1.2, 9.2, -5.0, -4.85, 0, 1.2, 'leverScreen'); // decorative hedge between levers
    const hedge = new THREE.Group();
    for (let k = 0; k < 14; k++) {
      const s = P.foliage(hedge, 0.42, M.foliage, -4 + k * 0.6, 0.55 + Math.random() * 0.15, 0, (k % 4) + 11);
      s.scale.set(1, 1.3, 0.7);
      s.rotation.y = k * 1.7;
    }
    P.box(hedge, 8.2, 0.35, 0.5, M.brick, 0, 0.17, 0, 0.02);
    this.add('cons', hedge, 5.2, 0, -4.92);

    // Hanging lanterns (powered)
    this.consLanterns = [];
    for (const [x, z] of [
      [1.5, 2.5],
      [8.5, 2.5],
    ]) {
      const lan = P.hangingBulb(M, 1.2);
      this.add('cons', lan, x, ridge - 0.6 - Math.abs(z) * 0.2, z);
      this.consLanterns.push(new THREE.Vector3(x, ridge - 1.95 - Math.abs(z) * 0.2, z));
    }
  }

  // ---------- Theo: cellar ----------

  buildBoiler() {
    const M = this.M;
    const r = ROOMS.boiler;
    const y = r.y;
    const win = (at) => ({ at, w: 1.0, bottom: 2.15, top: 2.8 });
    this.floorPlane('theo', r.x0, r.x1, r.z0, r.z1, y, M.stone, 2, 'stone');
    // Ceiling around the stair hole
    this.ceilingPlane('theo', r.x0 - T, r.x1 + T, r.z0 - T, HOLE.z0, y + r.h, M.concrete, 3);
    this.ceilingPlane('theo', r.x0 - T, HOLE.x0, HOLE.z0, r.z1 + T, y + r.h, M.concrete, 3);
    this.ceilingPlane('theo', HOLE.x1, r.x1 + T, HOLE.z0, r.z1 + T, y + r.h, M.concrete, 3);
    const W = { axis: 'x', mat: M.brick, tile: 2, y, h: r.h, crown: false };
    this.wall('theo', { ...W, fixed: r.z0, from: r.x0 - T, to: r.x1 + T, inward: 1, openings: [win(1.5), win(8)] });
    this.wall('theo', { ...W, fixed: r.z1, from: r.x0 - T, to: r.x1 + T, inward: -1, openings: [win(0.8)] });
    this.wall('theo', { ...W, axis: 'z', fixed: r.x0, from: r.z0, to: r.z1, inward: 1 });
    this.wall('theo', { ...W, axis: 'z', fixed: r.x1, from: r.z0, to: r.z1, inward: -1, openings: [{ at: 0, w: 1.6, bottom: 0, top: 2.5, door: true, casing: M.iron }] });
    for (const at of [1.5, 8]) {
      this.windowGlass('theo', 'x', r.z0, 1, at, 2.15, 2.8, 1.0, y);
    }
    this.windowGlass('theo', 'x', r.z1, -1, 0.8, 2.15, 2.8, 1.0, y);
    this.windowShaft('theo', 'x', r.z1 + 0.05, 0.8, y, 2.15, 2.8, 1.0, 5, 0.12);

    // Boiler
    const b = P.boiler(M);
    this.add('theo', b, 4.4, y, -4.9);
    this.collider(2.4, 6.4, -6.0, -3.8, y, y + 3);
    this.boilerGlowPos = new THREE.Vector3(2.4, y + 0.9, -4.9);
    this.anchors.boilerAudio = new THREE.Vector3(4.4, y + 1.2, -4.9);
    // Coal heap
    const coal = new THREE.Group();
    for (let k = 0; k < 40; k++) {
      const s = P.sphere(coal, 0.08 + Math.random() * 0.08, M.black, (Math.random() - 0.5) * 1.2, Math.random() * 0.3, (Math.random() - 0.5) * 0.9, 6);
      s.scale.y = 0.7;
    }
    this.add('theo', coal, 0.6, y, -5.6);
    this.footprint(0.6, -5.6, 1.3, 1.0, 0, y, y + 0.5);

    // Pipe runs across the ceiling heading west to the library
    for (const [z, rr, mat] of [
      [-2.4, 0.06, M.copper],
      [-2.1, 0.05, M.copper],
      [-1.8, 0.045, M.iron],
    ]) {
      this.zones.theo.add(P.pipe(M, new THREE.Vector3(r.x0, y + r.h - 0.25, z), new THREE.Vector3(5, y + r.h - 0.25, z), rr, mat));
      this.zones.theo.add(P.pipe(M, new THREE.Vector3(5, y + r.h - 0.25, z), new THREE.Vector3(5, y + 2.2, z - 2.0), rr, mat));
    }
    // Valve manifold on the west wall
    this.anchors.valves = { pos: new THREE.Vector3(r.x0 + 0.05, y, 0), zone: 'theo' };
    this.collider(r.x0, r.x0 + 0.55, -1.8, 1.8, y, y + 2.5);

    // Stairs up to the conservatory
    this.buildStair();
    this.anchors.tapeBoiler = { pos: new THREE.Vector3(9.2, y + 0.6, -5.6), ry: 0.4, zone: 'theo' };
    this.add('theo', P.crate(M, 0.6), 9.2, y, -5.6, 0.2);
    this.add('theo', P.crate(M, 0.5), 10.2, y, -6.2, -0.3);
    this.add('theo', P.barrel(M), 11.2, y, -6.2);
    this.collider(8.8, 11.8, -6.9, -5.2, y, y + 1);
    this.add('theo', P.shelfUnit(M, 1.8, 2.0, 0.45, 5), 8.0, y, -6.7);
    this.collider(7, 9, -7, -6.4, y, y + 2);
    const bulb = P.hangingBulb(M, 0.5);
    this.add('theo', bulb, 6, y + r.h, 0.5);
    this.boilerBulb = new THREE.Vector3(6, y + r.h - 0.62, 0.5);
    this.gateAnchor = { pos: new THREE.Vector3(STAIR.x1 + 0.1, y, (STAIR.z0 + STAIR.z1) / 2) };
  }

  buildStair() {
    const M = this.M;
    const s = STAIR;
    const steps = 18;
    const run = (s.x1 - s.x0) / steps;
    const rise = (s.yTop - s.yBottom) / steps;
    const g = new THREE.Group();
    for (let k = 0; k < steps; k++) {
      const x = s.x1 - run * (k + 0.5);
      const topY = s.yBottom + rise * (k + 1);
      const tread = P.mesh(uvBox(run + 0.02, 0.05, s.z1 - s.z0, 1.5), M.woodLight, x, topY - 0.025, (s.z0 + s.z1) / 2);
      g.add(tread);
      const riser = P.mesh(uvBox(0.03, rise, s.z1 - s.z0, 1.5), M.wood, x + run / 2, topY - rise / 2, (s.z0 + s.z1) / 2);
      g.add(riser);
    }
    // Stringer wall under the stair (north side)
    const shape = new THREE.Shape();
    shape.moveTo(s.x1, s.yBottom);
    shape.lineTo(s.x0, s.yTop);
    shape.lineTo(s.x0, s.yBottom);
    shape.closePath();
    const sg = new THREE.ShapeGeometry(shape);
    // Same brick scale as the walls (one texture repeat per 1.4 m).
    const suv = sg.attributes.uv;
    for (let i = 0; i < suv.count; i++) suv.setXY(i, suv.getX(i) / 1.4, suv.getY(i) / 1.4);
    const sm = P.mesh(sg, M.brick, 0, 0, s.z0 - 0.08);
    g.add(sm);
    const sm2 = sm.clone();
    sm2.rotation.y = Math.PI;
    sm2.position.set(0, 0, s.z0 - 0.08);
    sm2.scale.x = -1;
    g.add(sm2);
    // Handrail
    const a = new THREE.Vector3(s.x1, s.yBottom + 0.95, s.z0);
    const b = new THREE.Vector3(s.x0, s.yTop + 0.95, s.z0);
    g.add(P.pipe(M, a, b, 0.03, M.brass));
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const x = s.x1 + (s.x0 - s.x1) * t;
      const yy = s.yBottom + (s.yTop - s.yBottom) * t;
      g.add(P.pipe(M, new THREE.Vector3(x, yy, s.z0), new THREE.Vector3(x, yy + 0.95, s.z0), 0.015, M.iron));
    }
    this.zones.theo.add(g);
    this.ramps.push({ minX: s.x0, maxX: s.x1, minZ: s.z0, maxZ: s.z1, axis: 'x', a: s.x1, b: s.x0, ya: s.yBottom, yb: s.yTop, surface: 'wood' });
  }

  buildWorkshop() {
    const M = this.M;
    const r = ROOMS.workshop;
    const y = r.y;
    const win = (at) => ({ at, w: 1.0, bottom: 2.15, top: 2.8 });
    this.floorPlane('theo', r.x0, r.x1, r.z0, r.z1, y, M.concrete, 3, 'stone');
    this.ceilingPlane('theo', r.x0 - T, r.x1 + T, r.z0 - T, r.z1 + T, y + r.h, M.concrete, 3);
    const W = { mat: M.brick, tile: 2, y, h: r.h, crown: false };
    this.wall('theo', { ...W, axis: 'x', fixed: r.z0, from: r.x0 - T, to: r.x1 + T, inward: 1, openings: [win(14.4), win(22.2)] });
    this.wall('theo', { ...W, axis: 'x', fixed: r.z1, from: r.x0 - T, to: r.x1 + T, inward: -1 });
    this.wall('theo', { ...W, axis: 'z', fixed: r.x0, from: r.z0, to: r.z1, inward: 1, openings: [{ at: 0, w: 1.6, bottom: 0, top: 2.5, door: true, casing: M.iron }] });
    this.wall('theo', { ...W, axis: 'z', fixed: r.x1, from: r.z0, to: r.z1, inward: -1, openings: [{ at: 0, w: 1.2, bottom: 0, top: 2.3, door: true, casing: M.iron }] });
    for (const at of [14.4, 22.2]) {
      this.windowGlass('theo', 'x', r.z0, 1, at, 2.15, 2.8, 1.0, y);
    }
    this.anchors.chalkboard = { pos: new THREE.Vector3(18.3, y + 1.55, r.z0 + 0.04), zone: 'theo' };
    this.anchors.organ = { pos: new THREE.Vector3(18.3, y, r.z1), zone: 'theo' };
    this.anchors.melodyGate = { pos: new THREE.Vector3(r.x0 - T, y, 0), zone: 'theo' };
    this.anchors.powerDoor = { pos: new THREE.Vector3(r.x1 + T, y, 0), zone: 'theo' };

    const wb = P.workbench(M);
    this.add('theo', wb, 14.6, y, -5.3);
    this.footprint(14.6, -5.3, 2.4, 0.95, 0, y, y + 1.2);
    this.anchors.tapeWorkshop = { pos: new THREE.Vector3(15.3, y + 0.96, -5.2), ry: -0.2, zone: 'theo' };
    this.add('theo', P.shelfUnit(M, 1.6, 2.0, 0.45, 7), r.x1 - 0.3, y, -4.2, -Math.PI / 2);
    this.collider(r.x1 - 0.55, r.x1, -5.1, -3.3, y, y + 2);
    this.add('theo', P.sheetCovered(M, 1.4, 1.1, 1.0), 22.5, y, 3.6, 0.4);
    this.footprint(22.5, 3.6, 1.3, 1.1, 0, y, y + 1.2);
    // A tool board on the wall
    const board = new THREE.Group();
    P.box(board, 1.6, 1.0, 0.04, M.woodLight, 0, 0, 0, 0.01);
    for (let k = 0; k < 7; k++) {
      const tool = P.box(board, 0.04, 0.25 + Math.random() * 0.2, 0.03, k % 2 ? M.iron : M.woodLight, -0.65 + k * 0.21, (Math.random() - 0.5) * 0.2, 0.04, 0.01);
      tool.rotation.z = (Math.random() - 0.5) * 0.3;
    }
    this.add('theo', board, 14.6, y + 1.8, r.z0 + 0.05);
    for (const x of [15.4, 21.2]) {
      const bulb = P.hangingBulb(M, 0.55);
      this.add('theo', bulb, x, y + r.h, 0);
    }
    this.workshopBulbs = [new THREE.Vector3(15.4, y + r.h - 0.68, 0), new THREE.Vector3(21.2, y + r.h - 0.68, 0)];
    // Brass picture lamps that wash the chalkboard and the organ pipes.
    this.pictureLamps = [];
    for (const [x, z, dir] of [[18.3, r.z0, 1], [18.3, r.z1, -1]]) {
      const lamp = new THREE.Group();
      P.box(lamp, 0.12, 0.1, 0.04, M.brass, 0, 0, 0, 0.01);
      const arm = P.cyl(lamp, 0.012, 0.012, 0.32, M.brass, 0, 0.02, 0.16, 8);
      arm.rotation.x = Math.PI / 2;
      const shade = P.cyl(lamp, 0.07, 0.07, 0.9, M.brass, 0, 0.04, 0.32, 16);
      shade.rotation.z = Math.PI / 2;
      const glow = P.cyl(lamp, 0.03, 0.03, 0.8, M.bulb, 0, -0.035, 0.34, 10);
      glow.rotation.z = Math.PI / 2;
      lamp.rotation.y = dir > 0 ? 0 : Math.PI;
      this.add('theo', lamp, x, y + (dir > 0 ? 2.5 : 3.0), z + dir * 0.04);
      this.pictureLamps.push({ pos: new THREE.Vector3(x, y + (dir > 0 ? 2.45 : 2.95), z + dir * (dir > 0 ? 0.36 : 0.9)), target: new THREE.Vector3(x, y + (dir > 0 ? 1.4 : 1.2), z), on: dir > 0 ? 14 : 7 });
    }
    // Pipes from the organ up into the ceiling
    for (const z of [-0.6, 0.6]) this.zones.theo.add(P.pipe(M, new THREE.Vector3(r.x0, y + r.h - 0.3, z), new THREE.Vector3(r.x1, y + r.h - 0.3, z), 0.04, M.iron));
  }

  buildStore() {
    const M = this.M;
    const r = ROOMS.store;
    const y = r.y;
    this.floorPlane('theo', r.x0, r.x1, r.z0, r.z1, y, M.stone, 2, 'stone');
    this.ceilingPlane('theo', r.x0 - T, r.x1 + T, r.z0 - T, r.z1 + T, y + r.h, M.concrete, 3);
    const W = { mat: M.brick, tile: 2, y, h: r.h, crown: false };
    this.wall('theo', { ...W, axis: 'x', fixed: r.z0, from: r.x0 - T, to: r.x1 + T, inward: 1, openings: [{ at: 28.2, w: 1.0, bottom: 2.15, top: 2.8 }] });
    this.wall('theo', { ...W, axis: 'x', fixed: r.z1, from: r.x0 - T, to: r.x1 + T, inward: -1 });
    this.wall('theo', { ...W, axis: 'z', fixed: r.x0, from: r.z0, to: r.z1, inward: 1, openings: [{ at: 0, w: 1.2, bottom: 0, top: 2.3, door: true, casing: M.iron }] });
    this.wall('theo', { ...W, axis: 'z', fixed: r.x1, from: r.z0, to: r.z1, inward: -1 });
    this.windowGlass('theo', 'x', r.z0, 1, 28.2, 2.15, 2.8, 1.0, y);
    this.anchors.fuseBox = { pos: new THREE.Vector3(r.x1 - 0.05, y + 1.45, -2.3), zone: 'theo' };
    this.anchors.tapeStore = { pos: new THREE.Vector3(27.3, y + 0.6, 3.9), ry: 0.5, zone: 'theo' };

    this.add('theo', P.crate(M, 0.6), 27.3, y, 3.9, 0.3);
    this.add('theo', P.crate(M, 0.7), 26.2, y, 4.2, -0.2);
    this.add('theo', P.crate(M, 0.5), 26.3, y + 0.7, 4.2, 0.5);
    this.collider(25.7, 27.7, 3.5, 5, y, y + 1.3);
    this.add('theo', P.barrel(M), 31.3, y, 4.3);
    this.add('theo', P.barrel(M), 30.6, y, 4.5);
    this.collider(30.2, 31.8, 3.9, 5, y, y + 1);
    this.add('theo', P.shelfUnit(M, 1.8, 2.0, 0.45, 9), 28.6, y, r.z0 + 0.3);
    this.collider(27.6, 29.6, r.z0, r.z0 + 0.6, y, y + 2);
    this.add('theo', P.sheetCovered(M, 1.6, 1.2, 0.9), 25.6, y, -3.8, 0.1);
    this.footprint(25.6, -3.8, 1.6, 1.0, 0, y, y + 1.2);
    this.add('theo', P.sheetCovered(M, 0.8, 1.5, 0.8), 30.9, y, -4.2, 0.7);
    this.footprint(30.9, -4.2, 0.8, 0.8, 0, y, y + 1.5);
    const bulb = P.hangingBulb(M, 0.5);
    this.add('theo', bulb, 28.2, y + r.h, 0);
    this.storeBulb = new THREE.Vector3(28.2, y + r.h - 0.62, 0);
    this.zones.theo.add(P.pipe(M, new THREE.Vector3(r.x1 - 0.1, y + 1.95, -2.3), new THREE.Vector3(r.x1 - 0.1, y + r.h, -2.3), 0.03, M.iron));
    this.anchors.dripAudio = new THREE.Vector3(25.5, y + 0.2, 0);
  }

  // ---------- outside ----------

  buildOutside() {
    const M = this.M;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), skyMaterial());
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.zones.outside.add(sky);
    this.sky = sky;
    this.shaders.push(sky.material);

    const grassTex = repeatSet(this.lib.grass, 60, 60);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: grassTex.map, roughness: 0.95, color: 0x8a9a8a }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    this.zones.outside.add(ground);

    // Lake to the east with a mirror-like surface.
    const lake = new THREE.Mesh(new THREE.CircleGeometry(70, 64), new THREE.MeshStandardMaterial({ color: 0x05080c, roughness: 0.06, metalness: 0.9, envMapIntensity: 1.5 }));
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(118, -0.02, 10);
    lake.receiveShadow = true;
    this.zones.outside.add(lake);

    // Firs all around: instanced needle cards that sway (see vegetation.js).
    const spots = [];
    const treeCount = this.q.textures <= 512 ? 120 : 180;
    let guard = 0;
    while (spots.length < treeCount && guard++ < 5000) {
      const a = Math.random() * Math.PI * 2;
      const d = 24 + Math.random() ** 1.4 * 110;
      const x = 4 + Math.cos(a) * d * 1.3;
      const z = Math.sin(a) * d;
      if (Math.hypot(x - 118, z - 10) < 74 || (x > -36 && x < 44 && Math.abs(z) < 18)) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 4.5)) continue;
      const near = Math.hypot(x - 8, z) < 52;
      spots.push({ x, z, s: 0.75 + Math.random() * 0.75, w: 0.85 + Math.random() * 0.35, shadow: near });
    }
    this.zones.outside.add(forest(spots));

    // Hills on the horizon
    const hills = new THREE.Mesh(
      (() => {
        const g = new THREE.CylinderGeometry(260, 260, 40, 128, 4, true);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const yv = p.getY(i);
          if (yv > 0) {
            const a = Math.atan2(p.getZ(i), p.getX(i));
            p.setY(i, 6 + Math.sin(a * 3) * 10 + Math.sin(a * 7 + 1) * 6 + Math.sin(a * 17) * 2.5);
          } else p.setY(i, -2);
        }
        g.computeVertexNormals();
        return g;
      })(),
      new THREE.MeshBasicMaterial({ color: 0x06090d, side: THREE.BackSide, fog: false }),
    );
    this.zones.outside.add(hills);

    // The house's exterior shell: dark stone walls and roofs so windows show a building, not void.
    const shellMat = new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 1, map: this.lib.brick.map });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.6, metalness: 0.2 });
    // [x0, x1, z0, z1, height, roof west edge, roof east edge]. A roof never reaches over a
    // taller neighbour: the study's would poke through the library wall, the library's into
    // the conservatory, and both showed indoors as a bright moonlit sliver under the ceiling.
    const shells = [
      [-24.8, -16.1, -5.4, 5.4, 3.8, -25.6, -16.1], // study
      [-16.2, -1.7, -7.4, 7.4, 4.8, -17.2, -1.7], // library
    ];
    for (const [x0, x1, z0, z1, h, rx0, rx1] of shells) {
      // A 4-sided cone turned 45 degrees in its geometry has a square base of half-side 0.707,
      // which then scales to the roof's footprint. (Turning the mesh instead of the geometry
      // skews the scaled base into a rhombus that reached well past the walls.)
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4), roofMat);
      roof.scale.set((rx1 - rx0) / 2 / Math.SQRT1_2, 3.2, ((z1 - z0) / 2 + 0.6) / Math.SQRT1_2);
      roof.position.set((rx0 + rx1) / 2, h + 1.6 + 0.05, (z0 + z1) / 2);
      roof.castShadow = true;
      this.zones.outside.add(roof);
      const slab = new THREE.Mesh(uvBox(x1 - x0, 0.4, z1 - z0, 2), shellMat);
      slab.position.set((x0 + x1) / 2, h - 0.15, (z0 + z1) / 2);
      slab.castShadow = true;
      this.zones.outside.add(slab);
    }
    // A tall chimney
    const chim = new THREE.Mesh(uvBox(1.2, 4, 1.0, 2), shellMat);
    chim.position.set(-9, 6.5, -7);
    chim.castShadow = true;
    this.zones.outside.add(chim);

    // Rain
    const count = this.q.rain;
    const pos = new Float32Array(count * 2 * 3);
    const end = new Float32Array(count * 2);
    const speed = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      let x;
      let z;
      do {
        x = -45 + Math.random() * 95;
        z = -35 + Math.random() * 70;
      } while (x > -25.2 && x < 12.4 && z > -7.6 && z < 7.6);
      const yv = Math.random() * 24;
      const sp = 14 + Math.random() * 6;
      for (let k = 0; k < 2; k++) {
        pos.set([x, yv, z], (i * 2 + k) * 3);
        end[i * 2 + k] = k;
        speed[i * 2 + k] = sp;
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    rg.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    const rm = rainMaterial();
    this.shaders.push(rm);
    this.rainMat = rm;
    const rain = (this.rain = new THREE.LineSegments(rg, rm));
    rain.frustumCulled = false;
    this.zones.outside.add(rain);
  }

  // ---------- the garden, past the conservatory's east door ----------

  buildGarden() {
    const M = this.M;
    const zone = 'outside';
    const x0 = ROOMS.conservatory.x1 + T;
    // Walkable ground and the bounds of the garden.
    this.floor(x0, 33.6, -8.6, 8.6, 0, 'grass');
    this.collider(33.6, 34.2, -9, 9, -1, 3);
    this.collider(x0, 34.2, -9.2, -8.6, -1, 3);
    this.collider(x0, 34.2, 8.6, 9.2, -1, 3);

    // Terrace of worn flagstones, with a step down to the path.
    const flags = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ map: this.lib.stone.map, normalMap: this.lib.stone.normalMap, roughnessMap: this.lib.stone.roughnessMap, color: 0x9a948a, roughness: 1 });
    stone.map = stone.map.clone();
    stone.map.repeat.set(0.6, 0.6);
    stone.map.needsUpdate = true;
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let x = x0 + 0.05; x < 15.6; x += 0.62)
      for (let z = -3.1; z < 3.1; z += 0.62) {
        const w = 0.56 + rnd() * 0.04;
        const m = P.mesh(P.rbox(w, 0.08, 0.56 + rnd() * 0.04, 0.02), stone, x + 0.3, 0.0 - 0.03 + rnd() * 0.01, z + 0.3);
        m.rotation.y = (rnd() - 0.5) * 0.05;
        flags.add(m);
      }
    // Stepping stones down the garden.
    for (let k = 0; k < 22; k++) {
      const x = 16.2 + k * 0.78;
      const z = Math.sin(k * 0.32) * 1.1;
      const m = P.mesh(new THREE.CylinderGeometry(0.34 + rnd() * 0.06, 0.36, 0.06, 9), stone, x, -0.02, z + (rnd() - 0.5) * 0.1);
      m.rotation.y = rnd() * 3;
      m.scale.z = 0.8 + rnd() * 0.2;
      flags.add(m);
    }
    this.zones[zone].add(flags);

    // Clipped yew hedges along both sides.
    const hedgeMat = M.foliage;
    for (const side of [-1, 1])
      for (let x = 15.8; x < 33; x += 2.4) {
        if (side === 1 && x > 25 && x < 27.5) continue; // a gap with the bench
        const h = new THREE.Group();
        P.foliage(h, 1.0, hedgeMat, 0, 0.9, 0, Math.round(30 + x + side * 3) % 7);
        h.scale.set(1.35, 1.0, 0.75);
        h.position.set(x + 1.2, 0, side * 7.6);
        h.traverse((o) => o.isMesh && (o.castShadow = true));
        this.zones[zone].add(h);
      }
    // A low brick wall and an iron gate at the far end.
    const wallMat = M.brick;
    for (const [z0, z1] of [
      [-9, -0.9],
      [0.9, 9],
    ]) {
      const m = P.mesh(uvBox(0.4, 1.1, z1 - z0, 2), wallMat, 33.9, 0.55, (z0 + z1) / 2);
      this.zones[zone].add(m);
      this.zones[zone].add(P.mesh(P.rbox(0.5, 0.08, z1 - z0 + 0.1, 0.02), stone, 33.9, 1.14, (z0 + z1) / 2));
    }
    const gate = new THREE.Group();
    for (let k = 0; k < 9; k++) P.cyl(gate, 0.014, 0.014, 1.5, M.iron, 0, 0.75, -0.8 + k * 0.2, 6);
    for (const y of [0.2, 1.1]) P.box(gate, 0.04, 0.04, 1.7, M.iron, 0, y, 0, 0.005);
    for (const z of [-0.95, 0.95]) P.box(gate, 0.18, 1.7, 0.18, stone, 0, 0.85, z, 0.02);
    gate.position.set(33.9, 0, 0);
    this.zones[zone].add(gate);

    // Lamp posts with warm glass heads; one real light by the door, the rest glow.
    const glow = new THREE.MeshStandardMaterial({ color: 0x2a2010, emissive: 0xffb466, emissiveIntensity: 3.5 });
    this.gardenGlow = glow;
    for (const [x, z] of [
      [14.6, -3.4],
      [21.5, 2.6],
      [28.5, -2.3],
    ]) {
      const lp = new THREE.Group();
      P.cyl(lp, 0.05, 0.07, 2.6, M.iron, 0, 1.3, 0, 10);
      P.cyl(lp, 0.14, 0.1, 0.12, M.iron, 0, 0.06, 0, 12);
      P.box(lp, 0.26, 0.34, 0.26, glow, 0, 2.78, 0, 0.02);
      P.cyl(lp, 0.02, 0.2, 0.14, M.iron, 0, 3.02, 0, 4).rotation.y = Math.PI / 4;
      lp.position.set(x, 0, z);
      this.zones[zone].add(lp);
      this.collider(x - 0.12, x + 0.12, z - 0.12, z + 0.12, -1, 3);
    }
    this.gardenLampPos = new THREE.Vector3(14.6, 2.7, -3.4);
    // A bench in the hedge gap, facing the path.
    const bench = new THREE.Group();
    P.box(bench, 1.5, 0.05, 0.42, M.woodLight, 0, 0.45, 0, 0.01);
    P.box(bench, 1.5, 0.4, 0.04, M.woodLight, 0, 0.75, 0.2, 0.01);
    for (const x of [-0.65, 0.65]) P.box(bench, 0.06, 0.45, 0.42, M.iron, x, 0.22, 0, 0.005);
    bench.position.set(26.2, 0, 7.4);
    bench.rotation.y = Math.PI;
    this.zones[zone].add(bench);
    this.collider(25.4, 27, 7.1, 7.7, -1, 1);
    // Rose's roses and a few shrubs.
    const rose = new THREE.MeshStandardMaterial({ color: 0x8a1622, roughness: 0.6 });
    for (const [x, z, r] of [
      [16.4, -5.4, 0.6],
      [18.0, 5.2, 0.55],
      [23.3, -5.6, 0.7],
      [30.8, 5.3, 0.6],
      [31.2, -5.1, 0.5],
    ]) {
      const b = new THREE.Group();
      P.foliage(b, r, M.foliage, 0, r * 0.8, 0, Math.round(x + z) % 5);
      for (let k = 0; k < 7; k++) P.sphere(b, 0.05, rose, (rnd() - 0.5) * r * 1.4, r * (0.8 + rnd() * 0.7), (rnd() - 0.5) * r * 1.4, 6);
      b.position.set(x, 0, z);
      b.traverse((o) => o.isMesh && (o.castShadow = true));
      this.zones[zone].add(b);
      this.collider(x - r * 0.7, x + r * 0.7, z - r * 0.7, z + r * 0.7, -1, 2);
    }
    // Grass: thick in the beds and borders, thinner and shorter beside the stepping stones.
    const roses = [
      [16.4, -5.4, 0.6],
      [18.0, 5.2, 0.55],
      [23.3, -5.6, 0.7],
      [30.8, 5.3, 0.6],
      [31.2, -5.1, 0.5],
    ];
    const lamps = [
      [14.6, -3.4],
      [21.5, 2.6],
      [28.5, -2.3],
    ];
    const smooth = (a, b, v) => Math.min(1, Math.max(0, (v - a) / (b - a)));
    const keep = (x, z) => {
      if (x < x0 + 0.15) return false;
      if (x < 15.75 && Math.abs(z) < 3.25) return false; // terrace
      if (Math.abs(z) > 6.9 && Math.abs(z) < 8.45) return false; // hedges
      if (x > 33.45 && x < 34.4) return false; // the far wall
      if (x > 25.3 && x < 27.1 && z > 6.7 && z < 8.6) return false; // bench
      for (const [rx, rz, r] of roses) if (Math.hypot(x - rx, z - rz) < r * 0.85) return false;
      for (const [lx, lz] of lamps) if (Math.hypot(x - lx, z - lz) < 0.22) return false;
      if (x > 15.7 && x < 33.4) {
        const pz = Math.sin(((x - 16.2) / 0.78) * 0.32) * 1.1;
        const dz = Math.abs(z - pz);
        if (dz < 0.4) return false;
        return smooth(0.4, 1.1, dz);
      }
      return true;
    };
    const dens = this.q.grass ?? 6;
    this.zones[zone].add(meadow({ x0, x1: 46, z0: -8.6, z1: 8.6, density: dens, keep }));
    // Rougher, sparser grass beyond the hedges and the far wall, out to the trees.
    const beyond = (x, z) => (Math.abs(z) > 8.45 || x > 34.4) && !(Math.abs(z) < 8.6 && x < 34.4);
    for (const [za, zb] of [
      [-18, -8.6],
      [8.6, 18],
    ])
      this.zones[zone].add(meadow({ x0, x1: 46, z0: za, z1: zb, density: dens * 0.45, keep: beyond, seed: 19 }));

    this.anchors.garden = { pos: new THREE.Vector3(19, 0, 0), zone };
  }

  // ---------- lights ----------

  buildLights() {
    const Q = this.q;
    this.hemi = new THREE.HemisphereLight(0x5a6a8a, 0x2a1e14, 0.55);
    this.scene.add(this.hemi);

    const moon = new THREE.DirectionalLight(0x9fb4e0, 1.6);
    moon.position.copy(MOON_DIR).multiplyScalar(60).add(new THREE.Vector3(4, 0, 0));
    moon.target.position.set(4, 0, 0);
    moon.castShadow = true;
    moon.shadow.mapSize.set(Q.moonShadow, Q.moonShadow);
    const sc = moon.shadow.camera;
    sc.left = -40;
    sc.right = 40;
    sc.top = 30;
    sc.bottom = -30;
    sc.near = 10;
    sc.far = 140;
    moon.shadow.bias = -0.0006;
    moon.shadow.normalBias = 0.04;
    moon.shadow.radius = 2;
    moon.shadow.autoUpdate = false;
    moon.shadow.needsUpdate = true;
    this.scene.add(moon, moon.target);
    this.moon = moon;
    this.moonBase = 1.6;
    this.moonTint = new THREE.Color(0.62, 0.7, 0.88);

    const ps = Q.pointShadows;
    const pm = Q.pointShadowSize;
    // Mira
    this.pointLight('mira', 0xffb46a, 5, 7, -21.0, 1.25, -4.4, { flicker: 0.2 }); // candelabra
    this.pointLight('mira', 0xffb46a, 2.5, 5, -22.75, 0.95, 0.35, { flicker: 0.25 });
    this.pointLight('mira', 0xffb46a, 3, 5, -16.62, 1.8, 1.85, { flicker: 0.2 }); // sconce by the door
    this.pointLight('mira', 0xffd29a, 5, 7, this.studyLampPos.x, this.studyLampPos.y - 0.1, this.studyLampPos.z + 0.1, { powered: true, shadow: ps >= 1, mapSize: pm });
    this.pointLight('mira', 0xffcf96, 7, 10, this.studyChandelier.x, this.studyChandelier.y - 0.3, this.studyChandelier.z, { powered: true });
    this.pointLight('mira', 0xff7a30, 13, 11, this.fireLight.x, this.fireLight.y, this.fireLight.z, { flicker: 0.3, shadow: ps >= 1, mapSize: pm });
    this.pointLight('mira', 0xffcf96, 9, 14, this.libChandelier.x, this.libChandelier.y - 0.35, this.libChandelier.z, { powered: true, shadow: ps >= 2, mapSize: pm });
    for (const p of this.libLamps) this.pointLight('mira', 0xffc080, 3.5, 6, p.x, p.y, p.z, { powered: true });
    this.pointLight('mira', 0xffd29a, 2.5, 4, this.libTableLamp.x, this.libTableLamp.y, this.libTableLamp.z, { powered: true });
    // Theo
    this.pointLight('theo', 0xffc58a, 16, 12, this.storeBulb.x, this.storeBulb.y, this.storeBulb.z, { powered: true, shadow: ps >= 2, mapSize: pm });
    this.pointLight('theo', 0xffc58a, 16, 12, this.workshopBulbs[0].x, this.workshopBulbs[0].y, this.workshopBulbs[0].z, { powered: true, shadow: ps >= 1, mapSize: pm });
    this.pointLight('theo', 0xffc58a, 16, 12, this.workshopBulbs[1].x, this.workshopBulbs[1].y, this.workshopBulbs[1].z, { powered: true });
    for (const p of this.pictureLamps) {
      const sl = new THREE.SpotLight(0xffd6a0, 0, 6, Math.PI / 2.8, 0.9, 1.5);
      sl.position.copy(p.pos);
      sl.target.position.copy(p.target);
      this.zones.theo.add(sl, sl.target);
      this.powered.push({ light: sl, on: p.on });
    }
    this.pointLight('theo', 0xff6a20, 9, 9, this.boilerGlowPos.x, this.boilerGlowPos.y, this.boilerGlowPos.z, { flicker: 0.3 });
    this.pointLight('theo', 0xffc58a, 18, 14, this.boilerBulb.x, this.boilerBulb.y, this.boilerBulb.z, { powered: true, shadow: ps >= 2, mapSize: pm });
    // Conservatory
    for (const p of this.consLanterns) this.pointLight('cons', 0xffc78a, 9, 10, p.x, p.y, p.z, { powered: true });
    // The lamp by the garden door (it lives with the conservatory, which both of you always see).
    this.pointLight('cons', 0xffb466, 7, 11, this.gardenLampPos.x, this.gardenLampPos.y, this.gardenLampPos.z, { flicker: 0.05 });
  }

  buildDust() {
    const add = (zone, x0, x1, y0, y1, z0, z1, n) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(n * 3);
      const seed = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = x0 + Math.random() * (x1 - x0);
        pos[i * 3 + 1] = y0 + Math.random() * (y1 - y0);
        pos[i * 3 + 2] = z0 + Math.random() * (z1 - z0);
        seed[i] = Math.random();
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      const mat = dustMaterial(0.012);
      this.shaders.push(mat);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      this.zones[zone].add(pts);
    };
    add('mira', -24, -16.5, 0.2, 3.2, -4.8, 4.8, 220);
    add('mira', -15.8, -2.2, 0.2, 4.2, -6.8, 6.8, 400);
    add('theo', -1.4, 31.8, CELLAR_Y + 0.2, CELLAR_Y + 3, -6.8, 6.8, 700);
    add('cons', -1.4, 11.8, 0.2, 4.5, -6.8, 6.8, 300);
  }

  // ---------- runtime ----------

  setPower(on, instant = false) {
    this.powerTarget = on ? 1 : 0;
    if (instant) this.power = this.powerTarget;
  }

  /** Which zone groups are shown, by the local character and progress. */
  setVisibleZones(list) {
    for (const [k, g] of Object.entries(this.zones)) g.visible = k === 'outside' || list.includes(k);
  }

  update(dt, t) {
    this.frame++;
    this.updateShadows(dt);
    this.gust = (this.gust ?? 1) + ((this.calm ? 0.3 : 1 + 0.35 * Math.sin(t * 0.21) * Math.sin(t * 0.13)) - (this.gust ?? 1)) * Math.min(1, dt * 0.5);
    tickVegetation(t, this.gust);
    // Power fades in with a stutter.
    if (this.power !== this.powerTarget) {
      const dir = Math.sign(this.powerTarget - this.power);
      this.power = THREE.MathUtils.clamp(this.power + dir * dt * 0.8, 0, 1);
    }
    const stutter = this.power > 0 && this.power < 1 ? (Math.random() < 0.3 ? 0.2 : 1) : 1;
    const p = this.power * stutter;
    for (const pl of this.powered) pl.light.intensity = pl.on * p;
    this.M.bulb.emissiveIntensity = 3 * p;
    this.M.shade.emissiveIntensity = 0.6 * p;
    this.M.greenGlass.emissiveIntensity = 1.2 * p;
    this.M.dial.emissiveIntensity = 0.8 * p;
    // Metal reflects a lamp-lit room. In the dark, before the power is back, that made brass
    // glow like a lamp of its own, so the reflection follows the house lights.
    if (this.scene) this.scene.environmentIntensity = 0.16 + 0.39 * p;

    for (const f of this.flickers) {
      const n = Math.sin(t * 9.1 + f.seed) * 0.5 + Math.sin(t * 23.7 + f.seed * 2) * 0.3 + Math.sin(t * 3.3 + f.seed) * 0.2;
      const base = f.powered ? f.base * p : f.base;
      f.light.intensity = base * (1 + n * f.amount);
    }
    for (const fl of this.flames) {
      fl.scale.y = 1 + Math.sin(t * 13 + fl.id) * 0.12;
      fl.scale.x = 1 + Math.sin(t * 17 + fl.id * 3) * 0.08;
    }
    for (const s of this.shaders) if (s.uniforms.uTime) s.uniforms.uTime.value = t;
    if (this.rainTex) this.rainTex.offset.y = (t * 0.06) % 1;
    for (const fn of this.animated) fn(dt, t);

    // Lightning
    this.nextLightning -= dt;
    if (this.nextLightning <= 0 && !this.calm) {
      this.nextLightning = 9 + Math.random() * 22;
      this.lightning = { t: 0, pattern: [0, 0.08, 0.16, 0.3].map((x) => x + Math.random() * 0.05), dist: Math.random() };
      if (this.onLightning) this.onLightning(this.lightning.dist);
    }
    let flash = 0;
    if (this.lightning) {
      const L = this.lightning;
      L.t += dt;
      for (const at of L.pattern) {
        const d = L.t - at;
        if (d >= 0 && d < 0.12) flash = Math.max(flash, 1 - d / 0.12);
      }
      if (L.t > 0.6) this.lightning = null;
      flash *= 1 - L.dist * 0.5;
    }
    this.flash = flash;
    this.moon.intensity = this.moonBase + flash * 9;
    this.moon.color.setRGB(this.moonTint.r + flash * 0.3, this.moonTint.g + flash * 0.25, this.moonTint.b + flash * 0.1);
    this.hemi.intensity = 0.55 + flash * 1.2;
    this.sky.material.uniforms.uFlash.value = flash;
    this.rainMat.uniforms.uFlash.value = flash;
    if (this.shaftMats) for (const m of this.shaftMats) m.uniforms.uFlash.value = flash;
  }

  /** Height of the ground under (x,z) for feet at height y: the highest floor within a step. */
  groundAt(x, z, y, stepUp = 0.45) {
    let best = -Infinity;
    let surface = 'wood';
    for (const f of this.floors) {
      if (!f.enabled || x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
      if (f.y <= y + stepUp && f.y > best) {
        best = f.y;
        surface = f.surface;
      }
    }
    for (const r of this.ramps) {
      if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
      const t = (r.axis === 'x' ? x - r.a : z - r.a) / (r.b - r.a);
      const h = r.ya + (r.yb - r.ya) * THREE.MathUtils.clamp(t, 0, 1);
      if (h <= y + stepUp && h > best) {
        best = h;
        surface = r.surface;
      }
    }
    return { y: best, surface };
  }
}
