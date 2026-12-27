"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { engine } from "@/engine/client";
import { bearingFrom, middle, type Block, type StreetSummary } from "@/engine/engine";
import { classify } from "@/engine/cesi";
import { INDICATORS } from "@/engine/network";
import { INTERVENTIONS as IV, MEASURES, type Measure, type Plan, type SimResult } from "@/engine/simulate";
import { loadJson } from "@/lib/data";
import { metresText, pick, useNum, useT, type Tr } from "@/lib/i18n";
import { schoolName, useSchools } from "@/lib/school";
import { DISTRICT_NAME } from "@/lib/search";
import { bus, fc, lineFeature } from "@/map/bus";
import { className } from "@/map/MapView";
import { scoreColour } from "@/map/ramps";
import type { StreetScene } from "@/map/scene3d";
import { Swipe } from "@/map/Swipe";
import { Dock, PANEL_W, useWide } from "@/ui/Dock";
import { Icon } from "@/ui/icons";
import { cx, Empty, Fold, IndicatorBar, Note, Range, Segmented, Spinner, Switch } from "@/ui/kit";
import { PlaceField } from "@/ui/PlaceField";
import { Cites } from "@/ui/Refs";
import { blockTitle } from "./BlockCard";

type Target = { kind: "block"; id: number; block: Block; street: StreetSummary | null } | { kind: "school"; index: number; name: string; district: string; lon: number; lat: number };
type Scope = "near" | "street";
export const MEASURE_ICON: Record<Measure, string> = { trees: "tree", crossing: "crossing", sidewalk: "steps", bike: "bike", park: "swing", speed: "speed", carfree: "kid", lights: "lamp", shade: "shade", parking: "parking" };
const PRESETS: { id: string; en: string; az: string; on: Measure[] }[] = [
  { id: "safe", en: "Safer way to school", az: "Məktəbə təhlükəsiz yol", on: ["crossing", "speed", "sidewalk", "lights"] },
  { id: "cool", en: "Cool, green walk", az: "Sərin, yaşıl gəzinti", on: ["trees", "shade", "parking"] },
  { id: "school", en: "School street", az: "Məktəb küçəsi", on: ["carfree", "crossing", "trees"] },
];
/** Sensible first amount and the most that fits, from the length of the selection. */
const room = (m: number, speed: number, through: number) => ({ trees: [Math.max(2, Math.round((m * 2 * 0.8) / IV.tree.spacing_m)), Math.max(4, Math.floor((m * 2) / IV.tree.spacing_m))], crossing: [Math.max(1, Math.round(through / 220)), Math.max(2, Math.ceil(through / 75))], park: [800, 3000], parking: [Math.max(40, Math.round(m / 10) * 10), Math.max(80, Math.round((m * 2) / 10) * 10)], speed: [speed > 30 ? 30 : 20, 0] }) as const;
const start = (k: Measure, m: number, speed: number, through: number): Plan => { const r = room(m, speed, through); return k === "trees" ? { trees: r.trees[0] } : k === "crossing" ? { crossing: r.crossing[0] } : k === "park" ? { park: r.park[0] } : k === "parking" ? { parking: r.parking[0] } : k === "speed" ? { speed: r.speed[0] } : { [k]: true }; };
export const isOn = (p: Plan, k: Measure) => !!p[k];

