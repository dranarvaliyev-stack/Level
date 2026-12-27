/**
 * Walking routes for children.
 *
 * The search runs over directed edges, not nodes, and on a through road it also remembers
 * which side of the road the child walks on. That is what makes it possible to count real road
 * crossings: turning into a side street on your own side is free, reaching the other side is not.
 */
import routing from "../../../shared/routing.json";
import { CROSS_KIND, EdgeIndex, FLAG, MAJOR, STEPS, UNKNOWN, edgeLine, metres, type CrossKind, type Net, type Snap } from "./network";
import { Heap } from "./heap";

export type Mode = "fastest" | "safest" | "healthiest" | "greenest";
export const MODES: Mode[] = ["fastest", "safest", "healthiest", "greenest"];
export type Age = "6-9" | "10-13" | "14-17" | "adult";
export type Mobility = "walk" | "wheels";
export type TimeOfDay = "morning" | "midday" | "afternoon" | "evening";

export interface Profile {
  age: Age;
  mobility: Mobility;
  time: TimeOfDay;
  /** air temperature now, if known: hot days make shade count for more */
  tempC?: number | null;
}

export interface Crossing { kind: CrossKind; lon: number; lat: number; speed: number; lanes: number; major: number; name: string }
export interface Leg { name: string; cls: number; metres: number; edge: number }
export interface Route {
  mode: Mode;
  coords: [number, number][];
  edges: number[];
  metres: number;
  seconds: number;
  score: number | null;
  low: number | null;
  high: number | null;
  confidence: number;
  crossings: Crossing[];
  /** crossings of through roads with no signal */
  uncontrolled: number;
  canopy: number;
  shade: number;
  traffic: number;
  db: number;
  pm25: number | null;
  /** exposure relative to the fastest route, 1 = same */
  exposure: number;
  trafficFree: number;
  mainRoadMetres: number;
  sidewalkUnknown: number;
  litKnown: number;
  steps: number;
  steepMetres: number;
  legs: Leg[];
  worst: { edge: number; score: number } | null;
}

const R = routing;
const SHADE_AT: Record<TimeOfDay, 8 | 14 | 17 | null> = { morning: 8, midday: 14, afternoon: 17, evening: null };
/** Relative traffic by time of day: the afternoon and evening peaks load main roads most. */
const TRAFFIC_AT: Record<TimeOfDay, number> = { morning: 1.15, midday: 0.95, afternoon: 1.15, evening: 1.2 };

export class Router {
  readonly index: EdgeIndex;
  private dist: Float64Array;
  private prev: Int32Array;
  private stamp: Uint32Array;
  private run = 0;

  constructor(readonly g: Net) {
    this.index = new EdgeIndex(g, (e) => (g.flags[e] & FLAG.main) !== 0 && g.cls[e] !== 0);
    this.dist = new Float64Array(g.edges * 4);
    this.prev = new Int32Array(g.edges * 4);
    this.stamp = new Uint32Array(g.edges * 4);
  }

  usable(e: number, p: Profile): boolean {
    const g = this.g;
    if (!(g.flags[e] & FLAG.main) || g.cls[e] === 0) return false;
    if (p.mobility === "wheels") {
      if (g.cls[e] === STEPS || g.wheel[e] === 3) return false;
      if (g.slope[e] !== UNKNOWN && g.slope[e] / 5 > R.wheels.max_slope_pct) return false;
    }
    return true;
  }

  speedOf(e: number, p: Profile): number {
    const g = this.g;
    let v = R.walking_speed_mps[p.age];
    const s = g.slope[e] === UNKNOWN ? 0 : g.slope[e] / 5;
    v /= 1 + 0.035 * Math.max(0, s - 3);
    if (g.cls[e] === STEPS) v *= 0.55;
    if (p.mobility === "wheels") v *= 0.92;
    return v;
  }

