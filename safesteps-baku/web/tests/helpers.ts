import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { bearing, decode, INDICATORS, type Net } from "@/engine/network";

export function realNet(): Net {
  const b = gunzipSync(readFileSync(new URL("../public/data/network.bin.gz", import.meta.url)));
  return decode(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}

/** Small made-up street plan for logic tests. Coordinates in metres from a corner in Baku. */
export function toyNet(nodes: [number, number, number?][], edges: [number, number, number, Partial<{ speed: number; road: number }>?][]): Net {
  const n = nodes.length, m = edges.length;
  const lat0 = 40.4, lon0 = 49.85, kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const u8 = (v = 0) => new Uint8Array(m).fill(v), n8 = () => new Uint8Array(n);
  const lon = Float64Array.from(nodes, (p) => lon0 + p[0] / kx), lat = Float64Array.from(nodes, (p) => lat0 + p[1] / 111_132);
  const u = Uint32Array.from(edges, (e) => e[0]), v = Uint32Array.from(edges, (e) => e[1]), cls = Uint8Array.from(edges, (e) => e[2]);
  const len = Float32Array.from(edges, (e) => Math.hypot(nodes[e[0]][0] - nodes[e[1]][0], nodes[e[0]][1] - nodes[e[1]][1]));
  const nmajor = new Uint8Array(n).fill(15), ncross = n8();
  edges.forEach((e) => { if (e[2] <= 4) for (const k of [e[0], e[1]]) nmajor[k] = Math.min(nmajor[k], e[2]); });
  nodes.forEach((p, i) => { ncross[i] = p[2] ?? 0; });
  const deg = new Uint32Array(n + 1);
  for (let e = 0; e < m; e++) { deg[u[e] + 1]++; deg[v[e] + 1]++; }
  for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
  const f = deg.slice(), adj = new Uint32Array(m * 2);
  for (let e = 0; e < m; e++) { adj[f[u[e]]++] = e * 2; adj[f[v[e]]++] = e * 2 + 1; }
  const s = Object.fromEntries(INDICATORS.map((i) => [i, u8(60)])) as Net["s"];
  s.road = Uint8Array.from(edges, (e) => e[3]?.road ?? (e[2] <= 4 ? 20 : 85));
  const veg = u8(20), shade = u8(20);
  return {
    nodes: n, edges: m, names: [["", "", ""]], districts: ["x"], classes: [], surfaces: [], osmDate: "", lon, lat, ncross, nmajor, nspeed: new Uint8Array(n).fill(60), nlanes: n8(),
    u, v, way: new Uint32Array(m), len, pStart: new Uint32Array(m + 1), pn: new Uint16Array(m), pts: new Float64Array(0), cls, speed: u8(40), flags: u8(1), dist: u8(), s,
    score: u8(60), low: u8(50), high: u8(70), conf: u8(50), cov: u8(72), canopy: u8(10), lst: u8(120), dlst: u8(120), pm25: u8(100), traffic: u8(30), db: u8(58), slope: u8(0),
    veg: { 16: veg, 18: veg, 20: veg, 22: veg, 24: veg, 26: veg }, shade: { 8: shade, 14: shade, 17: shade }, cross: new Uint16Array(m), park: new Uint16Array(m), u18: u8(), lit: u8(), side: u8(), surf: u8(), ecross: u8(),
    lanes: u8(), wheel: u8(), name: new Uint16Array(m), adjStart: deg, adj,
    brgU: Float32Array.from(edges, (e) => bearing(lon[e[0]], lat[e[0]], lon[e[1]], lat[e[1]])), brgV: Float32Array.from(edges, (e) => bearing(lon[e[1]], lat[e[1]], lon[e[0]], lat[e[0]])),
  };
}
export const at = (g: Net, x: number, y: number): [number, number] => [49.85 + x / (111_320 * Math.cos((40.4 * Math.PI) / 180)), 40.4 + y / 111_132];
