"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import { useT } from "@/lib/i18n";
import { bus } from "@/map/bus";
import { Icon } from "./icons";
import { cx } from "./kit";

export const PANEL_W = 408, ASSISTANT_W = 404;
export function useWide(min = 900) {
  const [w, set] = useState(true);
  useEffect(() => { const m = matchMedia(`(min-width: ${min}px)`); const f = () => set(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, [min]);
  return w;
}

/** The working panel: docked at the left edge on wide screens, a sheet that can be dragged on phones. */
export function Dock({ title, sub, children, footer, onBack, actions, flush }: { title: ReactNode; sub?: ReactNode; children: ReactNode; footer?: ReactNode; onBack?: () => void; actions?: ReactNode; flush?: boolean }) {
  const open = useStore((s) => s.panelOpen), set = useStore((s) => s.set), t = useT(), wide = useWide();
  const [h, setH] = useState(0.5), [drag, setDrag] = useState<number | null>(null);
  const start = useRef({ y: 0, h: 0 }), body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bus.padding = { ...bus.padding, ...(wide ? { top: 56, bottom: 0, left: open ? PANEL_W : 0 } : { top: 56, bottom: open ? h * innerHeight : 64, left: 0 }) }; // the right side belongs to the assistant
  }, [wide, open, h]);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [title]);

  const head = (
    <div className="flex items-start gap-1 px-4 pb-3 pt-3.5">
      {onBack && <button type="button" className="icon-btn -ml-2 -mt-1.5" onClick={onBack} aria-label={t("Back", "Geri")}><Icon name="back" /></button>}
      <div className="min-w-0 flex-1"><h1 className="text-[20px] font-semibold leading-tight">{title}</h1>{sub && <div className="mt-1 text-[13.5px] leading-snug text-ink2">{sub}</div>}</div>
      {actions}
      {wide && <button type="button" className="icon-btn -mr-2 -mt-1.5" onClick={() => set({ panelOpen: false })} aria-label={t("Hide panel", "Paneli gizlət")}><Icon name="chevron" className="rotate-180" /></button>}
    </div>
  );
  if (!open) return (
    <button type="button" onClick={() => set({ panelOpen: true })} className={cx("absolute z-20 flex items-center gap-2 rounded-lg bg-panel px-3 text-[14px] font-semibold shadow-float", wide ? "left-3 top-[68px] h-10" : "bottom-4 left-3 h-11")}>
      <Icon name="chevron" size={18} />{typeof title === "string" ? title : t("Open panel", "Paneli aç")}
    </button>
  );
  if (wide) return (
    <section aria-label={typeof title === "string" ? title : undefined} className="absolute bottom-0 left-0 top-14 z-20 flex flex-col border-r border-line bg-panel" style={{ width: PANEL_W }}>
      {head}<div ref={body} className={cx("scroll min-h-0 flex-1", !flush && "px-4 pb-6")}>{children}</div>{footer && <div className="border-t border-line px-4 py-3">{footer}</div>}
    </section>
  );
  const H = drag ?? h;
  return (
    <section aria-label={typeof title === "string" ? title : undefined} className={cx("absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-2xl border-t border-line bg-panel shadow-float", drag == null && "transition-[height] duration-300 ease-out")} style={{ height: `calc((100dvh - 56px) * ${H})` }}>
      <button type="button" aria-label={h > 0.7 ? t("Make the panel smaller", "Paneli kiçilt") : t("Make the panel larger", "Paneli böyüt")} className="grid h-7 w-full shrink-0 touch-none place-items-center"
        onClick={() => { if (drag == null) setH(h > 0.7 ? 0.5 : h > 0.3 ? 0.94 : 0.5); }}
        onPointerDown={(e) => { start.current = { y: e.clientY, h }; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (!(e.target as HTMLElement).hasPointerCapture(e.pointerId)) return; const d = (start.current.y - e.clientY) / (innerHeight - 56); if (Math.abs(d) > 0.012 || drag != null) setDrag(Math.max(0.12, Math.min(0.96, start.current.h + d))); }}
        onPointerUp={() => { if (drag != null) { const s = [0.2, 0.5, 0.94].reduce((a, b) => (Math.abs(b - drag) < Math.abs(a - drag) ? b : a)); setH(s); setTimeout(() => setDrag(null), 0); } }}>
        <span className="h-1 w-10 rounded-full bg-line2" />
      </button>
      <div className="-mt-2">{head}</div><div ref={body} className={cx("scroll min-h-0 flex-1", !flush && "px-4 pb-8")}>{children}</div>{footer && <div className="border-t border-line px-4 py-3">{footer}</div>}
    </section>
  );
}