  /** Perceived seconds for one edge. */
  private cost(e: number, mode: Mode, p: Profile, strength: number): number {
    const g = this.g, w = R.modes[mode];
    const t = g.len[e] / this.speedOf(e, p);
    let f = 0;
    if (w.road) {
      let risk = g.s.road[e] === UNKNOWN ? 0.6 : 1 - g.s.road[e] / 100;
      if (g.side[e] === 2 && g.cls[e] <= 6) risk = Math.min(1, risk + 0.25); // map says: no sidewalk
      if (g.side[e] === 0 && g.cls[e] <= MAJOR) risk = Math.min(1, risk + 0.08); // through road, sidewalk unknown
      if (g.flags[e] & FLAG.construction) risk = Math.min(1, risk + 0.1);
      f += w.road * risk;
    }
    if (w.air) f += w.air * Math.min(1, ((g.traffic[e] === UNKNOWN ? 40 : g.traffic[e]) / 100) * TRAFFIC_AT[p.time]);
    if (w.noise) f += w.noise * Math.max(0, Math.min(1, ((g.db[e] === UNKNOWN ? 58 : g.db[e]) - 45) / 30));
    if (w.green) {
      const c = g.canopy[e] === UNKNOWN ? 0 : g.canopy[e] / 2, v = g.veg[26][e] === UNKNOWN ? 0 : g.veg[26][e] / 2;
      f += w.green * (1 - Math.min(1, 0.75 * Math.min(1, c / 28) + 0.35 * Math.min(1, v / 40)));
    }
    const at = SHADE_AT[p.time];
    if (at && mode !== "fastest") {
      let k: number = w.shade;
      if (p.tempC != null && p.tempC > R.heat.warm_c) k += R.heat.shade_extra * Math.min(1, (p.tempC - R.heat.warm_c) / (R.heat.hot_c - R.heat.warm_c));
      if (k) f += k * (1 - (g.shade[at][e] === UNKNOWN ? 0 : g.shade[at][e]) / 100);
    }
    if (p.time === "evening" && mode !== "fastest") f += g.lit[e] === 1 || g.lit[e] === 3 ? 0 : g.lit[e] === 2 ? R.night.unlit_penalty : R.night.unknown_penalty;
    let extra = 0;
    if (p.mobility === "wheels") {
      const s = g.slope[e] === UNKNOWN ? 0 : g.slope[e] / 5;
      f += R.wheels.slope_factor * Math.max(0, s - R.wheels.slope_from_pct);
      if (g.surf[e] >= 6 && g.surf[e] <= 11) f += R.wheels.unpaved_factor;
    } else if (g.cls[e] === STEPS) extra = w.steps;
    return t * (1 + f * strength) + extra;
  }

  /**
   * How many through roads must be crossed at node n, going from angular position a to b.
   * Positions are compass bearings from the node; walking round the corner either way, count the
   * through-road arms in between and take the easier way.
   */
  private armsBetween(arms: number[], a: number, b: number): number {
    let cw = 0;
    const span = (((b - a) % 360) + 360) % 360;
    for (const m of arms) { const x = (((m - a) % 360) + 360) % 360; if (x > 0 && x < span) cw++; }
    return Math.min(cw, arms.length - cw);
  }

  private arms(n: number): number[] {
    const g = this.g, out: number[] = [];
    for (let i = g.adjStart[n]; i < g.adjStart[n + 1]; i++) {
      const d = g.adj[i], e = d >> 1;
      if (g.cls[e] <= MAJOR) out.push(d & 1 ? g.brgV[e] : g.brgU[e]);
    }
    return out;
  }

  /** Crossings needed to pass from directed edge d1 (side s1) to d2 (side s2) at the node between them. */
  crossingsAt(n: number, d1: number, s1: number, d2: number, s2: number): number {
    const g = this.g;
    if (g.nmajor[n] > MAJOR) return 0;
    const e1 = d1 >> 1, e2 = d2 >> 1;
    const arms = this.arms(n);
    const b1 = d1 & 1 ? g.brgU[e1] : g.brgV[e1]; // back along the edge we arrive on
    const b2 = d2 & 1 ? g.brgV[e2] : g.brgU[e2];
    if (arms.length < 2 && g.cls[e1] > MAJOR && g.cls[e2] > MAJOR) {
      // the through road itself is closed to walkers and so not in the graph: straight across means crossing it
      if (arms.length === 1) return 0;
      const turn = Math.abs((((b2 - b1) % 360) + 540) % 360 - 180);
      return turn > 100 ? 1 : 0;
    }
    // walking towards the node on the right (1) puts us just anticlockwise of the arm we came along
    const a = g.cls[e1] <= MAJOR ? b1 + (s1 ? -0.01 : 0.01) : b1;
    const b = g.cls[e2] <= MAJOR ? b2 + (s2 ? 0.01 : -0.01) : b2;
    return this.armsBetween(arms, a, b);
  }

  crossingSeconds(n: number, count: number): number {
    return count ? R.crossing_seconds[CROSS_KIND[this.g.ncross[n]]] * count : 0;
  }

