import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { FLAG, STEPS, val, type Net } from "@/engine/network";
import { Router, slice, type Profile } from "@/engine/router";
import { at, realNet, toyNet } from "./helpers";

const child: Profile = { age: "10-13", mobility: "walk", time: "morning" };
const MAIN = 2, SIDE = 7, FOOT = 10;

describe("counting road crossings", () => {
  // a main road runs west to east through (0,0); side streets leave north and south
  const nodes: [number, number, number?][] = [[-200, 0], [0, 0], [200, 0], [0, 150], [0, -150], [200, 150], [200, -150], [400, 0]];
  const g = toyNet(nodes, [[0, 1, MAIN], [1, 2, MAIN], [2, 7, MAIN], [1, 3, SIDE], [1, 4, SIDE], [2, 5, SIDE], [2, 6, SIDE]]);
  const r = new Router(g);
  const go = (a: [number, number], b: [number, number], mode: "fastest" | "safest" = "fastest") => r.route(at(g, ...a), at(g, ...b), mode, child)!;

  it("straight across the main road is one crossing", () => {
    const x = go([0, 140], [0, -140]);
    expect(x.crossings).toHaveLength(1);
    expect(x.metres).toBeCloseTo(280, 0);
  });
  it("along the main road and back out on the same side is no crossing", () => {
    expect(go([0, 140], [200, 140]).crossings).toHaveLength(0);
  });
  it("along the main road and out on the other side is one crossing", () => {
    expect(go([0, 140], [200, -140]).crossings).toHaveLength(1);
  });
  it("walking along the main road only is no crossing", () => {
    expect(go([-150, 0], [150, 0]).crossings).toHaveLength(0);
  });
  it("does not depend on the direction of travel", () => {
    for (const [a, b] of [[[0, 140], [200, -140]], [[0, -140], [200, -140]], [[-150, 0], [0, 140]]] as [[number, number], [number, number]][]) {
      expect(go(a, b).crossings.length).toBe(go(b, a).crossings.length);
      expect(go(a, b).metres).toBeCloseTo(go(b, a).metres, 1);
    }
  });
});

it("both carriageways of a divided road count as one crossing", () => {
  const g = toyNet([[-100, 0], [0, 0], [100, 0], [-100, 15], [0, 15], [100, 15], [0, -100], [0, 115]], [[0, 1, MAIN], [1, 2, MAIN], [3, 4, MAIN], [4, 5, MAIN], [6, 1, FOOT], [1, 4, FOOT], [4, 7, FOOT]]);
  expect(new Router(g).route(at(g, 0, -90), at(g, 0, 105), "fastest", child)!.crossings).toHaveLength(1);
});

it("the safest route walks round to a signal, the fastest does not", () => {
  // direct way crosses at (0,0) with nothing there; 120 m along there are signals
  const g = toyNet([[-300, 0], [0, 0], [120, 0, 4], [400, 0], [0, 100], [120, 100], [0, -100], [120, -100]],
    [[0, 1, MAIN], [1, 2, MAIN], [2, 3, MAIN], [4, 1, SIDE], [5, 2, SIDE], [4, 5, SIDE], [1, 6, SIDE], [2, 7, SIDE], [6, 7, SIDE]]);
  const r = new Router(g), a = at(g, 0, 95), b = at(g, 0, -95);
  const fast = r.route(a, b, "fastest", child)!, safe = r.route(a, b, "safest", child)!;
  expect(fast.crossings.map((c) => c.kind)).toEqual(["none"]);
  expect(safe.crossings.map((c) => c.kind)).toEqual(["signals"]);
  expect(safe.metres).toBeGreaterThan(fast.metres);
});

it("cuts lines at fractions in walking order", () => {
  const L: [number, number][] = [[49.85, 40.4], [49.851, 40.4], [49.852, 40.4]];
  const a = slice(L, 0.25, 0.75, false), b = slice(L, 0.25, 0.75, true);
  expect(a[0][0]).toBeCloseTo(49.8505, 6); expect(a[a.length - 1][0]).toBeCloseTo(49.8515, 6);
  expect(b[0][0]).toBeCloseTo(49.8515, 6); expect(b[b.length - 1][0]).toBeCloseTo(49.8505, 6);
});