export default function Reimagine() {
  const t = useT(), n = useNum(), lang = useStore((s) => s.lang), dark = useStore((s) => s.theme === "dark"), wide = useWide(), schools = useSchools();
  const [target, setTarget] = useState<Target | null>(null), [scope, setScope] = useState<Scope>("near"), [ids, setIds] = useState<number[]>([]), [plan, setPlan] = useState<Plan>({});
  const [years, setYears] = useState(12), [hour, setHour] = useState(16), [x, setX] = useState(0.5), [res, setRes] = useState<SimResult | null>(null), [each, setEach] = useState<Partial<Record<Measure, number>>>({});
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [saving, setSaving] = useState<"" | "png" | "pdf">("");
  const [ready, setReady] = useState(0);
  const scene = useRef<StreetScene | null>(null), active = MEASURES.filter((k) => isOn(plan, k)), open = useStore((s) => s.panelOpen);

  // ---- choosing a place
  const pickBlock = useCallback(async (id: number) => {
    setBusy(true); setErr("");
    try { const e = await engine(), b = await e.block(id), st = await e.streetOf(id); setTarget({ kind: "block", id, block: b, street: st }); setScope("near"); } catch { setErr(t("The street data could not be loaded.", "Küçə məlumatı yüklənmədi.")); }
    setBusy(false);
  }, [t]);
  const pickPoint = useCallback(async (lon: number, lat: number) => {
    try { const r = await (await engine()).nearest(lon, lat, 200); if (!r) { setErr(t("No street is mapped near that point.", "Həmin nöqtənin yaxınlığında xəritədə küçə yoxdur.")); return; } await pickBlock(r.id); } catch { setErr(t("The street data could not be loaded.", "Küçə məlumatı yüklənmədi.")); }
  }, [pickBlock, t]);
  const pickSchool = useCallback((i: number) => { const s = schools?.[i]; if (s) { setErr(""); setTarget({ kind: "school", index: i, name: schoolName(s, t), district: s.district, lon: s.lon, lat: s.lat }); setScope("near"); } }, [schools, t]);

  useEffect(() => { const s = useStore.getState(); s.set({ threeD: true, layers: {}, selection: null }); if (s.simTarget?.type === "block") pickBlock(s.simTarget.id); }, [pickBlock]);
  useEffect(() => { const s = useStore.getState(); if (schools?.length && s.simTarget?.type === "school") { pickSchool(s.simTarget.index); } if (s.simTarget && (s.simTarget.type === "block" || schools?.length)) s.set({ simTarget: null }); }, [schools, pickSchool]);
  const free = useRef(true); free.current = !target;
  useEffect(() => bus.onClick((e) => { if (free.current) pickPoint(e.lngLat.lng, e.lngLat.lat); return true; }), [pickPoint]);

  // ---- which blocks are changed
  useEffect(() => {
    if (!target) { setIds([]); setRes(null); return; }
    let on = true; setBusy(true);
    (async () => {
      const e = await engine();
      const a = target.kind === "school" ? await e.streetsAround(target.lon, target.lat, 250) : scope === "street" && target.street ? target.street.ids : await e.stretch(target.id);
      if (!on) return;
      if (!a.length) setErr(t("No walkable street is mapped here.", "Burada xəritədə piyada küçəsi yoxdur."));
      setIds(a); setBusy(false);
    })().catch(() => { if (on) { setBusy(false); setErr(t("The street data could not be loaded.", "Küçə məlumatı yüklənmədi.")); } });
    return () => { on = false; };
  }, [target, scope, t]);

  // ---- the index before and after, and what each measure would do alone
  useEffect(() => { if (!ids.length) return; let on = true; engine().then((e) => e.simulate(ids, { ...plan, years })).then((r) => { if (on) setRes(r); }).catch(() => {}); return () => { on = false; }; }, [ids, plan, years]);
  useEffect(() => {
    if (!ids.length) { setEach({}); return; }
    let on = true;
    (async () => { const e = await engine(), base = await e.simulate(ids, {}), o: Partial<Record<Measure, number>> = {}; for (const k of MEASURES) { const r = await e.simulate(ids, start(k, base.metres, base.before.speed, base.through)); o[k] = (r.after.score ?? 0) - (r.before.score ?? 0); if (!on) return; } setEach(o); })().catch(() => {});
    return () => { on = false; };
  }, [ids]);

  // ---- 3D scene
  const col = { before: scoreColour(res?.before.score), after: scoreColour(res?.after.score) };
  useEffect(() => {
    let dead = false, off = () => {};
    Promise.all([bus.ready(), import("@/map/scene3d")]).then(([map, { StreetScene }]) => {
      if (dead) return;
      const s = new StreetScene(), before = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
      map.addLayer(s, before); scene.current = s; setReady((v) => v + 1);
      off = () => { scene.current = null; if (map.getLayer(s.id)) map.removeLayer(s.id); };
    }).catch(() => setErr(t("The 3D view could not start. The figures still work.", "3D görünüş başlamadı. Rəqəmlər işləyir.")));
    return () => { dead = true; off(); bus.set({ sim: fc([]), hideRoad: null }); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const s = scene.current; if (!ids.length || !target) { bus.set({ sim: fc([]), hideRoad: null }); return; }
    let on = true;
    (async () => {
      const shapes = await (await engine()).shapes(ids); if (!on) return;
      const L = target.kind === "block" ? target.block.line : null, c: [number, number] = L ? middle(L) : target.kind === "school" ? [target.lon, target.lat] : shapes[0].line[0];
      bus.set({ sim: fc(shapes.map((q) => lineFeature(q.line, { colour: "#16a578" }))), hideRoad: target.kind === "block" ? target.block.name || null : null });
      s?.setStreets(shapes, c);
      // look along the street, facing north so that the sunny sides are in view
      let b = L ? bearingFrom([L[0], L[L.length - 1]], true) : 20; b = ((b + 540) % 360) - 180; if (Math.abs(b) > 90) b += b > 0 ? -180 : 180;
      const map = bus.map!; bus.fly(c, target.kind === "school" ? 16.9 : scope === "street" ? 16.3 : 17.5, { pitch: scope === "street" ? 52 : 63, bearing: b + 24, duration: 2200 });
      const settle = () => { if (on) scene.current?.refresh(); }; map.once("moveend", () => map.once("idle", settle));
    })().catch(() => {});
    return () => { on = false; };
  }, [ids, target, scope, ready]);
  useEffect(() => {
    const s = scene.current; if (!s) return;
    const x0 = wide && open ? PANEL_W : 0, W = innerWidth, split = active.length ? (x0 + (W - x0) * x) / W : 1;
    s.state = { plan, years, hour, split, before: col.before, after: col.after, dark }; s.sync();
  }, [plan, years, hour, x, wide, open, dark, col.before, col.after, active.length, ready]);

  const set = (k: Measure, v: Plan[Measure] | undefined) => setPlan((p) => ({ ...p, [k]: v }));
  const m = res?.metres ?? 0, base = res?.before.speed ?? 0, through = res?.through ?? 0, R = room(m, base, through);
  const title = target?.kind === "school" ? target.name : target ? blockTitle(target.block, lang, t).title : "", sub = target?.kind === "school" ? `${t("streets within a 250 m walk", "250 m piyada məsafədəki küçələr")} · ${pick(DISTRICT_NAME[target.district], lang)}` : target ? blockTitle(target.block, lang, t).sub : "";
  const best = MEASURES.filter((k) => (each[k] ?? 0) > 0.5).sort((a, b) => each[b]! - each[a]!)[0];
  const save = async (kind: "png" | "pdf") => {
    if (!res || !bus.map) return; setSaving(kind);
    try { const X = await import("@/lib/simExport"); await (kind === "png" ? X.simPicture : X.simPdf)({ res, plan, years, hour, x, title, sub, lang, left: wide && open ? PANEL_W : 0, bottom: wide ? 0 : bus.padding.bottom ?? 0 }); } catch (e) { setErr(t("The file could not be made: ", "Fayl hazırlanmadı: ") + (e as Error).message); }
    setSaving("");
  };

  const times = (
    <div className={cx("grid gap-x-6 gap-y-3", wide && "grid-cols-2")}>
      <label className="block"><span className="flex items-center justify-between text-[13px]"><span className="flex items-center gap-1.5 text-ink2"><Icon name={hour > 20.3 || hour < 5.2 ? "moon" : "sun"} size={16} />{t("Sun on 1 June", "1 iyun günəşi")}</span><b className="num font-semibold">{`${String(Math.floor(hour)).padStart(2, "0")}:${hour % 1 ? "30" : "00"}`}</b></span><Range label={t("Time of day", "Günün vaxtı")} min={5} max={22} step={0.5} value={hour} onChange={setHour} format={(v) => `${Math.floor(v)}:${v % 1 ? "30" : "00"}`} /></label>
      <label className="block"><span className="flex items-center justify-between text-[13px]"><span className="flex items-center gap-1.5 text-ink2"><Icon name="tree" size={16} />{t("Years after planting", "Əkindən sonra illər")}</span><b className="num font-semibold">{years}</b></span><Range label={t("Years after planting", "Əkindən sonra illər")} min={0} max={12} value={years} onChange={setYears} /></label>
    </div>
  );
  const chip = (label: string, v: number | null | undefined) => <span className="flex items-center gap-2 whitespace-nowrap rounded-md bg-char px-2.5 py-1 text-[14px] font-semibold text-white"><span className="h-2.5 w-2.5 rounded-full" style={{ background: scoreColour(v) }} />{label}<span className="num">{n(v)}</span></span>;

  return (
    <>
      {target && active.length > 0 && <Swipe x={x} onChange={setX} left={chip(t("Today", "Bu gün"), res?.before.score)} right={chip(t("Proposal", "Təklif"), res?.after.score)} />}
      {target && wide && (
        <div className="absolute bottom-7 z-10 w-[min(560px,calc(100vw-460px))] -translate-x-1/2 rounded-xl bg-panel px-4 pb-3 pt-2.5 shadow-float" style={{ left: `calc(${open ? PANEL_W : 0}px + (100% - ${open ? PANEL_W : 0}px) / 2)` }}>
          <p className="mb-2 flex items-center gap-1.5 text-[12.5px] font-medium" style={{ color: "var(--community)" }}><Icon name="flag" size={15} />{t("Hypothetical scenario, not a plan of the city", "Fərziyyə ssenarisidir, şəhərin planı deyil")}</p>{times}
        </div>
      )}
      <Dock title={target ? title : t("Reimagine Baku", "Bakını yenidən təsəvvür et")} sub={target ? sub : t("What if this street changed? Pick one, redesign it and see what the index would say.", "Bu küçə dəyişsəydi? Birini seçin, yenidən qurun və indeksin nə deyəcəyinə baxın.")} onBack={target ? () => { setTarget(null); setPlan({}); setErr(""); } : undefined}
        footer={target && res ? <Outcome res={res} active={active.length} onReset={() => setPlan({})} /> : undefined}>
        {err && <div className="mb-4"><Note icon="warn" tone="warn">{err}</Note></div>}
        {!target && <Picker busy={busy} onPoint={pickPoint} onBlock={pickBlock} onSchool={(i) => pickSchool(i)} schools={schools} />}
        {target && !res && <Spinner label={t("Reading the street data", "Küçə məlumatı oxunur")} />}
        {target && res && (
          <>
            {target.kind === "block" && target.street && target.street.metres > m * 1.15 && <div className="mb-4"><Segmented small label={t("How much to change", "Nə qədər dəyişmək")} value={scope} onChange={setScope} options={[{ id: "near", label: t("This part", "Bu hissə") }, { id: "street", label: `${t("Whole street", "Bütün küçə")}, ${metresText(target.street.metres, lang)}` }]} /></div>}
            <p className="text-[14px] leading-snug text-ink2">{t(`${metresText(m, lang)} of street. About ${n(Math.round(res.children / 10) * 10)} children live within 100 m of it.`, `${metresText(m, lang)} küçə. 100 m daxilində təxminən ${n(Math.round(res.children / 10) * 10)} uşaq yaşayır.`)} <span className="text-ink3">{t("(WorldPop estimate)", "(WorldPop təxmini)")}</span></p>
            <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label={t("Ready-made packages", "Hazır paketlər")}>{PRESETS.map((q) => { const has = q.on.filter((k) => k !== "crossing" || through >= 20), on = has.every((k) => isOn(plan, k)) && active.length === has.length; return <button key={q.id} type="button" aria-pressed={on} className={cx("rounded-md border px-2.5 py-1.5 text-[13.5px] transition-colors", on ? "border-accent bg-accent text-accent-ink" : "border-line2 hover:bg-sunk")} onClick={() => setPlan(on ? {} : Object.assign({}, ...q.on.filter((k) => k !== "crossing" || through >= 20).map((k) => start(k, m, base, through))))}>{t(q.en, q.az)}</button>; })}</div>
            <ul className="mt-3 divide-y divide-line border-y border-line">{MEASURES.map((k) => {
              const q = IV.measures[k], on = isOn(plan, k), e = each[k], none = k === "speed" ? base <= 20 : k === "crossing" && through < 20;
              return (
                <li key={k} className="py-2.5">
                  <div className="flex items-center gap-3">
                    <Icon name={MEASURE_ICON[k]} size={20} className={cx("shrink-0", on ? "text-emerald" : "text-ink3")} />
                    <label htmlFor={`m-${k}`} className={cx("min-w-0 flex-1 cursor-pointer text-[14.5px] leading-snug", none && "text-ink3")}>{t(q.en, q.az)}{none && <span className="block text-[12.5px]">{k === "speed" ? t("already 20 km/h or less", "onsuz da 20 km/saat və ya az") : t("no through road here", "burada tranzit yol yoxdur")}</span>}</label>
                    {e != null && !none && <span className="num shrink-0 text-[13px] text-ink3" title={t("Change of the index if only this were done", "Yalnız bu edilsə, indeksin dəyişməsi")}>{e >= 0.05 ? `+${n(e, 1)}` : e <= -0.05 ? `−${n(-e, 1)}` : "0"}</span>}
                    <Switch id={`m-${k}`} on={on} label={t(q.en, q.az)} onChange={(v) => { if (!none) set(k, v ? (start(k, m, base, through) as Plan)[k] : undefined); }} />
                  </div>
                  {on && <Amount k={k} plan={plan} set={set} R={R} m={m} base={base} t={t} n={n} />}
                </li>); })}</ul>
            {best && <p className="mt-2.5 text-[13px] leading-snug text-ink2">{t(`Grey figures show each measure on its own. The strongest one here: ${IV.measures[best].en.toLowerCase()} (+${n(each[best], 1)}).`, `Boz rəqəmlər hər tədbirin ayrıca təsirini göstərir. Burada ən güclüsü: ${IV.measures[best].az.toLowerCase()} (+${n(each[best], 1)}).`)}</p>}
            {!wide && <div className="mt-5 border-t border-line pt-4">{times}</div>}

            <div className="mt-5"><Fold title={t("What would change", "Nə dəyişərdi")} open>
              {!active.length ? <Empty>{t("Switch on a measure to see its effect.", "Təsirini görmək üçün tədbir seçin.")}</Empty> : <>
                <Figures res={res} t={t} n={n} lang={lang} />
                <div className="mt-3">{INDICATORS.filter((i) => i !== "clean").map((i) => { const a = res.before.sub[i], b = res.after.sub[i], q = a != null && b != null ? b - a : null; return <IndicatorBar key={i} id={i} value={b} compare={a} note={a == null && b != null ? t("unknown today, known after the works", "bu gün naməlum, işdən sonra məlum") : q != null && Math.abs(q) >= 0.5 ? `${q > 0 ? "+" : "−"}${n(Math.abs(q))}` : undefined} />; })}</div>
                <p className="mt-2 text-[12.5px] leading-snug text-ink3">{t("The dark tick marks today's value.", "Tünd xətt bugünkü dəyərdir.")}</p>
              </>}
            </Fold>
            <Fold title={t("Assumptions behind the scenario", "Ssenarinin fərziyyələri")} open={active.length > 0} count={active.length || undefined}>
              <ul className="space-y-3 text-[13.5px] leading-snug">{active.map((k) => <li key={k}><b className="font-semibold">{t(IV.measures[k].en, IV.measures[k].az)}.</b> <span className="text-ink2">{t(IV.measures[k].why_en, IV.measures[k].why_az)}</span> <span className="text-ink3"><Cites ids={IV.measures[k].refs} /></span></li>)}
                <li className="text-ink2">{t(`Cooling comes from Baku's own streets: each extra percentage point of tree canopy goes with a surface ${n(-IV.local_cooling.lst_per_canopy_pct, 2)} °C cooler. That is a link between places, not a promise for one street.`, `Sərinləmə Bakının öz küçələrindən hesablanıb: hər əlavə faiz bəndi ağac örtüyü səthin ${n(-IV.local_cooling.lst_per_canopy_pct, 2)} °C sərin olması ilə bağlıdır. Bu, yerlər arasında əlaqədir, bir küçə üçün vəd deyil.`)}</li>
                <li className="text-ink2">{t("Only this street's own traffic changes. Cars that move to other streets are not modelled, and the city's background PM2.5 stays the same.", "Yalnız bu küçənin nəqliyyatı dəyişir. Başqa küçələrə keçən avtomobillər modelləşdirilmir, şəhərin fon PM2.5 səviyyəsi eyni qalır.")}</li>
                <li className="text-ink2">{t("The drawing is schematic. Pipes, cables, sight lines and ownership need a survey before anything is built.", "Çertyoj sxematikdir. Tikintidən əvvəl borular, kabellər, görünüş və mülkiyyət yoxlanmalıdır.")}</li></ul>
            </Fold></div>
            <div className="mt-2 grid grid-cols-2 gap-2"><button type="button" className="btn btn-line" disabled={!active.length || !!saving} onClick={() => save("png")}><Icon name="camera" size={18} />{saving === "png" ? t("Saving…", "Saxlanılır…") : t("Save picture", "Şəkli saxla")}</button><button type="button" className="btn btn-line" disabled={!active.length || !!saving} onClick={() => save("pdf")}><Icon name="download" size={18} />{saving === "pdf" ? t("Saving…", "Saxlanılır…") : t("Save PDF", "PDF saxla")}</button></div>
          </>
        )}
      </Dock>
    </>
  );
}

/** Always in view: the index today and after the change. */
function Outcome({ res, active, onReset }: { res: SimResult; active: number; onReset: () => void }) {
  const t = useT(), n = useNum(), lang = useStore((s) => s.lang), a = res.before.score, b = res.after.score, d = a != null && b != null ? b - a : 0;
  const cell = (label: string, v: number | null) => <div className="min-w-0"><div className="text-[12.5px] text-ink3">{label}</div><div className="flex items-baseline gap-2"><span className="num text-[26px] font-semibold leading-none tracking-tight">{n(v)}</span><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: scoreColour(v) }} /></div><div className="truncate text-[12.5px] text-ink2">{className(classify(v), lang)}</div></div>;
  return (
    <div aria-live="polite" className="flex items-center gap-4">
      {cell(t("Today", "Bu gün"), a)}{active > 0 && <><Icon name="arrow" size={18} className="shrink-0 text-ink3" />{cell(t("Hypothetical", "Fərziyyə"), b)}</>}
      <div className="ml-auto text-right">{active > 0 ? <><div className="num text-[17px] font-semibold" style={{ color: d >= 0 ? "var(--measured)" : "var(--bad)" }}>{d >= 0 ? "+" : "−"}{n(Math.abs(d), 1)}</div><button type="button" className="link text-[13px] text-ink2" onClick={onReset}>{t("Reset", "Sıfırla")}</button></> : <span className="block max-w-[190px] text-[13px] leading-snug text-ink3">{t("Switch on a measure to see the index change", "İndeksin dəyişməsini görmək üçün tədbir seçin")}</span>}</div>
    </div>
  );
}

