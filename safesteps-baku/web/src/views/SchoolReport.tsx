"use client";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { loadJson, type School } from "@/lib/data";
import { metresText, pick, useNum, useT } from "@/lib/i18n";
import { DISTRICT_NAME } from "@/lib/search";
import { improvements, median, schoolName, useSchools, zoneScores, type Radius } from "@/lib/school";
import { classify } from "@/engine/cesi";
import { INDICATORS } from "@/engine/network";
import { bus, boundsOf } from "@/map/bus";
import { className } from "@/lib/classes";
import { go } from "@/lib/nav";
import { ConfidenceNote, Fold, IndicatorBar, Note, ScoreDial, Segmented, Spinner } from "@/ui/kit";
import { Radar } from "@/ui/Radar";
import { Icon } from "@/ui/icons";
import { classLabel } from "./BlockCard";

export function useSchool(i: number): School | null { const all = useSchools(); return all?.[i] ?? null; }

export function SchoolReport({ school: s, index }: { school: School; index: number }) {
  const t = useT(), n = useNum(), lang = useStore((x) => x.lang), all = useSchools();
  const [R, setR] = useState<Radius>("500"), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const z = s.r[R];
  useEffect(() => {
    let on = true;
    loadJson<GeoJSON.FeatureCollection>("walksheds.geojson").then((w) => {
      if (!on) return;
      const f = w.features.filter((x) => x.properties!.i === index).map((x) => ({ ...x, properties: { ...x.properties, r: Number(x.properties!.r), active: x.properties!.r === Number(R) ? 1 : 0 } })).sort((a, b) => b.properties.r - a.properties.r);
      bus.set({ walkshed: { type: "FeatureCollection", features: f } });
      const a = f.find((x) => x.properties.active); const b = a && boundsOf({ type: "FeatureCollection", features: [a] }); if (b) bus.fit(b, { maxZoom: 16.6, duration: 1200 });
    }).catch(() => {});
    return () => { on = false; };
  }, [index, R]);
  useEffect(() => () => bus.set({ walkshed: { type: "FeatureCollection", features: [] } }), []);
  const M = useMemo(() => (all?.length ? median(all, R) : undefined), [all, R]);
  if (!z) return <Note icon="warn">{t("No walkable streets are mapped around this school.", "Bu məktəbin ətrafında xəritədə piyada küçəsi yoxdur.")}</Note>;
  const fixes = improvements(s, z, R, t, lang, n), pct = R === "500" ? s.pct?.score : undefined;
  const pdf = async () => { setBusy(true); setErr(""); try { const { schoolPdf } = await import("@/lib/schoolPdf"); await schoolPdf(s, R, M, lang); } catch (e) { setErr(String((e as Error).message)); } finally { setBusy(false); } };
  return (
    <div>
      <p className="-mt-1 mb-3 text-[13.5px] text-ink2">{pick(DISTRICT_NAME[s.district], lang)}</p>
      <Segmented label={t("Walking distance", "Piyada məsafə")} value={R} onChange={setR} options={[{ id: "250", label: "250 m" }, { id: "500", label: "500 m" }, { id: "1000", label: "1 km" }]} />
      <div className="mt-4 flex items-center gap-4">
        <ScoreDial score={z.score} low={z.low} high={z.high} />
        <div className="min-w-0"><div className="text-[18px] font-semibold leading-tight">{className(classify(z.score), lang)}</div>
          <p className="mt-1 text-[13.5px] leading-snug text-ink2">{pct != null ? t(`Better surroundings than ${n(pct)}% of Baku's mapped schools.`, `Bakının xəritədəki məktəblərinin ${n(pct)}%-indən daha yaxşı ətraf.`) : t(`Average of ${n(z.km, 1)} km of streets.`, `${n(z.km, 1)} km küçənin ortası.`)}</p>
          <p className="mt-1 text-[13.5px] text-ink2"><ConfidenceNote value={z.confidence} /></p></div>
      </div>
      <div className="mt-3"><Radar values={zoneScores(z)} compare={M} compareLabel={t("median school", "median məktəb")} label={t("This school", "Bu məktəb")} /></div>
      <div className="grid grid-cols-2 gap-2"><button type="button" className="btn btn-main" disabled={busy} onClick={pdf}><Icon name="download" size={18} />{busy ? t("Preparing", "Hazırlanır") : t("PDF report", "PDF hesabat")}</button><button type="button" className="btn btn-line" onClick={() => go("routes", { routeTo: { lon: s.lon, lat: s.lat, name: schoolName(s, t) } })}><Icon name="route" size={18} />{t("Route to it", "Marşrut")}</button></div>
      {err && <div className="mt-2"><Note tone="warn" icon="warn">{t("The PDF could not be made: ", "PDF hazırlanmadı: ")}{err}</Note></div>}

      <div className="mt-5"><Fold title={t("Improvements that would help most", "Ən çox kömək edəcək dəyişikliklər")} open count={fixes.length}>
        <ol className="space-y-3">{fixes.map((f, i) => <li key={i} className="flex gap-3"><span className="num mt-[1px] grid h-6 w-6 shrink-0 place-items-center rounded-full bg-tint text-[13px] font-semibold">{i + 1}</span><div className="min-w-0"><div className="text-[14.5px] font-semibold leading-snug">{f.title}</div><p className="mt-0.5 text-[13.5px] leading-snug text-ink2">{f.why}</p></div></li>)}</ol>
        <button type="button" className="btn btn-line mt-4 w-full" onClick={() => go("reimagine", { simTarget: { type: "school", index } })}><Icon name="cube" size={18} />{t("Try them around this school", "Bu məktəbin ətrafında sına")}</button>
      </Fold>
      <Fold title={t("All eight indicators", "Səkkiz göstəricinin hamısı")}>{INDICATORS.map((i) => <IndicatorBar key={i} id={i} value={z.sub[i]} compare={M?.[i]} note={z[`known_${i}`] != null && Number(z[`known_${i}`]) < 95 ? t(`Known for ${z[`known_${i}`]}% of the streets.`, `Küçələrin ${z[`known_${i}`]}%-i üçün məlumdur.`) : undefined} />)}</Fold>
      <Fold title={t("Facts about the surroundings", "Ətraf haqqında faktlar")} open>
        <dl className="divide-y divide-line text-[14px]">
          <F k={t("Nearest main road", "Ən yaxın əsas yol")} v={metresText(Math.max(5, s.major_m), lang)} sub={`${s.major_name || classLabel(s.major_class, t)}, ${s.major_speed} ${t("km/h", "km/saat")}`} />
          <F k={t("Mapped crossings on through roads", "Tranzit yollarda keçidlər")} v={n(z.crossings)} sub={t(`${z.crossings_signal} with signals, ${z.crossings_marked} marked`, `${z.crossings_signal} işıqforlu, ${z.crossings_marked} nişanlı`)} />
          <F k={t("Through roads with no crossing within 150 m", "150 m daxilində keçidi olmayan tranzit yollar")} v={`${n(z.gap_km, 1)} / ${n(z.through_km, 1)} km`} />
          <F k={t("Fine particles (PM2.5), yearly", "İncə hissəciklər (PM2.5), illik")} v={`${n(z.pm25, 1)} µg/m³`} sub={t("WHO guideline is 5", "ÜST norması 5-dir")} />
          <F k={t("Streets at 65 dB or more (model)", "65 dB və daha çox küçələr (model)")} v={`${n(z.loud_pct)}%`} />
          <F k={t("Tree crowns near the streets", "Küçə ətrafında ağac örtüyü")} v={`${n(z.canopy)}%`} />
          <F k={t("Shade at 08:00, 14:00, 17:00 in June", "İyunda 08:00, 14:00, 17:00-da kölgə")} v={`${n(z.shade8)}, ${n(z.shade14)}, ${n(z.shade17)}%`} />
          <F k={t("Nearest park of 0.5 ha or more", "0,5 ha+ ən yaxın park")} v={s.park ? metresText(s.park.m, lang) : t("over 1.4 km", "1,4 km-dən çox")} sub={s.park?.name ?? undefined} />
          <F k={t("Bus stops", "Avtobus dayanacaqları")} v={n(z.bus_stops)} /><F k={t("Nearest metro (straight line)", "Ən yaxın metro (düz xətt)")} v={s.metro_m != null ? metresText(s.metro_m, lang) : "–"} sub={s.metro_name ?? undefined} />
          <F k={t("Construction sites mapped", "Xəritədəki tikinti sahələri")} v={n(z.construction)} /><F k={t("Streets where the sidewalk is known", "Səkisi məlum olan küçələr")} v={`${n(z.sidewalk_known_pct)}%`} /><F k={t("Streets where the lighting is known", "İşıqlandırması məlum olan küçələr")} v={`${n(z.light_known_pct)}%`} />
          <F k={t("Steep streets (over 8%)", "Dik küçələr (8%-dən çox)")} v={`${n(z.steep_pct)}%`} />
        </dl>
      </Fold></div>
      <Note icon="shield">{t("This describes streets, not pupils. SafeSteps never collects names, addresses or the trips of children.", "Bu, şagirdləri yox, küçələri təsvir edir. SafeSteps uşaqların adını, ünvanını və yollarını heç vaxt toplamır.")} <button type="button" className="link" onClick={() => go("research", { auditSchool: index })}>{t("Check it on foot with the field audit", "Sahə auditi ilə yerində yoxlayın")}</button>.</Note>
    </div>
  );
}
const F = ({ k, v, sub }: { k: string; v: string; sub?: string }) => <div className="flex items-baseline gap-3 py-2"><dt className="min-w-0 flex-1 text-ink2">{k}{sub && <span className="block text-[12.5px] text-ink3">{sub}</span>}</dt><dd className="num text-right font-medium">{v}</dd></div>;
export { Spinner };
