// First-person movement, your own arms (radio and torch), and your partner as a real person.

import * as THREE from 'three';
import { audio } from './audio.js';
import { FirstPersonArms, CharacterRig } from './characters.js';

const EYE = 1.62;
const CROUCH_EYE = 1.05;
const RADIUS = 0.28;

export class Player {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.eye = EYE;
    this.bob = 0;
    this.bobAmt = 0;
    this.stepDist = 0;
    this.surface = 'wood';
    this.keys = new Set();
    this.enabled = false;
    this.sensitivity = 1;
    this.invertY = false;
    this.fallV = 0;
    this.moving = false;
    this.sprinting = false;
    this.character = 'mira';

    // Torch: a spotlight carried with the camera.
    this.torch = new THREE.SpotLight(0xfff0d8, 0, 26, Math.PI / 6, 0.65, 1.25);
    this.torch.castShadow = true;
    this.torch.shadow.mapSize.set(1024, 1024);
    this.torch.shadow.bias = -0.0008;
    this.torch.shadow.normalBias = 0.02;
    this.torch.shadow.camera.near = 0.1;
    this.torch.shadow.camera.far = 22;
    this.torch.position.set(0.2, -0.2, -0.6);
    this.torch.target.position.set(0.04, -0.2, -4);
    camera.add(this.torch, this.torch.target);
    this.torchOn = false;
    this.torchLevel = 0;

