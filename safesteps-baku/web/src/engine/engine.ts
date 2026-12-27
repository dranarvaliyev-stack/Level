/** Questions the interface and the assistant can ask about the streets. Runs in a worker. */
import { classify, combine, type ClassId, type Inputs, type Scores } from "./cesi";
import { edgeLine, FLAG, FOOT_CLASSES, INDICATORS, MAJOR, metres, UNKNOWN, val, type Indicator, type Net } from "./network";
import { Router, type Profile, type Route } from "./router";
import { simulate as runSimulation, type Plan, type SimResult } from "./simulate";

export interface Block {
  id: number; name: string; nameEn: string; nameRu: string; district: string; cls: string; metres: number; way: number;
  speed: number; speedSource: "none" | "tagged" | "bulk" | "assumed"; lanes: number;
  score: number | null; low: number | null; high: number | null; confidence: number; coverage: number; klass: ClassId; sub: Scores;
  canopy: number | null; veg: [number, number | null][]; lst: number | null; lstChange: number | null; pm25: number | null; traffic: number | null; db: number | null; slope: number | null;
  shade: { 8: number | null; 14: number | null; 17: number | null }; crossM: number | null; parkM: number | null; u18: number | null;
  lit: "unknown" | "yes" | "no" | "lamps"; side: "unknown" | "tagged" | "none" | "parallel" | "footway"; surface: string; construction: boolean; industrial: boolean;
  line: [number, number][];
}
export interface StreetSummary { name: string; nameEn: string; district: string; metres: number; blocks: number; score: number | null; confidence: number; sub: Scores; canopy: number; lst: number | null; shade14: number; crossGapM: number; ids: number[]; mid: [number, number]; value: number }
export interface RankQuery {
  by: "cesi" | Indicator | "canopy" | "lst" | "shade14" | "traffic" | "db" | "gap";
  order: "worst" | "best"; district?: string; limit?: number; minMetres?: number; kind?: "all" | "through" | "local" | "foot"; near?: { lon: number; lat: number; metres: number };
  /** only blocks where children live, about two or more per 100 m square */
  lived?: boolean;
}
export interface Zone { blocks: number; metres: number; score: number | null; low: number | null; high: number | null; confidence: number; sub: Scores; known: Record<Indicator, number>; canopy: number; lst: number | null; shade14: number; traffic: number; db: number; pm25: number | null; ids: number[]; children: number }

