import { layers as baseLayers, namedFlavor } from "@protomaps/basemaps";
import type { ExpressionSpecification, LayerSpecification, SourceSpecification, StyleSpecification } from "maplibre-gl";
import { absolute, EMBED } from "@/lib/base";
import type { Lang } from "@/lib/i18n";
import type { useStore } from "@/state/store";
import { NO_DATA, SCORE_STOPS, TILE_KEY } from "./ramps";

type S = ReturnType<typeof useStore.getState>;
type Expr = ExpressionSpecification;
export interface Dynamic {
  routes: GeoJSON.FeatureCollection; pins: GeoJSON.FeatureCollection; walkshed: GeoJSON.FeatureCollection; reports: GeoJSON.FeatureCollection; sim: GeoJSON.FeatureCollection; highlight: GeoJSON.FeatureCollection;
 /** a street name that is not written on the map while its 3D scene is open */ hideRoad?: string | null; }
export const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
export const emptyDynamic = (): Dynamic => ({ routes: EMPTY, pins: EMPTY, walkshed: EMPTY, reports: EMPTY, sim: EMPTY, highlight: EMPTY });

const LIGHT = {
  background: "#e6ebe4", earth: "#f2f4ed", water: "#bdd8e2", park_a: "#d6ebdd", park_b: "#c2e2ce", wood_a: "#d3e9da", wood_b: "#bfe0cb", scrub_a: "#e2ecdc", scrub_b: "#d9e8d6",
  hospital: "#f3e9e5", industrial: "#e9ebe5", school: "#e4ecf0", pedestrian: "#eef0e8", sand: "#f1ead6", beach: "#f3ead0", aerodrome: "#e8ebe8", runway: "#f7f8f5", zoo: "#d6ebdd", military: "#e6e7e1", pier: "#e4e8e0",
  buildings: "#e1e5db", other: "#ffffff", minor_service: "#ffffff", minor_a: "#ffffff", minor_b: "#ffffff", link: "#ffffff", major: "#ffffff", highway: "#fff7e6",
  minor_service_casing: "#dfe4da", minor_casing: "#dbe1d6", link_casing: "#d3dacd", major_casing_late: "#ced6c8", major_casing_early: "#ced6c8", highway_casing_late: "#e0d2ae", highway_casing_early: "#e0d2ae",
  railway: "#b9c3bb", boundaries: "#8fa39a", roads_label_minor: "#6b7a74", roads_label_minor_halo: "#f7f9f6", roads_label_major: "#52635d", roads_label_major_halo: "#f7f9f6", ocean_label: "#4d8199",
  subplace_label: "#5c6f68", subplace_label_halo: "#f2f4ed", city_label: "#22352f", city_label_halo: "#f2f4ed", state_label: "#8a9992", state_label_halo: "#f2f4ed", country_label: "#8a9992",
};
const DARK = {
  background: "#0b1513", earth: "#13201d", water: "#0a1f2a", park_a: "#17342a", park_b: "#1b3d31", wood_a: "#17342a", wood_b: "#1b3d31", scrub_a: "#162a24", scrub_b: "#182e27",
  hospital: "#241f1f", industrial: "#16211e", school: "#172830", pedestrian: "#1a2925", sand: "#20271f", beach: "#262a20", aerodrome: "#17221f", runway: "#22302c", zoo: "#17342a", military: "#161f1c", pier: "#1c2a26",
  buildings: "#1c2c28", other: "#263832", minor_service: "#22332e", minor_a: "#293c36", minor_b: "#2b3f39", link: "#35504a", major: "#38544c", highway: "#4a5f4c",
  minor_service_casing: "#101b18", minor_casing: "#101b18", link_casing: "#0f1917", major_casing_late: "#0e1816", major_casing_early: "#0e1816", highway_casing_late: "#0e1816", highway_casing_early: "#0e1816",
  railway: "#3b4c46", boundaries: "#54695f", roads_label_minor: "#8fa39b", roads_label_minor_halo: "#101a18", roads_label_major: "#a9bab3", roads_label_major_halo: "#101a18", ocean_label: "#5d93ab",
  subplace_label: "#9db0a8", subplace_label_halo: "#101a18", city_label: "#e3ebe7", city_label_halo: "#101a18", state_label: "#6f827a", state_label_halo: "#101a18", country_label: "#6f827a",
};

