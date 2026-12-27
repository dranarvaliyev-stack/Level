"use client";
import { useEffect, useState } from "react";
import { useStore, type LayerId } from "@/state/store";
import { pick, useT, useNum } from "@/lib/i18n";
import { LAYERS } from "@/map/catalog";
import { CESI } from "@/engine/cesi";
import { engine } from "@/engine/client";
import { bus } from "@/map/bus";
import { Dock } from "@/ui/Dock";
import { Icon } from "@/ui/icons";
import { cx, EvidenceTag, Range, Reliability, Segmented, Switch } from "@/ui/kit";
import { LegendBody } from "@/ui/Legend";
import { BlockCard, blockTitle } from "./BlockCard";
import { SchoolReport, useSchool } from "./SchoolReport";
import { ReportCard } from "./ReportCard";
import type { Block } from "@/engine/engine";

export default function Explore() {
  const { selection, set } = useStore();
  if (selection?.type === "block") return <BlockPanel id={selection.id} />;
  if (selection?.type === "school") return <SchoolPanel index={selection.index} />;
  if (selection?.type === "report") return <Dock title="" onBack={() => set({ selection: null })}><ReportCard id={selection.id} /></Dock>;
  return <LayerPanel />;
}

export function BlockPanel({ id }: { id: number }) {
  const { set, lang } = useStore(), t = useT(), [b, setB] = useState<Block | null>(null);
  useEffect(() => { let on = true; engine().then((e) => e.block(id)).then((x) => on && setB(x)).catch(() => {}); return () => { on = false; }; }, [id]);
  const h = blockTitle(b, lang, t);
  return <Dock title={h.title} sub={h.sub} onBack={() => set({ selection: null, highlight: null })}><BlockCard id={id} /></Dock>;
}
function SchoolPanel({ index }: { index: number }) {
  const { set } = useStore(), s = useSchool(index), t = useT();
  return <Dock title={s?.name ?? t("School", "Məktəb")} onBack={() => set({ selection: null })}>{s && <SchoolReport school={s} index={index} />}</Dock>;
}

const GROUPS: [string, readonly [string, string], LayerId[]][] = [
  ["streets", ["Streets", "Küçələr"], ["streets", "crossings", "access", "lighting"]],
  ["air", ["Air, noise and heat", "Hava, səs-küy və istilik"], ["air", "traffic", "noise", "heat"]],
  ["nature", ["Nature", "Təbiət"], ["green", "trees", "friendly"]],
  ["places", ["Places and hazards", "Yerlər və təhlükələr"], ["schools", "construction", "waste"]],
];

function LayerPanel() {
  const s = useStore(), t = useT(), { lang } = s, n = useNum();
  const count = Object.values(s.layers).filter(Boolean).length;
  return (
    <Dock title={t("Explore Map", "Xəritəni araşdır")} sub={t("Turn layers on, then tap any street for its assessment.", "Qatları yandırın, sonra qiymətləndirmə üçün istənilən küçəyə toxunun.")}>
      <div className="mb-4">
        <label htmlFor="by" className="mb-1.5 block text-[13.5px] font-medium">{t("Colour the streets by", "Küçələri rənglə")}</label>
        <select id="by" className="field" value={s.colourBy} onChange={(e) => s.set({ colourBy: e.target.value as typeof s.colourBy, layers: { ...s.layers, streets: true, access: false, lighting: false } })}>
          <option value="cesi">{t("Safety index (all indicators)", "Təhlükəsizlik indeksi (bütün göstəricilər)")}</option>
          {CESI.indicators.map((i) => <option key={i.id} value={i.id}>{pick([i.en, i.az], lang)}</option>)}
        </select>
      </div>
      <TimelineCard />
      {GROUPS.map(([id, name, ids]) => (
        <section key={id} className="mt-5" aria-label={pick(name, lang)}>
          <h2 className="mb-1 text-[13.5px] font-semibold text-ink2">{pick(name, lang)}</h2>
          <ul className="divide-y divide-line border-y border-line">{ids.map((l) => <LayerRow key={l} id={l} />)}</ul>
        </section>
      ))}
      <div className="mt-4 flex items-center justify-between text-[13.5px] text-ink2"><span>{t(`${n(count)} on`, `${n(count)} açıq`)}</span><button type="button" className="btn-quiet btn !min-h-9" disabled={!count} onClick={() => s.set({ layers: {} })}>{t("Turn all off", "Hamısını söndür")}</button></div>
    </Dock>
  );
}

