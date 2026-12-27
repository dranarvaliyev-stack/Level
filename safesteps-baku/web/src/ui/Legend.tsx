"use client";
import { useState } from "react";
import { useStore, type LayerId } from "@/state/store";
import { pick, useT } from "@/lib/i18n";
import { LAYER, type LayerInfo } from "@/map/catalog";
import { RASTER_LEGEND, SCORE_STOPS } from "@/map/ramps";
import { Icon } from "./icons";
import { cx, EvidenceTag, Reliability, useIndicatorName } from "./kit";
import { PANEL_W, useWide } from "./Dock";

export function LegendBody({ info }: { info: LayerInfo }) {
  const s = useStore(), t = useT(), name = useIndicatorName();
  const L = info.legend;
  if (L.kind === "score") return (
    <div>
      <div className="mb-1 text-[12.5px] text-ink2">{s.colourBy === "cesi" ? t("Child Environmental Safety Index, 0–100", "Uşaqlar üçün Ekoloji Təhlükəsizlik İndeksi, 0–100") : `${name(s.colourBy)}, 0–100`}</div>
      <div className="h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${SCORE_STOPS.map(([v, c]) => `${c} ${v}%`).join(",")})` }} />
      <div className="num relative mt-1 h-4 text-[11.5px] text-ink3">{[0, 40, 55, 70, 85, 100].map((v) => <span key={v} className="absolute" style={{ left: `${v}%`, transform: `translateX(${v === 0 ? 0 : v === 100 ? -100 : -50}%)` }}>{v}</span>)}</div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-ink2"><svg width="22" height="4" aria-hidden="true"><line x1="0" y1="2" x2="22" y2="2" stroke="#9aa8a2" strokeWidth="2.500" strokeDasharray="4 3" /></svg>{t("no data", "məlumat yoxdur")}</div>
    </div>
  );
  if (L.kind === "keys") return (
    <ul className="space-y-1">{L.items.map((k, i) => (
      <li key={i} className="flex items-center gap-2 text-[12.5px] text-ink2">
        <svg width="20" height="12" className="shrink-0" aria-hidden="true">
          {k.shape === "line" ? <line x1="1" y1="6" x2="19" y2="6" stroke={k.colour} strokeWidth="4" strokeLinecap="round" /> : k.shape === "dash" ? <line x1="0" y1="6" x2="20" y2="6" stroke={k.colour} strokeWidth="3" strokeDasharray="5 3" /> : k.shape === "fill" ? <rect x="2" y="1" width="16" height="10" rx="2" fill={k.colour} fillOpacity="0.55" stroke={k.colour} /> : k.shape === "dot" ? <circle cx="10" cy="6" r="5" fill={k.colour} stroke="var(--panel)" /> : <circle cx="10" cy="6" r="4" fill="none" stroke={k.colour} strokeWidth="2.500" />}
        </svg>{pick(k.label, s.lang)}
      </li>))}
    </ul>
  );
  let key = L.ramp, label = pick(L.label, s.lang);
  if (info.id === "air" && s.airMode === "road") { key = "traffic"; label = t("Exhaust exposure near roads, relative (not a concentration)", "Yol kənarı məruzqalma, nisbi (konsentrasiya deyil)"); }
  if (info.id === "green" && s.greenMode === "change") { key = "vegchange"; label = t("Change in green cover, percentage points", "Yaşıl örtükdə dəyişmə, faiz bəndi"); }
  if (info.id === "heat" && s.heatMode !== "surface") { key = "shade"; label = t(`Ground in shade at ${s.heatMode.slice(5)}:00 on 1 June`, `1 iyun saat ${s.heatMode.slice(5)}:00-da kölgədə olan yer`); }
  const R = RASTER_LEGEND[key];
  return (
    <div>
      <div className="mb-1 text-[12.5px] leading-snug text-ink2">{label}</div>
      <div className="h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${R.stops.join(",")})` }} />
      <div className="num mt-1 flex justify-between text-[11.5px] text-ink3">{R.ticks.map((x) => <span key={x}>{x}</span>)}</div>
    </div>
  );
}

/** What is on the map right now, with where it comes from. */
export function Legend() {
  const layers = useStore((s) => s.layers), open = useStore((s) => s.panelOpen), view = useStore((s) => s.view), lang = useStore((s) => s.lang), t = useT(), wide = useWide();
  const [show, setShow] = useState(true);
  const on = (Object.keys(layers) as LayerId[]).filter((k) => layers[k] && LAYER[k]);
  if (!on.length || (!wide && open)) return null;
  return (
    <aside aria-label={t("Legend", "Şərti işarələr")} className="absolute bottom-3 z-10 w-[248px] rounded-lg bg-panel shadow-float" style={{ left: (wide && open ? PANEL_W : 0) + 12, bottom: wide ? 12 : 72 }}>
      <button type="button" aria-expanded={show} onClick={() => setShow(!show)} className="flex w-full items-center gap-2 px-3 py-2 text-[13px] font-semibold"><Icon name="layers" size={16} className="text-ink3" /><span className="flex-1 text-left">{on.length === 1 ? pick(LAYER[on[0]].name, lang) : t(`${on.length} layers`, `${on.length} qat`)}</span><Icon name="down" size={16} className={cx("text-ink3 transition-transform", !show && "rotate-180")} /></button>
      {show && <div className="scroll max-h-[42vh] space-y-3 px-3 pb-3">{on.map((id) => { const l = LAYER[id]; return (
        <div key={id}>{on.length > 1 && <div className="mb-1 text-[12.5px] font-semibold">{pick(l.name, lang)}</div>}<LegendBody info={l} />
          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-line pt-1.5"><EvidenceTag kind={l.evidence} /><Reliability value={l.reliability} /></div>
          <div className="mt-0.5 text-[11.5px] leading-snug text-ink3">{l.source.map((x) => x.text).join("; ")}. {pick(l.updated, lang)}.</div>
        </div>); })}</div>}
      <span className="hidden">{view}</span>
    </aside>
  );
}