  private crossingPenalty(n: number, count: number, mode: Mode, p: Profile, strength: number): number {
    if (!count) return 0;
    const g = this.g, w = R.modes[mode].crossing;
    const kind = CROSS_KIND[g.ncross[n]];
    const v = Math.min(1.5, Math.max(0.5, g.nspeed[n] / 50));
    const lanes = g.nlanes[n] >= 6 ? 1.35 : g.nlanes[n] >= 4 ? 1.15 : 1;
    const f = R.age_crossing_factor[p.age] * (p.mobility === "wheels" ? 1.15 : 1);
    return this.crossingSeconds(n, count) + w * strength * R.crossing_risk[kind] * v * lanes * f * count;
  }

  private search(from: Snap, to: Snap, mode: Mode, p: Profile, strength: number): { states: number[]; cost: number } | null {
    const g = this.g, { dist, prev, stamp } = this, run = ++this.run;
    const heap = new Heap();
    const vmax = R.walking_speed_mps[p.age];
    const [tx, ty] = to.point;
    const h = (n: number) => metres(g.lon[n], g.lat[n], tx, ty) / vmax * 0.998;
    const sides = (e: number) => (g.cls[e] <= MAJOR ? 2 : 1);
    const headOf = (d: number) => (d & 1 ? g.u[d >> 1] : g.v[d >> 1]);

    const relax = (state: number, cost: number, from_: number) => {
      if (stamp[state] === run && dist[state] <= cost) return;
      stamp[state] = run; dist[state] = cost; prev[state] = from_;
      heap.push(cost + h(headOf(state >> 1)), state);
    };
    const c0 = this.cost(from.edge, mode, p, strength);
    if (from.edge === to.edge) {
      return { states: [], cost: c0 * Math.abs(to.frac - from.frac) };
    }
    for (let s = 0; s < sides(from.edge); s++) {
      relax(from.edge * 4 + s, c0 * (1 - from.frac), -1);
      relax((from.edge * 2 + 1) * 2 + s, c0 * from.frac, -1);
    }
    let best = Infinity, bestState = -1, bestDir = 0;
    const c1 = this.cost(to.edge, mode, p, strength);
    while (heap.size && heap.top < best) {
      const st = heap.pop(), d = st >> 1, side = st & 1, n = headOf(d), c = dist[st];
      if (stamp[st] !== run) continue;
      for (let i = g.adjStart[n]; i < g.adjStart[n + 1]; i++) {
        const d2 = g.adj[i], e2 = d2 >> 1;
        if (e2 === d >> 1 || !this.usable(e2, p)) continue;
        for (let s2 = 0; s2 < sides(e2); s2++) {
          const k = this.crossingsAt(n, d, side, d2, s2);
          const turn = c + this.crossingPenalty(n, k, mode, p, strength);
          if (e2 === to.edge) {
            const f = turn + c1 * (d2 & 1 ? 1 - to.frac : to.frac);
            if (f < best) { best = f; bestState = st; bestDir = d2 * 2 + s2; }
            continue;
          }
          relax(d2 * 2 + s2, turn + this.cost(e2, mode, p, strength), st);
        }
      }
    }
    if (bestState < 0) return null;
    const states = [bestDir];
    for (let s = bestState; s >= 0; s = prev[s]) states.push(s);
    return { states: states.reverse(), cost: best };
  }

  snap(lon: number, lat: number, p: Profile): Snap | null {
    return this.index.nearest(lon, lat, (e) => this.usable(e, p) && !(this.g.flags[e] & FLAG.tunnel));
  }

  route(a: [number, number], b: [number, number], mode: Mode, p: Profile): Route | null {
    const from = this.snap(a[0], a[1], p), to = this.snap(b[0], b[1], p);
    if (!from || !to) return null;
    const fast = mode === "fastest" ? null : this.search(from, to, "fastest", p, 1);
    const limit = fast ? this.seconds(fast.states, from, to, p) * R.max_detour.factor + R.max_detour.extra_seconds : Infinity;
    let out: Route | null = null;
    for (const strength of [1, 0.55, 0.28, 0.12]) {
      const r = this.search(from, to, mode, p, strength);
      if (!r) return null;
      out = this.describe(r.states, from, to, mode, p);
      if (out.seconds <= limit) break;
    }
    return out;
  }

  /** The four options, with exposure expressed relative to the fastest one. */
  compare(a: [number, number], b: [number, number], p: Profile): Route[] {
    const out: Route[] = [];
    for (const m of MODES) { const r = this.route(a, b, m, p); if (!r) return []; out.push(r); }
    const base = Math.max(0.01, out[0].traffic * out[0].seconds);
    for (const r of out) r.exposure = (r.traffic * r.seconds) / base;
    return out;
  }