function LayerRow({ id }: { id: LayerId }) {
  const s = useStore(), t = useT(), l = LAYERS.find((x) => x.id === id)!, on = !!s.layers[id], name = pick(l.name, s.lang);
  const toggle = (v: boolean) => {
    // these three redraw the same street lines, so only one of them can be on
    const excl: LayerId[] = ["streets", "access", "lighting"];
    s.set({ layers: { ...s.layers, ...(v && excl.includes(id) ? Object.fromEntries(excl.map((e) => [e, false])) : {}), [id]: v } });
    if (v && id === "lighting" && s.theme === "light") { /* suggestion shown below */ }
    if (v && id === "trees" && (bus.map?.getZoom() ?? 0) < 13.5) bus.map?.easeTo({ zoom: 14.2, duration: 1200 });
  };
  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <span className={cx("grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors", on ? "bg-accent text-accent-ink" : "bg-sunk text-ink2")}><Icon name={l.icon} size={18} /></span>
        <button type="button" className="min-w-0 flex-1 text-left text-[15px]" onClick={() => toggle(!on)} tabIndex={-1} aria-hidden="true">{name}</button>
        <Switch on={on} onChange={toggle} label={name} />
      </div>
      {on && (
        <div className="rise mt-2.5 space-y-2.5 pl-11">
          <p className="text-[13.5px] leading-snug text-ink2">{pick(l.what, s.lang)}</p>
          {id === "air" && <Segmented small label={name} value={s.airMode} onChange={(v) => s.set({ airMode: v })} options={[{ id: "background", label: t("Background PM2.5", "Fon PM2.5") }, { id: "road", label: t("Near roads", "Yol kənarı") }]} />}
          {id === "green" && <Segmented small label={name} value={s.greenMode} onChange={(v) => s.set({ greenMode: v })} options={[{ id: "now", label: t("Now", "İndi") }, { id: "change", label: t("Change since 2016", "2016-dan dəyişmə") }]} />}
          {id === "heat" && <Segmented small label={name} value={s.heatMode} onChange={(v) => s.set({ heatMode: v })} options={[{ id: "surface", label: t("Surface", "Səth") }, { id: "shade08", label: "08:00" }, { id: "shade14", label: "14:00" }, { id: "shade17", label: "17:00" }]} />}
          {id === "lighting" && s.theme === "light" && <button type="button" className="link text-[13.5px]" onClick={() => { s.set({ theme: "dark" }); document.documentElement.dataset.theme = "dark"; }}>{t("Switch to the night map", "Gecə xəritəsinə keç")}</button>}
          <LegendBody info={l} />
          {["air", "noise", "heat", "green", "trees", "streets"].includes(id) && <div className="flex items-center gap-3 text-[13px] text-ink2"><span className="shrink-0">{t("Opacity", "Şəffaflıq")}</span><Range label={`${name}: ${t("opacity", "şəffaflıq")}`} value={Math.round((s.layerOpacity[id] ?? 0.85) * 100)} min={15} max={100} format={(v) => `${v}%`} onChange={(v) => s.set({ layerOpacity: { ...s.layerOpacity, [id]: v / 100 } })} /></div>}
          <div className="space-y-1 border-l-2 border-line pl-3 text-[12.5px] leading-snug text-ink2">
            <div className="flex items-center gap-3"><EvidenceTag kind={l.evidence} /><Reliability value={l.reliability} /></div>
            <p>{pick(l.why, s.lang)}</p>
            <dl className="space-y-1">
            <div><dt className="inline font-medium">{t("Updated", "Yenilənib")}: </dt><dd className="inline">{pick(l.updated, s.lang)}</dd></div>
            <div><dt className="inline font-medium">{t("Resolution", "Dəqiqlik")}: </dt><dd className="inline">{pick(l.resolution, s.lang)}</dd></div>
            <div><dt className="inline font-medium">{t("Source", "Mənbə")}: </dt><dd className="inline">{l.source.map((x, i) => <span key={x.text}>{i > 0 && "; "}{x.url.startsWith("#") ? x.text : <a className="link" href={x.url} target="_blank" rel="noreferrer">{x.text}</a>}</span>)}</dd></div>
            </dl>
          </div>
        </div>
      )}
    </li>
  );
}

