/**
 * The 3D street of "Reimagine Baku", drawn with three.js inside the map.
 *
 * Coordinates are metres from the middle of the chosen street: x east, y north, z up. The scene is
 * drawn twice per frame, left of the divider without the proposal and right of it with it, so
 * both halves share the same camera, sun and buildings.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MercatorCoordinate, type CustomLayerInterface, type Map as GLMap } from "maplibre-gl";
import { absolute } from "@/lib/base";
import { PMTiles } from "pmtiles";
import type { Plan } from "@/engine/simulate";

type P2 = [number, number];
export interface Street { line: [number, number][]; cls: string; metres: number }
export interface SceneState { plan: Plan; years: number; hour: number; split: number; before: string; after: string; dark: boolean }

const WIDTH: Record<string, number> = { trunk: 13, primary: 12, secondary: 10, tertiary: 8.5, unclassified: 7, residential: 7, living_street: 6, service: 4.5, pedestrian: 7, footway: 3, path: 2.5, steps: 3, track: 4, cycleway: 3 };
const REACH = 190; // metres around the middle that get detail

/** Sun over Baku on 1 June, local time. Same formula as the shade model of the pipeline. */
export function sunAt(hour: number, day = 152): { alt: number; az: number; dir: THREE.Vector3 } {
  const r = Math.PI / 180, b = (2 * Math.PI * (day - 81)) / 364, eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b), dec = 23.45 * Math.sin((2 * Math.PI * (284 + day)) / 365) * r;
  const H = 15 * (hour + (4 * (49.87 - 60) + eot) / 60 - 12) * r, p = 40.4 * r, alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)), az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(p) - Math.tan(dec) * Math.cos(p)) + Math.PI;
  return { alt: alt / r, az: az / r, dir: new THREE.Vector3(Math.sin(az) * Math.cos(alt), Math.cos(az) * Math.cos(alt), Math.sin(alt)) };
}
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

