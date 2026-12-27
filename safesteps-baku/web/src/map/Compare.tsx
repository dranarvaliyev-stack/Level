"use client";
import { useEffect, useRef, useState } from "react";
import { Map as GLMap } from "maplibre-gl";
import { useStore } from "@/state/store";
import { useT } from "@/lib/i18n";
import { absolute } from "@/lib/base";
import { bus } from "./bus";
import { useWide, PANEL_W } from "@/ui/Dock";
import { Icon } from "@/ui/icons";

/** Second map above the first, cut at a line the person drags. Both show the same place, in two years. */
export default function Compare() {
  const ref = useRef<HTMLDivElement>(null), right = useStore((s) => s.timeline.right), left = useStore((s) => s.timeline.left), open = useStore((s) => s.panelOpen), wide = useWide(), t = useT();
  const [x, setX] = useState(0.62);
  const map = useRef<GLMap | null>(null);
  useEffect(() => {
    let off = () => {}, dead = false;
    bus.ready().then((m) => {
      if (dead || !ref.current) return;
      const y = useStore.getState().timeline.right;
      const b = new GLMap({ container: ref.current, interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: Math.min(devicePixelRatio || 1, 2), maxPitch: 76, center: m.getCenter(), zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch(), style: style(y) });
      map.current = b;
      const sync = () => b.jumpTo({ center: m.getCenter(), zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch(), padding: m.getPadding() });
      sync(); m.on("move", sync); const ro = new ResizeObserver(() => b.resize()); ro.observe(ref.current);
      off = () => { m.off("move", sync); ro.disconnect(); b.remove(); map.current = null; };
    });
    return () => { dead = true; off(); };
  }, []);
  useEffect(() => { map.current?.setStyle(style(right), { diff: true }); }, [right]);
  const x0 = wide && open ? PANEL_W : 0, pos = `calc(${x0}px + (100% - ${x0}px) * ${x})`;
  const drag = (e: React.PointerEvent) => { if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return; const w = innerWidth - x0; setX(Math.max(0.03, Math.min(0.97, (e.clientX - x0) / w))); };
  return (
    <>
      <div className="pointer-events-none absolute inset-0 z-[1]" style={{ clipPath: `inset(0 0 0 ${pos})` }}><div ref={ref} className="absolute inset-0" /></div>
      <div className="absolute inset-y-0 z-[5] w-0" style={{ left: pos }}>
        <div className="pointer-events-none absolute inset-y-0 -left-px w-[2px] bg-white shadow-[0_0_6px_rgb(0_0_0/0.5)]" />
        <span className="num pointer-events-none absolute right-3 top-[72px] rounded-md bg-char px-2.5 py-1 text-[15px] font-semibold text-white">{left}</span><span className="num pointer-events-none absolute left-3 top-[72px] rounded-md bg-char px-2.5 py-1 text-[15px] font-semibold text-white">{right}</span>
        <button type="button" role="slider" aria-label={t(`Divider between ${left} and ${right}`, `${left} və ${right} arasında ayırıcı`)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x * 100)} className="absolute left-0 top-1/2 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none place-items-center rounded-full bg-white text-char shadow-float"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={drag} onKeyDown={(e) => { if (e.key === "ArrowLeft") setX((v) => Math.max(0.03, v - 0.03)); if (e.key === "ArrowRight") setX((v) => Math.min(0.97, v + 0.03)); }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8.500 7 4 12l4.500 5M15.500 7l4.500 5-4.500 5" /></svg>
        </button>
      </div>
      <span className="hidden"><Icon name="time" /></span>
    </>
  );
}
const style = (y: number) => ({ version: 8 as const, sources: { s: { type: "raster" as const, url: `pmtiles://${absolute(`data/raster/s2_${y}.pmtiles`)}`, tileSize: 512 } }, layers: [{ id: "bg", type: "background" as const, paint: { "background-color": "#12262e" } }, { id: "s", type: "raster" as const, source: "s", paint: { "raster-saturation": 0.08, "raster-contrast": 0.05, "raster-fade-duration": 0 } }] });
