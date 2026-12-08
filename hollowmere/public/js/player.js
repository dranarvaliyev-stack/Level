// First-person movement, the hands you see (radio and torch), and the partner's avatar.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { audio } from './audio.js';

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
    this.torch.position.set(0.17, -0.16, -0.52);
    this.torch.target.position.set(0.04, -0.2, -4);
    camera.add(this.torch, this.torch.target);
    this.torchOn = false;
    this.torchLevel = 0;

    this.view = new ViewModel(camera);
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
    this.torch.intensity = 15 * this.torchLevel * (0.97 + Math.random() * 0.03);
    this.view.update(dt, this.bob, this.bobAmt, this.torchLevel);
  }

  onRug() {
    const { x, z } = this.pos;
    return (x > -22.2 && x < -18.6 && z > -0.7 && z < 1.9) || (x > -11.1 && x < -6.9 && z > -5.3 && z < -2.3);
  }

  forward() {
    return new THREE.Vector3(0, 0, -1).applyEuler(this.camera.rotation);
  }
}

// ---------- hands ----------

const COATS = { mira: 0xb8861a, theo: 0x1f6a6a };

class ViewModel {
  constructor(camera) {
    this.root = new THREE.Group();
    camera.add(this.root);
    const skin = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.55 }); // leather gloves
    this.coat = new THREE.MeshStandardMaterial({ color: COATS.mira, roughness: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a3326, roughness: 0.45, metalness: 0.1 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.4 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.9, roughness: 0.3 });

    // Left hand: walkie-talkie
    this.radio = new THREE.Group();
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.062, 0.15, 0.036, 2, 0.008), dark);
    this.radio.add(body);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.09, 8), black);
    ant.position.set(0.017, 0.1, 0);
    this.radio.add(ant);
    const grille = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.045), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9 }));
    grille.position.set(0, -0.025, 0.0185);
    this.radio.add(grille);
    this.led = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a10, emissiveIntensity: 0 }));
    this.led.position.set(-0.02, 0.062, 0.019);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 12), black);
    knob.position.set(-0.016, 0.081, 0);
    this.radio.add(knob);
    this.radio.add(this.led);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.014), new THREE.MeshStandardMaterial({ color: 0x1a1206, emissive: 0xffa040, emissiveIntensity: 0.25 }));
    screen.position.set(0, 0.04, 0.0185);
    this.radio.add(screen);
    this.screen = screen;
    const handL = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.05, 4, 10), skin);
    handL.rotation.z = 1.3;
    handL.position.set(0.012, -0.045, -0.012);
    const thumbL = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.03, 4, 8), skin);
    thumbL.position.set(0.03, -0.01, 0.012);
    thumbL.rotation.z = 0.4;
    this.radio.add(thumbL);
    this.radio.add(handL);
    const sleeveL = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, 0.3, 12), this.coat);
    sleeveL.position.set(0.02, -0.2, 0.03);
    sleeveL.rotation.x = 0.5;
    this.radio.add(sleeveL);
    this.radio.position.set(-0.19, -0.19, -0.34);
    this.radio.rotation.set(0.15, 0.35, 0.12);
    this.root.add(this.radio);

    // Right hand: torch
    this.torch = new THREE.Group();
    const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.16, 14), metal);
    tb.rotation.x = Math.PI / 2;
    this.torch.add(tb);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.019, 0.04, 16), metal);
    head.rotation.x = Math.PI / 2;
    head.position.z = -0.095;
    this.torch.add(head);
    this.lens = new THREE.Mesh(new THREE.CircleGeometry(0.025, 16), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff2d0, emissiveIntensity: 0 }));
    this.lens.position.z = -0.116;
    this.lens.rotation.y = Math.PI;
    this.torch.add(this.lens);
    const handR = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.04, 4, 10), skin);
    handR.rotation.x = Math.PI / 2;
    handR.position.set(0.004, -0.006, 0.02);
    this.torch.add(handR);
    const sleeveR = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.046, 0.3, 12), this.coat);
    sleeveR.position.set(0.01, -0.06, 0.17);
    sleeveR.rotation.x = Math.PI / 2 - 0.3;
    this.torch.add(sleeveR);
    this.torch.position.set(0.19, -0.19, -0.36);
    this.torch.rotation.set(0.05, -0.08, 0);
    this.root.add(this.torch);

    this.root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.renderOrder = 10;
      }
    });
    this.swayX = 0;
    this.swayY = 0;
    this.talk = 0;
    this.recv = 0;
  }

  setCharacter(c) {
    this.coat.color.set(COATS[c] || COATS.mira);
  }

  sway(dx, dy) {
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00008, -0.02, 0.02);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00008, -0.02, 0.02);
  }

  update(dt, bob, amt, torch) {
    this.swayX *= 1 - Math.min(1, dt * 6);
    this.swayY *= 1 - Math.min(1, dt * 6);
    const bx = Math.cos(bob * Math.PI * 0.5) * 0.008 * amt;
    const by = Math.abs(Math.sin(bob * Math.PI * 0.5)) * 0.008 * amt;
    this.root.position.set(this.swayX + bx, this.swayY - by, 0);
    // Raise the radio while talking.
    const raise = this.talk;
    this.radio.position.set(-0.19 + raise * 0.07, -0.19 + raise * 0.08, -0.34 + raise * 0.07);
    this.radio.rotation.set(0.15 + raise * 0.3, 0.35 - raise * 0.1, 0.12);
    this.led.material.emissive.set(this.talk > 0.5 ? 0xff2a10 : 0x30ff60);
    this.led.material.emissiveIntensity = Math.max(this.talk, this.recv) * 4;
    this.recv = Math.max(0, this.recv - dt * 2);
    this.lens.material.emissiveIntensity = torch * 6;
  }
}

