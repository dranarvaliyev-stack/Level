"use client";
import { useEffect, useRef } from "react";
import { useT } from "@/lib/i18n";
import { go } from "@/lib/nav";
import { bus } from "@/map/bus";
import { engine } from "@/engine/client";
import { useStore } from "@/state/store";
import { PlaceField } from "./PlaceField";
import { Icon } from "./icons";
import type { Hit } from "@/lib/search";

export async function openHit(h: Hit) {
  const s = useStore.getState();
  if (!["map", "routes", "schools", "reimagine", "report"].includes(s.view)) go(h.kind === "school" ? "schools" : "map");
  if (h.kind === "school") { if (useStore.getState().view !== "schools") go("schools"); useStore.getState().set({ selection: { type: "school", index: h.extra }, panelOpen: true }); return; }
  setTimeout(() => bus.fly([h.lon, h.lat], h.kind === "street" ? 15.6 : h.kind === "place" ? 14 : 15.8), 60);
  if (h.kind === "street" && useStore.getState().view === "map") { const e = await engine(), b = await e.nearest(h.lon, h.lat, 60); if (b) useStore.getState().set({ selection: { type: "block", id: b.id }, panelOpen: true }); }
}

export function Search({ onClose }: { onClose: () => void }) {
  const t = useT(), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; const p = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); }; addEventListener("keydown", k); addEventListener("pointerdown", p); return () => { removeEventListener("keydown", k); removeEventListener("pointerdown", p); }; }, [onClose]);
  return (
    <div ref={ref} role="dialog" aria-label={t("Search", "Axtarış")} className="rise absolute left-1/2 top-[66px] z-50 w-[min(560px,calc(100vw-24px))] -translate-x-1/2 rounded-xl border border-line bg-panel p-2 shadow-float">
      <PlaceField big autoFocus value="" label={t("Search streets, schools and parks", "Küçə, məktəb və park axtar")} placeholder={t("Street, school number, park, metro", "Küçə, məktəb nömrəsi, park, metro")} lead={<Icon name="search" size={19} />} onPick={(h) => { onClose(); openHit(h); }} />
    </div>
  );
}
