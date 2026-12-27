"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/state/store";
import { engine } from "@/engine/client";
import type { Block, StreetSummary } from "@/engine/engine";
import { classify } from "@/engine/cesi";
import { INDICATORS } from "@/engine/network";
import { metresText, pick, useNum, useT, type Lang, type Tr } from "@/lib/i18n";
import { DISTRICT_NAME } from "@/lib/search";
import { bus, boundsOf, fc, lineFeature } from "@/map/bus";
import { className } from "@/lib/classes";
import { scoreColour } from "@/map/ramps";
import { go } from "@/lib/nav";
import { ConfidenceNote, cx, EvidenceTag, Fold, IndicatorBar, Note, ScoreDial, Segmented, Spinner } from "@/ui/kit";
import { Icon } from "@/ui/icons";
import { Spark } from "@/ui/Spark";

export const classLabel = (c: string, t: Tr): string => ({
  motorway: t("Motorway", "Avtomagistral"), trunk: t("Highway", "Magistral yol"), primary: t("Main road", "Əsas yol"), secondary: t("Secondary road", "İkinci dərəcəli yol"), tertiary: t("Local through road", "Yerli tranzit yol"), unclassified: t("Minor road", "Kiçik yol"), residential: t("Residential street", "Yaşayış küçəsi"),
  living_street: t("Local street", "Məhəllə küçəsi"), service: t("Yard or access road", "Həyət və ya giriş yolu"), pedestrian: t("Pedestrian street", "Piyada küçəsi"), footway: t("Footway", "Piyada yolu"), path: t("Path", "Cığır"), steps: t("Steps", "Pilləkən"), cycleway: t("Cycle track", "Velosiped yolu"), track: t("Track", "Torpaq yol"),
})[c] ?? c;

/** Main problems of a block, each one tied to a number that is shown on the card. */
export function problems(b: Block, t: Tr, n: (v: number, d?: number) => string): { text: string; fix: string; w: number }[] {
  const out: { text: string; fix: string; w: number }[] = [], lang = t("en", "az") as Lang;
  const kmh = t("km/h", "km/saat");
  if (b.speed >= 60 && b.speedSource !== "none") out.push({ w: 30, text: t(`Cars may drive ${b.speed} ${kmh} here`, `Burada avtomobillər ${b.speed} ${kmh} sürə bilər`) + (b.speedSource === "assumed" ? t(" (legal default, no posted limit in the map)", " (qanuni ümumi hədd, xəritədə nişan yoxdur)") : ""), fix: t("Lower the limit to 30–50 km/h and narrow the lanes", "Həddi 30–50 km/saata endirmək və zolaqları daraltmaq") });
  if (b.crossM != null && b.crossM > 150) out.push({ w: 28, text: t(`The nearest mapped crossing is about ${metresText(b.crossM, lang)} away along the road`, `Xəritədəki ən yaxın keçid yol boyu təxminən ${metresText(b.crossM, lang)} uzaqdadır`), fix: t("Add a signal-controlled crossing. The draft law asks for one every 150–300 m", "İşıqforlu keçid əlavə etmək. Qanun layihəsi hər 150–300 m-dən bir tələb edir") });
  if (b.side === "none") out.push({ w: 26, text: t("The map records no sidewalk", "Xəritədə səki olmadığı qeyd edilib"), fix: t("Build a continuous sidewalk", "Fasiləsiz səki çəkmək") });
  if (b.traffic != null && b.traffic >= 65) out.push({ w: 20, text: t("Close to heavy traffic: exhaust exposure is high for Baku", "Sıx nəqliyyata yaxındır: işlənmiş qazlara məruzqalma Bakı üçün yüksəkdir"), fix: t("Move the walking route one street back or plant a dense green screen", "Piyada marşrutunu bir küçə arxaya keçirmək və ya sıx yaşıl zolaq salmaq") });
  if (b.db != null && b.db >= 65) out.push({ w: 14, text: t(`Traffic noise is estimated at about ${n(b.db)} dB in the daytime`, `Gündüz nəqliyyat səs-küyü təxminən ${n(b.db)} dB qiymətləndirilir`), fix: t("Slower traffic is the quickest way to lower noise", "Səs-küyü azaltmağın ən sürətli yolu sürəti azaltmaqdır") });
  if (b.canopy != null && b.canopy < 5) out.push({ w: 16, text: t(`Tree crowns cover ${n(b.canopy, 1)}% of the ground nearby`, `Ağac çətirləri yaxın ərazinin ${n(b.canopy, 1)}%-ni örtür`), fix: t("Plant street trees every 7 m where pipes and sight lines allow", "Kommunikasiya və görünüş imkan verən yerdə hər 7 m-dən ağac əkmək") });
  if (b.lst != null && b.lst >= 45) out.push({ w: 12, text: t(`The ground reaches about ${n(b.lst)} °C on clear summer mornings`, `Açıq yay səhərlərində səth təxminən ${n(b.lst)} °C-yə çatır`), fix: t("Shade the walkway and use light paving", "Piyada yolunu kölgələndirmək və açıq rəngli örtük işlətmək") });
  if (b.construction) out.push({ w: 18, text: t("A construction site is mapped within 40 m", "40 m daxilində tikinti sahəsi qeyd olunub"), fix: t("Keep a fenced, lit path open past the site", "Sahənin yanından hasarlı və işıqlı keçid saxlamaq") });
  if (b.slope != null && b.slope > 8) out.push({ w: 10, text: t(`Steep: about ${n(b.slope)}% slope`, `Dikdir: təxminən ${n(b.slope)}% maillik`), fix: t("Add handrails, rest landings and a step-free way round", "Məhəccər, dayanma meydançaları və pilləsiz yol əlavə etmək") });
  return out.sort((a, c) => c.w - a.w);
}