export class StreetScene implements CustomLayerInterface {
  readonly id = "sim3d"; readonly type = "custom" as const; readonly renderingMode = "3d" as const;
  private map!: GLMap; private r!: THREE.WebGLRenderer; private cam = new THREE.Camera(); private scene = new THREE.Scene();
  private sun = new THREE.DirectionalLight(0xffffff, 2.4); private hemi = new THREE.HemisphereLight(0xdcecff, 0x9a8f7a, 1.5);
  private now = new THREE.Group(); private next = new THREE.Group(); private casters = new THREE.Group(); private ribbonA = new THREE.Group(); private ribbonB = new THREE.Group();
  private trees: { mesh: THREE.InstancedMesh; at: { x: number; y: number; h: number; rot: number; delay: number }[]; trunk: THREE.InstancedMesh } | null = null;
  private lampLights: THREE.Mesh[] = []; private origin: P2 = [49.84, 40.38]; private model = new THREE.Matrix4(); private grow = 0; private growTo = 1; private ms = 0;
  /** After sunset: a dark sheet over the map, so that lamps have something to light. */
  private veil = Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { a: { value: 0 } }, vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}", fragmentShader: "uniform float a;void main(){gl_FragColor=vec4(.012,.04,.075,a);}" })), { frustumCulled: false, renderOrder: -10 });
  private lines: P2[][] = []; private streets: Street[] = []; private built = ""; private buildings: P2[][] = []; private lost = false;
  state: SceneState = { plan: {}, years: 12, hour: 14, split: 0.5, before: "#e67f27", after: "#2fae88", dark: false };

  constructor() {
    this.sun.castShadow = true; const s = this.sun.shadow; s.mapSize.set(2048, 2048); s.camera.near = 1; s.camera.far = 900; s.bias = -0.0006; s.normalBias = 0.25;
    for (const k of ["left", "bottom"] as const) s.camera[k] = -REACH; for (const k of ["right", "top"] as const) s.camera[k] = REACH;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.now, this.next, this.casters, this.ribbonA, this.ribbonB);
    this.scene.add(this.veil);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(REACH * 2, REACH * 2), new THREE.ShadowMaterial({ opacity: 0.3, depthWrite: false })); ground.position.z = 0.04; ground.receiveShadow = true; ground.name = "ground"; ground.renderOrder = -1; this.scene.add(ground);
  }

  onAdd(map: GLMap, gl: WebGL2RenderingContext) {
    this.map = map;
    this.r = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.r.autoClear = false; this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.outputColorSpace = THREE.SRGBColorSpace;
  }
  onRemove() { this.lost = true; this.r?.dispose(); }

  render(_gl: WebGL2RenderingContext, args: { defaultProjectionData: { mainMatrix: ArrayLike<number> } }) {
    if (!this.lines.length || this.lost) return;
    const t = performance.now(), dt = Math.min(60, t - this.ms); this.ms = t;
    if (Math.abs(this.grow - this.growTo) > 0.002) { this.grow += (this.growTo - this.grow) * Math.min(1, dt / 260); this.poseTrees(); this.map.triggerRepaint(); }
    this.cam.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix as number[]).multiply(this.model); this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
    const c = this.map.getCanvas(), W = c.width, H = c.height, x = Math.round(W * this.state.split);
    const pass = (from: number, to: number, after: boolean) => {
      if (to - from < 2) return;
      this.next.visible = after; this.ribbonA.visible = !after; this.ribbonB.visible = after;
      this.r.resetState(); this.r.setViewport(0, 0, W, H); this.r.setScissorTest(true); this.r.setScissor(from, 0, to - from, H); this.r.render(this.scene, this.cam);
    };
    pass(0, x, false); pass(x, W, true);
    this.r.setScissorTest(false); this.r.resetState();
  }

  /** Metres from the origin. */
  private local(p: [number, number]): P2 { const k = 111_320 * Math.cos((this.origin[1] * Math.PI) / 180); return [(p[0] - this.origin[0]) * k, (p[1] - this.origin[1]) * 111_132]; }
  toLngLat(p: P2): [number, number] { const k = 111_320 * Math.cos((this.origin[1] * Math.PI) / 180); return [this.origin[0] + p[0] / k, this.origin[1] + p[1] / 111_132]; }

  setStreets(streets: Street[], centre: [number, number]) {
    this.origin = centre; this.streets = streets;
    const m = MercatorCoordinate.fromLngLat(centre, 0), s = m.meterInMercatorCoordinateUnits();
    this.model.makeTranslation(m.x, m.y, m.z).multiply(new THREE.Matrix4().makeScale(s, -s, s));
    this.lines = streets.map((q) => q.line.map((p) => this.local(p))); this.built = "";
    this.loadBuildings(); this.loadTrees(); this.sync(true);
  }

  /** Outlines of nearby buildings: they throw the shadows and keep the new park off the houses. */
  loadBuildings() {
    this.casters.clear(); this.buildings = [];
    if (!this.map?.getSource("buildings")) return;
    const seen = new Set<string>(), geos: THREE.BufferGeometry[] = [];
    for (const f of this.map.querySourceFeatures("buildings", { sourceLayer: "buildings" })) {
      const G = f.geometry; if (G.type !== "Polygon" && G.type !== "MultiPolygon") continue;
      for (const ring of G.type === "Polygon" ? [G.coordinates[0]] : G.coordinates.map((x) => x[0])) {
        const L = ring.map((p) => this.local(p as [number, number])); if (!L.some((p) => Math.hypot(...p) < REACH)) continue;
        const key = `${L[0][0].toFixed(0)},${L[0][1].toFixed(0)},${L.length}`; if (seen.has(key)) continue; seen.add(key); this.buildings.push(L);
        const sh = new THREE.Shape(L.map((p) => new THREE.Vector2(p[0], p[1]))); try { geos.push(new THREE.ExtrudeGeometry(sh, { depth: Number(f.properties.h) || 5, bevelEnabled: false })); } catch { /* bad outline */ }
      }
    }
    // seen only by the sun: the map itself draws the walls
    const all = geos.length ? mergeGeometries(geos) : null;
    if (all) { const m = new THREE.Mesh(all, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); m.castShadow = true; m.frustumCulled = false; this.casters.add(m); }
    for (const g of geos) g.dispose();
  }
  /** Call when the map has finished loading the tiles around the street. */
  refresh() { this.loadBuildings(); this.built = ""; this.sync(); }

  /** Real trees, read from the canopy map: one per crown of about 5 m. */
  private async loadTrees() {
    const at = this.origin.join();
    try {
      const pm = (canopy ??= new PMTiles(absolute("data/raster/canopy.pmtiles"))), z = 15, n = 2 ** z, out: { x: number; y: number; h: number }[] = [], R = REACH;
      const tx = (lon: number) => ((lon + 180) / 360) * n, ty = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
      const a = this.toLngLat([-R, R]), b = this.toLngLat([R, -R]), taken = new Set<string>();
      for (let X = Math.floor(tx(a[0])); X <= tx(b[0]); X++) for (let Y = Math.floor(ty(a[1])); Y <= ty(b[1]); Y++) {
        const r = await pm.getZxy(z, X, Y); if (!r) continue;
        const bmp = await createImageBitmap(new Blob([r.data], { type: "image/webp" })), c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, 512, 512).data;
        for (let j = 1; j < 511; j++) for (let i = 1; i < 511; i++) {
          const k = (j * 512 + i) * 4; if (d[k + 3] < 200) continue;
          const lon = ((X + (i + 0.5) / 512) / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (Y + (j + 0.5) / 512)) / n))) * 180) / Math.PI, [x, y] = this.local([lon, lat]);
          if (Math.hypot(x, y) > R) continue; const cell = `${Math.round(x / 4.6)},${Math.round(y / 4.6)}`; if (taken.has(cell)) continue; taken.add(cell); out.push({ x, y, h: d[k] > 100 ? 3.6 : d[k] > 40 ? 6 : d[k] > 12 ? 10 : 14 });
        }
      }
      if (at !== this.origin.join()) return;
      this.now.clear(); const m = plant(out.slice(0, 2600), 0x9dbfa4, 7); this.now.add(m.crown, m.trunk);
      pose(m.crown, m.trunk, out.slice(0, 2600).map((q, i) => ({ ...q, rot: i, delay: 0 })), 1); this.map?.triggerRepaint();
    } catch { /* no canopy file: the street is shown without its existing trees */ }
  }

  sync(force = false) {
    const s = this.state, sun = sunAt(Math.min(20.4, Math.max(5.2, s.hour))), real = sunAt(s.hour).alt, dusk = Math.min(1, Math.max(0, (7 - real) / 13)), night = real < 2, key = JSON.stringify([s.plan, s.dark, night, this.streets.length, this.origin]);
    this.sun.position.copy(sun.dir).multiplyScalar(420); this.sun.intensity = night ? 0.12 : 1.1 + 1.7 * Math.min(1, sun.alt / 40); this.sun.color.set(sun.alt < 14 ? 0xffc48a : 0xfff6e6); this.sun.castShadow = !night;
    this.hemi.intensity = night ? 0.7 : s.dark ? 1.1 : 1.7; ((this.scene.getObjectByName("ground") as THREE.Mesh).material as THREE.ShadowMaterial).opacity = night ? 0 : s.dark ? 0.5 : 0.3;
    (this.veil.material as THREE.ShaderMaterial).uniforms.a.value = dusk * (s.dark ? 0.5 : 0.66); this.veil.visible = dusk > 0.01;
    this.paint(this.ribbonA, s.before); this.paint(this.ribbonB, s.after);
    if (force || key !== this.built) { this.built = key; this.build(); }
    for (const l of this.lampLights) l.visible = night;
    this.growTo = 0.16 + 0.84 * Math.min(1, s.years / 12); if (force) this.grow = this.growTo * 0.3; this.poseTrees(); this.map?.triggerRepaint();
  }

  private paint(g: THREE.Group, colour: string) {
    if (g.userData.n !== this.lines) { g.clear(); this.lines.forEach((l, i) => { const m = ribbon(l, 0, Math.max(1.6, (WIDTH[this.streets[i].cls] ?? 6) * 0.34), 0.07, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide })); if (m) g.add(m); }); g.userData.n = this.lines; }
    g.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.MeshBasicMaterial).color.set(colour); });
  }

  private poseTrees() { if (this.trees) pose(this.trees.mesh, this.trees.trunk, this.trees.at, this.grow); }

  private build() {
    const { plan: p, dark } = this.state, G = this.next; G.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); G.clear(); this.trees = null; this.lampLights = [];
    if (!this.lines.length) return;
    const total = this.streets.reduce((a, q) => a + q.metres, 0), near = this.lines.map((l, i) => ({ l, s: this.streets[i], w: WIDTH[this.streets[i].cls] ?? 6 })).filter((q) => q.l.some((c) => Math.hypot(...c) < REACH * 1.25));
    const mat = (c: number | string, o: Partial<THREE.MeshLambertMaterialParameters> = {}) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide, ...o });
    const add = (m: THREE.Object3D | null, cast = false) => { if (!m) return; m.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = cast; o.receiveShadow = true; } }); G.add(m); };
    const foot = (c: string) => ["pedestrian", "footway", "path", "steps"].includes(c);

    if (p.carfree) for (const q of near) if (!foot(q.s.cls)) {
      add(ribbon(q.l, 0, q.w, 0.1, mat(0xe9d8b8))); const tones = [0xf2a65a, 0x5fb7c9, 0xe5718a, 0x7cc38b, 0xf4cf5d], R = rng(5);
      along(q.l, 4.2, 2).forEach((c, i) => { const o = (R() - 0.5) * (q.w - 2.4), r = 0.45 + R() * 0.75, d = new THREE.Mesh(new THREE.CircleGeometry(r, 22), mat(tones[i % 5])); d.position.set(c.x + c.nx * o, c.y + c.ny * o, 0.13); add(d); });
      for (const c of [along(q.l, 9999, 3)[0], along([...q.l].reverse(), 9999, 3)[0]]) if (c) for (const o of [-0.36, -0.12, 0.12, 0.36]) add(planter(c.x + c.nx * o * q.w, c.y + c.ny * o * q.w, c.a), true);
    }
    if (p.sidewalk) for (const q of near) if (!foot(q.s.cls)) for (const side of [-1, 1]) { add(ribbon(q.l, side * (q.w / 2 + 1.5), 2.8, 0.17, mat(dark ? 0x9a917d : 0xd9cfb8))); add(ribbon(q.l, side * (q.w / 2 + 0.1), 0.24, 0.2, mat(0xf4f1e8))); }
    if (p.bike) for (const q of near) if (!foot(q.s.cls) && q.w > 5) { add(ribbon(q.l, q.w / 2 - 1.1, 1.9, 0.12, mat(0x2f8fb8))); add(ribbon(q.l, q.w / 2 - 2.25, 0.3, 0.2, mat(0xffffff))); along(q.l, 9, 4).forEach((c) => add(box(c.x + c.nx * (q.w / 2 - 2.25), c.y + c.ny * (q.w / 2 - 2.25), 0.45, 0.14, 0.14, 0.9, c.a, mat(0xf7f9f6)), true)); }
    if (p.crossing) {
      const through = (q: { s: Street }) => ["motorway", "trunk", "primary", "secondary", "tertiary"].includes(q.s.cls);
      const spots = this.spread(near.filter(through), Math.min(p.crossing, 14), this.streets.reduce((a, s) => a + (through({ s }) ? s.metres : 0), 0));
      for (const c of spots) {
        for (let k = -c.w / 2 + 0.5; k < c.w / 2; k += 1.05) add(box(c.x + c.nx * k, c.y + c.ny * k, 0.14, 3.6, 0.55, 0.03, c.a, mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: dark ? 0.25 : 0.1 })));
        for (const sd of [-1, 1]) { const x = c.x + c.nx * sd * (c.w / 2 + 0.9) + Math.cos(c.a) * 2.3, y = c.y + c.ny * sd * (c.w / 2 + 0.9) + Math.sin(c.a) * 2.3; add(box(x, y, 1.6, 0.13, 0.13, 3.2, 0, mat(0x33413d)), true); add(box(x, y, 3.1, 0.34, 0.34, 0.95, c.a, mat(0x1b2623)), true); const l = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), new THREE.MeshBasicMaterial({ color: 0x39e09b })); l.position.set(x + Math.cos(c.a) * 0.18, y + Math.sin(c.a) * 0.18, 2.86); G.add(l); }
      }
    }
    if (p.speed) for (const q of near) if (!foot(q.s.cls)) { const R = along(q.l, 70, 14); R.forEach((c) => { add(box(c.x, c.y, 0.09, 2.2, q.w * 0.86, 0.14, c.a, mat(0x8c5f4d))); for (let k = -q.w * 0.36; k <= q.w * 0.36; k += 1.4) add(box(c.x + c.nx * k, c.y + c.ny * k, 0.17, 1.4, 0.4, 0.02, c.a, mat(0xffffff))); const x = c.x + c.nx * (q.w / 2 + 0.8), y = c.y + c.ny * (q.w / 2 + 0.8); add(box(x, y, 1.3, 0.09, 0.09, 2.6, 0, mat(0x8a9690)), true); add(sign(String(p.speed), x, y, 2.75, c.a), true); }); }
    if (p.lights) for (const q of near) { let i = 0; for (const c of along(q.l, 25, 6)) { const sd = i++ % 2 ? 1 : -1, x = c.x + c.nx * sd * (q.w / 2 + 0.7), y = c.y + c.ny * sd * (q.w / 2 + 0.7); add(box(x, y, 2.6, 0.13, 0.13, 5.2, 0, mat(0x3c4a46)), true); add(box(x - c.nx * sd * 0.7, y - c.ny * sd * 0.7, 5.2, 0.16, 1.6, 0.12, c.a, mat(0x3c4a46)), true);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe2a0 })); bulb.position.set(x - c.nx * sd * 1.4, y - c.ny * sd * 1.4, 5.05); G.add(bulb);
      const pool = new THREE.Mesh(new THREE.CircleGeometry(7.5, 32), new THREE.MeshBasicMaterial({ map: glow(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffcf7a })); pool.position.set(x - c.nx * sd * 1.4, y - c.ny * sd * 1.4, 0.24); this.lampLights.push(pool); G.add(pool); } }
    if (p.shade) for (const q of near) { const tones = [0xf4efe2, 0xe9b872, 0x8fc7b4]; let i = 0; for (const c of along(q.l, 7.5, 3)) { const o = foot(q.s.cls) ? 0 : q.w / 2 + 1.6; add(sail(c.x + c.nx * o, c.y + c.ny * o, c.a, tones[i++ % 3]), true); } }
    if (p.parking) for (const q of near) if (!foot(q.s.cls)) { const o = -(q.w / 2 - 1), R = rng(9); add(ribbon(q.l, o, 2.1, 0.16, mat(0x6fa56a))); along(q.l, 1.7, 1).forEach((c) => { const b = new THREE.Mesh(shrub, mat([0x4f8f5b, 0x79ad62, 0x9dbb6a][Math.floor(R() * 3)], { flatShading: true })); const s = 0.4 + R() * 0.45; b.scale.setScalar(s); b.position.set(c.x + c.nx * (o + (R() - 0.5) * 1.2), c.y + c.ny * (o + (R() - 0.5) * 1.2), 0.2 + s * 0.4); add(b, true); }); }

    const spots: { x: number; y: number; h: number; rot: number; delay: number }[] = [];
    if (p.park) { const k = this.openPlace(Math.sqrt(p.park)); if (k) { const a = Math.sqrt(p.park), g = new THREE.Group(); g.position.set(k.x, k.y, 0); g.rotation.z = k.a; const R = rng(21);
      g.add(slab(a, a, 0.14, mat(dark ? 0x3f7a4f : 0x8dc07c))); const path = new THREE.Mesh(new THREE.RingGeometry(a * 0.24, a * 0.3, 44), mat(0xe6dcc4)); path.position.z = 0.16; g.add(path); for (const r of [0, 1]) { const s = slab(a, a * 0.055, 0.155, mat(0xe6dcc4)); s.rotation.z = (r * Math.PI) / 2 + 0.6; g.add(s); }
      const play = new THREE.Mesh(new THREE.CircleGeometry(a * 0.17, 32), mat(0xe0855a)); play.position.z = 0.18; g.add(play);
      if (a > 16) { for (const x of [-1.5, 1.5]) for (const y of [-0.9, 0.9]) g.add(box(x, y, 1.15, 0.1, 0.1, 2.3, 0, mat(0x2f6fa3))); g.add(box(0, 0, 2.3, 3.2, 0.12, 0.12, 0, mat(0x2f6fa3))); for (const x of [-0.7, 0.7]) { g.add(box(x, 0, 1.45, 0.03, 0.03, 1.6, 0, mat(0x55605c))); g.add(box(x, 0, 0.65, 0.5, 0.25, 0.06, 0, mat(0xf4cf5d))); } for (let i = 0; i < 4; i++) { const t = (i / 4) * Math.PI * 2 + 0.4; g.add(box(Math.cos(t) * a * 0.33, Math.sin(t) * a * 0.33, 0.45, 1.8, 0.5, 0.1, t + Math.PI / 2, mat(0x9b6b43))); } }
      add(g, true); const N = Math.max(3, Math.round(p.park / 62)); for (let i = 0; i < N; i++) { const t = R() * 6.283, d = a * (0.34 + R() * 0.14), x = Math.cos(t) * d, y = Math.sin(t) * d; spots.push({ x: k.x + x * Math.cos(k.a) - y * Math.sin(k.a), y: k.y + x * Math.sin(k.a) + y * Math.cos(k.a), h: 6.5 + R() * 3, rot: R() * 6, delay: R() }); } } }
    if (p.trees) { const R = rng(3), rows = near.flatMap((q) => (foot(q.s.cls) ? [-1, 1].map((sd) => ({ q, o: sd * (q.w / 2 + 1.2) })) : [-1, 1].map((sd) => ({ q, o: sd * (q.w / 2 + (p.sidewalk ? 0.9 : 1.1)) })))), len = near.reduce((a, q) => a + length(q.l), 0) * 2, want = Math.min(1400, Math.round((p.trees * len) / 2 / Math.max(total, 1))), gap = Math.max(3.2, len / Math.max(1, want));
      for (const { q, o } of rows) for (const c of along(q.l, gap, gap / 2)) { const j = (R() - 0.5) * 1.1, x = c.x + c.nx * o + Math.cos(c.a) * j, y = c.y + c.ny * o + Math.sin(c.a) * j; if (!this.buildings.some((b) => inside(b, x, y))) spots.push({ x, y, h: 6.4 + R() * 2.4, rot: R() * 6, delay: R() }); } }
    if (spots.length) { const m = plant(spots, 0x3fc07f, 11); this.trees = { mesh: m.crown, trunk: m.trunk, at: spots }; G.add(m.crown, m.trunk); }
  }

  /** Even places along the streets, away from junctions. */
  private spread(near: { l: P2[]; w: number; s: Street }[], n: number, total: number) {
    if (!near.length) return []; const L = near.reduce((a, q) => a + length(q.l), 0), want = Math.max(1, Math.round((n * L) / Math.max(total, 1))), step = L / want, out: (Along & { w: number })[] = []; let next = step / 2, run = 0;
    for (const q of near) { const len = length(q.l); while (next < run + len) { const c = along(q.l, 1e9, next - run)[0]; if (c) out.push({ ...c, w: q.w }); next += step; } run += len; }
    return out;
  }
  /** The spot beside the street where a park of this size touches the fewest houses. */
  private openPlace(a: number): { x: number; y: number; a: number } | null {
    let best: { x: number; y: number; a: number } | null = null, score = Infinity;
    this.lines.forEach((l, i) => { const w = WIDTH[this.streets[i].cls] ?? 6; for (const c of along(l, 14, 4)) for (const sd of [-1, 1]) { const o = sd * (w / 2 + 3.2 + a / 2), x = c.x + c.nx * o, y = c.y + c.ny * o; if (Math.hypot(x, y) > REACH * 0.7) continue; let hit = 0; for (const b of this.buildings) { if (Math.abs(b[0][0] - x) > a + 50 || Math.abs(b[0][1] - y) > a + 50) continue; for (const p of b) if (Math.abs(p[0] - x) < a / 2 && Math.abs(p[1] - y) < a / 2) hit++; if (inside(b, x, y)) hit += 6; } const s = hit * 10 + Math.hypot(x, y) / 60; if (s < score) { score = s; best = { x, y, a: c.a }; } } });
    return best;
  }
}

