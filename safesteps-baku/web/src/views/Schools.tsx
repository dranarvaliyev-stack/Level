"use client";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { pick, useNum, useT } from "@/lib/i18n";
import { schoolName, useSchools } from "@/lib/school";
import { DISTRICT_IDS, DISTRICT_NAME } from "@/lib/search";
import { INDICATORS } from "@/engine/network";
import { scoreColour } from "@/map/ramps";
import { Dock } from "@/ui/Dock";
import { PlaceField } from "@/ui/PlaceField";
import { Icon } from "@/ui/icons";
import { Spinner, useIndicatorName } from "@/ui/kit";
import { SchoolReport } from "./SchoolReport";

export default function Schools() {
  const t = useT(), n = useNum(), all = useSchools(), { selection, set, lang } = useStore(), name = useIndicatorName();
  const [d, setD] = useState(""), [by, setBy] = useState("score"), [dir, setDir] = useState<1 | -1>(1), [k, setK] = useState(40);
  useEffect(() => { useStore.getState().set({ layers: { schools: true } }); }, []);
  const val = (i: number) => { const z = all![i].r["500"]; return by === "score" ? z?.score ?? null : z?.sub[by] ?? null; };
  const list = useMemo(() => (all ? all.map((s, i) => ({ s, i, v: by === "score" ? s.r["500"]?.score ?? null : s.r["500"]?.sub[by] ?? null })).filter((x) => (!d || x.s.district === d) && x.v != null).sort((a, b) => (a.v! - b.v!) * dir) : []), [all, d, by, dir]);
  if (selection?.type === "school" && all) { const s = all[selection.index]; if (s) return <Dock title={schoolName(s, t)} onBack={() => set({ selection: null })}><SchoolReport key={selection.index} school={s} index={selection.index} /></Dock>; }
  void val;
  return (
    <Dock title={t("How Safe Is Your School Environment?", "Məktəbinizin ətrafı nə qədər təhlükəsizdir?")} sub={all ? t(`${n(all.length)} schools, each assessed on the streets around it.`, `${n(all.length)} məktəb, hər biri ətrafındakı küçələrə görə qiymətləndirilib.`) : undefined}>
      <PlaceField kinds={["school"]} value="" label={t("Find a school", "Məktəb tap")} placeholder={t("School name or number", "Məktəbin adı və ya nömrəsi")} lead={<Icon name="search" size={18} />} onPick={(h) => set({ selection: { type: "school", index: h.extra } })} />
      <div className="mt-3 grid grid-cols-2 gap-2"><label className="text-[13px] text-ink2">{t("District", "Rayon")}<select className="field mt-1" value={d} onChange={(e) => { setD(e.target.value); setK(40); }}><option value="">{t("All of Baku", "Bütün Bakı")}</option>{DISTRICT_IDS.map((x) => <option key={x} value={x}>{pick(DISTRICT_NAME[x], lang)}</option>)}</select></label>
        <label className="text-[13px] text-ink2">{t("Sort by", "Sırala")}<select className="field mt-1" value={by} onChange={(e) => setBy(e.target.value)}><option value="score">{t("Safety index", "Təhlükəsizlik indeksi")}</option>{INDICATORS.filter((i) => !["light", "clean"].includes(i)).map((i) => <option key={i} value={i}>{name(i)}</option>)}</select></label></div>
      <button type="button" className="btn-quiet btn !-ml-2.5 mt-1 !min-h-9 !text-[13.5px]" onClick={() => setDir(dir === 1 ? -1 : 1)}><Icon name="swap" size={16} />{dir === 1 ? t("Most in need of improvement first", "Əvvəl ən çox yaxşılaşma lazım olanlar") : t("Best surroundings first", "Əvvəl ən yaxşı ətraf")}</button>
      {!all && <Spinner label={t("Loading schools", "Məktəblər yüklənir")} />}
      <ul className="mt-1 divide-y divide-line border-y border-line">{list.slice(0, k).map(({ s, i, v }) => (
        <li key={s.id}><button type="button" className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-sunk" onClick={() => set({ selection: { type: "school", index: i } })}><span className="num grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[14px] font-semibold" style={{ background: scoreColour(v), color: v! > 47 && v! < 78 ? "#182522" : "#fff" }}>{n(v)}</span><span className="min-w-0 flex-1"><span className="block truncate text-[15px]">{schoolName(s, t)}</span><span className="block truncate text-[13px] text-ink3">{pick(DISTRICT_NAME[s.district], lang)} · {t("main road", "əsas yol")} {n(s.major_m)} m</span></span><Icon name="chevron" size={17} className="shrink-0 text-ink3" /></button></li>))}</ul>
      {list.length > k && <button type="button" className="btn btn-line mt-3 w-full" onClick={() => setK(k + 60)}>{t(`Show more (${n(list.length - k)} left)`, `Daha çox (${n(list.length - k)} qalıb)`)}</button>}
      <p className="mt-4 text-[13px] leading-snug text-ink3">{t("Scores describe streets within a 500 m walk. Schools come from OpenStreetMap: if yours is missing, add it there and it will appear with the next update.", "Bal 500 m piyada məsafədəki küçələri təsvir edir. Məktəblər OpenStreetMap-dən götürülüb: sizinki yoxdursa, orada əlavə edin.")}</p>
    </Dock>
  );
}