export function BlockCard({ id }: { id: number }) {
  const [b, setB] = useState<Block | null>(null), [st, setSt] = useState<StreetSummary | null>(null), [scope, setScope] = useState<"block" | "street">("block"), [err, setErr] = useState(false);
  const lang = useStore((s) => s.lang), t = useT(), n = useNum();
  useEffect(() => {
    let on = true; setB(null); setSt(null); setErr(false);
    engine().then(async (e) => { const x = await e.block(id); if (!on) return; setB(x); const s = await e.streetOf(id); if (on) setSt(s); }).catch(() => on && setErr(true));
    return () => { on = false; };
  }, [id]);
  useEffect(() => {
    if (!b) return;
    let on = true;
    (async () => {
      const lines = scope === "street" && st ? await (await engine()).lines(st.ids) : [b.line];
      if (!on) return;
      const g = fc(lines.map((l) => lineFeature(l)));
      useStore.getState().set({ highlight: { geojson: g } });
      const bb = boundsOf(g); if (bb && scope === "street") bus.fit(bb, { maxZoom: 16.5 });
    })();
    return () => { on = false; };
  }, [b, st, scope]);
  useEffect(() => () => useStore.getState().set({ highlight: null }), []);

  if (err) return <Note icon="warn" tone="warn">{t("The street data could not be loaded. Check the connection and try again.", "Küçə məlumatı yüklənmədi. Bağlantını yoxlayıb yenidən cəhd edin.")}</Note>;
  if (!b) return <Spinner label={t("Reading the street data", "Küçə məlumatı oxunur")} />;
  const whole = scope === "street" && st;
  const score = whole ? st.score : b.score, sub = whole ? st.sub : b.sub, conf = whole ? st.confidence : b.confidence;
  const P = problems(b, t, n), veg = b.veg.filter((v) => v[1] != null) as [number, number][];
  const src = { none: "", tagged: t("posted limit in the map", "xəritədəki nişan"), bulk: t("from a bulk map edit, not checked on site", "toplu redaktədən, yerində yoxlanmayıb"), assumed: t("legal default, no limit in the map", "qanuni ümumi hədd, xəritədə yoxdur") }[b.speedSource];
  return (
    <div>
      {st && st.blocks > 1 && <div className="mb-4"><Segmented label={t("Scope", "Əhatə")} value={scope} onChange={setScope} small options={[{ id: "block", label: t("This block", "Bu tin") }, { id: "street", label: `${t("Whole street", "Bütün küçə")}, ${metresText(st.metres, lang)}` }]} /></div>}
      <div className="flex items-center gap-4">
        <ScoreDial score={score} low={whole ? null : b.low} high={whole ? null : b.high} />
        <div className="min-w-0">
          <div className="text-[18px] font-semibold leading-tight">{className(classify(score), lang)}</div>
          {score != null && !whole && <p className="mt-1 text-[13.5px] leading-snug text-ink2">{t(`Could be ${n(b.low)} to ${n(b.high)}, depending on what is still unknown.`, `Naməlum qalanlardan asılı olaraq ${n(b.low)}–${n(b.high)} ola bilər.`)}</p>}
          <p className="mt-1 text-[13.5px] text-ink2"><ConfidenceNote value={conf} /></p>
        </div>
      </div>

      <div className="mt-4 border-t border-line pt-1">{INDICATORS.map((i) => <IndicatorBar key={i} id={i} value={sub[i]} />)}</div>

      {!whole && P.length > 0 && (
        <Fold title={t("Main problems and what would help", "Əsas problemlər və nə kömək edər")} open count={P.length}>
          <ul className="space-y-3">{P.slice(0, 5).map((p, i) => <li key={i} className="text-[14px] leading-snug"><div>{p.text}.</div><div className="mt-0.5 flex gap-1.5 text-ink2"><Icon name="arrow" size={15} className="mt-[3px] shrink-0 text-emerald" />{p.fix}.</div></li>)}</ul>
          <button type="button" className="btn btn-line mt-4 w-full" onClick={() => go("reimagine", { simTarget: { type: "block", id } })}><Icon name="cube" size={18} />{t("Try the changes on this street", "Bu küçədə dəyişiklikləri sına")}</button>
        </Fold>
      )}
      {!whole && (
        <Fold title={t("Measurements and records", "Ölçmələr və qeydlər")} open={false}>
          <dl className="divide-y divide-line text-[14px]">
            <Row k={t("Kind of street", "Küçə növü")} v={classLabel(b.cls, t)} e="mapped" />
            {b.speed > 0 && <Row k={t("Speed limit", "Sürət həddi")} v={`${b.speed} ${t("km/h", "km/saat")}`} note={src} e={b.speedSource === "assumed" ? "modelled" : "mapped"} />}
            <Row k={t("Sidewalk", "Səki")} v={{ unknown: t("Nobody has recorded it", "Heç kim qeyd etməyib"), tagged: t("Recorded", "Qeyd olunub"), none: t("Recorded as missing", "Olmadığı qeyd olunub"), parallel: t("A footway runs alongside", "Yanında piyada yolu var"), footway: t("This is a footway", "Bu, piyada yoludur") }[b.side]} e={b.side === "unknown" ? "unknown" : "mapped"} />
            <Row k={t("Street lighting", "İşıqlandırma")} v={{ unknown: t("Nobody has recorded it", "Heç kim qeyd etməyib"), yes: t("Lit", "İşıqlıdır"), no: t("Not lit", "İşıqsızdır"), lamps: t("Lamps mapped nearby", "Yaxında dirəklər var") }[b.lit]} e={b.lit === "unknown" ? "unknown" : "mapped"} />
            {b.crossM != null && <Row k={t("Farthest point from a crossing", "Keçiddən ən uzaq nöqtə")} v={b.crossM > 4900 ? t("over 5 km", "5 km-dən çox") : metresText(b.crossM, lang)} e="mapped" />}
            <Row k={t("Fine particles (PM2.5), yearly", "İncə hissəciklər (PM2.5), illik")} v={`${n(b.pm25, 1)} µg/m³`} note={t("for the surrounding 1 km cell", "ətrafdakı 1 km-lik xana üçün")} e="modelled" />
            <Row k={t("Exhaust exposure, relative", "İşlənmiş qazlara məruzqalma, nisbi")} v={`${n(b.traffic)} / 100`} e="modelled" />
            <Row k={t("Daytime traffic noise", "Gündüz səs-küy")} v={`≈ ${n(b.db)} dB`} e="modelled" />
            <Row k={t("Tree crowns within 25 m", "25 m daxilində ağac örtüyü")} v={`${n(b.canopy, 1)}%`} note={t("images of autumn 2019", "2019 payız görüntüləri")} e="measured" />
            <Row k={t("Summer surface temperature", "Yay səth temperaturu")} v={b.lst == null ? "–" : `${n(b.lst, 1)} °C`} e="measured" />
            <Row k={t("Shade at 08:00, 14:00, 17:00", "08:00, 14:00, 17:00-da kölgə")} v={`${n(b.shade[8])}, ${n(b.shade[14])}, ${n(b.shade[17])}%`} e="modelled" />
            <Row k={t("Slope", "Maillik")} v={`${n(b.slope, 1)}%`} e="measured" />
            <Row k={t("Walk to a park of 0.5 ha or more", "0,5 ha+ parka piyada")} v={b.parkM == null ? "–" : metresText(b.parkM, lang)} e="mapped" />
          </dl>
          <p className="mt-3 text-[13px] text-ink3">{t("Source way:", "Mənbə:")} <a className="link" href={`https://www.openstreetmap.org/way/${b.way}`} target="_blank" rel="noreferrer">OpenStreetMap {b.way}</a>{t(". You can correct it there.", ". Orada düzəldə bilərsiniz.")}</p>
          <p className="mt-1.5 text-[13px] text-ink3">{t("Look at the place, where pictures exist:", "Yerə baxın, şəkil olan yerlərdə:")} <a className="link" href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${b.line[Math.floor(b.line.length / 2)][1]},${b.line[Math.floor(b.line.length / 2)][0]}`} target="_blank" rel="noreferrer">Google Street View</a>, <a className="link" href={`https://www.mapillary.com/app/?lat=${b.line[Math.floor(b.line.length / 2)][1]}&lng=${b.line[Math.floor(b.line.length / 2)][0]}&z=17`} target="_blank" rel="noreferrer">Mapillary</a></p>
        </Fold>
      )}
      {!whole && veg.length > 2 && (
        <Fold title={t("Change since 2016", "2016-dan bəri dəyişmə")}>
          <Spark data={veg} label={t("Green cover within 50 m, July–August", "50 m daxilində yaşıl örtük, iyul–avqust")} unit="%" />
          {b.lstChange != null && <p className="mt-3 text-[14px] text-ink2">{Math.abs(b.lstChange) < 0.5 ? t("Surface heat has kept pace with the city average since 2016–2018.", "2016–2018-dən bəri səth istiliyi şəhər ortası ilə eyni dəyişib.") : b.lstChange > 0 ? t(`The surface has warmed ${n(b.lstChange, 1)} °C more than the city's median street since 2016–2018.`, `2016–2018-dən bəri səth şəhərin orta küçəsindən ${n(b.lstChange, 1)} °C çox isinib.`) : t(`The surface has warmed ${n(-b.lstChange, 1)} °C less than the city's median street since 2016–2018.`, `2016–2018-dən bəri səth şəhərin orta küçəsindən ${n(-b.lstChange, 1)} °C az isinib.`)}</p>}
        </Fold>
      )}
      <Note icon="shield">{t("The index describes the surroundings. It is not a promise that a street is safe for a child.", "İndeks ətraf mühiti təsvir edir. Bu, küçənin uşaq üçün təhlükəsiz olduğuna zəmanət deyil.")}</Note>
    </div>
  );
}
export function blockTitle(b: { name: string; nameEn: string; cls: string; district: string } | null, lang: Lang, t: Tr): { title: string; sub: string } {
  if (!b) return { title: t("Street", "Küçə"), sub: "" };
  return { title: b.name || classLabel(b.cls, t), sub: `${b.name ? `${classLabel(b.cls, t)} · ` : ""}${pick(DISTRICT_NAME[b.district], lang)}` };
}
function Row({ k, v, note, e }: { k: string; v: string; note?: string; e: "measured" | "mapped" | "modelled" | "unknown" }) {
  return <div className="flex items-baseline gap-3 py-2"><dt className="min-w-0 flex-1 text-ink2">{k}{note && <span className="block text-[12.5px] text-ink3">{note}</span>}</dt><dd className={cx("num text-right font-medium", e === "unknown" && "text-ink3")}>{v}<span className="flex justify-end"><EvidenceTag kind={e} /></span></dd></div>;
}
void scoreColour;
