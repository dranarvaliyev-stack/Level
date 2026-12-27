"use client";
import { useEffect, useRef } from "react";
import maplibregl, { Map as GLMap, Popup, AttributionControl } from "@/map/gl";
import { useStore } from "@/state/store";
import { pick, trFor, num, type Lang } from "@/lib/i18n";
import { buildStyle, DASH_FRAMES, dashAt } from "./style";
import { setupTiles } from "./pm";
import { bus } from "./bus";
import { CESI, classify } from "@/engine/cesi";
import { TILE_KEY, scoreColour } from "./ramps";

/** Baku from above the bay, looking north-west over the Boulevard and the Old City. */
export const HOME_CAMERA = { center: [49.8395, 40.3735] as [number, number], zoom: 14.35, pitch: 63, bearing: -28 };
const CITY = { center: [49.90, 40.405] as [number, number], zoom: 11, pitch: 0, bearing: 0 };
const HOVER = ["reports", "schools", "crossings-bad", "crossings-ok", "gap", "streets", "streets-unknown", "access", "access-unknown", "construction", "friendly", "parks", "cells"];

export default function MapView() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    setupTiles();
    const s0 = useStore.getState();
    const start = s0.view === "home" ? HOME_CAMERA : CITY;
    let map: GLMap;
    try {
      map = new GLMap({
        container: ref.current, style: buildStyle(s0, bus.dyn), ...start, minZoom: 8.6, maxZoom: 19, maxPitch: 76, maxBounds: [[48.7, 39.35], [51.1, 41.05]],
        attributionControl: false, pixelRatio: Math.min(devicePixelRatio || 1, 2), fadeDuration: 180, canvasContextAttributes: { antialias: true }, renderWorldCopies: false,
      });
    } catch {
      ref.current.dataset.failed = "1"; // no WebGL2: the page still works, a note is shown by the shell
      return;
    }
    map.addControl(new AttributionControl({ compact: true }), "bottom-right");
    map.touchZoomRotate.enableRotation();
    map.keyboard.enable();
    map.getCanvas().setAttribute("aria-label", "Map of Baku");
    (window as any).__map = map;

    let loaded = false, dirty = false;
    const sync = () => {
      if (!loaded) { dirty = true; return; }
      map.setStyle(buildStyle(useStore.getState(), bus.dyn), { diff: true, validate: false });
    };
    map.once("style.load", () => { loaded = true; bus.attach(map, sync); if (dirty) sync(); });
    map.on("error", (e) => { if (!/AbortError|signal is aborted/i.test(String(e.error?.message))) console.warn("map:", e.error?.message); });

    // anything that changes how the map looks
    const look = (s: ReturnType<typeof useStore.getState>) => [s.theme, s.lang, s.basemap, s.threeD, s.layers, s.layerOpacity, s.colourBy, s.airMode, s.greenMode, s.heatMode, s.timeline.on, s.timeline.left, s.view, s.selection?.type === "school"];
    let last = look(s0);
    const un = useStore.subscribe((s) => { const l = look(s); if (l.some((x, i) => x !== last[i])) { last = l; sync(); } if (s.highlight !== hl) { hl = s.highlight; bus.set({ highlight: s.highlight?.geojson ?? { type: "FeatureCollection", features: [] } }); } });
    let hl = s0.highlight;

    // ---- hover card
    const pop = new Popup({ closeButton: false, closeOnClick: false, offset: 14, maxWidth: "260px", className: "hover-card" });
    const canHover = matchMedia("(hover: hover)").matches;
    let raf = 0;
    map.on("mousemove", (e) => {
      if (!canHover || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const s = useStore.getState();
        const ids = HOVER.filter((l) => map.getLayer(l));
        const box: [[number, number], [number, number]] = [[e.point.x - 3, e.point.y - 3], [e.point.x + 3, e.point.y + 3]];
        const f = s.view === "home" || !ids.length ? [] : map.queryRenderedFeatures(box, { layers: ids });
        map.getCanvas().style.cursor = f.length ? "pointer" : "";
        if (!f.length) { pop.remove(); return; }
        const rank = (l: string) => HOVER.indexOf(l);
        const top = f.sort((a, b) => rank(a.layer.id) - rank(b.layer.id))[0];
        const el = hoverCard(top.layer.id, top.properties, s.lang, s.colourBy);
        if (!el) { pop.remove(); return; }
        pop.setLngLat(e.lngLat).setDOMContent(el);
        if (!pop.isOpen()) pop.addTo(map);
      });
    });
    map.on("mouseout", () => pop.remove());

    map.on("click", (e) => { pop.remove(); bus.click(e); });
    // default click: open what is under the pointer
    const off = bus.onClick((e) => {
      const s = useStore.getState();
      if (s.view === "home") return;
      const ids = ["reports", "schools", "streets", "streets-unknown", "access", "access-unknown", "gap", "cells", "district-label"].filter((l) => map.getLayer(l));
      const f = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ids });
      if (!f.length) return;
      const top = f.sort((a, b) => ids.indexOf(a.layer.id) - ids.indexOf(b.layer.id))[0], p = top.properties;
      if (top.layer.id === "reports") s.set({ selection: { type: "report", id: String(p.id) }, panelOpen: true });
      else if (top.layer.id === "schools") s.set({ selection: { type: "school", index: Number(p.i) }, panelOpen: true, ...(s.view === "map" ? {} : {}) });
      else if (top.layer.id === "cells") bus.fly([e.lngLat.lng, e.lngLat.lat], 14.4);
      else if (p.i != null) s.set({ selection: { type: "block", id: Number(p.i) }, panelOpen: true });
      return true;
    });

    // ---- motion
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let t0 = 0, frame = 0, lastDash = 0, dash = 0, touched = 0;
    const stop = () => { touched = performance.now(); };
    for (const ev of ["mousedown", "touchstart", "wheel", "keydown"] as const) ref.current.addEventListener(ev, stop, { passive: true });
    const tick = (t: number) => {
      frame = requestAnimationFrame(tick);
      const s = useStore.getState();
      const dt = Math.min(50, t - t0); t0 = t;
      if (document.hidden || still || !loaded) return;
      if (s.view === "home" && !map.isMoving() && t - touched > 4000 && (window as any).__homeChapter !== "off") map.setBearing(map.getBearing() + dt * 0.00085);
      if (s.layers.traffic && t - lastDash > 70 && map.getLayer("traffic-flow")) { lastDash = t; dash = (dash + 1) % DASH_FRAMES; map.setPaintProperty("traffic-flow", "line-dasharray", dashAt(dash)); }
    };
    frame = requestAnimationFrame(tick);
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(ref.current);

    return () => { cancelAnimationFrame(frame); ro.disconnect(); un(); off(); bus.detach(); map.remove(); };
  }, []);

  return <div ref={ref} className="absolute inset-0" />;
}