describe("on the real network of Baku", () => {
  let g: Net, r: Router;
  beforeAll(() => { g = realNet(); r = new Router(g); });

  it("loads completely", () => {
    expect(g.edges).toBeGreaterThan(150_000);
    expect(g.districts).toHaveLength(12);
    const km = g.len.reduce((a, b) => a + b, 0) / 1000;
    expect(km).toBeGreaterThan(13_000);
    // shape points must stay between the end nodes of their street
    let far = 0;
    for (let e = 0; e < g.edges; e += 97) for (let i = g.pStart[e]; i < g.pStart[e + 1]; i++) if (Math.abs(g.pts[i * 2] - g.lon[g.u[e]]) > 0.05 || Math.abs(g.pts[i * 2 + 1] - g.lat[g.u[e]]) > 0.05) far++;
    expect(far).toBe(0);
  });

  it("agrees with SciPy on shortest distances", () => {
    const ref: number[][] = JSON.parse(readFileSync(new URL("./route_reference.json", import.meta.url), "utf8"));
    const key = (x: number, y: number) => `${x.toFixed(6)},${y.toFixed(6)}`;
    const id = new Map<string, number>();
    for (let i = 0; i < g.nodes; i++) id.set(key(g.lon[i], g.lat[i]), i);
    let n = 0;
    const cache = new Map<number, Map<number, number>>();
    for (const [x1, y1, x2, y2, d] of ref) {
      const a = id.get(key(x1, y1)), b = id.get(key(x2, y2));
      if (a === undefined || b === undefined) continue;
      if (!cache.has(a)) cache.set(a, r.reach([a], 9000));
      expect(Math.abs(cache.get(a)!.get(b)! - d)).toBeLessThan(0.5);
      n++;
    }
    expect(n).toBeGreaterThan(100);
  });

  const trips: [string, [number, number], [number, number]][] = [
    ["Yasamal", [49.8085, 40.3795], [49.8235, 40.3835]],
    ["Nasimi", [49.8325, 40.3875], [49.8475, 40.3795]],
    ["Khatai", [49.8915, 40.3835], [49.9045, 40.3895]],
    ["Sabunchu", [49.948, 40.443], [49.962, 40.449]],
  ];
  it.each(trips)("offers sensible choices in %s", (_n, a, b) => {
    const [fast, safe, health, green] = r.compare(a, b, child);
    for (const x of [fast, safe, health, green]) {
      expect(x.metres).toBeGreaterThan(500);
      expect(x.seconds).toBeGreaterThanOrEqual(fast.seconds - 0.5);
      expect(x.seconds).toBeLessThan(fast.seconds * 1.8 + 301);
      expect(x.coords.length).toBeGreaterThan(5);
      for (const e of x.edges) expect(g.cls[e]).not.toBe(0);
    }
    const risk = (x: typeof fast) => x.crossings.reduce((s, c) => s + { signals: 0.25, marked: 0.6, unspecified: 0.8, unmarked: 1, none: 1.2 }[c.kind], 0);
    expect(risk(safe)).toBeLessThanOrEqual(risk(fast) + 0.01);
    expect(health.traffic).toBeLessThanOrEqual(fast.traffic + 3);
    expect(green.canopy).toBeGreaterThanOrEqual(fast.canopy - 1);
  });

  it("keeps wheels off steps and steep streets", () => {
    for (const [, a, b] of trips) {
      const x = r.route(a, b, "safest", { ...child, mobility: "wheels" });
      if (!x) continue;
      for (const e of x.edges) { expect(g.cls[e]).not.toBe(STEPS); expect(val.slope(g, e)! <= 10.2).toBe(true); }
    }
  });

  it("never uses a street outside the connected network", () => {
    const x = r.compare(trips[1][1], trips[1][2], child)[1];
    for (const e of x.edges) expect(g.flags[e] & FLAG.main).toBe(1);
  });

  it("answers fast enough for a phone", () => {
    const t = performance.now();
    r.compare([49.80, 40.375], [49.87, 40.41], child);
    expect(performance.now() - t).toBeLessThan(2500);
  });
});
