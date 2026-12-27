import { beforeAll, describe, expect, it } from "vitest";
import { Engine, middle } from "@/engine/engine";
import { edgeLine, metres, type Net } from "@/engine/network";
import { realNet } from "./helpers";

let e: Engine, g: Net;
beforeAll(async () => { g = await realNet(); e = new Engine(g); });
const spread = (ids: number[]) => { let m = 0; const p = ids.map((i) => middle(edgeLine(g, i))); for (const a of p) m = Math.max(m, metres(a[0], a[1], p[0][0], p[0][1])); return m; };

describe("streets on the real network", () => {
  it("keeps streets of one name in different settlements apart", () => {
    const at = e.nearest(50.06963, 40.47512)!, s = e.streetOf(at.id)!; // a Nizami street in Khazar, which has three
    let all = 0; for (let i = 0; i < g.edges; i++) if (g.name[i] === g.name[at.id] && g.dist[i] === g.dist[at.id]) all += g.len[i];
    expect(s.ids).toContain(at.id); expect(s.metres).toBeLessThan(all * 0.75);
  });
  it("takes a stretch that starts at the block and stays near it", () => {
    for (const [lon, lat] of [[49.85217, 40.37658], [49.8387, 40.3795], [49.9, 40.42]]) { const b = e.nearest(lon, lat)!, ids = e.stretch(b.id); expect(ids).toContain(b.id); expect(new Set(ids).size).toBe(ids.length); expect(spread(ids)).toBeLessThan(280); }
  });
  it("ranks only streets where children live when asked", () => {
    const r = e.rank({ by: "canopy", order: "worst", limit: 10, minMetres: 400, lived: true }); expect(r).toHaveLength(10);
    for (const s of r) { expect(s.metres).toBeGreaterThanOrEqual(400); expect(s.ids.every((i) => g.u18[i] >= 8 && g.u18[i] !== 255)).toBe(true); } expect(r[0].value).toBeLessThanOrEqual(r[9].value);
  });
});

describe("what-if on real streets", () => {
  it("counts trees by age and never claims cleaner air from trees", () => {
    const ids = e.stretch(e.nearest(49.8387, 40.3795)!.id), young = e.simulate(ids, { trees: 40, years: 1 }), old = e.simulate(ids, { trees: 40, years: 12 });
    expect(old.after.canopy).toBeGreaterThan(young.after.canopy); expect(young.after.canopy).toBeGreaterThan(young.before.canopy); expect(old.after.sub.air).toBeCloseTo(old.before.sub.air!, 6); expect(old.after.sub.noise).toBeCloseTo(old.before.sub.noise!, 6);
  });
  it("puts crossings to work only where there is through traffic", () => {
    const quiet = [...Array(g.edges).keys()].find((i) => g.classes[g.cls[i]] === "residential" && g.len[i] > 80)!, r = e.simulate([quiet], { crossing: 2 }); expect(r.through).toBe(0); expect(r.after.score).toBeCloseTo(r.before.score!, 6);
  });
  it("counts a child once, however many blocks are chosen", () => {
    const ids = e.stretch(e.nearest(49.8387, 40.3795)!.id), one = e.simulate(ids, {}).children, twice = e.simulate([...ids, ...ids], {}).children; expect(one).toBeGreaterThan(10); expect(twice).toBeCloseTo(one, 6);
  });
});
