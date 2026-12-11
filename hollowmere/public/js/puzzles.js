// Interactive props: doors, the five puzzles, the tape recorders and the Resonator.
// They read the shared game state and send actions; they never decide outcomes themselves.

import * as THREE from 'three';
import * as P from './props.js';
import { ROOMS, HOLE, STAIR, CELLAR_Y, T } from './world.js';
import { blueprintCanvas, chalkboardCanvas, musicCardCanvas, gaugeFaceCanvas, glyphStripCanvas, fuseLabelCanvas, FUSE_SYMBOL_NAMES } from './docs.js';
import { resonatorMaterial } from './shaders.js';
import { audio } from './audio.js';
import { gaugeValues } from '../shared/logic.js';

const VALVE_COLORS = ['#a8322a', '#2f5fa8', '#2f8a45'];
const VALVE_NAMES = ['red', 'blue', 'green'];

// Fuse switches: x of each slot, height of the pin, and handle angles (tipped slightly out of the panel).
const FUSE_SLOT_X = [-0.44, -0.22, 0, 0.22, 0.44];
const FUSE_PIN_Y = -0.03;
const FUSE_UP = 0.3;
const FUSE_DOWN = Math.PI - 0.3;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function fusePanelCanvas() {
  // 1000 px per metre over the 1.2 x 0.92 face; y grows downwards.
  const cv = document.createElement('canvas');
  cv.width = 1200;
  cv.height = 920;
  const c = cv.getContext('2d');
  const bg = c.createLinearGradient(0, 0, 0, 920);
  bg.addColorStop(0, '#22201d');
  bg.addColorStop(1, '#141210');
  c.fillStyle = bg;
  c.fillRect(0, 0, 1200, 920);
  const py = (y) => 460 - y * 1000;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const x of FUSE_SLOT_X) {
    const px = 600 + x * 1000;
    // Slot
    c.fillStyle = '#050505';
    c.beginPath();
    c.roundRect(px - 16, py(0.2), 32, py(-0.26) - py(0.2), 16);
    c.fill();
    c.strokeStyle = '#4a443c';
    c.lineWidth = 3;
    c.stroke();
    // UP: cream arrow and word above
    c.fillStyle = '#efe4c4';
    c.beginPath();
    c.moveTo(px, py(0.255));
    c.lineTo(px - 26, py(0.215));
    c.lineTo(px + 26, py(0.215));
    c.closePath();
    c.fill();
    c.font = '700 40px Georgia, serif';
    c.fillText('UP', px, py(0.278));
    // DOWN: rust arrow and word below
    c.fillStyle = '#d26a4a';
    c.beginPath();
    c.moveTo(px, py(-0.315));
    c.lineTo(px - 26, py(-0.275));
    c.lineTo(px + 26, py(-0.275));
    c.closePath();
    c.fill();
    c.font = '700 38px Georgia, serif';
    c.fillText('DOWN', px, py(-0.36));
  }
  c.fillStyle = '#8a8070';
  c.font = 'italic 30px Georgia, serif';
  c.textAlign = 'left';
  c.fillText('Mains', 34, 40);
  return cv;
}

