"use client";
import { useT } from "@/lib/i18n";
import { PANEL_W, useWide } from "@/ui/Dock";
import { useStore } from "@/state/store";
import { bus } from "./bus";

/** Line between "today" and "the proposal" on the map. `x` is its place in the visible part of the map, 0 to 1. */
export function Swipe({ x, onChange, left, right }: { x: number; onChange: (x: number) => void; left: React.ReactNode; right: React.ReactNode }) {
  const t = useT(), open = useStore((s) => s.panelOpen), wide = useWide(), x0 = wide && open ? PANEL_W : 0, pos = `calc(${x0}px + (100% - ${x0}px) * ${x})`;
  const at = (e: React.PointerEvent) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; onChange(Math.max(0.04, Math.min(0.96, (e.clientX - x0) / (innerWidth - x0)))); };
  const knob = wide ? "50%" : `calc(56px + (100% - 56px - ${open ? (bus.padding.bottom ?? 0) : 64}px) * 0.5)`;
  return (
    <div className="pointer-events-none absolute inset-y-0 z-[5] w-0" style={{ left: pos }}>
      <div className="absolute inset-y-0 -left-px w-[2px] bg-white shadow-[0_0_6px_rgb(0_0_0/0.5)]" />
      <div className="absolute right-3 top-[120px]">{left}</div><div className="absolute left-3 top-[120px]">{right}</div>
      <button type="button" role="slider" aria-label={t("Divider between today and the proposal", "Bu gün və təklif arasında ayırıcı")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x * 100)}
        className="pointer-events-auto absolute left-0 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none place-items-center rounded-full bg-white text-char shadow-float" style={{ top: knob }}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={at} onKeyDown={(e) => { if (e.key === "ArrowLeft") onChange(Math.max(0.04, x - 0.03)); if (e.key === "ArrowRight") onChange(Math.min(0.96, x + 0.03)); }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8.500 7 4 12l4.500 5M15.500 7l4.500 5-4.500 5" /></svg>
      </button>
    </div>
  );
}