// ---------- the other sibling ----------

const HAIR = { mira: 0x2a1810, theo: 0x3a2a1a };

export class Avatar {
  constructor(scene, character) {
    this.g = new THREE.Group();
    this.character = character;
    const coat = new THREE.MeshStandardMaterial({ color: COATS[character] || 0x888888, roughness: 0.85 });
    const trousers = new THREE.MeshStandardMaterial({ color: character === 'mira' ? 0x2a2a34 : 0x3a3428, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd8a888, roughness: 0.6 });
    const hair = new THREE.MeshStandardMaterial({ color: HAIR[character], roughness: 0.8 });
    const boots = new THREE.MeshStandardMaterial({ color: 0x1a120c, roughness: 0.6 });
    const add = (geo, mat, x, y, z, parent = this.g) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    this.hips = new THREE.Group();
    this.hips.position.y = 0.92;
    this.g.add(this.hips);
    this.legs = [];
    for (const sx of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(sx * 0.1, 0, 0);
      add(new THREE.CapsuleGeometry(0.075, 0.7, 4, 10), trousers, 0, -0.42, 0, leg);
      add(new THREE.BoxGeometry(0.12, 0.09, 0.24), boots, 0, -0.86, -0.04, leg);
      this.hips.add(leg);
      this.legs.push(leg);
    }
    // Torso: a long coat
    const torso = add(new THREE.CylinderGeometry(0.2, 0.25, 0.75, 16), coat, 0, 0.38, 0, this.hips);
    torso.scale.z = 0.7;
    if (character === 'mira') {
      const skirt = add(new THREE.CylinderGeometry(0.25, 0.3, 0.35, 16), coat, 0, -0.1, 0, this.hips);
      skirt.scale.z = 0.75;
    }
    add(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), skin, 0, 0.8, 0, this.hips);
    this.head = new THREE.Group();
    this.head.position.set(0, 0.95, 0);
    this.hips.add(this.head);
    add(new THREE.SphereGeometry(0.12, 20, 16), skin, 0, 0, 0, this.head).scale.set(0.9, 1.08, 1);
    const hairCap = add(new THREE.SphereGeometry(0.128, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.015, 0.01, this.head);
    if (character === 'mira') {
      add(new THREE.SphereGeometry(0.065, 12, 10), hair, 0, 0.06, 0.12, this.head); // bun
    } else {
      const beanie = add(new THREE.SphereGeometry(0.135, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshStandardMaterial({ color: 0x8a2a1a, roughness: 1 }), 0, 0.03, 0, this.head);
      add(new THREE.TorusGeometry(0.128, 0.02, 8, 24), beanie.material, 0, 0.03, 0, this.head).rotation.x = Math.PI / 2;
    }
    for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshStandardMaterial({ color: 0x111111 }), sx * 0.04, 0.01, -0.105, this.head);
    this.arms = [];
    for (const sx of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(sx * 0.27, 0.68, 0);
      add(new THREE.CapsuleGeometry(0.06, 0.5, 4, 10), coat, 0, -0.3, 0, arm);
      add(new THREE.SphereGeometry(0.055, 10, 8), skin, 0, -0.62, 0, arm);
      this.hips.add(arm);
      this.arms.push(arm);
    }
    // A torch beam they carry
    this.beam = new THREE.SpotLight(0xfff0d8, 0, 14, Math.PI / 8, 0.5, 1.6);
    this.beam.position.set(0.3, 1.3, -0.2);
    this.beam.target.position.set(0.3, 0.9, -4);
    this.g.add(this.beam, this.beam.target);
    // Name tag
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 64;
    const c = cv.getContext('2d');
    c.font = '600 34px "Cormorant Garamond", Georgia, serif';
    c.textAlign = 'center';
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.fillRect(48, 8, 160, 48);
    c.fillStyle = '#f3e7c9';
    c.fillText(character === 'mira' ? 'Mira' : 'Theo', 128, 44);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, opacity: 0.85 }));
    this.tag.scale.set(0.5, 0.125, 1);
    this.tag.position.y = 2.1;
    this.tag.renderOrder = 20;
    this.g.add(this.tag);

    this.target = new THREE.Vector3();
    this.targetYaw = 0;
    this.yaw = 0;
    this.walk = 0;
    this.speed = 0;
    this.has = false;
    this.talking = false;
    scene.add(this.g);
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

  update(dt, t) {
    if (!this.has) return;
    const before = this.g.position.clone();
    this.g.position.lerp(this.target, Math.min(1, dt * 10));
    let dy = this.targetYaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * Math.min(1, dt * 10);
    this.g.rotation.y = this.yaw;
    const v = before.distanceTo(this.g.position) / Math.max(dt, 1e-3);
    this.speed += (Math.min(v, 5) - this.speed) * Math.min(1, dt * 8);
    this.walk += dt * this.speed * 3.2;
    const swing = Math.sin(this.walk) * Math.min(1, this.speed / 2.5) * 0.6;
    this.legs[0].rotation.x = swing;
    this.legs[1].rotation.x = -swing;
    this.arms[0].rotation.x = -swing * 0.8;
    this.arms[1].rotation.x = this.talking ? -1.4 : swing * 0.8;
    this.hips.position.y = 0.92 + Math.abs(Math.cos(this.walk)) * 0.03 * Math.min(1, this.speed / 2);
    this.head.rotation.x = -(this.pitch || 0) * 0.6;
    this.beam.intensity = this.torchOn ? 14 : 0;
  }
}
