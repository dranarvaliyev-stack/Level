import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { CESI, classify, combine, curve, scoreOf } from "@/engine/cesi";
import { Engine, inputsOf } from "@/engine/engine";
import { apply, INTERVENTIONS, simulate } from "@/engine/simulate";
import { FLAG, FOOT_CLASSES, UNKNOWN } from "@/engine/network";
import { realNet } from "./helpers";

const ref = JSON.parse(readFileSync(new URL("./cesi_reference.json", import.meta.url), "utf8"));

describe("the browser index equals the Python index", () => {
  it("on 300 random streets", () => {
    for (const c of ref.cases) {
      const r = combine(c.s);
      expect(r.coverage).toBeCloseTo(c.coverage, 4);
      if (c.score == null) { expect(r.score).toBeNull(); continue; }
      expect(r.score!).toBeCloseTo(c.score, 4); expect(r.low!).toBeCloseTo(c.low, 4); expect(r.high!).toBeCloseTo(c.high, 4);
      expect(classify(r.score)).toBe(c.klass);
    }
  });
  it("on every score curve", () => {
    const P: Record<string, number[][]> = { speed: CESI.road.speed, pm25: CESI.air.pm25, db: CESI.noise.db, canopy: CESI.green.canopy_pct, lst: CESI.heat.surface_temp_c };
    for (const k in P) ref.x.forEach((x: number, i: number) => expect(curve(P[k], x)).toBeCloseTo(ref.curves[k][i], 4));
  });
});

describe("on real Baku blocks", () => {
  const g = realNet();
  let e: Engine;
  beforeAll(() => { e = new Engine(g); });

  it("rebuilds the published indicator scores from the published inputs", () => {
    const err: Record<string, number[]> = { air: [], green: [], noise: [], heat: [], road: [] };
    for (let i = 0; i < g.edges; i += 53) {
      if (g.flags[i] & FLAG.crossingEdge) continue;
      const x = inputsOf(g, i);
      for (const k of Object.keys(err) as ("air" | "green" | "noise" | "heat" | "road")[]) if (g.s[k][i] !== UNKNOWN) err[k].push(Math.abs(scoreOf[k](x) - g.s[k][i]));
    }
    // inputs are stored rounded (temperature to 0.2 degrees, noise to 1 dB), so allow a little
    for (const k in err) { const a = err[k].sort((p, q) => p - q); expect(a.length).toBeGreaterThan(1000); expect(a[Math.floor(a.length * 0.5)], k).toBeLessThan(1.6); expect(a[Math.floor(a.length * 0.97)], k).toBeLessThan(5); }
  });

  it("ranks real streets", () => {
    const hot = e.rank({ by: "lst", order: "worst", limit: 5 }), green = e.rank({ by: "canopy", order: "best", limit: 5, district: "nasimi" });
    expect(hot[0].lst!).toBeGreaterThan(green[0].lst!);
    expect(green.every((s) => s.district === "nasimi")).toBe(true);
    expect(green[0].value).toBeGreaterThanOrEqual(green[4].value);
  });

  it("walks a school-sized area", () => {
    const z = e.around(49.8395, 40.3865, 500)!;
    expect(z.metres).toBeGreaterThan(3000); expect(z.score).toBeGreaterThan(10); expect(z.known.air).toBe(100);
  });

  describe("simulator", () => {
    const pick = (f: (i: number) => boolean) => { const out: number[] = []; for (let i = 0; i < g.edges && out.length < 12; i++) if (g.flags[i] & FLAG.main && g.len[i] > 60 && f(i)) out.push(i); return out; };
    const main = pick((i) => g.cls[i] === 3 && g.dist[i] === 0), local = pick((i) => g.cls[i] === 7 && g.dist[i] === 0);

    it("changes nothing when nothing is built", () => {
      const r = simulate(g, main, {});
      expect(r.after.score!).toBeCloseTo(r.before.score!, 6); expect(r.after.db).toBeCloseTo(r.before.db, 6);
    });
    it("starts from the published score", () => {
      let s = 0, L = 0; for (const i of main) { s += g.score[i] * g.len[i]; L += g.len[i]; }
      expect(Math.abs(simulate(g, main, {}).before.score! - s / L)).toBeLessThan(1);
    });
    it("trees help greenery and heat, and claim nothing for noise or air", () => {
      const r = simulate(g, main, { trees: 120 });
      expect(r.after.sub.green!).toBeGreaterThan(r.before.sub.green!); expect(r.after.sub.heat!).toBeGreaterThan(r.before.sub.heat!); expect(r.after.lst).toBeLessThan(r.before.lst);
      expect(r.after.sub.noise).toBeCloseTo(r.before.sub.noise!, 6); expect(r.after.sub.air).toBeCloseTo(r.before.sub.air!, 6);
    });
    it("slower traffic is safer and quieter, never louder", () => {
      const r = simulate(g, main, { speed: 30 });
      expect(r.after.sub.road!).toBeGreaterThan(r.before.sub.road!); expect(r.after.db).toBeLessThan(r.before.db);
      expect(r.before.db - r.after.db).toBeLessThan(6);
      expect(simulate(g, main, { speed: 90 }).after.score).toBeCloseTo(r.before.score!, 6); // a higher limit is ignored
    });
    it("more of everything never lowers a score", () => {
      for (const ids of [main, local]) {
        const all = simulate(g, ids, { trees: 80, crossing: 3, sidewalk: true, bike: true, park: 2000, speed: 30, carfree: true, lights: true, shade: true, parking: 800 });
        expect(all.after.score!).toBeGreaterThan(all.before.score!);
        expect(all.after.score!).toBeLessThanOrEqual(100);
        for (const k in all.after.sub) { const a = (all.after.sub as any)[k], b = (all.before.sub as any)[k]; if (a != null && b != null) expect(a, k).toBeGreaterThanOrEqual(b - 1e-6); }
      }
    });
    it("footways are not affected by traffic measures", () => {
      const f = pick((i) => FOOT_CLASSES.has(g.cls[i])), x = inputsOf(g, f[0]), y = apply(x, 100, 100, { speed: 20, bike: true, carfree: true });
      expect(y).toEqual(x);
    });
    it("uses a cooling effect that was estimated from Baku itself", () => {
      const c = INTERVENTIONS.local_cooling as any;
      expect(c.lst_per_canopy_pct).toBeLessThan(0); expect(c.ci95[1]).toBeLessThan(0); expect(c.blocks).toBeGreaterThan(20_000);
    });
  });
});