let canopy: PMTiles | null = null;
interface Along { x: number; y: number; a: number; nx: number; ny: number }
const length = (l: P2[]) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
/** Points every `gap` metres along a line with the direction of the line there. */
function along(l: P2[], gap: number, first: number): Along[] {
  const out: Along[] = []; let next = first, run = 0;
  for (let i = 1; i < l.length; i++) { const [ax, ay] = l[i - 1], [bx, by] = l[i], d = Math.hypot(bx - ax, by - ay); if (d < 0.01) continue; const a = Math.atan2(by - ay, bx - ax); while (next <= run + d) { const t = (next - run) / d; out.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, a, nx: Math.sin(a), ny: -Math.cos(a) }); next += gap; } run += d; }
  return out;
}
function ribbon(l: P2[], off: number, w: number, z: number, m: THREE.Material): THREE.Mesh | null {
  if (l.length < 2) return null; const v: number[] = [], ix: number[] = [];
  for (let i = 0; i < l.length; i++) { const p = l[Math.max(0, i - 1)], q = l[Math.min(l.length - 1, i + 1)], a = Math.atan2(q[1] - p[1], q[0] - p[0]), nx = Math.sin(a), ny = -Math.cos(a); v.push(l[i][0] + nx * (off - w / 2), l[i][1] + ny * (off - w / 2), z, l[i][0] + nx * (off + w / 2), l[i][1] + ny * (off + w / 2), z); if (i) { const k = i * 2; ix.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(v.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3)); g.setIndex(ix); return new THREE.Mesh(g, m);
}
function box(x: number, y: number, z: number, lx: number, ly: number, lz: number, a: number, m: THREE.Material) { const b = new THREE.Mesh(new THREE.BoxGeometry(lx, ly, lz), m); b.position.set(x, y, z); b.rotation.z = a; return b; }
const slab = (w: number, h: number, z: number, m: THREE.Material) => { const s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); s.position.z = z; return s; };
const shrub = new THREE.IcosahedronGeometry(1, 1);
function planter(x: number, y: number, a: number) { const g = new THREE.Group(); g.add(box(0, 0, 0.35, 1.3, 0.8, 0.7, 0, new THREE.MeshLambertMaterial({ color: 0xb98d5f }))); const s = new THREE.Mesh(shrub, new THREE.MeshLambertMaterial({ color: 0x4f8f5b, flatShading: true })); s.scale.set(0.62, 0.42, 0.5); s.position.z = 0.95; g.add(s); g.position.set(x, y, 0); g.rotation.z = a + Math.PI / 2; return g; }
function sail(x: number, y: number, a: number, c: number) {
  const g = new THREE.Group(), post = new THREE.MeshLambertMaterial({ color: 0x5b6a65 }), h = [3.6, 2.9, 3.6, 2.9], q: P2[] = [[-3.4, -1.7], [3.4, -1.7], [3.4, 1.7], [-3.4, 1.7]]; q.forEach((p, i) => g.add(box(p[0], p[1], h[i] / 2, 0.11, 0.11, h[i], 0, post)));
  const N = 6, v: number[] = [], ix: number[] = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) { const s = i / N, t = j / N, z = (h[0] * (1 - s) + h[1] * s) * (1 - t) + (h[3] * (1 - s) + h[2] * s) * t - Math.sin(s * Math.PI) * Math.sin(t * Math.PI) * 0.45; v.push(-3.4 + 6.8 * s, -1.7 + 3.4 * t, z); if (i && j) { const k = i * (N + 1) + j; ix.push(k, k - 1, k - N - 1, k - 1, k - N - 2, k - N - 1); } }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); geo.setIndex(ix); geo.computeVertexNormals(); g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide }))); g.position.set(x, y, 0); g.rotation.z = a; return g;
}
function sign(text: string, x: number, y: number, z: number, a: number) {
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill(); g.lineWidth = 17; g.strokeStyle = "#d8342f"; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke(); g.fillStyle = "#16211e"; g.font = "700 56px Inter,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.CircleGeometry(0.62, 28), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide })), G = new THREE.Group(); m.rotation.set(Math.PI / 2, 0, 0); G.add(m); G.rotation.z = a - Math.PI / 2; G.position.set(x, y, z); return G;
}
let glowTex: THREE.Texture | null = null;
function glow() { if (glowTex) return glowTex; const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d")!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, "rgba(255,255,255,0.75)"); r.addColorStop(0.5, "rgba(255,255,255,0.24)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return (glowTex = new THREE.CanvasTexture(c)); }
function inside(poly: P2[], x: number, y: number) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [d, e] = poly[j]; if (b > y !== e > y && x < ((d - a) * (y - b)) / (e - b) + a) c = !c; } return c; }

