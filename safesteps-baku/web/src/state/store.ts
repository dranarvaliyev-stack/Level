import { create } from "zustand";
import type { Lang } from "@/lib/i18n";
import type { Indicator } from "@/engine/network";

export const VIEWS = ["home", "map", "routes", "schools", "dashboard", "reimagine", "report", "research", "about"] as const;
export type View = (typeof VIEWS)[number];
export type Theme = "light" | "dark";
export type Basemap = "streets" | "satellite";

export type LayerId = "air" | "traffic" | "green" | "heat" | "noise" | "streets" | "schools" | "crossings" | "construction" | "lighting" | "trees" | "access" | "waste" | "friendly";
export type Selection =
  | { type: "block"; id: number }
  | { type: "school"; index: number }
  | { type: "report"; id: string }
  | null;

export interface Highlight {
  /** drawn on top of everything: what the assistant or a list is talking about */
  geojson: GeoJSON.FeatureCollection;
  fit?: boolean;
}

interface State {
  view: View;
  lang: Lang;
  theme: Theme;
  basemap: Basemap;
  threeD: boolean;
  panelOpen: boolean;
  layers: Partial<Record<LayerId, boolean>>;
  layerOpacity: Partial<Record<LayerId, number>>;
  /** which indicator colours the streets */
  colourBy: "cesi" | Indicator;
  airMode: "background" | "road";
  greenMode: "now" | "change";
  heatMode: "surface" | "shade08" | "shade14" | "shade17";
  selection: Selection;
  highlight: Highlight | null;
  timeline: { on: boolean; left: number; right: number };
  assistant: boolean;
  demo: boolean;
  menu: boolean;
  /** hand-offs between sections */
  routeTo: { lon: number; lat: number; name: string } | null;
  routeFrom: { lon: number; lat: number; name: string } | null;
  simTarget: { type: "school"; index: number } | { type: "block"; id: number } | null;
  auditSchool: number | null;
  set: (p: Partial<Omit<State, "set" | "toggleLayer">>) => void;
  toggleLayer: (id: LayerId, on?: boolean) => void;
}

export const useStore = create<State>((set) => ({
  view: "home", lang: "en", theme: "light", basemap: "streets", threeD: true, panelOpen: true,
  layers: { streets: true }, layerOpacity: {}, colourBy: "cesi", airMode: "background", greenMode: "now", heatMode: "surface",
  selection: null, highlight: null, timeline: { on: false, left: 2016, right: 2026 }, assistant: false, demo: false, menu: false, routeTo: null, routeFrom: null, simTarget: null, auditSchool: null,
  set: (p) => set(p),
  toggleLayer: (id, on) => set((s) => ({ layers: { ...s.layers, [id]: on ?? !s.layers[id] } })),
}));
