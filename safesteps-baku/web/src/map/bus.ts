/** The one map of the app and the ways other parts talk to it without re-rendering React. */
import type { Map as GLMap, MapMouseEvent, PaddingOptions } from "maplibre-gl";
import { emptyDynamic, type Dynamic } from "./style";

type Click = (e: MapMouseEvent) => boolean | void;
class MapBus {
  map: GLMap | null = null;
  dyn: Dynamic = emptyDynamic();
  private clicks: Click[] = [];
  private onSync: (() => void) | null = null;
  private waiting: ((m: GLMap) => void)[] = [];
  /** space covered by panels, so that "centre" means the centre of what is visible */
  padding: Partial<PaddingOptions> = {};

  attach(map: GLMap, sync: () => void) { this.map = map; this.onSync = sync; for (const w of this.waiting) w(map); this.waiting = []; }
  detach() { this.map = null; this.onSync = null; }
  ready(): Promise<GLMap> { return this.map ? Promise.resolve(this.map) : new Promise((r) => this.waiting.push(r)); }
  set(p: Partial<Dynamic>) { this.dyn = { ...this.dyn, ...p }; this.onSync?.(); }
  /** The newest handler hears a click first; returning true keeps it from the others. */
  onClick(f: Click) { this.clicks.unshift(f); return () => { this.clicks = this.clicks.filter((x) => x !== f); }; }
  click(e: MapMouseEvent) { for (const f of this.clicks) if (f(e)) return; }

  fly(center: [number, number], zoom: number, opt: { pitch?: number; bearing?: number; duration?: number } = {}) {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.map?.flyTo({ center, zoom, pitch: opt.pitch ?? this.map.getPitch(), bearing: opt.bearing ?? this.map.getBearing(), duration: reduce ? 0 : opt.duration ?? 1800, curve: 1.35, essential: true, padding: { top: 0, bottom: 0, left: 0, right: 0, ...this.padding } });
  }
  fit(b: [number, number, number, number], opt: { pitch?: number; bearing?: number; maxZoom?: number; duration?: number } = {}) {
    if (!this.map) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const el = this.map.getContainer(), P = this.padding;
    // on small screens the panel may leave little room: never ask for more padding than there is map
    const cap = (v: number, side: number, total: number) => Math.min(v + side, total * 0.42);
    const m = Math.min(70, el.clientWidth * 0.08);
    this.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], {
      padding: { top: cap(m, P.top ?? 0, el.clientHeight), bottom: cap(m, P.bottom ?? 0, el.clientHeight), left: cap(m, P.left ?? 0, el.clientWidth), right: cap(m, P.right ?? 0, el.clientWidth) },
      pitch: opt.pitch ?? this.map.getPitch(), bearing: opt.bearing ?? this.map.getBearing(), maxZoom: opt.maxZoom ?? 17, duration: reduce ? 0 : opt.duration ?? 1400, essential: true,
    });
  }
}
export const bus = new MapBus();

export function boundsOf(fc: GeoJSON.FeatureCollection | [number, number][]): [number, number, number, number] | null {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const eat = (x: any): void => { if (typeof x[0] === "number") { a = Math.min(a, x[0]); c = Math.max(c, x[0]); b = Math.min(b, x[1]); d = Math.max(d, x[1]); } else for (const y of x) eat(y); };
  if (Array.isArray(fc)) fc.forEach(eat); else for (const f of fc.features) if (f.geometry && "coordinates" in f.geometry) eat(f.geometry.coordinates);
  return a < Infinity ? [a, b, c, d] : null;
}
export const lineFeature = (coordinates: [number, number][], properties: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: "Feature", properties, geometry: { type: "LineString", coordinates } });
export const pointFeature = (lon: number, lat: number, properties: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: "Feature", properties, geometry: { type: "Point", coordinates: [lon, lat] } });
export const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