const u = (v: number) => (v === UNKNOWN ? null : v);
/** Point halfway along a line. */
export function middle(L: [number, number][]): [number, number] {
  let total = 0; for (let i = 1; i < L.length; i++) total += metres(L[i - 1][0], L[i - 1][1], L[i][0], L[i][1]);
  let run = 0; for (let i = 1; i < L.length; i++) { const d = metres(L[i - 1][0], L[i - 1][1], L[i][0], L[i][1]); if (run + d >= total / 2 && d > 0) { const t = (total / 2 - run) / d; return [L[i - 1][0] + (L[i][0] - L[i - 1][0]) * t, L[i - 1][1] + (L[i][1] - L[i - 1][1]) * t]; } run += d; }
  return L[0];
}
/** Compass direction in which a line leaves one of its ends. */
export function bearingFrom(L: [number, number][], start: boolean): number {
  const a = start ? L[0] : L[L.length - 1], b = start ? L[1] : L[L.length - 2];
  return (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
}

export class Engine {
  readonly router: Router;
  constructor(readonly g: Net) { this.router = new Router(g); }

  block(id: number): Block {
    const g = this.g, e = id, n = g.names[g.name[e]];
    return {
      id, name: n[0], nameEn: n[1], nameRu: n[2], district: g.districts[g.dist[e]], cls: g.classes[g.cls[e]], metres: g.len[e], way: g.way[e], speed: g.speed[e],
      speedSource: FOOT_CLASSES.has(g.cls[e]) || g.cls[e] === 13 ? "none" : g.flags[e] & FLAG.assumedSpeed ? "assumed" : g.flags[e] & FLAG.bulkSpeed ? "bulk" : "tagged", lanes: g.lanes[e],
      score: u(g.score[e]), low: u(g.low[e]), high: u(g.high[e]), confidence: g.conf[e], coverage: g.cov[e], klass: classify(u(g.score[e])),
      sub: Object.fromEntries(INDICATORS.map((i) => [i, val.ind(g, e, i)])) as Scores,
      canopy: val.canopy(g, e), veg: ([16, 18, 20, 22, 24, 26] as const).map((y) => [2000 + y, val.veg(g, e, y)]), lst: val.lst(g, e), lstChange: val.dlst(g, e), pm25: val.pm25(g, e), traffic: u(g.traffic[e]), db: u(g.db[e]), slope: val.slope(g, e),
      shade: { 8: u(g.shade[8][e]), 14: u(g.shade[14][e]), 17: u(g.shade[17][e]) }, crossM: val.cross(g, e), parkM: val.park(g, e), u18: val.u18(g, e),
      lit: (["unknown", "yes", "no", "lamps"] as const)[g.lit[e]], side: (["unknown", "tagged", "none", "parallel", "footway"] as const)[g.side[e]], surface: g.surfaces[g.surf[e]] ?? "",
      construction: !!(g.flags[e] & FLAG.construction), industrial: !!(g.flags[e] & FLAG.industrial), line: edgeLine(g, e),
    };
  }

  nearest(lon: number, lat: number, maxM = 400): { id: number; dist: number; point: [number, number] } | null {
    const s = this.router.index.nearest(lon, lat, undefined, maxM);
    return s && { id: s.edge, dist: s.dist, point: s.point };
  }

  compare(a: [number, number], b: [number, number], p: Profile): Route[] { return this.router.compare(a, b, p); }

  lines(ids: number[]): [number, number][][] { return ids.map((e) => edgeLine(this.g, e)); }

  /** Outline, class and length of blocks, for drawing them. */
  shapes(ids: number[]): { line: [number, number][]; cls: string; metres: number }[] { const g = this.g; return ids.map((e) => ({ line: edgeLine(g, e), cls: g.classes[g.cls[e]], metres: g.len[e] })); }

  /** What one sees of a street from one spot: the same name (both carriageways) near the block, or the straight way on where a street has no name. */
  stretch(id: number, radius = 130): number[] {
    const g = this.g, c = middle(edgeLine(g, id)), nm = g.name[id], close = (e: number) => { const m = middle(edgeLine(g, e)); return metres(c[0], c[1], m[0], m[1]) <= radius; };
    if (nm) { const ids: number[] = []; for (let e = 0; e < g.edges; e++) if (g.name[e] === nm && (e === id || (metres(c[0], c[1], g.lon[g.u[e]], g.lat[g.u[e]]) < radius * 4 && close(e)))) ids.push(e); return ids; }
    const ids = [id], used = new Set(ids);
    for (const from of [g.u[id], g.v[id]]) {
      let n = from, prev = id;
      for (let hop = 0; hop < 12; hop++) {
        const back = bearingFrom(edgeLine(g, prev), g.u[prev] === n); let next = -1, best = 50;
        for (let i = g.adjStart[n]; i < g.adjStart[n + 1]; i++) { const e = g.adj[i] >> 1; if (used.has(e) || g.cls[e] !== g.cls[id] || g.name[e]) continue; const turn = Math.abs(((bearingFrom(edgeLine(g, e), g.u[e] === n) - back + 540) % 360) - 180), bend = 180 - turn; if (bend < best) { best = bend; next = e; } }
        if (next < 0 || !close(next)) break;
        ids.push(next); used.add(next); n = g.u[next] === n ? g.v[next] : g.u[next]; prev = next;
      }
    }
    return ids;
  }

  /** All blocks of the same street name in the same district, reached from one block. */
  streetOf(id: number): StreetSummary | null {
    const g = this.g, nm = g.name[id];
    if (!nm) return null;
    const ids: number[] = [];
    for (let e = 0; e < g.edges; e++) if (g.name[e] === nm && g.dist[e] === g.dist[id]) ids.push(e);
    return this.summary(this.apart(ids).find((c) => c.includes(id)) ?? [id], "cesi");
  }

  /** One name can belong to several streets of a district, in different settlements. Pieces more than about 300 m apart are separate streets. */
  private apart(ids: number[]): number[][] {
    if (ids.length < 2) return [ids];
    const g = this.g, cell = 300, k = 111_320 * 0.762, at = new Map<string, number>(), up = ids.map((_, i) => i), root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
    ids.forEach((e, i) => { for (const n of [g.u[e], g.v[e]]) { const x = Math.floor((g.lon[n] * k) / cell), y = Math.floor((g.lat[n] * 111_132) / cell); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const j = at.get(`${x + a},${y + b}`); if (j != null) up[root(j)] = root(i); } at.set(`${x},${y}`, i); } });
    const out = new Map<number, number[]>(); ids.forEach((e, i) => { const r = root(i), c = out.get(r); if (c) c.push(e); else out.set(r, [e]); });
    return [...out.values()];
  }

  private summary(ids: number[], by: RankQuery["by"]): StreetSummary {
    const g = this.g, z = this.zone(ids), n = g.names[g.name[ids[0]]];
    let gap = 0, best = 0, mid = ids[0];
    for (const e of ids) { if (g.cls[e] <= MAJOR && g.cross[e] !== 65535 && g.cross[e] > 150) gap += g.len[e]; if (g.len[e] > best) { best = g.len[e]; mid = e; } }
    const L = edgeLine(g, mid), m = L[Math.floor(L.length / 2)];
    const s: StreetSummary = { name: n[0], nameEn: n[1], district: g.districts[g.dist[ids[0]]], metres: z.metres, blocks: ids.length, score: z.score, confidence: z.confidence, sub: z.sub, canopy: z.canopy, lst: z.lst, shade14: z.shade14, crossGapM: gap, ids, mid: m, value: 0 };
    s.value = by === "cesi" ? z.score ?? NaN : by === "canopy" ? z.canopy : by === "lst" ? z.lst ?? NaN : by === "shade14" ? z.shade14 : by === "traffic" ? z.traffic : by === "db" ? z.db : by === "gap" ? gap : z.sub[by] ?? NaN;
    return s;
  }

  rank(q: RankQuery): StreetSummary[] {
    const g = this.g, d = q.district ? g.districts.indexOf(q.district) : -1, groups = new Map<number, number[]>();
    for (let e = 0; e < g.edges; e++) {
      const c = g.cls[e];
      if (!g.name[e] || (d >= 0 && g.dist[e] !== d) || !(g.flags[e] & FLAG.main)) continue;
      if (q.kind === "through" && (c > MAJOR || c === 0)) continue;
      if (q.kind === "local" && (c <= MAJOR || c > 8)) continue;
      if (q.kind === "foot" && !FOOT_CLASSES.has(c)) continue;
      if (q.near && metres(q.near.lon, q.near.lat, g.lon[g.u[e]], g.lat[g.u[e]]) > q.near.metres) continue;
      if (q.lived && (g.u18[e] === UNKNOWN || g.u18[e] < 8)) continue;
      const k = g.name[e] * 16 + g.dist[e], a = groups.get(k);
      if (a) a.push(e); else groups.set(k, [e]);
    }
    const out: StreetSummary[] = [];
    for (const all of groups.values()) for (const ids of this.apart(all)) {
      let L = 0; for (const e of ids) L += g.len[e];
      if (L < (q.minMetres ?? 250)) continue;
      const s = this.summary(ids, q.by);
      if (Number.isFinite(s.value) && (q.by !== "gap" || s.value > 0)) out.push(s);
    }
    // high is bad for these, low is bad for the rest
    const bad = ["lst", "traffic", "db", "gap"].includes(q.by) ? 1 : -1, dir = (q.order === "worst" ? 1 : -1) * bad;
    return out.sort((a, b) => (b.value - a.value) * dir).slice(0, q.limit ?? 5);
  }

  zone(ids: number[]): Zone {
    const g = this.g;
    let L = 0, sc = 0, lo = 0, hi = 0, sL = 0, cf = 0, can = 0, lst = 0, lL = 0, sh = 0, tr = 0, db = 0, pm = 0, pL = 0, ch = 0;
    const sum = {} as Record<Indicator, number>, known = {} as Record<Indicator, number>;
    for (const i of INDICATORS) { sum[i] = 0; known[i] = 0; }
    for (const e of ids) {
      const l = g.len[e]; L += l;
      if (g.score[e] !== UNKNOWN) { sc += g.score[e] * l; lo += g.low[e] * l; hi += g.high[e] * l; sL += l; }
      cf += g.conf[e] * l; can += (g.canopy[e] / 2) * l; sh += g.shade[14][e] * l; tr += g.traffic[e] * l; db += g.db[e] * l;
      if (g.lst[e] !== UNKNOWN) { lst += (g.lst[e] / 5 + 20) * l; lL += l; }
      if (g.pm25[e] !== UNKNOWN) { pm += (g.pm25[e] / 5) * l; pL += l; }
      ch += (g.u18[e] === UNKNOWN ? 0 : g.u18[e] / 4) * l;
      for (const i of INDICATORS) { const v = g.s[i][e]; if (v !== UNKNOWN) { sum[i] += v * l; known[i] += l; } }
    }
    L = Math.max(L, 0.001);
    return {
      blocks: ids.length, metres: L, score: sL ? sc / sL : null, low: sL ? lo / sL : null, high: sL ? hi / sL : null, confidence: cf / L,
      sub: Object.fromEntries(INDICATORS.map((i) => [i, known[i] / L >= 0.25 ? sum[i] / known[i] : null])) as Scores, known: Object.fromEntries(INDICATORS.map((i) => [i, Math.round((known[i] / L) * 100)])) as Record<Indicator, number>,
      canopy: can / L, lst: lL ? lst / lL : null, shade14: sh / L, traffic: tr / L, db: db / L, pm25: pL ? pm / pL : null, ids, children: ch / L,
    };
  }

  /** Blocks within a walking distance of a point, along the streets. */
  around(lon: number, lat: number, limit: number): Zone | null {
    const s = this.router.index.nearest(lon, lat);
    if (!s) return null;
    const g = this.g, seen = this.router.reach([g.u[s.edge], g.v[s.edge]], limit), ids = new Set<number>();
    for (const n of seen.keys()) for (let i = g.adjStart[n]; i < g.adjStart[n + 1]; i++) ids.add(g.adj[i] >> 1);
    return this.zone([...ids]);
  }

  /** The same without yards, paths and separately mapped footways: the streets somebody could redesign. */
  streetsAround(lon: number, lat: number, limit: number): number[] { const z = this.around(lon, lat, limit); return z ? z.ids.filter((e) => this.g.cls[e] < 8 || this.g.cls[e] === 9) : []; }

  /** Walking distance from a point to each of many places, null when beyond the limit. */
  distances(from: [number, number], places: [number, number][], limit = 1300): (number | null)[] {
    const s = this.router.index.nearest(from[0], from[1]);
    if (!s) return places.map(() => null);
    const g = this.g, seen = this.router.reach([g.u[s.edge], g.v[s.edge]], limit);
    const near = [...seen.entries()].map(([n, d]) => [g.lon[n], g.lat[n], d] as const);
    return places.map(([x, y]) => {
      let best = Infinity;
      for (const [a, b, d] of near) { const m = metres(a, b, x, y); if (m < 70 && d + m < best) best = d + m; }
      return best < Infinity ? best : null;
    });
  }

  inputs(e: number): Inputs { return inputsOf(this.g, e); }
  simulate(ids: number[], plan: Plan): SimResult { return runSimulation(this.g, ids, plan); }

  stats() { return { edges: this.g.edges, km: this.g.len.reduce((a, b) => a + b, 0) / 1000, osmDate: this.g.osmDate }; }

  /** CSV of all named streets, for the research download. */
  csv(district?: string): string {
    const rows = [["street", "district", "metres", "cesi", "confidence", ...INDICATORS, "canopy_pct", "surface_temp_c", "metres_over_150m_from_crossing"].join(",")];
    for (const s of this.rank({ by: "cesi", order: "worst", district, limit: 1e6, minMetres: 60 }))
      rows.push([JSON.stringify(s.name), s.district, Math.round(s.metres), f(s.score), f(s.confidence), ...INDICATORS.map((i) => f(s.sub[i])), f(s.canopy), f(s.lst), Math.round(s.crossGapM)].join(","));
    return rows.join("\n");
  }
}
const f = (v: number | null | undefined) => (v == null ? "" : v.toFixed(1));

export function inputsOf(g: Net, e: number): Inputs {
  const side = g.side[e], cls = g.classes[g.cls[e]];
  return {
    cls, speed: g.speed[e], footway: side === 3 && g.cls[e] <= 6, crossM: g.cls[e] <= MAJOR ? val.cross(g, e) : null, lanes: g.lanes[e], pm25: val.pm25(g, e) ?? 20, traffic: g.traffic[e], db: g.db[e],
    canopy: val.canopy(g, e) ?? 0, veg: val.veg(g, e, 26) ?? 0, lst: val.lst(g, e) ?? 45, shade14: g.shade[14][e], shade17: g.shade[17][e], slope: val.slope(g, e) ?? 0,
    sidewalk: side === 1 ? "both" : side === 2 ? "none" : side === 3 ? "parallel" : null, lit: g.lit[e] === 0 ? null : g.lit[e] !== 2, paved: g.surf[e] === 0 || g.surf[e] === 12 ? null : g.surf[e] <= 5,
  };
}
export { combine };