function Amount({ k, plan, set, R, m, base, t, n }: { k: Measure; plan: Plan; set: (k: Measure, v: any) => void; R: ReturnType<typeof room>; m: number; base: number; t: Tr; n: (v: number, d?: number) => string }) {
  const row = (text: string, v: number, lo: number, hi: number, step: number) => <div className="ml-8 mt-1.5"><div className="num text-[13px] text-ink2">{text}</div><Range label={text} value={v} min={lo} max={hi} step={step} onChange={(q) => set(k, q)} /></div>;
  if (k === "trees") return row(t(`${n(plan.trees!)} trees, one every ${n((m * 2) / plan.trees!)} m on each side`, `${n(plan.trees!)} ağac, hər tərəfdə ${n((m * 2) / plan.trees!)} m-dən bir`), plan.trees!, 1, R.trees[1], 1);
  if (k === "crossing") return row(t(`${plan.crossing} new crossing${plan.crossing! > 1 ? "s" : ""} with signals`, `${plan.crossing} yeni işıqforlu keçid`), plan.crossing!, 1, R.crossing[1], 1);
  if (k === "park") return row(t(`${n(plan.park!)} m²`, `${n(plan.park!)} m²`), plan.park!, 200, R.park[1], 100);
  if (k === "parking") return row(t(`${n(plan.parking!)} m², about ${n(plan.parking! / 12.5)} parking places`, `${n(plan.parking!)} m², təxminən ${n(plan.parking! / 12.5)} dayanacaq yeri`), plan.parking!, 20, R.parking[1], 10);
  if (k === "speed") return <div className="ml-8 mt-2"><Segmented small label={t("New limit", "Yeni hədd")} value={String(plan.speed)} onChange={(v) => set("speed", Number(v))} options={[50, 40, 30, 20].filter((v) => v < base - 1 || v === plan.speed).map((v) => ({ id: String(v), label: String(v) }))} /><div className="num mt-1 text-[12.5px] text-ink3">{t(`km/h, today ${n(base)} on average`, `km/saat, bu gün orta hesabla ${n(base)}`)}</div></div>;
  return null;
}