function hoverCard(layer: string, p: Record<string, any>, lang: Lang, by: string): HTMLElement | null {
  const t = trFor(lang), root = document.createElement("div");
  const line = (text: string, bold = false) => { const d = document.createElement("div"); d.textContent = text; if (bold) d.style.fontWeight = "600"; else d.style.color = "var(--ink2)"; root.append(d); };
  if (layer === "schools") { line(p.n || t("School", "Məktəb"), true); if (p.s != null) line(`${t("Surroundings", "Ətraf")}: ${num(p.s, lang)} / 100`); return root; }
  if (layer.startsWith("streets") || layer === "cells" || layer.startsWith("access")) {
    if (layer.startsWith("access")) { line([t("Sidewalk: unknown", "Səki: naməlum"), t("Sidewalk mapped", "Səki xəritədə var"), t("Mapped as having no sidewalk", "Səki yoxdur (qeyd olunub)"), "", t("Footway", "Piyada yolu")][p.o] ?? "", true); return root; }
    const k = TILE_KEY[by as keyof typeof TILE_KEY], v = p[k];
    const label = by === "cesi" ? t("Safety index", "Təhlükəsizlik indeksi") : pick([CESI.indicators.find((i) => i.id === by)!.en, CESI.indicators.find((i) => i.id === by)!.az], lang);
    const row = document.createElement("div"); row.style.cssText = "display:flex;align-items:center;gap:8px;font-weight:600";
    const dot = document.createElement("span"); dot.style.cssText = `width:10px;height:10px;border-radius:3px;background:${scoreColour(v)}`; row.append(dot);
    row.append(document.createTextNode(v == null ? t("No data", "Məlumat yoxdur") : `${v} · ${className(classify(v), lang)}`)); root.append(row);
    line(label + (layer === "cells" ? ` · ${t("neighbourhood average", "məhəllə ortası")}` : ""));
    return root;
  }
  if (layer === "crossings-bad") { line(t("Crossing without a signal", "İşıqforsuz keçid"), true); line(`${t("Limit on the road", "Yolda sürət həddi")}: ${p.v} km/h`.replace("km/h", lang === "az" ? "km/saat" : "km/h") + (p.l ? ` · ${p.l} ${t("lanes", "zolaq")}` : "")); return root; }
  if (layer === "crossings-ok") { line(t("Signal-controlled crossing", "İşıqforlu keçid"), true); return root; }
  if (layer === "gap") { line(t("No crossing mapped within 150 m", "150 m daxilində xəritədə keçid yoxdur"), true); return root; }
  if (layer === "construction") { const n: Record<string, string> = { construction: t("Construction site", "Tikinti sahəsi"), quarry: t("Quarry", "Karxana"), landfill: t("Landfill", "Zibil poliqonu"), brownfield: t("Derelict land", "Boş ərazi"), abandoned: t("Abandoned building", "Tərk edilmiş bina") }; line(p.n || n[p.k] || "", true); line(`${t("Map edited", "Xəritə yenilənib")}: ${p.ts}`); return root; }
  if (layer === "parks") { line(p.n || (p.k === "garden" ? t("Garden", "Bağ") : t("Park", "Park")), true); if (p.ha) line(`${num(p.ha, lang, 1)} ha`); return root; }
  if (layer === "friendly") { line(t("Relatively favourable neighbourhood", "Nisbətən əlverişli məhəllə"), true); line(`${t("Index", "İndeks")} ${p.s} / 100`); return root; }
  if (layer === "reports") { line(p.title, true); return root; }
  return null;
}
export const className = (c: string, lang: Lang) => { const k = CESI.classes.find((x) => x.id === c); return k ? pick([k.en, k.az], lang) : lang === "az" ? "Məlumat kifayət deyil" : "Insufficient data"; };
void maplibregl;