/** A crown is a few soft clumps, unevenly pushed out, so that no two trees look stamped. */
let crownGeo: THREE.BufferGeometry | null = null, trunkGeo: THREE.BufferGeometry | null = null;
function crown() {
  if (crownGeo) return crownGeo; const v: number[] = [], R = rng(17);
  for (const [cx, cy, cz, r] of [[0, 0, 0.68, 0.33], [0.17, 0.08, 0.58, 0.25], [-0.16, 0.1, 0.6, 0.24], [0.02, -0.18, 0.57, 0.24], [0.03, 0.05, 0.84, 0.2]]) { const g = new THREE.IcosahedronGeometry(r, 2).getAttribute("position"), k = new Map<string, number>(); for (let i = 0; i < g.count; i++) { const x = g.getX(i), y = g.getY(i), z = g.getZ(i), id = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`; if (!k.has(id)) k.set(id, 0.86 + R() * 0.26); const s = k.get(id)!; v.push(cx + x * s, cy + y * s, cz + z * s * 0.88); } }
  crownGeo = new THREE.BufferGeometry(); crownGeo.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); crownGeo.computeVertexNormals(); return crownGeo;
}
function plant(at: { h: number }[], colour: number, seed: number) {
  trunkGeo ??= new THREE.CylinderGeometry(0.018, 0.032, 0.5, 6).rotateX(Math.PI / 2).translate(0, 0, 0.25);
  const c = new THREE.InstancedMesh(crown(), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), at.length), t = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x7a5b43 }), at.length), R = rng(seed), b = new THREE.Color(colour), k = new THREE.Color();
  at.forEach((_, i) => { k.copy(b).offsetHSL((R() - 0.5) * 0.05, (R() - 0.5) * 0.12, (R() - 0.5) * 0.1); c.setColorAt(i, k); }); c.castShadow = t.castShadow = true; c.receiveShadow = true; c.frustumCulled = t.frustumCulled = false; return { crown: c, trunk: t };
}
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 0, 1);
function pose(c: THREE.InstancedMesh, t: THREE.InstancedMesh, at: { x: number; y: number; h: number; rot: number; delay: number }[], grow: number) {
  at.forEach((p, i) => { const k = Math.max(0.02, Math.min(1, grow * (1.12 - p.delay * 0.24))) * p.h; M.compose(new THREE.Vector3(p.x, p.y, 0), Q.setFromAxisAngle(UP, p.rot), new THREE.Vector3(k, k, k)); c.setMatrixAt(i, M); t.setMatrixAt(i, M); }); c.instanceMatrix.needsUpdate = t.instanceMatrix.needsUpdate = true;
}