function Figures({ res, t, n, lang }: { res: SimResult; t: Tr; n: (v: number | null, d?: number) => string; lang: "en" | "az" }) {
  const { before: a, after: b } = res;
  const rows: [string, number | null, number | null, number, (v: number | null) => string][] = [
    [t("Tree canopy", "Ağac örtüyü"), a.canopy, b.canopy, 0.3, (v) => `${n(v, 1)}%`], [t("Walkway in shade, 14:00–17:00", "Kölgədə qalan yol, 14:00–17:00"), a.shade, b.shade, 1, (v) => `${n(v)}%`], [t("Summer surface temperature", "Yay səth temperaturu"), a.lst, b.lst, 0.05, (v) => `${n(v, 1)} °C`],
    [t("Driving speed", "Hərəkət sürəti"), a.speed, b.speed, 0.5, (v) => `${n(v)} ${t("km/h", "km/saat")}`], [t("Traffic noise", "Nəqliyyat səs-küyü"), a.db, b.db, 0.3, (v) => `${n(v)} dB`], [t("Exhaust exposure, relative", "İşlənmiş qaz, nisbi"), a.traffic, b.traffic, 0.5, (v) => n(v)],
    [t("Farthest point from a crossing", "Keçiddən ən uzaq nöqtə"), a.crossM, b.crossM, 3, (v) => (v == null ? "–" : metresText(v, lang))],
  ];
  const ch = rows.filter((r) => r[1] != null && r[2] != null && Math.abs(r[2]! - r[1]!) >= r[3]);
  if (!ch.length) return null;
  return <table className="w-full text-[13.5px]"><thead className="text-[12.5px] text-ink3"><tr><th className="sr-only">{t("Figure", "Göstərici")}</th><th scope="col" className="pb-1 text-right font-normal">{t("Today", "Bu gün")}</th><th scope="col" className="pb-1 text-right font-normal">{t("Estimate", "Təxmin")}</th></tr></thead><tbody>{ch.map(([k, u, v, , f]) => <tr key={k} className="border-t border-line"><th scope="row" className="py-2 pr-2 text-left font-normal text-ink2">{k}</th><td className="num whitespace-nowrap py-2 pl-2 text-right">{f(u)}</td><td className="num whitespace-nowrap py-2 pl-3 text-right font-semibold">{f(v)}</td></tr>)}</tbody></table>;
}