function canvasTex(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

class Door {
  /** kind: 'swing' rotates pivot.rotation.y to openAngle; 'lift' moves pivot up by openLift; 'slide' moves along local x. */
  constructor({ pivot, kind = 'swing', openAngle = Math.PI / 2, openLift = 2.3, openSlide = 1.3, collider, speed = 0.8, sound, floor }) {
    Object.assign(this, { pivot, kind, openAngle, openLift, openSlide, collider, speed, sound, floor });
    this.open = false;
    this.t = 0;
    this.base = pivot.position.clone();
    this.baseRot = pivot.rotation.clone();
  }
  setOpen(v, instant = false) {
    if (v && !this.open && !instant && this.sound) this.sound();
    this.open = v;
    if (this.collider) this.collider.enabled = !v;
    if (this.floor) this.floor.enabled = !v;
    if (instant) this.t = v ? 1 : 0;
  }
  update(dt) {
    const target = this.open ? 1 : 0;
    if (this.t === target) return;
    this.t = THREE.MathUtils.clamp(this.t + Math.sign(target - this.t) * dt * this.speed, 0, 1);
    const e = this.t < 0.5 ? 2 * this.t * this.t : 1 - Math.pow(-2 * this.t + 2, 2) / 2;
    if (this.kind === 'swing') this.pivot.rotation.y = this.baseRot.y + this.openAngle * e;
    else if (this.kind === 'hinge') this.pivot.rotation.x = this.baseRot.x + this.openAngle * e;
    else if (this.kind === 'lift') this.pivot.position.y = this.base.y + this.openLift * e;
    else if (this.kind === 'slide') this.pivot.position.z = this.base.z + this.openSlide * e;
  }
}

export class Puzzles {
  /**
   * ctx: { send(action), character() -> 'mira'|'theo', solo() -> bool, showDoc(canvas, title), story, toast(text) }
   */
  constructor(world, ctx) {
    this.w = world;
    this.M = world.M;
    this.ctx = ctx;
    this.interactables = [];
    this.doors = {};
    this.state = null;
    this.solution = null;
    this.gaugeShown = [0, 0, 0];
    this.musicPlaying = 0;
    this.resonatorPower = 0;
  }

  /** Register a mesh (or group) as something the player can use. */
  interact(obj, { label, use, who = 'any', range = 2.4 }) {
    obj.traverse((o) => {
      if (o.isMesh) o.userData.interact = { label, use, who, range, root: obj };
    });
    this.interactables.push(obj);
  }

  canUse(who) {
    return who === 'any' || this.ctx.character() === who;
  }

  build() {
    this.buildDoors();
    this.buildFuseBox();
    this.buildBlueprint();
    this.buildGlyphLock();
    this.buildChalkboard();
    this.buildMusicBox();
    this.buildOrgan();
    this.buildGauges();
    this.buildValves();
    this.buildLevers();
    this.buildResonator();
    this.buildTapes();
    this.buildRadio();
  }

  // ---------- doors ----------

  buildDoors() {
    const w = this.w;
    const M = this.M;
    // Study door: a panelled door hinged on the north jamb, swinging into the library.
    {
      const r = ROOMS.study;
      const pivot = new THREE.Group();
      pivot.position.set(r.x1 + T / 2, 0, -0.6);
      const leaf = new THREE.Group();
      P.box(leaf, 0.06, 2.33, 1.18, M.woodRed, 0, 1.17, 0.59, 0.01);
      for (const [y, h] of [
        [0.55, 0.8],
        [1.6, 0.9],
      ])
        for (const z of [0.3, 0.88]) {
          P.box(leaf, 0.08, h, 0.4, M.wood, 0, y, z, 0.03);
        }
      const knob = P.sphere(leaf, 0.035, M.brass, -0.07, 1.05, 1.05, 12);
      P.sphere(leaf, 0.035, M.brass, 0.07, 1.05, 1.05, 12);
      pivot.add(leaf);
      w.zones.mira.add(pivot);
      const col = w.collider(r.x1, r.x1 + T * 2, -0.6, 0.6, 0, 2.4);
      this.doors.study = new Door({ pivot, kind: 'swing', openAngle: -Math.PI * 0.55, collider: col, sound: () => audio.doorOpen(pivot.position) });
      this.interact(leaf, { label: () => (this.doors.study.open ? null : 'Locked. The brass lock beside it holds four glyph dials.'), use: () => audio.click(pivot.position), who: 'any' });
    }
    // Bookcase door in the library's east wall
    {
      const r = ROOMS.library;
      const pivot = new THREE.Group();
      pivot.position.set(r.x1 - 0.02, 0, 0.66);
      const bc = P.bookshelf(M, 1.3, 2.48, 0.42, 77);
      bc.rotation.y = -Math.PI / 2;
      bc.position.set(-0.22, 0, -0.66);
      pivot.add(bc);
      w.zones.mira.add(pivot);
      const top = P.bookshelf(M, 1.9, 1.3, 0.45, 78);
      w.add('mira', top, r.x1 - 0.24, 2.5, 0, -Math.PI / 2);
      const col = w.collider(r.x1 - 0.45, r.x1 + T * 2, -0.66, 0.66, 0, 2.5);
      this.doors.bookcase = new Door({ pivot, kind: 'swing', openAngle: -Math.PI * 0.48, collider: col, speed: 0.35, sound: () => {
        audio.creak(pivot.position, 0.25);
        audio.clunk(pivot.position);
      } });
      this.interact(bc, { label: () => (this.doors.bookcase.open ? null : 'A bookcase. It sits oddly far from the wall.'), use: () => audio.click(pivot.position) });
    }
    // Melody gate between workshop and boiler room: a portcullis that lifts.
    {
      const x = ROOMS.workshop.x0 - T;
      const pivot = new THREE.Group();
      pivot.position.set(x, CELLAR_Y, 0);
      for (let k = 0; k < 9; k++) P.cyl(pivot, 0.022, 0.022, 2.5, M.iron, 0, 1.25, -0.72 + k * 0.18, 8);
      for (const y of [0.3, 1.25, 2.2]) P.box(pivot, 0.06, 0.06, 1.6, M.iron, 0, y, 0, 0.01);
      w.zones.theo.add(pivot);
      const col = w.collider(x - 0.25, x + 0.25, -0.8, 0.8, CELLAR_Y, CELLAR_Y + 2.5);
      this.doors.gate = new Door({ pivot, kind: 'lift', openLift: 2.35, collider: col, speed: 0.4, sound: () => {
        audio.ratchet(pivot.position);
        audio.clunk(pivot.position);
      } });
      this.interact(pivot, { label: () => (this.doors.gate.open ? null : 'An iron gate, chained to the organ\'s workings.'), use: () => audio.clunk(pivot.position) });
    }
    // Power door between store room and workshop: steel, slides into the wall.
    {
      const x = ROOMS.workshop.x1 + T;
      const pivot = new THREE.Group();
      pivot.position.set(x, CELLAR_Y, 0);
      P.box(pivot, 0.12, 2.3, 1.22, M.boilerIron, 0, 1.15, 0, 0.02);
      for (const y of [0.3, 1.15, 2.0]) P.box(pivot, 0.16, 0.08, 1.22, M.iron, 0, y, 0, 0.01);
      const lamp = P.sphere(pivot, 0.03, new THREE.MeshStandardMaterial({ color: 0x300808, emissive: 0xff2010, emissiveIntensity: 2 }), 0.09, 1.6, 0.45, 10);
      this.powerDoorLamp = lamp;
      w.zones.theo.add(pivot);
      const col = w.collider(x - 0.2, x + 0.2, -0.62, 0.62, CELLAR_Y, CELLAR_Y + 2.3);
      this.doors.power = new Door({ pivot, kind: 'slide', openSlide: 1.25, collider: col, speed: 0.45, sound: () => {
        audio.buzz(pivot.position, 0.6);
        audio.clunk(pivot.position);
      } });
      this.interact(pivot, { label: () => (this.doors.power.open ? null : 'An electric door. Dead without power.'), use: () => audio.error(pivot.position) });
    }
    // Hatch over the stair in the conservatory floor: two leaves.
    {
      const leaves = [];
      const hingeZ = [HOLE.z0, HOLE.z1];
      const len = HOLE.x1 - HOLE.x0;
      const half = (HOLE.z1 - HOLE.z0) / 2;
      for (let k = 0; k < 2; k++) {
        const pivot = new THREE.Group();
        pivot.position.set((HOLE.x0 + HOLE.x1) / 2, 0, hingeZ[k]);
        const sgn = k === 0 ? 1 : -1;
        const plank = new THREE.Group();
        P.box(plank, len, 0.06, half, M.woodLight, 0, -0.03, (sgn * half) / 2, 0.01);
        for (let b = 0; b < 4; b++) P.box(plank, 0.06, 0.07, half - 0.05, M.iron, -len / 2 + 0.3 + b * ((len - 0.6) / 3), 0.005, (sgn * half) / 2, 0.005);
        pivot.add(plank);
        w.zones.cons.add(pivot);
        leaves.push(new Door({ pivot, kind: 'hinge', openAngle: sgn * -Math.PI * 0.52, speed: 0.4 }));
      }
      const fl = w.floor(HOLE.x0, HOLE.x1, HOLE.z0, HOLE.z1, 0, 'wood');
      leaves[0].floor = fl;
      this.doors.hatch = leaves;
      leaves[0].sound = () => audio.doorOpen(new THREE.Vector3((HOLE.x0 + HOLE.x1) / 2, 0, 5.9));
    }
    // Garden door: a glazed iron door in the conservatory's east wall, opening out.
    {
      const a = this.w.anchors.gardenDoor;
      const pivot = new THREE.Group();
      pivot.position.copy(a.pos);
      const leaf = new THREE.Group();
      const W = a.w;
      const H = 2.45;
      P.box(leaf, 0.06, 0.08, W, M.iron, 0, 0.04, W / 2, 0.01);
      P.box(leaf, 0.06, 0.08, W, M.iron, 0, H - 0.04, W / 2, 0.01);
      P.box(leaf, 0.06, 0.12, W, M.iron, 0, 0.9, W / 2, 0.01);
      for (const z of [0.03, W - 0.03, W / 2]) P.box(leaf, 0.06, H, 0.06, M.iron, 0, H / 2, z, 0.01);
      for (const [y0, y1] of [
        [0.08, 0.84],
        [0.96, H - 0.08],
      ])
        for (const [z0, z1] of [
          [0.06, W / 2 - 0.03],
          [W / 2 + 0.03, W - 0.06],
        ]) {
          const g = P.mesh(new THREE.PlaneGeometry(z1 - z0, y1 - y0), M.glass, 0, (y0 + y1) / 2, (z0 + z1) / 2, { cast: false, receive: false });
          g.rotation.y = Math.PI / 2;
          leaf.add(g);
        }
      P.sphere(leaf, 0.035, M.brass, -0.06, 1.05, W - 0.12, 12);
      P.sphere(leaf, 0.035, M.brass, 0.06, 1.05, W - 0.12, 12);
      pivot.add(leaf);
      w.zones.cons.add(pivot);
      const col = w.collider(a.pos.x - 0.1, a.pos.x + 0.1, a.pos.z, a.pos.z + W, 0, 2.5);
      this.doors.garden = new Door({ pivot, kind: 'swing', openAngle: Math.PI * 0.58, collider: col, speed: 0.5, sound: () => {
        audio.creak(pivot.position, 0.3);
        audio.doorOpen(pivot.position);
      } });
      this.interact(leaf, { who: 'any', label: () => (this.doors.garden.open ? null : 'The garden door. Locked from the Resonator’s side.'), use: () => audio.clunk(pivot.position) });
    }
    // Iron gate at the foot of the stair
    {
      const pivot = new THREE.Group();
      pivot.position.set(STAIR.x1 + 0.08, CELLAR_Y, STAIR.z1);
      const leaf = new THREE.Group();
      for (let k = 0; k < 8; k++) P.cyl(leaf, 0.018, 0.018, 2.1, M.iron, 0, 1.05, -0.1 - k * 0.25, 8);
      for (const y of [0.2, 1.0, 2.05]) P.box(leaf, 0.05, 0.05, 2.0, M.iron, 0, y, -1.0, 0.01);
      pivot.add(leaf);
      w.zones.theo.add(pivot);
      const col = w.collider(STAIR.x1, STAIR.x1 + 0.2, STAIR.z0 - 0.2, STAIR.z1 + 0.2, CELLAR_Y, CELLAR_Y + 2.2);
      this.doors.stairGate = new Door({ pivot, kind: 'swing', openAngle: -Math.PI * 0.5, collider: col, speed: 0.5, sound: () => audio.creak(pivot.position, 0.3) });
      this.interact(leaf, { label: () => (this.doors.stairGate.open ? null : 'The stair gate. Its latch is driven by steam pressure.'), use: () => audio.clunk(pivot.position) });
    }
  }

  // ---------- puzzle 1: fuses (Theo acts, Mira reads) ----------

  buildFuseBox() {
    const M = this.M;
    const a = this.w.anchors.fuseBox;
    const g = new THREE.Group();
    // A row of five knife switches. Each handle swings on a pin in the middle of its slot and
    // points plainly at a painted "UP" or "DOWN", the same words as Grandpa's sketch.
    P.box(g, 1.3, 1.02, 0.18, M.boilerIron, 0, 0, -0.06, 0.02);
    P.box(g, 1.2, 0.92, 0.02, M.black, 0, 0, 0.035, 0.005);
    // The markings are luminous paint, so they can be read in the dark before the power is back.
    const faceTex = canvasTex(fusePanelCanvas());
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.92), new THREE.MeshStandardMaterial({ map: faceTex, emissiveMap: faceTex, emissive: 0x6a6a50, roughness: 0.7, metalness: 0.15 }));
    face.position.set(0, 0, 0.047);
    face.receiveShadow = true;
    g.add(face);
    // Open cabinet door
    const door = new THREE.Group();
    door.position.set(-0.65, 0, 0.04);
    P.box(door, 0.04, 1.0, 1.25, M.boilerIron, 0, 0, 0.62, 0.01);
    // Swung right back against the wall: standing out into the room it was a big black slab
    // in the dark, and one you could walk through.
    door.rotation.y = -1.32;
    g.add(door);
    this.fuseLevers = [];
    this.fuseLabels = [];
    this.fuseGripMat = new THREE.MeshStandardMaterial({ color: 0xb8231a, emissive: 0x3a0804, roughness: 0.35, metalness: 0.05 });
    for (let i = 0; i < 5; i++) {
      const x = FUSE_SLOT_X[i];
      const label = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), new THREE.MeshStandardMaterial({ roughness: 0.8 }));
      label.position.set(x, 0.37, 0.05);
      g.add(label);
      this.fuseLabels.push(label);
      // Pin bracket
      P.box(g, 0.075, 0.075, 0.04, M.iron, x, FUSE_PIN_Y, 0.065, 0.012);
      const pivot = new THREE.Group();
      pivot.position.set(x, FUSE_PIN_Y, 0.09);
      P.box(pivot, 0.03, 0.17, 0.022, M.brass, 0, 0.085, 0, 0.008);
      const grip = P.cyl(pivot, 0.028, 0.028, 0.1, this.fuseGripMat, 0, 0.18, 0, 16);
      grip.rotation.z = Math.PI / 2;
      P.cyl(pivot, 0.022, 0.022, 0.03, M.brass, 0, 0, 0, 16).rotation.z = Math.PI / 2;
      pivot.rotation.x = FUSE_DOWN;
      g.add(pivot);
      this.fuseLevers.push(pivot);
      const hit = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.18), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(x, FUSE_PIN_Y, 0.12);
      g.add(hit);
      const name = () => FUSE_SYMBOL_NAMES[this.solution?.fuseSymbols[i] ?? 0];
      this.interact(hit, {
        who: 'theo',
        label: () => {
          if (!this.state || this.state.puzzles.solved.fuses) return null;
          const up = !!this.state.puzzles.fuses[i];
          return up ? `${cap(name())} lever is UP. Push it DOWN` : `${cap(name())} lever is DOWN. Lift it UP`;
        },
        use: () => {
          audio.click(this.worldPos(pivot));
          this.ctx.send({ type: 'fuse', index: i });
        },
      });
    }
    this.fuseLamp = P.sphere(g, 0.032, new THREE.MeshStandardMaterial({ color: 0x300808, emissive: 0xff2010, emissiveIntensity: 2 }), 0.555, 0.415, 0.06, 12);
    g.position.copy(a.pos);
    g.rotation.y = -Math.PI / 2;
    this.w.zones.theo.add(g);
    this.fuseBox = g;
  }

  // ---------- Mira's papers ----------

  buildBlueprint() {
    const a = this.w.anchors.blueprint;
    this.blueprintMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.4), this.blueprintMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = 0.06;
    m.position.copy(a.pos);
    m.receiveShadow = true;
    this.w.zones.mira.add(m);
    this.interact(m, { who: 'any', label: () => 'Read Grandpa’s wiring sketch', use: () => this.ctx.showDoc(this.docs.blueprint, 'Wiring sketch, cellar fuse panel') });
  }

  buildChalkboard() {
    const M = this.M;
    const a = this.w.anchors.chalkboard;
    const g = new THREE.Group();
    P.box(g, 3.1, 1.9, 0.06, M.woodLight, 0, 0, -0.02, 0.02);
    this.chalkMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.8 * (2.9 / 2.9) * 0.62 * 1.6), this.chalkMat);
    board.scale.set(1, 1, 1);
    board.geometry = new THREE.PlaneGeometry(2.9, 1.8125);
    board.position.z = 0.015;
    board.receiveShadow = true;
    g.add(board);
    P.box(g, 3.0, 0.04, 0.12, M.woodLight, 0, -0.97, 0.06, 0.01);
    for (let k = 0; k < 3; k++) P.box(g, 0.08, 0.02, 0.02, M.cream, -1.0 + k * 0.2, -0.94, 0.08, 0.005);
    g.position.copy(a.pos);
    this.w.zones.theo.add(g);
    this.interact(board, { who: 'any', range: 3.5, label: () => 'Read the chalkboard', use: () => this.ctx.showDoc(this.docs.chalkboard, 'Workshop chalkboard') });
  }

  // ---------- puzzle 2: glyph lock (Mira acts, Theo reads) ----------

  buildGlyphLock() {
    const M = this.M;
    const a = this.w.anchors.glyphLock;
    const g = new THREE.Group();
    P.box(g, 0.95, 0.62, 0.06, M.brass, 0, 0, -0.03, 0.03);
    P.box(g, 0.82, 0.2, 0.03, M.black, 0, 0.06, 0.005, 0.01);
    const strip = canvasTex(glyphStripCanvas());
    const dialMat = new THREE.MeshStandardMaterial({ map: strip, metalness: 0.6, roughness: 0.4 });
    this.glyphDials = [];
    for (let i = 0; i < 4; i++) {
      const x = -0.3 + i * 0.2;
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.06, -0.13);
      const geo = new THREE.CylinderGeometry(0.16, 0.16, 0.15, 48, 1, false);
      geo.rotateZ(Math.PI / 2);
      const dial = new THREE.Mesh(geo, dialMat);
      pivot.add(dial);
      g.add(pivot);
      this.glyphDials.push({ pivot, shown: 0 });
      const hit = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.1), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(x, 0.06, 0.04);
      g.add(hit);
      this.interact(hit, {
        who: 'mira',
        label: () => {
          if (this.state?.puzzles.solved.glyphs) return null;
          if (!this.state?.puzzles.solved.fuses) return 'The lock is dead. It needs power.';
          return `Turn dial ${i + 1}  (click ▲ / right-click ▼)`;
        },
        use: (button) => {
          if (!this.state?.puzzles.solved.fuses) {
            audio.error(this.worldPos(pivot));
            return;
          }
          audio.click(this.worldPos(pivot));
          this.ctx.send({ type: 'glyph', index: i, dir: button === 2 ? -1 : 1 });
        },
      });
    }
    // Small brass pull handle that tries the combination
    const handle = new THREE.Group();
    handle.position.set(0, -0.2, 0.02);
    P.cyl(handle, 0.02, 0.02, 0.36, M.brass, 0, 0, 0.04, 12).rotation.z = Math.PI / 2;
    for (const x of [-0.18, 0.18]) P.cyl(handle, 0.015, 0.015, 0.05, M.brass, x, 0, 0.02, 8).rotation.x = Math.PI / 2;
    g.add(handle);
    this.glyphHandle = handle;
    this.interact(handle, {
      who: 'mira',
      label: () => (this.state?.puzzles.solved.glyphs ? null : this.state?.puzzles.solved.fuses ? 'Pull the handle to try the lock' : 'The lock is dead. It needs power.'),
      use: () => {
        if (!this.state?.puzzles.solved.fuses) return audio.error(this.worldPos(handle));
        audio.clunk(this.worldPos(handle));
        this.handlePull = 1;
        this.ctx.send({ type: 'glyphSubmit' });
      },
    });
    this.glyphLamp = P.sphere(g, 0.03, new THREE.MeshStandardMaterial({ color: 0x300808, emissive: 0xff2010, emissiveIntensity: 0 }), 0.38, 0.24, 0.01, 10);
    g.position.copy(a.pos);
    g.rotation.y = -Math.PI / 2;
    this.w.zones.mira.add(g);
    this.glyphLock = g;
  }

  // ---------- puzzle 3: the song (Mira hears, Theo plays) ----------

  buildMusicBox() {
    const M = this.M;
    const a = this.w.anchors.musicBox;
    const g = new THREE.Group();
    P.box(g, 0.28, 0.1, 0.19, M.woodRed, 0, 0.05, 0, 0.012);
    const lid = new THREE.Group();
    lid.position.set(0, 0.1, -0.095);
    P.box(lid, 0.28, 0.03, 0.19, M.woodRed, 0, 0.015, 0.095, 0.01);
    const inlay = new THREE.Mesh(new THREE.CircleGeometry(0.05, 24), M.brass);
    inlay.rotation.x = -Math.PI / 2;
    inlay.position.set(0, 0.031, 0.095);
    lid.add(inlay);
    g.add(lid);
    const cylMat = M.brass;
    const drum = P.cyl(g, 0.025, 0.025, 0.16, cylMat, 0, 0.085, -0.02, 20);
    drum.rotation.z = Math.PI / 2;
    P.box(g, 0.14, 0.01, 0.05, M.iron, 0, 0.09, 0.04, 0.003);
    const key = P.box(g, 0.012, 0.05, 0.05, M.brass, 0.15, 0.06, 0, 0.005);
    g.position.copy(a.pos);
    g.rotation.y = 0.25;
    this.w.zones.mira.add(g);
    this.musicBox = { g, lid, drum, key };
    this.interact(g, {
      who: 'any',
      label: () => (this.musicPlaying > 0 ? null : 'Wind Rose’s music box'),
      use: () => {
        if (!this.solution || this.musicPlaying > 0) return;
        const p = this.worldPos(g);
        audio.ratchet(p);
        this.musicPlaying = audio.playMelody(this.solution.melody, p) + 0.6;
        this.ctx.onMusicBox && this.ctx.onMusicBox();
      },
    });
    // The card beside it
    this.cardMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.16), this.cardMat);
    card.rotation.x = -Math.PI / 2;
    card.rotation.z = -0.2;
    card.position.set(a.pos.x + 0.35, a.pos.y + 0.003, a.pos.z + 0.12);
    card.receiveShadow = true;
    this.w.zones.mira.add(card);
    this.interact(card, { who: 'any', label: () => 'Read the card from the music box', use: () => this.ctx.showDoc(this.docs.card, 'Card tucked in the music box') });
  }

  buildOrgan() {
    const M = this.M;
    const a = this.w.anchors.organ;
    const y = a.pos.y;
    const zWall = a.pos.z;
    const g = new THREE.Group();
    // Wooden case behind the pipes
    P.box(g, 6.6, 0.4, 0.5, M.woodRed, 18.3, y + 0.2, zWall - 0.3, 0.02);
    P.box(g, 6.6, 3.0, 0.08, M.wood, 18.3, y + 1.5, zWall - 0.05, 0.01);
    this.pipes = [];
    this.pipeKeys = [];
    this.pipeLamps = [];
    const lampMat = () => new THREE.MeshStandardMaterial({ color: 0x201a10, emissive: 0xffb050, emissiveIntensity: 0 });
    for (let i = 0; i < 6; i++) {
      const x = 20.8 - i * 1.0; // longest (lowest) pipe on the left as you face it
      const len = 2.7 - i * 0.22;
      const pipe = new THREE.Group();
      P.cyl(pipe, 0.11, 0.11, len, M.copper, 0, 0.4 + len / 2, 0, 28);
      const foot = P.mesh(new THREE.CylinderGeometry(0.11, 0.03, 0.35, 28), M.copper, 0, 0.4 + 0.175 - 0.35 + 0.35 / 2 + 0.0, 0);
      foot.position.y = 0.4 - 0.0;
      pipe.add(foot);
      const mouth = P.mesh(new THREE.PlaneGeometry(0.1, 0.1), M.black, 0, 0.62, 0.111, { cast: false });
      pipe.add(mouth);
      const ring = P.mesh(new THREE.TorusGeometry(0.112, 0.012, 8, 28), M.brass, 0, 0.4 + len, 0);
      ring.rotation.x = Math.PI / 2;
      pipe.add(ring);
      pipe.position.set(x, y, zWall - 0.35);
      g.add(pipe);
      this.pipes.push({ pipe, x, glow: 0 });
    }
    // Console with six big keys
    const cz = zWall - 1.15;
    P.box(g, 6.4, 0.85, 0.6, M.woodRed, 18.3, y + 0.42, cz, 0.03);
    P.box(g, 6.6, 0.06, 0.7, M.wood, 18.3, y + 0.87, cz, 0.015);
    for (let i = 0; i < 6; i++) {
      const x = 20.8 - i * 1.0;
      const keyPivot = new THREE.Group();
      keyPivot.position.set(x, y + 0.92, cz + 0.2);
      P.box(keyPivot, 0.5, 0.06, 0.42, M.cream, 0, 0.03, -0.18, 0.02);
      P.box(keyPivot, 0.5, 0.02, 0.06, M.bakelite, 0, 0.01, 0.04, 0.005);
      g.add(keyPivot);
      this.pipeKeys.push(keyPivot);
      const plate = P.box(g, 0.24, 0.08, 0.01, M.brass, x, y + 0.6, cz + 0.305, 0.005);
      this.interact(keyPivot, {
        who: 'theo',
        range: 2.2,
        label: () => (this.state?.puzzles.solved.melody ? `Play pipe ${i + 1}` : `Play pipe ${i + 1}`),
        use: () => {
          this.playPipe(i, true);
          this.ctx.send({ type: 'pipe', index: i });
        },
      });
    }
    // Progress lamps above the keys
    for (let k = 0; k < 5; k++) {
      const lamp = P.sphere(g, 0.045, lampMat(), 17.3 + k * 0.5, y + 3.15, zWall - 0.12, 12);
      this.pipeLamps.push(lamp);
    }
    this.w.zones.theo.add(g);
    this.w.collider(15.0, 21.6, zWall - 1.45, zWall, y, y + 3);
    this.organPos = new THREE.Vector3(18.3, y + 1.6, zWall - 0.4);
  }

  playPipe(i, local) {
    const p = this.pipes[i];
    if (!p) return;
    p.glow = 1;
    const key = this.pipeKeys[i];
    key.rotation.x = 0.12;
    const pos = new THREE.Vector3(p.x, CELLAR_Y + 1.6, ROOMS.workshop.z1 - 0.35);
    if (local || this.ctx.character() === 'theo') audio.pipe(i, pos);
    else audio.pipe(i, null, 1.2); // Upstairs, the pipes carry the sound through the house.
  }

  // ---------- puzzle 4: pressure (Theo turns, Mira reads) ----------

  buildGauges() {
    const M = this.M;
    const a = this.w.anchors.gauges;
    const g = new THREE.Group();
    P.box(g, 2.0, 0.9, 0.05, M.woodRed, 0, 0, -0.02, 0.02);
    const plate = P.box(g, 0.9, 0.09, 0.01, M.brass, 0, 0.36, 0.01, 0.005);
    this.gauges = [];
    for (let i = 0; i < 3; i++) {
      const x = -0.65 + i * 0.65;
      const body = P.cyl(g, 0.26, 0.26, 0.08, M.brass, x, -0.02, 0.03, 40);
      body.rotation.x = Math.PI / 2;
      const faceMat = new THREE.MeshStandardMaterial({ roughness: 0.5 });
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.235, 48), faceMat);
      face.position.set(x, -0.02, 0.071);
      g.add(face);
      const glass = new THREE.Mesh(new THREE.CircleGeometry(0.235, 48), this.M.glass);
      glass.position.set(x, -0.02, 0.085);
      g.add(glass);
      const needle = new THREE.Group();
      needle.position.set(x, -0.02, 0.078);
      const nm = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.012), new THREE.MeshStandardMaterial({ color: 0x8a1010, roughness: 0.4 }));
      nm.position.x = 0.08;
      needle.add(nm);
      P.sphere(needle, 0.018, M.brass, 0, 0, 0.004, 10);
      g.add(needle);
      this.gauges.push({ faceMat, needle });
      this.interact(face, {
        who: 'any',
        range: 3.2,
        label: () => `The ${VALVE_NAMES[i]} gauge reads ${this.gaugeShown[i].toFixed(1)} bar`,
        use: () => this.ctx.toast(`The ${VALVE_NAMES[i]} gauge: ${Math.round(this.gaugeShown[i])} bar, the green mark is where it has to rest.`),
      });
    }
    g.position.copy(a.pos);
    g.rotation.y = Math.PI;
    this.w.zones.mira.add(g);
  }

  buildValves() {
    const M = this.M;
    const a = this.w.anchors.valves;
    const y = a.pos.y;
    this.valves = [];
    for (let i = 0; i < 3; i++) {
      const z = -1.1 + i * 1.1;
      const g = new THREE.Group();
      // Pipe stub from the wall
      P.cyl(g, 0.06, 0.06, 0.45, M.iron, 0, 0, 0.2, 14).rotation.x = Math.PI / 2;
      P.cyl(g, 0.1, 0.1, 0.16, M.brass, 0, 0, 0.36, 20).rotation.x = Math.PI / 2;
      const wheel = new THREE.Group();
      wheel.position.z = 0.48;
      const paint = new THREE.MeshStandardMaterial({ color: VALVE_COLORS[i], roughness: 0.45, metalness: 0.2 });
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 10, 32), paint);
      rim.castShadow = true;
      wheel.add(rim);
      for (let s = 0; s < 4; s++) {
        const sp = P.box(wheel, 0.38, 0.03, 0.025, paint, 0, 0, 0, 0.008);
        sp.rotation.z = (s / 4) * Math.PI;
      }
      P.sphere(wheel, 0.045, M.brass, 0, 0, 0.02, 12);
      g.add(wheel);
      // Position dial underneath: 0..4
      const dial = new THREE.Group();
      dial.position.set(0, -0.42, 0.06);
      const dc = document.createElement('canvas');
      dc.width = dc.height = 256;
      const ctx = dc.getContext('2d');
      ctx.fillStyle = '#e8dcc0';
      ctx.beginPath();
      ctx.arc(128, 128, 124, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a120a';
      ctx.font = '600 44px Georgia';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let v = 0; v <= 4; v++) {
        const ang = (-210 + v * 60) * (Math.PI / 180);
        ctx.fillText(String(v), 128 + Math.cos(ang) * 86, 128 + Math.sin(ang) * 86);
      }
      ctx.fillStyle = VALVE_COLORS[i];
      ctx.fillRect(78, 170, 100, 26);
      const dface = new THREE.Mesh(new THREE.CircleGeometry(0.1, 32), new THREE.MeshStandardMaterial({ map: canvasTex(dc), roughness: 0.6 }));
      dial.add(dface);
      P.cyl(dial, 0.105, 0.105, 0.02, M.brass, 0, 0, -0.012, 24).rotation.x = Math.PI / 2;
      const ptr = new THREE.Group();
      const pm = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.008), new THREE.MeshBasicMaterial({ color: 0x111111 }));
      pm.position.x = 0.035;
      pm.position.z = 0.004;
      ptr.add(pm);
      dial.add(ptr);
      g.add(dial);
      // Pipe up to the ceiling
      this.w.zones.theo.add(P.pipe(M, new THREE.Vector3(a.pos.x + 0.2, y + 1.3, z), new THREE.Vector3(a.pos.x + 0.2, y + 3.2, z), 0.05, M.copper));
      g.position.set(a.pos.x, y + 1.3, z);
      g.rotation.y = Math.PI / 2;
      this.w.zones.theo.add(g);
      this.valves.push({ wheel, ptr, shown: 0, g });
      this.interact(wheel, {
        who: 'theo',
        label: () => {
          if (this.state?.puzzles.solved.valves) return null;
          if (!this.state?.puzzles.solved.melody) return `The ${VALVE_NAMES[i]} valve is rusted shut.`;
          return `${VALVE_NAMES[i][0].toUpperCase() + VALVE_NAMES[i].slice(1)} valve: click to open, right-click to close`;
        },
        use: (button) => {
          const p = this.worldPos(g);
          if (!this.state?.puzzles.solved.melody) return audio.clunk(p);
          audio.creak(p, 0.12);
          this.ctx.send({ type: 'valve', index: i, dir: button === 2 ? -1 : 1 });
        },
      });
    }
    // Panel plate with the three colours
    const plate = new THREE.Group();
    P.box(plate, 0.04, 2.0, 3.0, M.woodDark, 0, 0, 0, 0.01);
    plate.position.set(a.pos.x + 0.02, y + 1.2, 0);
    this.w.zones.theo.add(plate);
  }

  // ---------- puzzle 5: the levers ----------

  buildLevers() {
    const M = this.M;
    this.levers = {};
    for (const who of ['mira', 'theo']) {
      const a = this.w.anchors[who === 'mira' ? 'leverMira' : 'leverTheo'];
      const knob = new THREE.MeshStandardMaterial({ color: who === 'mira' ? 0xc8961e : 0x1f7a7a, roughness: 0.35, metalness: 0.3 });
      const lv = P.lever(M, knob);
      lv.position.copy(a.pos);
      this.w.zones.cons.add(lv);
      this.w.footprint(a.pos.x, a.pos.z, 0.56, 0.56, 0, 0, 1);
      const plateCv = document.createElement('canvas');
      plateCv.width = 512;
      plateCv.height = 128;
      const c = plateCv.getContext('2d');
      c.fillStyle = '#c9a55a';
      c.fillRect(0, 0, 512, 128);
      c.fillStyle = '#2a1a08';
      c.font = 'italic 600 64px Georgia';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(who === 'mira' ? 'for Mira' : 'for Theo', 256, 66);
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.1), new THREE.MeshStandardMaterial({ map: canvasTex(plateCv), metalness: 0.6, roughness: 0.4 }));
      plate.position.set(0, 0.7, 0.255);
      lv.add(plate);
      // A painted arrow on the top shows which way the handle travels.
      const arrowCv = document.createElement('canvas');
      arrowCv.width = 256;
      arrowCv.height = 256;
      const ac = arrowCv.getContext('2d');
      ac.fillStyle = '#efe4c4';
      ac.beginPath();
      ac.moveTo(128, 250);
      ac.lineTo(40, 150);
      ac.lineTo(96, 150);
      ac.lineTo(96, 70);
      ac.lineTo(160, 70);
      ac.lineTo(160, 150);
      ac.lineTo(216, 150);
      ac.closePath();
      ac.fill();
      ac.font = '700 58px Georgia, serif';
      ac.textAlign = 'center';
      ac.textBaseline = 'middle';
      ac.fillText('PULL', 128, 34);
      const arrowTex = canvasTex(arrowCv);
      const arrow = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshStandardMaterial({ map: arrowTex, transparent: true, roughness: 0.6, emissive: 0x403a28, emissiveMap: arrowTex }));
      arrow.rotation.x = -Math.PI / 2;
      arrow.position.set(0.15, 0.952, 0.04);
      arrow.renderOrder = 1;
      lv.add(arrow);
      this.levers[who] = { g: lv, pivot: lv.userData.pivot, pulled: 0 };
      this.interact(lv, {
        who,
        label: () => {
          if (!this.state) return null;
          if (this.state.puzzles.solved.levers) return null;
          if (!this.state.puzzles.solved.valves) return 'The lever is locked.';
          if (!this.canUse(who)) return who === 'mira' ? 'Mira’s lever. Yours is across the room.' : 'Theo’s lever. Yours is across the room.';
          const other = who === 'mira' ? 'theo' : 'mira';
          const name = other === 'mira' ? 'Mira' : 'Theo';
          if (this.state.puzzles.levers[other]) return `${name}'s lever is pulled. Pull yours NOW`;
          if (this.state.puzzles.levers[who]) return `Waiting for ${name} to pull...`;
          return `Pull your lever at the same moment as ${name}. Count down on the radio: 3, 2, 1`;
        },
        use: () => {
          if (!this.state?.puzzles.solved.valves || !this.canUse(who)) return audio.clunk(lv.position);
          audio.clunk(lv.position);
          this.levers[who].pulled = 1;
          this.ctx.send({ type: 'lever', who });
        },
      });
    }
  }

  buildResonator() {
    const M = this.M;
    const a = this.w.anchors.resonator;
    const g = new THREE.Group();
    // Base plinth
    g.add(P.mesh(new THREE.CylinderGeometry(1.25, 1.4, 0.35, 48), M.iron, 0, 0.175, 0));
    g.add(P.mesh(new THREE.CylinderGeometry(1.1, 1.15, 0.12, 48), M.brass, 0, 0.41, 0));
    // Coils
    for (let k = 0; k < 6; k++) {
      const t = P.mesh(new THREE.TorusGeometry(0.42 - k * 0.02, 0.05, 12, 48), M.copper, 0, 0.6 + k * 0.11, 0);
      t.rotation.x = Math.PI / 2;
      g.add(t);
    }
    g.add(P.mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.8, 24), M.brass, 0, 1.3, 0));
    // Glass orb
    const orbMat = resonatorMaterial();
    this.w.shaders.push(orbMat);
    this.orbMat = orbMat;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.55, 48, 32), orbMat);
    orb.position.y = 2.6;
    g.add(orb);
    const orbGlass = new THREE.Mesh(new THREE.SphereGeometry(0.56, 48, 32), M.glass);
    orbGlass.position.y = 2.6;
    g.add(orbGlass);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 16), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffd9a0, emissiveIntensity: 0 }));
    core.position.y = 2.6;
    g.add(core);
    this.resCore = core;
    // Rings around the orb
    this.resRings = [];
    for (let k = 0; k < 3; k++) {
      const ring = P.mesh(new THREE.TorusGeometry(0.8 + k * 0.14, 0.02, 8, 64), M.brass, 0, 2.6, 0);
      ring.rotation.x = Math.PI / 2 + k * 0.5;
      ring.rotation.y = k * 0.8;
      g.add(ring);
      this.resRings.push(ring);
    }
    // Four arms holding horns, each a brass bell pointing outwards
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const arm = new THREE.Group();
      arm.rotation.y = ang;
      const rod = P.mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.0, 10), M.brass, 0.5, 1.4, 0);
      rod.rotation.z = Math.PI / 2;
      arm.add(rod);
      const pts = [];
      for (let s = 0; s <= 16; s++) {
        const t = s / 16;
        pts.push(new THREE.Vector2(0.04 + Math.pow(t, 3) * 0.3, t * 0.7));
      }
      const horn = P.mesh(new THREE.LatheGeometry(pts, 32), M.brass, 1.0, 1.4, 0);
      horn.material = M.brass;
      horn.rotation.z = -Math.PI / 2;
      arm.add(horn);
      g.add(arm);
    }
    // Inner glow light, used in the ending
    this.resLight = new THREE.PointLight(0xffd0a0, 0, 14, 2);
    this.resLight.position.y = 2.6;
    g.add(this.resLight);
    g.position.copy(a.pos);
    this.w.zones.cons.add(g);
    this.w.footprint(a.pos.x, a.pos.z, 2.8, 2.8, 0, 0, 3);
    this.resonator = g;
    this.interact(g, { who: 'any', range: 3.5, label: () => (this.state?.puzzles.solved.levers ? null : 'The Resonator. Two levers, one breath.'), use: () => audio.tone({ freq: 110, dur: 2, type: 'sine', gain: 0.1, pos: a.pos }) });
  }

  buildTapes() {
    const anchors = {
      study: this.w.anchors.tapeStudy,
      store: this.w.anchors.tapeStore,
      library: this.w.anchors.tapeLibrary,
      workshop: this.w.anchors.tapeWorkshop,
      boiler: this.w.anchors.tapeBoiler,
      cons: this.w.anchors.tapeCons,
    };
    this.tapes = {};
    for (const [id, a] of Object.entries(anchors)) {
      const t = P.tapeRecorder(this.M);
      t.position.copy(a.pos);
      t.rotation.y = a.ry || 0;
      const led = t.userData.led;
      led.material = led.material.clone();
      this.w.zones[a.zone].add(t);
      this.tapes[id] = { g: t, led, playing: 0, heard: false };
      this.interact(t, {
        who: 'any',
        label: () => (this.ctx.story.isPlaying(id) ? 'Stop the tape' : this.tapes[id].heard ? 'Play the tape again' : 'Play the tape'),
        use: () => {
          audio.click(t.position);
          this.ctx.story.toggleTape(id, t.position);
        },
      });
    }
  }

  buildRadio() {
    const a = this.w.anchors.studyRadio;
    this.interact(a.obj, { who: 'any', label: () => 'Grandpa’s radio. Listen again', use: () => this.ctx.story.replayBroadcast() });
  }

  worldPos(obj) {
    return obj.getWorldPosition(new THREE.Vector3());
  }

  // ---------- state ----------

  /** Called once per game with its solution: draws the papers and gauge faces. */
  setSolution(solution) {
    this.solution = solution;
    this.docs = {
      blueprint: blueprintCanvas(solution),
      chalkboard: chalkboardCanvas(solution),
      card: musicCardCanvas(solution),
    };
    const swap = (mat, cv) => {
      if (mat.map) mat.map.dispose();
      mat.map = canvasTex(cv);
      mat.needsUpdate = true;
    };
    swap(this.blueprintMat, this.docs.blueprint);
    swap(this.chalkMat, this.docs.chalkboard);
    swap(this.cardMat, this.docs.card);
    this.fuseLabels.forEach((lab, i) => swap(lab.material, fuseLabelCanvas(solution.fuseSymbols[i])));
    this.gauges.forEach((gg, i) => swap(gg.faceMat, gaugeFaceCanvas(solution.gaugeTargets[i], VALVE_COLORS[i])));
  }

  /** Apply a full state snapshot. `instant` skips door animations (joining, restarts). */
  applyState(view, instant = false) {
    const prev = this.state;
    this.state = view;
    const P = view.puzzles;
    const S = P.solved;
    this.w.setPower(S.fuses, instant);
    this.doors.power.setOpen(S.fuses, instant);
    this.doors.study.setOpen(S.glyphs, instant);
    this.doors.gate.setOpen(S.melody, instant);
    this.doors.bookcase.setOpen(S.valves, instant);
    this.doors.stairGate.setOpen(S.valves, instant);
    for (const h of this.doors.hatch) h.setOpen(S.valves, instant);
    this.doors.garden.setOpen(S.levers, instant);
    this.fuseLamp.material.emissive.set(S.fuses ? 0x20ff40 : 0xff2010);
    this.powerDoorLamp.material.emissive.set(S.fuses ? 0x20ff40 : 0xff2010);
    this.glyphLamp.material.emissive.set(S.glyphs ? 0x20ff40 : 0xff2010);
    this.glyphLamp.material.emissiveIntensity = S.fuses ? 2 : 0;
    if (instant || !prev) {
      this.gaugeShown = [...view.gauges];
      this.valves.forEach((v, i) => (v.shown = P.valves[i]));
      this.glyphDials.forEach((d, i) => (d.shown = P.glyphDials[i]));
    }
    this.resonatorTarget = S.levers ? 1 : S.valves ? 0.15 : 0;
  }

  onEvent(e, mine) {
    const P = this.state?.puzzles;
    switch (e.name) {
      case 'fuse':
        audio.clunk(this.worldPos(this.fuseLevers[e.index]));
        break;
      case 'glyphWrong':
        audio.error(this.worldPos(this.glyphLock));
        this.glyphLamp.material.emissive.set(0xff2010);
        this.wrongFlash = 1;
        break;
      case 'pipe':
        if (!mine) this.playPipe(e.index, false);
        break;
      case 'melodyWrong':
        this.melodyFail = 1.2;
        audio.tone({ freq: 70, dur: 0.8, type: 'sawtooth', gain: 0.12, pos: this.organPos });
        break;
      case 'valve':
        audio.steam(this.worldPos(this.valves[e.index].g), 0.9, 0.18);
        if (this.ctx.character() === 'mira') audio.tone({ freq: 400 + e.value * 60, dur: 0.6, type: 'sine', gain: 0.03 });
        break;
      case 'valveStuck':
        audio.clunk(this.worldPos(this.valves[e.index].g));
        break;
      case 'lever':
        this.levers[e.who].pulled = 1;
        break;
      case 'leverMiss':
        this.levers[e.who].pulled = 0;
        audio.clunk(this.levers[e.who].g.position);
        break;
      case 'solved':
        break;
      default:
        break;
    }
  }

  update(dt, t) {
    for (const d of Object.values(this.doors)) {
      if (Array.isArray(d)) d.forEach((x) => x.update(dt));
      else d.update(dt);
    }
    if (!this.state) return;
    const P = this.state.puzzles;
    // Fuse levers
    this.fuseLevers.forEach((lv, i) => {
      const target = P.fuses[i] ? FUSE_UP : FUSE_DOWN;
      lv.rotation.x += (target - lv.rotation.x) * Math.min(1, dt * 12);
    });
    // Glyph dials (shortest way round)
    this.glyphDials.forEach((d, i) => {
      const target = P.glyphDials[i];
      let diff = target - d.shown;
      if (diff > 4) diff -= 8;
      if (diff < -4) diff += 8;
      d.shown += diff * Math.min(1, dt * 10);
      if (Math.abs(diff) < 0.001) d.shown = target;
      d.pivot.rotation.x = ((d.shown + 0.5) / 8) * Math.PI * 2;
    });
    if (this.handlePull > 0) {
      this.handlePull = Math.max(0, this.handlePull - dt * 2);
      this.glyphHandle.position.z = 0.02 + Math.sin(this.handlePull * Math.PI) * 0.05;
    }
    if (this.wrongFlash > 0) {
      this.wrongFlash = Math.max(0, this.wrongFlash - dt);
      this.glyphLamp.material.emissiveIntensity = (Math.sin(t * 30) > 0 ? 3 : 0.3) * (this.wrongFlash > 0 ? 1 : 0) || (P.solved.fuses ? 2 : 0);
    }
    // Music box
    if (this.musicPlaying > 0) {
      this.musicPlaying -= dt;
      this.musicBox.lid.rotation.x += (-1.6 - this.musicBox.lid.rotation.x) * Math.min(1, dt * 4);
      this.musicBox.drum.rotation.x += dt * 2;
      this.musicBox.key.rotation.x -= dt * 3;
    } else {
      this.musicBox.lid.rotation.x += (0 - this.musicBox.lid.rotation.x) * Math.min(1, dt * 2);
    }
    // Organ
    for (const p of this.pipes) {
      p.glow = Math.max(0, p.glow - dt * 1.2);
      p.pipe.scale.x = p.pipe.scale.z = 1 + p.glow * 0.04 * Math.sin(t * 60);
    }
    for (const k of this.pipeKeys) k.rotation.x += (0 - k.rotation.x) * Math.min(1, dt * 8);
    const lit = P.solved.melody ? 5 : P.melodyInput.length;
    this.melodyFail = Math.max(0, (this.melodyFail || 0) - dt);
    this.pipeLamps.forEach((l, k) => {
      if (this.melodyFail > 0) {
        l.material.emissive.set(0xff2010);
        l.material.emissiveIntensity = Math.sin(t * 25) > 0 ? 3 : 0;
      } else {
        l.material.emissive.set(P.solved.melody ? 0x30ff60 : 0xffb050);
        l.material.emissiveIntensity = k < lit ? 3 : 0.05;
      }
    });
    // Gauges: needles chase the true value with a little pressure wobble
    const g = gaugeValues(P.valves);
    this.gauges.forEach((gg, i) => {
      this.gaugeShown[i] += (g[i] - this.gaugeShown[i]) * Math.min(1, dt * 1.6);
      const wob = Math.sin(t * 7 + i * 2) * 0.05 + Math.sin(t * 13 + i) * 0.03;
      const v = this.gaugeShown[i] + wob;
      const deg = -225 + (v / 12) * 270;
      gg.needle.rotation.z = -deg * (Math.PI / 180);
    });
    this.valves.forEach((v, i) => {
      v.shown += (P.valves[i] - v.shown) * Math.min(1, dt * 5);
      v.wheel.rotation.z = -v.shown * (Math.PI / 2);
      v.ptr.rotation.z = -(-210 + v.shown * 60) * (Math.PI / 180);
    });
    // Levers
    for (const lv of Object.values(this.levers)) {
      const target = lv.pulled || P.solved.levers ? 0.6 : -0.6;
      lv.pivot.rotation.x += (target - lv.pivot.rotation.x) * Math.min(1, dt * 8);
    }
    // Resonator
    this.resonatorPower += ((this.resonatorTarget || 0) - this.resonatorPower) * Math.min(1, dt * 0.5);
    const rp = this.resonatorPower;
    this.orbMat.uniforms.uPower.value = rp;
    this.resCore.material.emissiveIntensity = rp * 12;
    this.resLight.intensity = rp * 30;
    this.resRings.forEach((r, k) => {
      r.rotation.z += dt * (0.1 + rp * (1.2 + k * 0.6)) * (k % 2 ? -1 : 1);
    });
    // Tapes
    for (const [id, tp] of Object.entries(this.tapes)) {
      const playing = this.ctx.story.isPlaying(id);
      tp.led.material.emissiveIntensity = playing ? 3 : 0;
      if (playing) tp.g.children.forEach((c) => c.userData.spin && (c.rotation.y += dt * 4));
    }
  }
}
