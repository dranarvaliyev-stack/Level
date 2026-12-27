/**
 * "What if": change the inputs of real blocks, then run the same index again.
 * All results are hypothetical. The assumptions live in shared/interventions.json.
 */
import iv from "../../../shared/interventions.json";
import { combine, curve, scoreOf, type Inputs, type Scores } from "./cesi";
import { edgeLine, FOOT_CLASSES, INDICATORS, MAJOR, UNKNOWN, val, type Indicator, type Net } from "./network";
import { inputsOf } from "./engine";

export type Measure = keyof typeof iv.measures;
export const MEASURES = Object.keys(iv.measures) as Measure[];
export const INTERVENTIONS = iv;

export interface Plan {
  /** number of trees on the whole selection */
  trees?: number;
  crossing?: number;
  sidewalk?: boolean;
  bike?: boolean;
  /** m² */
  park?: number;
  /** new limit in km/h */
  speed?: number | null;
  carfree?: boolean;
  lights?: boolean;
  shade?: boolean;
  /** m² */
  parking?: number;
  /** years since planting, 12 = full grown */
  years?: number;
}
export interface Side { score: number | null; low: number | null; high: number | null; sub: Scores; canopy: number; lst: number; shade: number; db: number; traffic: number; speed: number; crossM: number | null }
export interface SimResult { before: Side; after: Side; metres: number; /** of them roads with through traffic, the only ones where a crossing changes the index */ through: number; blocks: number; children: number; trees: number; newCrossings: number }

/** Radius within which greenery counts for a street, as in the index. */
const BUFFER = 25;

export function apply(x: Inputs, metres: number, total: number, plan: Plan, through = total): Inputs {
  const M = iv.measures, y: Inputs = { ...x }, share = metres / Math.max(total, 1);
  const area = metres * 2 * BUFFER + Math.PI * BUFFER * BUFFER * 0.5; // the ground that greenery is measured over
  let canopy = 0, veg = 0;
  const grown = Math.max(0.06, Math.min(1, (plan.years ?? iv.tree.years_to_mature) / iv.tree.years_to_mature));
  if (plan.trees) canopy += (plan.trees * share * iv.tree.survival * iv.tree.crown_m2_mature * grown) / area * 100;
  if (plan.park) { const p = Math.min(0.7, (plan.park * share) / area); canopy += p * M.park.canopy_pct * grown; veg += p * M.park.vegetation_pct; }
  if (plan.parking) { const p = Math.min(0.5, (plan.parking * share) / area); canopy += p * M.parking.canopy_pct * grown; veg += p * M.parking.vegetation_pct; }
  if (canopy || veg) {
    const c0 = y.canopy; y.canopy = Math.min(75, c0 + canopy * (1 - c0 / 100)); const d = y.canopy - c0;
    y.veg = Math.min(90, y.veg + veg * (1 - y.veg / 100) + d * 0.5);
    y.lst = y.lst + Math.min(0, iv.local_cooling.lst_per_canopy_pct) * d;
    // crowns along the walkway shade more of the path than their share of the whole area
    const path = Math.min(1, (d / 100) * 2.6) * iv.tree.shade_share * 100;
    y.shade14 = Math.min(95, y.shade14 + path * (1 - y.shade14 / 100)); y.shade17 = Math.min(95, y.shade17 + path * (1 - y.shade17 / 100));
  }
  if (plan.shade) { const s = M.shade.shade_pct; y.shade14 = Math.max(y.shade14, s); y.shade17 = Math.max(y.shade17, s); }
  const foot = ["pedestrian", "footway", "path", "steps"].includes(x.cls);
  if (!foot) {
    let flow = 1, v = y.speed;
    if (plan.speed && plan.speed < v) v = v - (v - plan.speed) * M.speed.compliance;
    if (plan.bike) { v *= M.bike.speed_factor; flow *= M.bike.flow_factor; y.lanes = Math.max(0, y.lanes - M.bike.lanes_removed); }
    if (plan.carfree) { v = Math.min(v, M.carfree.speed); flow *= M.carfree.flow_factor; }
    if (v !== x.speed || flow !== 1) {
      y.speed = v;
      const f = (q: number) => 33 * Math.log10(q + 40 + 500 / q);
      // this street's own traffic is only part of what is heard and breathed in it
      const own = x.cls === "living_street" || x.cls === "service" ? 0.55 : 0.85;
      const gain = f(Math.max(20, x.speed)) - f(Math.max(20, v)) - 10 * Math.log10(flow);
      y.db = 10 * Math.log10(10 ** (x.db / 10) * (1 - own) + 10 ** ((x.db - gain) / 10) * own);
      y.traffic = x.traffic * (1 - own + own * flow);
    }
    if (plan.crossing && x.crossM != null) y.crossM = Math.min(x.crossM, Math.max(30, through / (plan.crossing + 1) / 2));
    if (plan.sidewalk) { y.sidewalk = "both"; y.paved = true; y.footway = true; y.slope = Math.min(y.slope, 8); }
    if (plan.parking) y.footway = y.footway || plan.parking * share > metres * 1.5;
  }
  if (plan.lights) y.lit = true;
  return y;
}

