import { CESI } from "@/engine/cesi";
import type { District } from "./data";

/** How many of the 100 index points each indicator costs on the streets where children live. Its weight times the missing part of its average score, weighted by children. */
export function cityLosses(d: District[]): { id: string; weight: number; mean: number; lost: number; known: number }[] {
  const U = d.reduce((a, x) => a + x.u18, 0);
  return CESI.indicators.map((i) => {
    const q = d.filter((x) => x.sub[i.id]?.score != null), u = q.reduce((a, x) => a + x.u18, 0), mean = q.reduce((a, x) => a + x.sub[i.id].score! * x.u18, 0) / Math.max(u, 1);
    return { id: i.id, weight: i.weight, mean, lost: (i.weight * (100 - mean)) / 100, known: d.reduce((a, x) => a + (x.sub[i.id]?.known ?? 0) * x.u18, 0) / U };
  }).sort((a, b) => b.lost - a.lost);
}