  private seconds(states: number[], from: Snap, to: Snap, p: Profile): number {
    let t = 0;
    states.forEach((s, i) => {
      const e = s >> 2;
      t += (this.g.len[e] * this.share(states, i, from, to)) / this.speedOf(e, p);
      if (i) t += this.crossingSeconds(this.nodeBefore(s), this.crossingsAt(this.nodeBefore(s), states[i - 1] >> 1, states[i - 1] & 1, s >> 1, s & 1));
    });
    return t;
  }
  private nodeBefore(state: number) { const d = state >> 1; return d & 1 ? this.g.v[d >> 1] : this.g.u[d >> 1]; }
  private share(states: number[], i: number, from: Snap, to: Snap): number {
    const d = states[i] >> 1;
    if (i === 0) return d & 1 ? from.frac : 1 - from.frac;
    if (i === states.length - 1) return d & 1 ? 1 - to.frac : to.frac;
    return 1;
  }

  private describe(states: number[], from: Snap, to: Snap, mode: Mode, p: Profile): Route {
    const g = this.g;
    const coords: [number, number][] = [];
    const legs: Leg[] = [];
    const crossings: (Crossing & { at: number })[] = [];
    const at = SHADE_AT[p.time] ?? 17;
    const sum = { L: 0, t: 0, score: 0, low: 0, high: 0, sL: 0, conf: 0, can: 0, sh: 0, tr: 0, db: 0, pm: 0, pmL: 0, free: 0, main: 0, unk: 0, lit: 0, steps: 0, steep: 0 };
    let worst: Route["worst"] = null;
    const edges: number[] = [];

    const add = (line: [number, number][]) => { for (const c of line) { const q = coords[coords.length - 1]; if (!q || q[0] !== c[0] || q[1] !== c[1]) coords.push(c); } };
    const take = (e: number, dir: number, a: number, b: number) => {
      // a and b are fractions along u to v, a is where we enter
      add(slice(edgeLine(g, e), dir ? 1 - a : a, dir ? 1 - b : b, !!dir));
      const L = g.len[e] * Math.abs(b - a);
      const t = L / this.speedOf(e, p);
      edges.push(e);
      sum.L += L; sum.t += t;
      if (g.score[e] !== UNKNOWN) { sum.score += g.score[e] * L; sum.low += g.low[e] * L; sum.high += g.high[e] * L; sum.sL += L; }
      sum.conf += g.conf[e] * L;
      if (g.canopy[e] !== UNKNOWN) sum.can += (g.canopy[e] / 2) * L;
      if (g.shade[at][e] !== UNKNOWN) sum.sh += g.shade[at][e] * L;
      if (g.traffic[e] !== UNKNOWN) sum.tr += g.traffic[e] * t;
      if (g.db[e] !== UNKNOWN) sum.db += 10 ** (g.db[e] / 10) * t;
      if (g.pm25[e] !== UNKNOWN) { sum.pm += (g.pm25[e] / 5) * L; sum.pmL += L; }
      if (g.cls[e] >= 9 && g.cls[e] <= 12) sum.free += L;
      if (g.cls[e] <= 3) sum.main += L;
      if (g.side[e] === 0) sum.unk += L;
      if (g.lit[e]) sum.lit += L;
      if (g.cls[e] === STEPS) sum.steps++;
      if (g.slope[e] !== UNKNOWN && g.slope[e] / 5 > 8) sum.steep += L;
      if (g.score[e] !== UNKNOWN && L > 15 && (!worst || g.score[e] < worst.score)) worst = { edge: e, score: g.score[e] };
      const nm = g.names[g.name[e]][0], prev = legs[legs.length - 1];
      if (prev && prev.name === nm && (nm || prev.cls === g.cls[e])) prev.metres += L;
      else legs.push({ name: nm, cls: g.cls[e], metres: L, edge: e });
    };

    if (!states.length) take(from.edge, from.frac <= to.frac ? 0 : 1, from.frac, to.frac);
    states.forEach((s, i) => {
      const d = s >> 1, e = d >> 1, dir = d & 1;
      if (i) {
        const n = this.nodeBefore(s), k = this.crossingsAt(n, states[i - 1] >> 1, states[i - 1] & 1, d, s & 1);
        if (k) {
          sum.t += this.crossingSeconds(n, k);
          const nameEdge = this.majorEdge(n);
          const c = { kind: CROSS_KIND[g.ncross[n]], lon: g.lon[n], lat: g.lat[n], speed: g.nspeed[n], lanes: g.nlanes[n], major: g.nmajor[n], name: nameEdge < 0 ? "" : g.names[g.name[nameEdge]][0], at: sum.L };
          const last = crossings[crossings.length - 1];
          // both carriageways of a divided road are one crossing for the person walking
          if (last && sum.L - last.at < 45 && (last.name === c.name || !last.name || !c.name)) { if (rank(c.kind) < rank(last.kind)) last.kind = c.kind; last.at = sum.L; last.speed = Math.max(last.speed, c.speed); }
          else crossings.push(c);
        }
      }
      const a = i === 0 ? from.frac : dir ? 1 : 0;
      const b = i === states.length - 1 ? to.frac : dir ? 0 : 1;
      take(e, dir, a, b);
    });

    const L = Math.max(sum.L, 0.1), T = Math.max(sum.t, 0.1);
    return {
      mode, coords, edges, metres: sum.L, seconds: sum.t,
      score: sum.sL ? sum.score / sum.sL : null, low: sum.sL ? sum.low / sum.sL : null, high: sum.sL ? sum.high / sum.sL : null, confidence: sum.conf / L,
      crossings: crossings.map(({ at: _at, ...c }) => c), uncontrolled: crossings.filter((c) => c.kind !== "signals").length,
      canopy: sum.can / L, shade: sum.sh / L, traffic: sum.tr / T, db: 10 * Math.log10(Math.max(1, sum.db / T)), pm25: sum.pmL ? sum.pm / sum.pmL : null, exposure: 1,
      trafficFree: sum.free / L, mainRoadMetres: sum.main, sidewalkUnknown: sum.unk / L, litKnown: sum.lit / L, steps: sum.steps, steepMetres: sum.steep,
      legs: tidy(legs), worst,
    };
  }