export function simulate(g: Net, ids: number[], plan: Plan): SimResult {
  let total = 0, through = 0; for (const e of ids) { total += g.len[e]; if (g.cls[e] <= MAJOR) through += g.len[e]; }
  const mk = () => ({ L: 0, sc: 0, lo: 0, hi: 0, sL: 0, sub: {} as Record<Indicator, number>, kn: {} as Record<Indicator, number>, canopy: 0, lst: 0, shade: 0, db: 0, traffic: 0, speed: 0, vL: 0, cross: 0, cL: 0 });
  const A = mk(), B = mk();
  for (const e of ids) {
    const x = inputsOf(g, e), y = apply(x, g.len[e], total, plan, through), L = g.len[e];
    const before: Scores = {}, after: Scores = {};
    for (const i of INDICATORS) {
      const s0 = val.ind(g, e, i); before[i] = s0;
      if (i === "clean") { after[i] = s0; continue; }
      const f0 = scoreOf[i](x), f1 = scoreOf[i](y);
      // shift the published score by the modelled difference, so that "before" is exactly the published figure
      after[i] = f1 == null ? s0 : s0 == null || f0 == null ? f1 : Math.max(0, Math.min(100, s0 + f1 - f0));
    }
    // clear the haze: if nothing was recorded and nothing was built, the gap stays a gap
    if (!plan.lights && before.light == null) after.light = null;
    if (!plan.sidewalk && before.walk == null) after.walk = null;
    add(A, x, before, L); add(B, y, after, L);
  }
  const children = childrenAlong(g, ids);
  const done = (t: ReturnType<typeof mk>): Side => ({
    score: t.sL ? t.sc / t.sL : null, low: t.sL ? t.lo / t.sL : null, high: t.sL ? t.hi / t.sL : null,
    sub: Object.fromEntries(INDICATORS.map((i) => [i, t.kn[i] / t.L >= 0.25 ? t.sub[i] / t.kn[i] : null])) as Scores,
    canopy: t.canopy / t.L, lst: t.lst / t.L, shade: t.shade / t.L, db: t.db / t.L, traffic: t.traffic / t.L, speed: t.vL ? t.speed / t.vL : 0, crossM: t.cL ? t.cross / t.cL : null,
  });
  return { before: done(A), after: done(B), metres: total, through, blocks: ids.length, children, trees: plan.trees ?? 0, newCrossings: plan.crossing ?? 0 };
}

/** Under-18s living within about 100 m of the selection: WorldPop density over the ground those streets reach, each patch counted once. */
export function childrenAlong(g: Net, ids: number[]): number {
  const cell = 50, k = Math.cos((40.4 * Math.PI) / 180) * 111_320, seen = new Map<string, [number, number]>();
  for (const e of ids) {
    if (g.u18[e] === UNKNOWN) continue; const L = edgeLine(g, e), d = g.u18[e] / 4;
    for (let i = 1; i < L.length; i++) { const x0 = L[i - 1][0] * k, y0 = L[i - 1][1] * 111_132, x1 = L[i][0] * k, y1 = L[i][1] * 111_132, n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / cell));
      for (let j = 0; j <= n; j++) { const X = (x0 + ((x1 - x0) * j) / n) / cell, Y = (y0 + ((y1 - y0) * j) / n) / cell; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const cx = Math.floor(X) + a, cy = Math.floor(Y) + b; if (Math.hypot(cx + 0.5 - X, cy + 0.5 - Y) > 2) continue; const q = `${cx},${cy}`, v = seen.get(q); if (v) { v[0] += d; v[1]++; } else seen.set(q, [d, 1]); } } }
  }
  let s = 0; for (const [d, n] of seen.values()) s += (d / n) * ((cell * cell) / 10_000);
  return s;
}

function add(t: any, x: Inputs, s: Scores, L: number) {
  const c = combine(s);
  t.L += L;
  if (c.score != null) { t.sc += c.score * L; t.lo += c.low! * L; t.hi += c.high! * L; t.sL += L; }
  for (const i of INDICATORS) { t.sub[i] ??= 0; t.kn[i] ??= 0; if (s[i] != null) { t.sub[i] += s[i]! * L; t.kn[i] += L; } }
  t.canopy += x.canopy * L; t.lst += x.lst * L; t.shade += ((x.shade14 + x.shade17) / 2) * L; t.db += x.db * L; t.traffic += x.traffic * L;
  if (x.speed > 0) { t.speed += x.speed * L; t.vL += L; }
  if (x.crossM != null) { t.cross += x.crossM * L; t.cL += L; }
}
export { curve, FOOT_CLASSES, MAJOR };
