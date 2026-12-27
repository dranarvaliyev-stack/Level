/**
 * The street network of Baku as typed arrays, decoded from network.bin.gz.
 * Everything here is pure: it runs in a worker, on the main thread and in tests.
 */

export type Indicator = "road" | "air" | "walk" | "green" | "noise" | "light" | "heat" | "clean";
export const INDICATORS: Indicator[] = ["road", "air", "walk", "green", "noise", "light", "heat", "clean"];

export const UNKNOWN = 255;
export const FLAG = { main: 1, assumedSpeed: 2, bulkSpeed: 4, construction: 8, industrial: 16, tunnel: 32, bridge: 64, crossingEdge: 128 } as const;
export const CROSS_KIND = ["none", "unmarked", "unspecified", "marked", "signals"] as const;
export type CrossKind = (typeof CROSS_KIND)[number];
export const FOOT_CLASSES = new Set([9, 10, 11, 12]);
export const STEPS = 12;
export const MAJOR = 4;

type U8 = Uint8Array;
export interface Net {
  nodes: number;
  edges: number;
  names: [string, string, string][];
  districts: string[];
  classes: string[];
  surfaces: string[];
  osmDate: string;
  /** node position in degrees */
  lon: Float64Array;
  lat: Float64Array;
  ncross: U8; nmajor: U8; nspeed: U8; nlanes: U8;
  u: Uint32Array; v: Uint32Array; way: Uint32Array;
  /** metres */
  len: Float32Array;
  /** start of the inner shape points of each edge in `pts` (pairs), and their count */
  pStart: Uint32Array; pn: Uint16Array; pts: Float64Array;
  cls: U8; speed: U8; flags: U8; dist: U8;
  s: Record<Indicator, U8>;
  score: U8; low: U8; high: U8; conf: U8; cov: U8;
  canopy: U8; lst: U8; dlst: U8; pm25: U8; traffic: U8; db: U8; slope: U8;
  veg: Record<16 | 18 | 20 | 22 | 24 | 26, U8>;
  shade: Record<8 | 14 | 17, U8>;
  cross: Uint16Array; park: Uint16Array; u18: U8;
  lit: U8; side: U8; surf: U8; ecross: U8; lanes: U8; wheel: U8; name: Uint16Array;
  /** adjacency: directed edges (edge * 2 + dir) leaving each node; dir 0 runs u to v */
  adjStart: Uint32Array; adj: Uint32Array;
  /** compass bearing (degrees) of each edge as it leaves u and as it leaves v */
  brgU: Float32Array; brgV: Float32Array;
}

const M_LAT = 111_132;
export const mPerLon = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180);