const YEARS = [2016, 2018, 2020, 2022, 2024, 2026];
function TimelineCard() {
  const { timeline, set } = useStore(), t = useT();
  const start = () => { set({ timeline: { ...timeline, on: !timeline.on }, basemap: timeline.on ? "streets" : "satellite", threeD: timeline.on, layers: timeline.on ? { streets: true } : {} }); if (!timeline.on) bus.map?.easeTo({ pitch: 0, bearing: 0, zoom: Math.min(Math.max(bus.map.getZoom(), 12.4), 14.5), duration: 900 }); };
  return (
    <div className={cx("rounded-lg border p-3", timeline.on ? "border-emerald" : "border-line2")}>
      <div className="flex items-center gap-3"><Icon name="time" className="shrink-0 text-ink2" /><div className="min-w-0 flex-1"><div className="text-[15px] font-semibold leading-tight">{t("Baku then and now", "Bakı: əvvəl və indi")}</div><div className="text-[13px] text-ink2">{t("Satellite images from 2016 to 2026, same season", "2016–2026 peyk görüntüləri, eyni fəsil")}</div></div><button type="button" className="btn btn-line !min-h-9 !px-3" onClick={start}>{timeline.on ? t("Close", "Bağla") : t("Compare", "Müqayisə et")}</button></div>
      {timeline.on && <div className="rise mt-3 space-y-3">
        {(["left", "right"] as const).map((side) => (
          <div key={side}><div className="mb-1 text-[13px] text-ink2">{side === "left" ? t("Left side", "Sol tərəf") : t("Right side", "Sağ tərəf")}</div>
            <div role="radiogroup" aria-label={side === "left" ? t("Year on the left", "Soldakı il") : t("Year on the right", "Sağdakı il")} className="num grid grid-cols-6 gap-1">{YEARS.map((y) => <button key={y} type="button" role="radio" aria-checked={timeline[side] === y} disabled={timeline[side === "left" ? "right" : "left"] === y} onClick={() => set({ timeline: { ...timeline, [side]: y } })} className={cx("h-9 rounded-md text-[13.5px] transition-colors disabled:opacity-35", timeline[side] === y ? "bg-accent font-semibold text-accent-ink" : "bg-sunk hover:bg-line")}>{y}</button>)}</div></div>
        ))}
        <div className="flex flex-wrap gap-1.5">{PLACES.map((p) => <button key={p.en} type="button" onClick={() => bus.fly(p.at, p.z, { pitch: 0, bearing: 0 })} className="rounded-md border border-line2 px-2.5 py-1 text-[13px] hover:bg-sunk">{t(p.en, p.az)}</button>)}</div>
        <p className="text-[12.5px] leading-snug text-ink3">{t("Median of two to six cloud-free Sentinel-2 images per year, 1 July to 5 September, 10 m pixels, same colours for every year.", "Hər il üçün 1 iyul – 5 sentyabr arası 2–6 buludsuz Sentinel-2 görüntüsünün medianı, 10 m piksel, bütün illər üçün eyni rənglər.")}</p>
      </div>}
    </div>
  );
}
const PLACES: { en: string; az: string; at: [number, number]; z: number }[] = [
  { en: "White City", az: "Ağ Şəhər", at: [49.8885, 40.3795], z: 14.3 }, { en: "Seafront", az: "Dənizkənarı", at: [49.8425, 40.363], z: 14.2 }, { en: "Sea Breeze coast", az: "Sea Breeze sahili", at: [49.9795, 40.583], z: 13.6 }, { en: "Böyükşor lake", az: "Böyükşor gölü", at: [49.888, 40.437], z: 13.5 },
];