const nameExpr = (lang: Lang): Expr => (lang === "az" ? ["coalesce", ["get", "name"], ["get", "name:en"], ""] : ["coalesce", ["get", "name:en"], ["get", "name"], ""]) as Expr;
const KEEP_POIS = ["park", "school", "station", "university", "museum", "library", "stadium", "aerodrome", "theatre", "garden", "zoo", "attraction", "beach"];
const ramp = (prop: string): Expr => ["interpolate", ["linear"], ["get", prop], ...SCORE_STOPS.flat()] as unknown as Expr;
const z = (...stops: (number | Expr)[]): Expr => ["interpolate", ["exponential", 1.5], ["zoom"], ...stops] as unknown as Expr;

export function buildStyle(s: S, dyn: Dynamic, opt: { animate: number } = { animate: 0 }): StyleSpecification {
  const dark = s.theme === "dark", sat = s.basemap === "satellite", L = s.layers;
  const base = namedFlavor(dark ? "dark" : "light");
  const flavor = { ...base, ...(dark ? DARK : LIGHT), landcover: undefined } as any;
  const all = baseLayers("base", flavor, { lang: "en" }) as LayerSpecification[];
  const tile = (n: string) => `pmtiles://${absolute(`data/${n}.pmtiles`)}`;
  const file = (n: string) => absolute(`data/${n}`);
  const op = (id: keyof typeof L, d: number) => s.layerOpacity[id] ?? d;

  const sources: Record<string, SourceSpecification> = {
    base: { type: "vector", url: tile("basemap"), attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>' },
    streets: { type: "vector", url: tile("streets"), promoteId: "i" },
    cells: { type: "vector", url: tile("cells"), promoteId: "c" },
    buildings: { type: "vector", url: tile("buildings"), attribution: '<a href="https://overturemaps.org">Overture Maps</a>' },
    districts: { type: "geojson", data: file("districts.geojson"), promoteId: "id" },
    "district-points": { type: "geojson", data: file("district_points.geojson") },
  };
  const out: LayerSpecification[] = [];
  const add = (l: LayerSpecification) => out.push(l);
  const raster = (id: string, opacity: number, extra: Record<string, unknown> = {}) => {
    sources[`r-${id}`] = { type: "raster", url: tile(`raster/${id}`), tileSize: 512 };
    add({ id: `r-${id}`, type: "raster", source: `r-${id}`, paint: { "raster-opacity": opacity, "raster-fade-duration": 180, ...extra } } as LayerSpecification);
  };
  const isLabel = (l: LayerSpecification) => l.type === "symbol";
  const isRoad = (l: LayerSpecification) => l.id.startsWith("roads_") && l.type === "line";

  // ---- ground
  for (const l of all) {
    if (isLabel(l) || isRoad(l) || l.id === "buildings" || l.id === "landcover" || l.id.startsWith("boundaries")) continue;
    if (sat && l.id !== "background" && l.id !== "earth" && l.id !== "water") continue;
    add(l);
  }
  if (sat) {
    raster(`s2_${s.timeline.on ? s.timeline.left : 2026}`, 1, { "raster-saturation": 0.08, "raster-contrast": 0.05 });
    (sources[`r-s2_${s.timeline.on ? s.timeline.left : 2026}`] as any).attribution = "Contains modified Copernicus Sentinel data";
  } else {
    sources.dem = { type: "raster-dem", url: tile("raster/terrain"), encoding: "terrarium", tileSize: 256 };
    add({ id: "hillshade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": dark ? 0.35 : 0.28, "hillshade-shadow-color": dark ? "#04100d" : "#7d9186", "hillshade-highlight-color": dark ? "#2b4a40" : "#ffffff", "hillshade-accent-color": dark ? "#0b1a16" : "#b8c6bb" } });
  }
  // ---- thematic surfaces
  if (L.heat) raster(s.heatMode === "surface" ? "lst" : s.heatMode, op("heat", 0.78));
  if (L.air) raster(s.airMode === "background" ? "pm25" : "traffic", op("air", 0.75));
  if (L.noise) raster("noise", op("noise", 0.8));
  if (L.green) raster(s.greenMode === "now" ? "vegetation" : "vegchange", op("green", 0.85));
  if (L.green || L.friendly) {
    sources.parks = { type: "geojson", data: file("parks.geojson") };
    add({ id: "parks", type: "fill", source: "parks", filter: ["in", ["get", "k"], ["literal", ["park", "garden", "nature_reserve"]]], paint: { "fill-color": dark ? "#1f7a5a" : "#16a578", "fill-opacity": L.friendly ? 0.5 : 0.28 } });
    add({ id: "parks-line", type: "line", source: "parks", filter: ["in", ["get", "k"], ["literal", ["park", "garden", "nature_reserve"]]], paint: { "line-color": dark ? "#4fd0a0" : "#0b7a57", "line-width": z(11, 0.4, 16, 1.6), "line-opacity": 0.85 } });
  }
  if (L.trees) raster("canopy", op("trees", 0.95));

  // ---- roads of the basemap
  for (const l of all) {
    if (!isRoad(l)) continue;
    if (sat) {
      if (l.id.includes("casing") || l.id.includes("tunnel") || l.id.includes("service")) continue;
      add({ ...l, paint: { ...(l.paint as object), "line-color": "#ffffff", "line-opacity": 0.34 } } as LayerSpecification);
    } else add(l);
  }

  // ---- neighbourhoods and streets
  const key = TILE_KEY[s.colourBy];
  const showStreets = L.streets && !L.access && !L.lighting;
  if (L.friendly) {
    add({ id: "friendly", type: "fill", source: "cells", "source-layer": "cells", filter: ["all", [">=", ["get", "s"], 58], [">=", ["coalesce", ["get", "r"], 0], 65], [">", ["get", "u"], 20]], paint: { "fill-color": "#16a578", "fill-opacity": 0.42 } });
    add({ id: "friendly-line", type: "line", source: "cells", "source-layer": "cells", filter: ["all", [">=", ["get", "s"], 58], [">=", ["coalesce", ["get", "r"], 0], 65], [">", ["get", "u"], 20]], paint: { "line-color": dark ? "#5fe0b0" : "#0b7a57", "line-width": 0.8, "line-opacity": 0.7 } });
  }
  if (showStreets) {
    const o = op("streets", 1);
    add({ id: "cells", type: "fill", source: "cells", "source-layer": "cells", maxzoom: 13.6, filter: ["has", key], paint: { "fill-color": ramp(key), "fill-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.66 * o, 12.4, 0.56 * o, 13.5, 0], "fill-outline-color": dark ? "rgba(10,20,18,0.35)" : "rgba(255,255,255,0.45)" } });
    add({ id: "streets-unknown", type: "line", source: "streets", "source-layer": "streets", minzoom: 13, filter: ["!", ["has", key]], paint: { "line-color": NO_DATA, "line-width": z(13, 0.6, 16, 2, 18, 5), "line-dasharray": [2, 1.6], "line-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0, 13.8, 0.7 * o] } });
    add({ id: "streets-casing", type: "line", source: "streets", "source-layer": "streets", minzoom: 12.6, filter: ["has", key], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": dark ? "#0d1715" : "#ffffff", "line-width": z(13, ["match", ["get", "c"], [1, 2, 3], 3.4, 4, 2.6, 1.6], 16, ["match", ["get", "c"], [1, 2, 3], 11, 4, 9, [10, 11, 12], 4.4, 6.6], 18.5, ["match", ["get", "c"], [1, 2, 3], 24, 4, 20, [10, 11, 12], 9, 15]), "line-opacity": ["interpolate", ["linear"], ["zoom"], 12.6, 0, 13.6, 0.85 * o] } });
    add({ id: "streets", type: "line", source: "streets", "source-layer": "streets", minzoom: 12.6, filter: ["has", key], layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["-", 20, ["get", "c"]] }, paint: { "line-color": ramp(key), "line-width": z(13, ["match", ["get", "c"], [1, 2, 3], 2.2, 4, 1.7, 0.9], 16, ["match", ["get", "c"], [1, 2, 3], 7.5, 4, 6, [10, 11, 12], 2.6, 4.2], 18.5, ["match", ["get", "c"], [1, 2, 3], 18, 4, 15, [10, 11, 12], 5.5, 10.5]), "line-opacity": ["interpolate", ["linear"], ["zoom"], 12.6, 0, 13.4, ["*", o, ["interpolate", ["linear"], ["get", "q"], 34, 0.72, 60, 1]]] } });
  }
  if (L.access) {
    const w = z(12, 0.6, 15, 2.4, 18, 8);
    add({ id: "access-unknown", type: "line", source: "streets", "source-layer": "streets", minzoom: 11, filter: ["==", ["get", "o"], 0], paint: { "line-color": NO_DATA, "line-width": w, "line-opacity": 0.6, "line-dasharray": [2, 1.4] } });
    add({ id: "access", type: "line", source: "streets", "source-layer": "streets", minzoom: 11, filter: [">", ["get", "o"], 0], layout: { "line-cap": "round" }, paint: { "line-color": ["match", ["get", "o"], 1, "#2fae88", 2, "#dc4545", dark ? "#5db3d6" : "#247ba0"], "line-width": w } });
    add({ id: "access-steps", type: "line", source: "streets", "source-layer": "streets", minzoom: 14, filter: ["==", ["get", "c"], 12], paint: { "line-color": "#f59e42", "line-width": z(14, 3, 18, 12), "line-dasharray": [0.35, 0.35] } });
  }
  if (L.traffic) {
    const f: any = ["<=", ["get", "c"], 4];
    const col: Expr = ["match", ["get", "c"], [0, 1], dark ? "#a97bd6" : "#5b2a86", 2, "#c2467f", 3, "#f0893e", "#f3c258"] as Expr;
    add({ id: "traffic-base", type: "line", source: "streets", "source-layer": "streets", filter: f, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": col, "line-width": z(10, ["match", ["get", "c"], [0, 1], 2.2, 2, 1.6, 0.8], 15, ["match", ["get", "c"], [0, 1], 9, 2, 7, 4.5], 18, 18), "line-opacity": 0.42 } });
    add({ id: "traffic-flow", type: "line", source: "streets", "source-layer": "streets", minzoom: 11.5, filter: f, paint: { "line-color": dark ? "#ffffff" : "#3a1758", "line-width": z(11.5, 0.7, 15, 2, 18, 4.5), "line-dasharray": DASH[opt.animate % DASH.length], "line-opacity": 0.75 } });
  }
  if (L.lighting) {
    add({ id: "lit-glow", type: "line", source: "streets", "source-layer": "streets", filter: ["==", ["get", "y"], 1], layout: { "line-cap": "round" }, paint: { "line-color": "#ffcf5c", "line-width": z(11, 4, 16, 26), "line-blur": z(11, 3, 16, 18), "line-opacity": dark ? 0.55 : 0.4 } });
    add({ id: "lit", type: "line", source: "streets", "source-layer": "streets", filter: ["==", ["get", "y"], 1], layout: { "line-cap": "round" }, paint: { "line-color": dark ? "#ffe3a1" : "#d8930f", "line-width": z(11, 1.2, 16, 4.5) } });
    sources.lamps = { type: "geojson", data: file("lamps.geojson") };
    add({ id: "lamps", type: "circle", source: "lamps", minzoom: 12, paint: { "circle-radius": z(12, 1.4, 17, 5), "circle-color": "#ffd877", "circle-stroke-color": "#a86f06", "circle-stroke-width": dark ? 0 : 0.8 } });
  }
  if (L.construction) {
    sources.construction = { type: "geojson", data: file("construction.geojson") };
    add({ id: "construction", type: "fill", source: "construction", paint: { "fill-color": ["case", ["==", ["get", "recent"], 1], "#f59e42", "#c9a67a"], "fill-opacity": ["case", ["==", ["get", "recent"], 1], 0.62, 0.3] } });
    add({ id: "construction-line", type: "line", source: "construction", paint: { "line-color": ["case", ["==", ["get", "recent"], 1], "#b3600d", "#9c8160"], "line-width": z(11, 0.8, 16, 2.2), "line-dasharray": [2.4, 1.2] } });
  }

  // ---- district outlines
  add({ id: "district-line", type: "line", source: "districts", paint: { "line-color": sat ? "#ffffff" : dark ? "#6f8f83" : "#5c8577", "line-width": z(9, 0.8, 13, 1.8), "line-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.75, 14, 0.35, 16, 0], "line-dasharray": [3, 2] } });

  // ---- walkshed, school zones
  if (L.schools) {
    const one = s.selection?.type === "school"; // the open school has its own outline
    sources.walksheds = { type: "geojson", data: file("walksheds.geojson") };
    sources.grounds = { type: "geojson", data: file("school_grounds.geojson") };
    add({ id: "school-zones", type: "fill", source: "walksheds", filter: ["==", ["get", "r"], 250], paint: { "fill-color": "#247ba0", "fill-opacity": one ? 0 : 0.2 } });
    add({ id: "school-zones-line", type: "line", source: "walksheds", filter: ["==", ["get", "r"], 250], paint: { "line-color": dark ? "#6cbbe0" : "#1c6687", "line-width": z(11, 0.6, 16, 2), "line-opacity": one ? 0 : 1 } });
    add({ id: "grounds", type: "fill", source: "grounds", minzoom: 13, paint: { "fill-color": "#247ba0", "fill-opacity": 0.5 } });
  }
  sources["d-walkshed"] = { type: "geojson", data: dyn.walkshed };
  add({ id: "walkshed", type: "fill", source: "d-walkshed", paint: { "fill-color": "#247ba0", "fill-opacity": ["case", ["==", ["get", "active"], 1], 0.17, 0.05] } });
  add({ id: "walkshed-line", type: "line", source: "d-walkshed", paint: { "line-color": dark ? "#7cc5e6" : "#1c6687", "line-width": ["case", ["==", ["get", "active"], 1], 2.4, 1], "line-opacity": ["case", ["==", ["get", "active"], 1], 1, 0.55] } });

  // ---- buildings
  const flat = !s.threeD;
  if (!sat || s.threeD) {
    if (flat) add({ id: "buildings-flat", type: "fill", source: "buildings", "source-layer": "buildings", minzoom: 14, paint: { "fill-color": dark ? "#1f302b" : "#dfe4d9", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, 0.9], "fill-outline-color": dark ? "#2b4039" : "#cdd5c8" } });
    else add({ id: "buildings-3d", type: "fill-extrusion", source: "buildings", "source-layer": "buildings", minzoom: 13, paint: {
      "fill-extrusion-color": dark ? ["interpolate", ["linear"], ["get", "h"], 3, "#22342f", 25, "#2f4841", 70, "#456a5e", 160, "#6b9686"] : ["interpolate", ["linear"], ["get", "h"], 3, "#f3f4ee", 20, "#e9ece4", 60, "#d5ddd6", 160, "#b3c6bf"],
      "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 13, 0, 14.2, ["get", "h"]], "fill-extrusion-base": 0, "fill-extrusion-opacity": sat ? 0.82 : dark ? 0.94 : 0.9, "fill-extrusion-vertical-gradient": true } });
  }

  // ---- crossings: gaps as lines, single crossings as dots
  if (L.crossings) {
    sources.crossings = { type: "geojson", data: file("crossings.geojson") };
    add({ id: "gap", type: "line", source: "streets", "source-layer": "streets", minzoom: 11, filter: ["==", ["get", "x"], 1], paint: { "line-color": "#dc4545", "line-width": z(11, 0.8, 16, 4), "line-dasharray": [2, 1.5], "line-opacity": 0.85 } });
    add({ id: "crossings-ok", type: "circle", source: "crossings", minzoom: 12.5, filter: ["==", ["get", "t"], "signals"], paint: { "circle-radius": z(12.5, 1.6, 17, 6), "circle-color": dark ? "#13201d" : "#ffffff", "circle-stroke-color": "#2fae88", "circle-stroke-width": z(12.5, 1.2, 17, 3) } });
    add({ id: "crossings-bad", type: "circle", source: "crossings", minzoom: 10.5, filter: [">=", ["get", "k"], 2], paint: { "circle-radius": z(10.5, 2, 17, 9), "circle-color": "#dc4545", "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.4 } });
  }

  // ---- simulation, routes, highlight
  sources["d-sim"] = { type: "geojson", data: dyn.sim };
  add({ id: "sim-area", type: "fill", source: "d-sim", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": ["coalesce", ["get", "colour"], "#16a578"], "fill-opacity": 0.35 } });
  add({ id: "sim-line", type: "line", source: "d-sim", filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round" }, paint: { "line-color": ["coalesce", ["get", "colour"], "#16a578"], "line-width": z(13, 3, 17, 12), "line-opacity": z(15.6, 0.9, 16.7, 0) } });
  sources["d-routes"] = { type: "geojson", data: dyn.routes, lineMetrics: true };
  const active: any = ["==", ["get", "active"], 1];
  add({ id: "route-casing", type: "line", source: "d-routes", layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "active"] }, paint: { "line-color": dark ? "#0b1513" : "#ffffff", "line-width": z(11, ["case", active, 7, 5], 16, ["case", active, 15, 10]), "line-opacity": ["case", active, 1, 0.75], "line-offset": z(12, ["*", ["get", "off"], 0.6], 16, ["*", ["get", "off"], 2.2]) } });
  add({ id: "route", type: "line", source: "d-routes", layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "active"] }, paint: { "line-color": ["get", "colour"], "line-width": z(11, ["case", active, 4.4, 2.6], 16, ["case", active, 9, 5]), "line-opacity": ["case", active, 1, 0.8], "line-offset": z(12, ["*", ["get", "off"], 0.6], 16, ["*", ["get", "off"], 2.2]) } });
  sources["d-highlight"] = { type: "geojson", data: dyn.highlight };
  const hc = dark ? "#7df0c4" : "#0b3d32";
  add({ id: "hl-fill", type: "fill", source: "d-highlight", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": hc, "fill-opacity": 0.14 } });
  add({ id: "hl-line-casing", type: "line", source: "d-highlight", filter: ["!=", ["geometry-type"], "Point"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": dark ? "#0b1513" : "#ffffff", "line-width": z(11, 6, 17, 20), "line-opacity": 0.9 } });
  add({ id: "hl-line", type: "line", source: "d-highlight", filter: ["!=", ["geometry-type"], "Point"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["coalesce", ["get", "colour"], hc], "line-width": z(11, 3, 17, 12) } });

  // ---- labels
  const text = nameExpr(s.lang);
  for (const l of all) {
    if (!isLabel(l) || ["address_label", "roads_shields", "roads_oneway", "places_country", "places_region"].includes(l.id)) continue;
    if (s.view === "home" && (l.id === "pois" || l.id === "roads_labels_minor" || l.id === "places_locality")) continue; // the headline already says "Baku"
    const c = structuredClone(l) as any;
    c.layout = { ...c.layout, "text-field": l.id === "pois" ? text : text };
    if (l.id === "pois") { c.filter = ["in", ["get", "kind"], ["literal", KEEP_POIS]]; c.minzoom = 14; c.layout["text-size"] = 11; c.layout["text-optional"] = true; c.paint = { ...c.paint, "text-color": dark ? "#9fb5ac" : "#5a6d66", "text-halo-color": dark ? "#101a18" : "#f7f9f6", "text-halo-width": 1.2, "icon-opacity": 0.85 }; }
    if (l.id === "places_subplace") c.minzoom = 11.6; // below that the twelve districts are named instead
    if (sat) c.paint = { ...c.paint, "text-color": "#ffffff", "text-halo-color": "rgba(8,18,16,0.85)", "text-halo-width": 1.4 };
    if (dyn.hideRoad && l.id.startsWith("roads_labels")) c.filter = ["all", c.filter, ["!=", "name", dyn.hideRoad]]; // the base style uses the older filter notation
    add(c);
  }
  add({ id: "district-label", type: "symbol", source: "district-points", maxzoom: 11.8, minzoom: 9, layout: { "symbol-placement": "point", "text-field": ["get", s.lang], "text-font": ["Noto Sans Medium"], "text-size": z(9, 11.5, 12, 16), "text-letter-spacing": 0.02, "text-allow-overlap": false }, paint: { "text-color": sat ? "#ffffff" : dark ? "#dce8e2" : "#173a30", "text-halo-color": sat ? "rgba(8,18,16,0.8)" : dark ? "#0f1a18" : "#f7f9f6", "text-halo-width": 1.8 } });

  // ---- points above the labels
  if (L.schools || s.view === "schools" || s.view === "report" || s.view === "research") {
    sources.schools = { type: "geojson", data: file("schools.geojson"), promoteId: "i" };
    const byScore = s.view === "schools";
    add({ id: "schools", type: "circle", source: "schools", minzoom: 9.5, paint: { "circle-radius": z(9.5, 2.4, 13, 5, 17, 10), "circle-color": byScore ? (["case", ["has", "s"], ramp("s"), NO_DATA] as Expr) : dark ? "#6cbbe0" : "#12506b", "circle-stroke-color": dark ? "#0f1a18" : "#ffffff", "circle-stroke-width": z(9.5, 0.7, 13, 1.6) } });
    add({ id: "school-label", type: "symbol", source: "schools", minzoom: 14.2, layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Medium"], "text-size": 12, "text-offset": [0, 1.1], "text-anchor": "top", "text-max-width": 9 }, paint: { "text-color": sat ? "#ffffff" : dark ? "#a9dcf2" : "#12506b", "text-halo-color": sat ? "rgba(8,18,16,0.8)" : dark ? "#0f1a18" : "#ffffff", "text-halo-width": 1.6 } });
  }
  sources["d-reports"] = { type: "geojson", data: dyn.reports, promoteId: "id" };
  if (L.waste || s.view === "report") add({ id: "reports", type: "circle", source: "d-reports", paint: { "circle-radius": z(10, 4, 16, 10), "circle-color": ["match", ["get", "status"], "resolved", "#16a578", "referred", "#247ba0", "verified", "#f59e42", "#8a9992"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.8 } });
  sources["d-pins"] = { type: "geojson", data: dyn.pins };
  add({ id: "hl-point", type: "circle", source: "d-highlight", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": z(10, 6, 16, 13), "circle-color": ["coalesce", ["get", "colour"], hc], "circle-stroke-color": dark ? "#0b1513" : "#ffffff", "circle-stroke-width": 2 } });
  add({ id: "hl-number", type: "symbol", source: "d-highlight", filter: ["all", ["==", ["geometry-type"], "Point"], ["has", "label"]], layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Medium"], "text-size": z(10, 9, 16, 13), "text-allow-overlap": true, "icon-allow-overlap": true }, paint: { "text-color": dark ? "#0b1513" : "#ffffff" } });
  add({ id: "route-cross", type: "circle", source: "d-pins", filter: ["==", ["get", "t"], "cross"], minzoom: 12, paint: { "circle-radius": z(12, 3, 17, 8), "circle-color": ["match", ["get", "kind"], "signals", "#2fae88", "marked", "#efc245", "#dc4545"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } });

  return {
    version: 8, name: "SafeSteps Baku", glyphs: `${EMBED ? "parts://" : ""}${absolute("map/fonts")}/{fontstack}/{range}.pbf`, sprite: absolute(`map/sprites/${dark ? "dark" : "light"}`), sources, layers: out,
    light: { anchor: "map", color: dark ? "#cfe8dd" : "#ffffff", intensity: dark ? 0.3 : 0.16, position: [1.5, 215, 42] },
    sky: dark ? { "sky-color": "#0a1a22", "horizon-color": "#1c3a3c", "fog-color": "#10211f", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.75, "atmosphere-blend": 0 } : { "sky-color": "#a9cfe0", "horizon-color": "#eef4ee", "fog-color": "#e9f0ea", "sky-horizon-blend": 0.7, "horizon-fog-blend": 0.7, "fog-ground-blend": 0.8, "atmosphere-blend": 0 },
  } as StyleSpecification;
}

/** Frames of a moving dash, for the traffic layer. */
const DASH = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0], [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]];
export const DASH_FRAMES = DASH.length;
export const dashAt = (i: number) => DASH[i % DASH.length];