  private majorEdge(n: number): number {
    const g = this.g;
    let best = -1;
    for (let i = g.adjStart[n]; i < g.adjStart[n + 1]; i++) { const e = g.adj[i] >> 1; if (g.cls[e] <= MAJOR && (best < 0 || g.cls[e] < g.cls[best] || !g.name[best])) best = e; }
    return best;
  }

  /** Walking distance in metres from a set of nodes to everything within `limit`. */
  reach(sources: number[], limit: number): Map<number, number> {
    const g = this.g, seen = new Map<number, number>(), heap = new Heap();
    for (const s of sources) { seen.set(s, 0); heap.push(0, s); }
    while (heap.size) {
      const d = heap.top, n = heap.pop();
      if (d > (seen.get(n) ?? Infinity)) continue;
      for (let i = g.adjStart[n]; i < g.adjStart[n + 1]; i++) {
        const de = g.adj[i], e = de >> 1;
        if (g.cls[e] === 0) continue;
        const m = de & 1 ? g.u[e] : g.v[e], nd = d + g.len[e];
        if (nd <= limit && nd < (seen.get(m) ?? Infinity)) { seen.set(m, nd); heap.push(nd, m); }
      }
    }
    return seen;
  }
}

const rank = (k: CrossKind) => CROSS_KIND.indexOf(k);

/** Part of a line between two fractions of its length, in walking order. */
export function slice(line: [number, number][], a: number, b: number, reverse: boolean): [number, number][] {
  const L = reverse ? line.slice().reverse() : line;
  if (a <= 0 && b >= 1) return L;
  let total = 0;
  const seg = L.slice(1).map((q, i) => { const d = metres(L[i][0], L[i][1], q[0], q[1]); total += d; return d; });
  const lo = Math.min(a, b) * total, hi = Math.max(a, b) * total;
  const at = (x: number): [number, number] => {
    let r = 0;
    for (let i = 0; i < seg.length; i++) { if (x <= r + seg[i] || i === seg.length - 1) { const t = seg[i] ? Math.max(0, Math.min(1, (x - r) / seg[i])) : 0; return [L[i][0] + t * (L[i + 1][0] - L[i][0]), L[i][1] + t * (L[i + 1][1] - L[i][1])]; } r += seg[i]; }
    return L[L.length - 1];
  };
  const out: [number, number][] = [at(lo)];
  let r = 0;
  for (let i = 0; i < seg.length; i++) { r += seg[i]; if (r > lo && r < hi) out.push(L[i + 1]); }
  out.push(at(hi));
  return out;
}

/** Fold very short unnamed pieces into their neighbours, so that directions read like directions. */
function tidy(legs: Leg[]): Leg[] {
  const out: Leg[] = [];
  for (const l of legs) {
    const p = out[out.length - 1];
    if (p && ((l.metres < 25 && !l.name) || (p.name === l.name && (l.name || p.cls === l.cls)))) p.metres += l.metres;
    else out.push({ ...l });
  }
  return out;
}