interface Idea { i: number; n: string; d: string; text: string; icon: string }
/** The way in: search, tap, or start from places the data points at. */
function Picker({ busy, onPoint, onBlock, onSchool, schools }: { busy: boolean; onPoint: (lon: number, lat: number) => void; onBlock: (id: number) => void; onSchool: (i: number) => void; schools: ReturnType<typeof useSchools> }) {
  const t = useT(), n = useNum(), lang = useStore((s) => s.lang), [ideas, setIdeas] = useState<Idea[]>([]);
  useEffect(() => {
    let on = true;
    Promise.all(["gaps", "tree_sites"].map((f) => loadJson<GeoJSON.FeatureCollection>(`${f}.geojson`))).then(([g, s]) => {
      if (!on) return;
      const first = (c: GeoJSON.FeatureCollection, k: number, skip: Set<string>) => { const out: any[] = []; for (const f of c.features) { const p = f.properties as any; if (!p.n || skip.has(p.n) || p.d === "garadagh") continue; skip.add(p.n); out.push(p); if (out.length === k) break; } return out; };
      const seen = new Set<string>();
      setIdeas([...first(g, 3, seen).map((p) => ({ i: p.i, n: p.n, d: p.d, icon: "crossing", text: t(`No crossing mapped for ${metresText(p.m, lang)}, a school ${metresText(Math.max(10, p.sm), lang)} away`, `${metresText(p.m, lang)} məsafədə keçid yoxdur, məktəb ${metresText(Math.max(10, p.sm), lang)} yaxındadır`) })), ...first(s, 2, seen).map((p) => ({ i: p.i, n: p.n, d: p.d, icon: "tree", text: t(`Tree cover ${n(p.ca, 1)}%, summer surface ${n(p.t)} °C`, `Ağac örtüyü ${n(p.ca, 1)}%, yayda səth ${n(p.t)} °C`) }))]);
    }).catch(() => {});
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);
  const school = useMemo(() => new Map((schools ?? []).map((s, i) => [`${s.lon.toFixed(5)},${s.lat.toFixed(5)}`, i])), [schools]);
  return (
    <div>
      <PlaceField label={t("Street or school", "Küçə və ya məktəb")} placeholder={t("Street or school", "Küçə və ya məktəb")} value="" kinds={KINDS} lead={<Icon name="search" size={18} />} onPick={(h) => { const s = h.kind === "school" ? school.get(`${h.lon.toFixed(5)},${h.lat.toFixed(5)}`) : undefined; if (s != null) onSchool(s); else onPoint(h.lon, h.lat); }} />
      <p className="mt-2.5 flex items-center gap-2 text-[13.5px] text-ink2"><Icon name="target" size={17} />{t("Or tap a street on the map.", "Və ya xəritədə küçəyə toxunun.")}</p>
      {busy && <Spinner label={t("Reading the street data", "Küçə məlumatı oxunur")} />}
      {ideas.length > 0 && <><h2 className="mt-6 text-[15px] font-semibold">{t("Where a change would matter most", "Dəyişikliyin ən vacib olduğu yerlər")}</h2><p className="mt-0.5 text-[13px] leading-snug text-ink3">{t("From the priority lists for crossings and trees.", "Keçid və ağac prioritet siyahılarından.")}</p>
        <ul className="mt-2 divide-y divide-line border-y border-line">{ideas.map((q) => <li key={q.i}><button type="button" className="flex w-full items-start gap-3 py-2.5 text-left hover:bg-sunk" onClick={() => onBlock(q.i)}><Icon name={q.icon} size={20} className="mt-0.5 shrink-0 text-ink3" /><span className="min-w-0 flex-1"><span className="block text-[14.5px] font-medium leading-snug">{q.n}</span><span className="block text-[13px] leading-snug text-ink2">{q.text} · {pick(DISTRICT_NAME[q.d], lang)}</span></span><Icon name="chevron" size={17} className="mt-1 shrink-0 text-ink3" /></button></li>)}</ul></>}
      <div className="mt-5"><Note icon="flag">{t("Every result here is a hypothetical scenario. It shows how the index reacts to a change, with the assumptions written out.", "Buradakı hər nəticə fərziyyə ssenarisidir. İndeksin dəyişikliyə necə cavab verdiyini göstərir, fərziyyələr açıq yazılıb.")}</Note></div>
    </div>
  );
}
const KINDS = ["street", "school"];