    this.view = new FirstPersonArms(camera);
  }

  setCharacter(c) {
    this.character = c;
    this.view.setCharacter(c);
  }

  spawn(pos, yaw) {
    this.pos.copy(pos);
    this.yaw = yaw;
    this.pitch = -0.05;
    this.vel.set(0, 0, 0);
    this.fallV = 0;
    const g = this.world.groundAt(pos.x, pos.z, pos.y + 0.5);
    if (g.y > -Infinity) this.pos.y = g.y;
  }

  toggleTorch(force) {
    this.torchOn = force ?? !this.torchOn;
    audio.click(null);
  }

  look(dx, dy) {
    const s = 0.0022 * this.sensitivity;
    this.yaw -= dx * s;
    this.pitch -= dy * s * (this.invertY ? -1 : 1);
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.45, 1.45);
    this.view.sway(dx, dy);
  }

  collide(x, z, feetY) {
    const y0 = feetY + 0.35;
    const y1 = feetY + this.eye + 0.1;
    let px = x;
    let pz = z;
    for (let iter = 0; iter < 3; iter++) {
      for (const c of this.world.colliders) {
        if (!c.enabled || c.maxY < y0 || c.minY > y1) continue;
        const cx = THREE.MathUtils.clamp(px, c.minX, c.maxX);
        const cz = THREE.MathUtils.clamp(pz, c.minZ, c.maxZ);
        const dx = px - cx;
        const dz = pz - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < RADIUS * RADIUS) {
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            px = cx + (dx / d) * RADIUS;
            pz = cz + (dz / d) * RADIUS;
          } else {
            // Centre inside the box: push out along the shallowest axis.
            const pushL = px - c.minX + RADIUS;
            const pushR = c.maxX - px + RADIUS;
            const pushB = pz - c.minZ + RADIUS;
            const pushF = c.maxZ - pz + RADIUS;
            const m = Math.min(pushL, pushR, pushB, pushF);
            if (m === pushL) px = c.minX - RADIUS;
            else if (m === pushR) px = c.maxX + RADIUS;
            else if (m === pushB) pz = c.minZ - RADIUS;
            else pz = c.maxZ + RADIUS;
          }
        }
      }
    }
    return [px, pz];
  }

  update(dt) {
    const k = this.keys;
    let fx = 0;
    let fz = 0;
    if (this.enabled) {
      if (k.has('KeyW') || k.has('ArrowUp')) fz -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) fz += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) fx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) fx += 1;
    }
    const crouch = this.enabled && (k.has('KeyC') || k.has('ControlLeft'));
    this.sprinting = this.enabled && (k.has('ShiftLeft') || k.has('ShiftRight')) && !crouch;
    const speed = crouch ? 1.4 : this.sprinting ? 4.6 : 2.7;
    const len = Math.hypot(fx, fz);
    const want = new THREE.Vector3();
    if (len > 0) {
      fx /= len;
      fz /= len;
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      want.set(fx * c + fz * s, 0, -fx * s + fz * c).multiplyScalar(speed);
    }
    const accel = len > 0 ? 12 : 10;
    this.vel.x += (want.x - this.vel.x) * Math.min(1, dt * accel);
    this.vel.z += (want.z - this.vel.z) * Math.min(1, dt * accel);

    // Horizontal move with collision and step limits.
    const nx = this.pos.x + this.vel.x * dt;
    const nz = this.pos.z + this.vel.z * dt;
    let [cx, cz] = this.collide(nx, nz, this.pos.y);
    let g = this.world.groundAt(cx, cz, this.pos.y);
    if (g.y === -Infinity) {
      // Nothing walkable there (or a wall of floor too high): try axis by axis.
      [cx, cz] = this.collide(nx, this.pos.z, this.pos.y);
      g = this.world.groundAt(cx, cz, this.pos.y);
      if (g.y === -Infinity) {
        [cx, cz] = this.collide(this.pos.x, nz, this.pos.y);
        g = this.world.groundAt(cx, cz, this.pos.y);
      }
    }
    if (g.y > -Infinity) {
      const moved = Math.hypot(cx - this.pos.x, cz - this.pos.z);
      this.pos.x = cx;
      this.pos.z = cz;
      // Vertical: step up instantly-ish, fall with gravity.
      if (g.y >= this.pos.y) {
        this.pos.y += (g.y - this.pos.y) * Math.min(1, dt * 18);
        this.fallV = 0;
      } else {
        this.fallV += 18 * dt;
        this.pos.y = Math.max(g.y, this.pos.y - this.fallV * dt);
        if (this.pos.y === g.y) this.fallV = 0;
      }
      this.surface = g.surface;
      this.moving = moved > 0.001 && len > 0;
      if (this.moving) {
        this.stepDist += moved;
        this.bob += moved * (this.sprinting ? 2.2 : 2.6);
        const stride = this.sprinting ? 0.85 : crouch ? 0.5 : 0.68;
        if (this.stepDist > stride) {
          this.stepDist = 0;
          audio.footstep(this.onRug() ? 'rug' : this.surface, null);
        }
      }
    }
    this.bobAmt += ((this.moving ? (this.sprinting ? 1.4 : 1) : 0) - this.bobAmt) * Math.min(1, dt * 6);
    this.eye += ((crouch ? CROUCH_EYE : EYE) - this.eye) * Math.min(1, dt * 10);

    const by = Math.sin(this.bob * Math.PI) * 0.035 * this.bobAmt;
    const bx = Math.cos(this.bob * Math.PI * 0.5) * 0.025 * this.bobAmt;
    this.camera.position.set(this.pos.x + bx * Math.cos(this.yaw), this.pos.y + this.eye + by, this.pos.z - bx * Math.sin(this.yaw));
    this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bob * Math.PI * 0.5) * 0.004 * this.bobAmt, 'YXZ');

    this.torchLevel += ((this.torchOn ? 1 : 0) - this.torchLevel) * Math.min(1, dt * 20);
    // Close to a wall or a panel the beam would burn the hotspot to white; ease it down with distance.
    if ((this.torchFrame = (this.torchFrame || 0) + 1) % 3 === 0 && this.torchLevel > 0.01) this.torchNear = this.lookDistance(4);
    const near = this.torchNear ?? 4;
    // Light falls off with the square of distance, so dim by the same rule: the lit spot then
    // looks about as bright at arm's length as across the room.
    const nearK = Math.min(1, Math.max(0.12, (near / 2.2) ** 2));
    this.torchDim = (this.torchDim ?? 1) + (nearK - (this.torchDim ?? 1)) * Math.min(1, dt * 8);
    this.torch.intensity = 15 * this.torchLevel * this.torchDim * (0.97 + Math.random() * 0.03);
    // A dark torch casts nothing: skip its shadow pass (a few hundred draws) until it is lit again.
    this.torch.shadow.autoUpdate = this.torchLevel > 0.01;
    this.view.update(dt, this.bob, this.bobAmt, this.torchLevel);
  }

  /** Distance along the view to the nearest solid box (walls, furniture), up to max. */
  lookDistance(max) {
    const o = this.camera.position;
    const cp = Math.cos(this.pitch);
    const dx = -Math.sin(this.yaw) * cp;
    const dy = Math.sin(this.pitch);
    const dz = -Math.cos(this.yaw) * cp;
    let best = max;
    for (const c of this.world.colliders) {
      if (!c.enabled) continue;
      let t0 = 0;
      let t1 = best;
      const slab = (o0, d, lo, hi) => {
        if (Math.abs(d) < 1e-6) return o0 >= lo && o0 <= hi;
        let a = (lo - o0) / d;
        let b = (hi - o0) / d;
        if (a > b) [a, b] = [b, a];
        if (a > t0) t0 = a;
        if (b < t1) t1 = b;
        return t0 <= t1;
      };
      if (slab(o.x, dx, c.minX, c.maxX) && slab(o.y, dy, c.minY, c.maxY) && slab(o.z, dz, c.minZ, c.maxZ) && t0 > 0) best = t0;
    }
    return best;
  }

  onRug() {
    const { x, z } = this.pos;
    return (x > -22.2 && x < -18.6 && z > -0.7 && z < 1.9) || (x > -11.1 && x < -6.9 && z > -5.3 && z < -2.3);
  }

  forward() {
    return new THREE.Vector3(0, 0, -1).applyEuler(this.camera.rotation);
  }
}

