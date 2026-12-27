"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/state/store";
import { useT } from "@/lib/i18n";
import { bus } from "@/map/bus";
import { Icon } from "./icons";
import { cx } from "./kit";
import { ASSISTANT_W, useWide } from "./Dock";

export function MapControls() {
  const t = useT(), { basemap, threeD, set, view, assistant } = useStore(), wide = useWide(), beside = useWide(1000) && assistant;
  const [bearing, setBearing] = useState(0), [msg, setMsg] = useState("");
  useEffect(() => { let off = () => {}; bus.ready().then((m) => { const f = () => setBearing(m.getBearing()); f(); m.on("rotate", f); off = () => m.off("rotate", f); }); return () => off(); }, []);
  const locate = () => {
    if (!navigator.geolocation) { setMsg(t("This browser does not share a location.", "Bu brauzer yer məlumatını paylaşmır.")); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { const { longitude: x, latitude: y } = p.coords; if (x < 49.2 || x > 50.6 || y < 39.7 || y > 40.7) setMsg(t("You are outside Baku, so the map stays here.", "Siz Bakıdan kənardasınız, xəritə yerində qalır.")); else { bus.fly([x, y], 16); setMsg(""); } },
      () => setMsg(t("Location was not shared. You can still search or tap the map.", "Yer paylaşılmadı. Axtarış edə və ya xəritəyə toxuna bilərsiniz.")), { enableHighAccuracy: true, timeout: 8000 });
  };
  useEffect(() => { if (!msg) return; const i = setTimeout(() => setMsg(""), 5000); return () => clearTimeout(i); }, [msg]);
  const b = "grid h-10 w-10 place-items-center text-ink2 transition-colors hover:bg-sunk hover:text-ink";
  return (
    <div className="absolute top-[68px] z-10 flex flex-col items-end gap-2 transition-[right] duration-300" style={{ right: beside ? ASSISTANT_W + 12 : 12 }}>
      <div className="flex overflow-hidden rounded-lg bg-panel shadow-float" role="group" aria-label={t("Map type", "Xəritə növü")}>
        {([["streets", "map", t("Map", "Xəritə")], ["satellite", "satellite", t("Satellite", "Peyk")]] as const).map(([id, icon, label]) => (
          <button key={id} type="button" aria-pressed={basemap === id} onClick={() => set({ basemap: id })} className={cx("flex h-10 items-center gap-1.5 px-3 text-[13.5px] font-medium transition-colors", basemap === id ? "bg-accent text-accent-ink" : "text-ink2 hover:bg-sunk")}><Icon name={icon} size={18} /><span className="max-sm:sr-only">{label}</span></button>
        ))}
        <button type="button" aria-pressed={threeD} onClick={() => { const n = !threeD; set({ threeD: n }); bus.map?.easeTo({ pitch: n ? 58 : 0, duration: 700 }); }} className={cx("flex h-10 items-center gap-1.5 border-l border-line px-3 text-[13.5px] font-medium transition-colors", threeD ? "bg-accent text-accent-ink" : "text-ink2 hover:bg-sunk")}><Icon name="cube" size={18} />3D</button>
      </div>
      <div className="flex flex-col overflow-hidden rounded-lg bg-panel shadow-float" role="group" aria-label={t("Zoom and direction", "Yaxınlaşdırma və istiqamət")}>
        {wide && <><button type="button" className={b} onClick={() => bus.map?.zoomIn()} aria-label={t("Zoom in", "Yaxınlaşdır")}><Icon name="plus" /></button><button type="button" className={cx(b, "border-t border-line")} onClick={() => bus.map?.zoomOut()} aria-label={t("Zoom out", "Uzaqlaşdır")}><Icon name="minus" /></button></>}
        <button type="button" className={cx(b, wide && "border-t border-line")} onClick={() => bus.map?.easeTo({ bearing: 0, pitch: threeD ? bus.map.getPitch() : 0, duration: 600 })} aria-label={t("Face north", "Şimala yönəlt")}><Icon name="compass" style={{ transform: `rotate(${-bearing}deg)` }} /></button>
        <button type="button" className={cx(b, "border-t border-line")} onClick={locate} aria-label={t("Go to my location", "Yerimə get")}><Icon name="locate" /></button>
      </div>
      {msg && <div role="status" className="rise max-w-[240px] rounded-lg bg-panel px-3 py-2 text-[13px] leading-snug shadow-float">{msg}</div>}
      <span className="hidden">{view}</span>
    </div>
  );
}
