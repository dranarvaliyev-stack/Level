/** The index in the browser. Same rules and same numbers as pipeline/safesteps_pipeline/cesi.py, both read shared/cesi.json. */
import cfg from "../../../shared/cesi.json";
import { INDICATORS, type Indicator } from "./network";

export const CESI = cfg;
export const WEIGHT = Object.fromEntries(cfg.indicators.map((i) => [i.id, i.weight])) as Record<Indicator, number>;
export type Scores = Partial<Record<Indicator, number | null>>;
export type ClassId = "very_favourable" | "favourable" | "moderate" | "high" | "very_high" | "insufficient";

export function curve(points: number[][], x: number): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    if (x <= b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  }
  return points[points.length - 1][1];
}

export function combine(s: Scores, W: Record<Indicator, number> = WEIGHT): { score: number | null; low: number | null; high: number | null; coverage: number } {
  let w = 0, sum = 0, known = 0;
  for (const i of INDICATORS) { const v = s[i]; w += W[i]; if (v != null) { known += W[i]; sum += W[i] * v; } }
  const coverage = (known / w) * 100;
  const need = cfg.missing.required.every((r) => s[r as Indicator] != null);
  if (!need || coverage < cfg.missing.min_coverage) return { score: null, low: null, high: null, coverage };
  const fill = Math.min(cfg.missing.cap, sum / known), gap = w - known;
  return { score: (sum + fill * gap) / w, low: sum / w, high: (sum + 100 * gap) / w, coverage };
}

export function classify(v: number | null | undefined): ClassId {
  if (v == null || !Number.isFinite(v)) return "insufficient";
  return cfg.classes.find((c) => v >= c.min)!.id as ClassId;
}
export const confidenceLevel = (c: number): "high" | "medium" | "low" => (c >= cfg.confidence.high ? "high" : c >= cfg.confidence.medium ? "medium" : "low");

/** What the scoring of one block looks at. */
export interface Inputs {
  cls: string; speed: number; footway: boolean; crossM: number | null; lanes: number;
  pm25: number; traffic: number; db: number; canopy: number; veg: number; lst: number; shade14: number; shade17: number; slope: number;
  /** null when nobody has recorded it */
  sidewalk: "both" | "one" | "none" | "parallel" | null; lit: boolean | null; paved: boolean | null;
}
const FOOT = new Set(["pedestrian", "footway", "path", "steps"]);
const clamp = (v: number) => Math.max(0, Math.min(100, v));

export const scoreOf = {
  road(x: Inputs): number {
    const R = cfg.road;
    if (FOOT.has(x.cls)) return R.traffic_free;
    let v = curve(R.speed, x.speed) - ((R.volume_penalty as Record<string, number>)[x.cls] ?? 0);
    if (x.footway) v += R.separate_footway_bonus;
    if (x.crossM != null) v += x.crossM <= R.crossing.near_m ? R.crossing.near_controlled : x.crossM <= R.crossing.ok_m ? R.crossing.ok : R.crossing.gap;
    v += x.lanes >= 6 ? R.lanes["6"] : x.lanes >= 4 ? R.lanes["4"] : 0;
    return clamp(v);
  },
  air: (x: Inputs) => cfg.air.background_share * curve(cfg.air.pm25, x.pm25) + (1 - cfg.air.background_share) * (100 - x.traffic),
  walk(x: Inputs): number | null {
    const W = cfg.walk, B = W.base as Record<string, number>;
    let b: number | null = B[x.cls] ?? null;
    if (b == null) b = x.sidewalk === "both" ? B.sidewalk_both : x.sidewalk === "one" ? B.sidewalk_one : x.sidewalk === "none" ? B.sidewalk_no : x.sidewalk === "parallel" ? B.parallel_footway : null;
    if (b == null) return null;
    return clamp(b + (x.paved == null ? 0 : x.paved ? W.surface_paved : W.surface_unpaved) + (x.cls === "steps" ? 0 : curve(W.slope_pct, x.slope)));
  },
  green: (x: Inputs) => cfg.green.canopy_share * curve(cfg.green.canopy_pct, x.canopy) + (1 - cfg.green.canopy_share) * curve(cfg.green.vegetation_pct, x.veg),
  noise: (x: Inputs) => curve(cfg.noise.db, x.db),
  light: (x: Inputs) => (x.lit == null ? null : x.lit ? cfg.light.lit_yes : cfg.light.lit_no),
  heat: (x: Inputs) => cfg.heat.surface_share * curve(cfg.heat.surface_temp_c, x.lst) + (1 - cfg.heat.surface_share) * curve(cfg.heat.shade_pct, (x.shade14 + x.shade17) / 2),
};