export function decode(buf: ArrayBuffer): Net {
  const dv = new DataView(buf);
  if (dv.getUint32(0, false) !== 0x53534231) throw new Error("Not a SafeSteps network file");
  const hl = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl;
  const T: Record<string, any> = { uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, int16: Int16Array };
  const A: Record<string, any> = {};
  for (const [name, type, size, off] of head.arrays) A[name] = new T[type](buf, base + off, size);
  const n: number = head.nodes, m: number = head.edges;

  const lon = new Float64Array(n), lat = new Float64Array(n);
  for (let i = 0; i < n; i++) { lon[i] = head.lon0 + A.nx[i] / 1e6; lat[i] = head.lat0 + A.ny[i] / 1e6; }
  const len = new Float32Array(m);
  for (let e = 0; e < m; e++) len[e] = A.len[e] / 4;

  const pStart = new Uint32Array(m + 1);
  for (let e = 0; e < m; e++) pStart[e + 1] = pStart[e] + A.pn[e];
  const pts = new Float64Array(pStart[m] * 2);
  const brgU = new Float32Array(m), brgV = new Float32Array(m);
  let k = 0;
  for (let e = 0; e < m; e++) {
    const u = A.u[e], v = A.v[e];
    let x = Math.round((lon[u] - head.lon0) * 1e5), y = Math.round((lat[u] - head.lat0) * 1e5);
    for (let i = pStart[e]; i < pStart[e + 1]; i++) {
      x += A.pd[k++]; y += A.pd[k++];
      pts[i * 2] = head.lon0 + x / 1e5; pts[i * 2 + 1] = head.lat0 + y / 1e5;
    }
    const a = pStart[e], b = pStart[e + 1];
    const first: [number, number] = b > a ? [pts[a * 2], pts[a * 2 + 1]] : [lon[v], lat[v]];
    const last: [number, number] = b > a ? [pts[b * 2 - 2], pts[b * 2 - 1]] : [lon[u], lat[u]];
    brgU[e] = bearing(lon[u], lat[u], first[0], first[1]);
    brgV[e] = bearing(lon[v], lat[v], last[0], last[1]);
  }

  const deg = new Uint32Array(n + 1);
  for (let e = 0; e < m; e++) { deg[A.u[e] + 1]++; deg[A.v[e] + 1]++; }
  for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
  const fill = deg.slice(), adj = new Uint32Array(m * 2);
  for (let e = 0; e < m; e++) { adj[fill[A.u[e]]++] = e * 2; adj[fill[A.v[e]]++] = e * 2 + 1; }

  const s = Object.fromEntries(INDICATORS.map((i) => [i, A[`s_${i}`]])) as Record<Indicator, U8>;
  return {
    nodes: n, edges: m, names: head.names, districts: head.districts, classes: head.classes, surfaces: head.surfaces, osmDate: head.osm_date,
    lon, lat, ncross: A.ncross, nmajor: A.nmajor, nspeed: A.nspeed, nlanes: A.nlanes, u: A.u, v: A.v, way: A.way, len, pStart, pn: A.pn, pts,
    cls: A.cls, speed: A.speed, flags: A.flags, dist: A.dist, s, score: A.score, low: A.low, high: A.high, conf: A.conf, cov: A.cov,
    canopy: A.canopy, lst: A.lst, dlst: A.dlst, pm25: A.pm25, traffic: A.traffic, db: A.db, slope: A.slope,
    veg: { 16: A.veg16, 18: A.veg18, 20: A.veg20, 22: A.veg22, 24: A.veg24, 26: A.veg26 }, shade: { 8: A.shade8, 14: A.shade14, 17: A.shade17 },
    cross: A.cross, park: A.park, u18: A.u18, lit: A.lit, side: A.side, surf: A.surf, ecross: A.ecross, lanes: A.lanes, wheel: A.wheel, name: A.name,
    adjStart: deg, adj, brgU, brgV,
  };
}

