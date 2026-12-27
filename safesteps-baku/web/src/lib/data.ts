import { asset } from "./base";

const cache = new Map<string, Promise<any>>();
export function loadJson<T>(name: string): Promise<T> {
  if (!cache.has(name)) {
    const p = fetch(asset(`data/${name}`)).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); });
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return cache.get(name)!;
}

export interface Zone {
  km: number; score: number | null; low: number; high: number; confidence: number; sub: Record<string, number | null>;
  through_km: number; gap_km: number; fast_km: number; pm25: number | null; traffic: number | null; db: number | null; canopy: number | null; veg: number | null; veg16: number | null;
  lst: number | null; shade8: number | null; shade14: number | null; shade17: number | null; loud_pct: number; steep_pct: number; sidewalk_known_pct: number; light_known_pct: number; steps: number;
  crossings: number; crossings_signal: number; crossings_marked: number; bus_stops: number; construction: number; parks: number; park_ha: number;
  [k: string]: unknown;
}
export interface School {
  id: string; name: string | null; name_en: string | null; num: number | null; district: string; lon: number; lat: number; grounds: boolean; osm_date: string;
  r: Partial<Record<"250" | "500" | "1000", Zone>>; major_m: number; major_name: string | null; major_class: string; major_speed: number;
  park: { m: number; name: string | null; ha: number } | null; metro_m?: number; metro_name?: string | null; pct?: Record<string, number>;
}
export interface District {
  id: string; en: string; az: string; km2: number; u18: number; street_km: number; cesi: number; low: number; high: number; confidence: number;
  sub: Record<string, { score: number | null; known: number }>; classes_pct: Record<string, number>; through_km: number; gap_pct: number; park15_pct: number; pm25: number; lst: number; lst_built: number; shade14: number;
  canopy_street: number; canopy_pct: number; db: number; loud_pct: number; veg_pct: Record<string, number>; schools: number; school_major100_pct?: number; school_cross_pct?: number; school_park15_pct?: number; school_cesi?: number;
  pm25_year: Record<string, number>; /** index on children's streets: 10, 25, 50, 75, 90% */ score_q: number[]; /** share of through-road length up to 75, 150, 300, 1000 m from a crossing, and beyond */ cross_bins_pct: number[]; lon: number; lat: number; bbox: [number, number, number, number];
}
export interface Air {
  monitor: { name: string; lon: number; lat: number; instrument: string; openaq: number; first: string; last: string; hours: number; days: number };
  monthly: [string, number, number][]; yearly: [number, number, number][]; hourly: number[]; hourly_schooldays: number[]; hourly_season: Record<string, number[]>; weekday: number[];
  days_over_15: number; days_over_35: number; mean: number; p95_day: number; max_day: [string, number]; daily: [string, number][];
  satellite: { years: number[]; embassy_cell: number[]; source: string; resolution_km: number };
  cams: { resolution_km: number; yearly: Record<string, Record<string, number>>; vs_monitor: { days: number; ratio: number; r: number } }; who: { annual: number; daily: number };
}
export interface Research {
  blocks: number; street_km: number; children: number; schools: number; known_pct: Record<string, number>;
  sensitivity: { runs: number; rank_corr_min: number; rank_corr_mean: number; mean_shift: number; same_class_pct: number };
  through_km: number; gap_pct: number; median_cross_m: number; children_park15_pct: number; children_loud_pct: number; classes_pct: Record<string, number>; canopy_children: number;
  school_major100_pct: number; school_cross250_pct: number; school_park15_pct: number; school_sidewalk_known_median: number; speed_source_pct: Record<string, number>;
  ndvi_anchors: { bare: Record<string, number>; dense: Record<string, number> }; shade_street_pct: Record<string, number>; score_q: number[]; cross_bins_pct: number[];
}
export type SearchRow = [kind: string, name: string, en: string | 0, ru: string | 0, district: number, lon: number, lat: number, extra: number];