// ---------- the other sibling ----------

export class Avatar {
  constructor(scene, character) {
    this.g = new THREE.Group();
    this.character = character;
    this.rig = new CharacterRig(character);
    this.rig.root.rotation.y = Math.PI; // the rig faces +z; our yaw looks down -z
    this.g.add(this.rig.root);
    // A small name card that fades in at a distance, so you can find each other.
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 64;
    const c = cv.getContext('2d');
    c.font = '600 30px "Inter", system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillStyle = 'rgba(10,10,12,0.55)';
    c.fillRect(70, 14, 116, 40);
    c.fillStyle = '#f3ecdc';
    c.fillText(character === 'mira' ? 'Mira' : 'Theo', 128, 45);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, opacity: 0 }));
    this.tag.scale.set(0.42, 0.105, 1);
    this.tag.position.y = 2.05;
    this.tag.renderOrder = 20;
    this.g.add(this.tag);

    this.target = new THREE.Vector3();
    this.targetYaw = 0;
    this.yaw = 0;
    this.speed = 0;
    this.pitch = 0;
    this.has = false;
    this.talking = false;
    this.torchOn = false;
    scene.add(this.g, this.rig.beam, this.rig.beamTarget);
    this.g.visible = false;
  }

  setPose(p) {
    // p = [x, y, z, yaw, pitch, flags]
    this.target.set(p[0], p[1], p[2]);
    this.targetYaw = p[3];
    this.pitch = p[4];
    this.torchOn = !!(p[5] & 1);
    if (!this.has) {
      this.g.position.copy(this.target);
      this.yaw = this.targetYaw;
      this.has = true;
    }
  }

  update(dt, t, camPos) {
    if (!this.has) return;
    const before = this.g.position.clone();
    this.g.position.lerp(this.target, Math.min(1, dt * 10));
    let dy = this.targetYaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * Math.min(1, dt * 10);
    this.g.rotation.y = this.yaw;
    const v = Math.hypot(this.g.position.x - before.x, this.g.position.z - before.z) / Math.max(dt, 1e-3);
    this.speed += (Math.min(v, 6) - this.speed) * Math.min(1, dt * 8);
    if (!this.g.visible) {
      this.rig.beam.intensity = 0;
      return;
    }
    this.rig.update(dt, { speed: this.speed, talking: this.talking, torch: this.torchOn, pitch: this.pitch || 0 });
    if (camPos) {
      const d = camPos.distanceTo(this.g.position);
      this.tag.material.opacity = THREE.MathUtils.clamp((d - 5) / 4, 0, 0.85);
    }
  }

  dispose(scene) {
    scene.remove(this.g);
  }
}