export function bearing(x1: number, y1: number, x2: number, y2: number): number {
  const dx = (x2 - x1) * mPerLon(y1), dy = (y2 - y1) * M_LAT;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

export function metres(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot((x2 - x1) * mPerLon((y1 + y2) / 2), (y2 - y1) * M_LAT);
}

/** Points of an edge from u to v, as [lon, lat]. */
export function edgeLine(g: Net, e: number): [number, number][] {
  const out: [number, number][] = [[g.lon[g.u[e]], g.lat[g.u[e]]]];
  for (let i = g.pStart[e]; i < g.pStart[e + 1]; i++) out.push([g.pts[i * 2], g.pts[i * 2 + 1]]);
  out.push([g.lon[g.v[e]], g.lat[g.v[e]]]);
  return out;
}

export const val = {
  canopy: (g: Net, e: number) => (g.canopy[e] === UNKNOWN ? null : g.canopy[e] / 2),
  lst: (g: Net, e: number) => (g.lst[e] === UNKNOWN ? null : g.lst[e] / 5 + 20),
  dlst: (g: Net, e: number) => (g.dlst[e] === UNKNOWN ? null : g.dlst[e] / 10 - 12),
  pm25: (g: Net, e: number) => (g.pm25[e] === UNKNOWN ? null : g.pm25[e] / 5),
  slope: (g: Net, e: number) => (g.slope[e] === UNKNOWN ? null : g.slope[e] / 5),
  u18: (g: Net, e: number) => (g.u18[e] === UNKNOWN ? null : g.u18[e] / 4),
  cross: (g: Net, e: number) => (g.cross[e] === 65535 ? null : g.cross[e]),
  park: (g: Net, e: number) => (g.park[e] === 65535 ? null : g.park[e]),
  veg: (g: Net, e: number, y: 16 | 18 | 20 | 22 | 24 | 26) => (g.veg[y][e] === UNKNOWN ? null : g.veg[y][e] / 2),
  score: (g: Net, e: number) => (g.score[e] === UNKNOWN ? null : g.score[e]),
  ind: (g: Net, e: number, i: Indicator) => (g.s[i][e] === UNKNOWN ? null : g.s[i][e]),
};

/** Grid over edges for nearest-street lookups. */
export class EdgeIndex {
  private cell = 0.0025;
  private map = new Map<number, number[]>();
  constructor(private g: Net, private ok: (e: number) => boolean = () => true) {
    for (let e = 0; e < g.edges; e++) {
      if (!ok(e)) continue;
      const seen = new Set<number>();
      const L = edgeLine(g, e);
      for (let i = 1; i < L.length; i++) {
        const [ax, ay] = L[i - 1], [bx, by] = L[i];
        const k = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / (this.cell / 2)));
        for (let j = 0; j <= k; j++) seen.add(this.key(ax + ((bx - ax) * j) / k, ay + ((by - ay) * j) / k));
      }
      for (const c of seen) { const a = this.map.get(c); if (a) a.push(e); else this.map.set(c, [e]); }
    }
  }
  private key(x: number, y: number) { return Math.floor((x - 48) / this.cell) * 100_000 + Math.floor((y - 38) / this.cell); }

  /** Closest edge to a point: edge, distance in metres, fraction along u to v, and the point on the street. */
  nearest(x: number, y: number, filter?: (e: number) => boolean, maxM = 1500): Snap | null {
    let best: Snap | null = null;
    const kx = mPerLon(y);
    const rings = Math.ceil(maxM / (this.cell * kx)) + 1;
    for (let r = 0; r <= rings; r++) {
      if (best && best.dist < (r - 1) * this.cell * kx) break;
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const a = this.map.get(this.key(x + i * this.cell, y + j * this.cell));
        if (!a) continue;
        for (const e of a) {
          if (filter && !filter(e)) continue;
          const s = project(this.g, e, x, y);
          if (!best || s.dist < best.dist) best = s;
        }
      }
    }
    return best && best.dist <= maxM ? best : null;
  }
}

export interface Snap { edge: number; dist: number; frac: number; point: [number, number] }

export function project(g: Net, e: number, x: number, y: number): Snap {
  const L = edgeLine(g, e), kx = mPerLon(y);
  let best = Infinity, at = 0, run = 0, total = 0, pt: [number, number] = L[0];
  for (let i = 1; i < L.length; i++) total += metres(L[i - 1][0], L[i - 1][1], L[i][0], L[i][1]);
  for (let i = 1; i < L.length; i++) {
    const [ax, ay] = L[i - 1], [bx, by] = L[i];
    const dx = (bx - ax) * kx, dy = (by - ay) * M_LAT, px = (x - ax) * kx, py = (y - ay) * M_LAT;
    const l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
    const d = Math.hypot(px - t * dx, py - t * dy), l = Math.sqrt(l2);
    if (d < best) { best = d; at = run + t * l; pt = [ax + t * (bx - ax), ay + t * (by - ay)]; }
    run += l;
  }
  return { edge: e, dist: best, frac: total ? at / total : 0, point: pt };
}

export async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf; // the server already unpacked it
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
