"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { engine } from "@/engine/client";
import type { Age, Mobility, Mode, Route, TimeOfDay } from "@/engine/router";
import { metresText, useNum, useT } from "@/lib/i18n";
import { exposureLevel, explain, levelText, minutes } from "@/lib/explain";
import { useNow } from "@/lib/weather";
import { saveFile } from "@/lib/download";
import { boundsOf, bus, fc, lineFeature, pointFeature } from "@/map/bus";
import { gl } from "@/map/marker";
import { scoreColour } from "@/map/ramps";
import { Dock } from "@/ui/Dock";
import { Icon } from "@/ui/icons";
import { cx, Fold, Note, Segmented, Spinner } from "@/ui/kit";
import { PlaceField } from "@/ui/PlaceField";
import { classLabel } from "./BlockCard";

interface Place { lon: number; lat: number; name: string }
export const ROUTE_VAR: Record<Mode, string> = { fastest: "--r1", safest: "--r2", healthiest: "--r3", greenest: "--r4" };
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

export default function Routes() {
  const t = useT(), n = useNum(), lang = useStore((s) => s.lang), theme = useStore((s) => s.theme), now = useNow();
  const [a, setA] = useState<Place | null>(null), [b, setB] = useState<Place | null>(null), [picking, setPicking] = useState<"a" | "b" | null>(null);
  const [age, setAge] = useState<Age>("10-13"), [mob, setMob] = useState<Mobility>("walk"), [time, setTime] = useState<TimeOfDay>("morning");
  const [routes, setRoutes] = useState<Route[] | null>(null), [sel, setSel] = useState<Mode>("safest"), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const names: Record<Mode, string> = { fastest: t("Fastest", "Ən sürətli"), safest: t("Safest", "Ən təhlükəsiz"), healthiest: t("Healthiest", "Ən sağlam"), greenest: t("Greenest", "Ən yaşıl") };

  useEffect(() => { const s = useStore.getState(); if (s.routeFrom) setA(s.routeFrom); if (s.routeTo) setB(s.routeTo); s.set({ routeTo: null, routeFrom: null }); s.set({ layers: {}, selection: null }); return () => { bus.set({ routes: fc([]), pins: fc([]) }); }; }, []);

  // tap the map: first the start, then the destination
  const st = useRef({ a, b, picking }); st.current = { a, b, picking };
  const nameAt = useCallback(async (lon: number, lat: number) => { try { const e = await engine(), x = await e.nearest(lon, lat, 250); if (!x) return null; const k = await e.block(x.id); return k.name || t("Point on the map", "Xəritədə nöqtə"); } catch { return t("Point on the map", "Xəritədə nöqtə"); } }, [t]);
  const place = useCallback(async (which: "a" | "b", lon: number, lat: number) => {
    const nm = await nameAt(lon, lat);
    if (nm == null) { setErr(t("No walkable street is mapped near that point.", "Həmin nöqtənin yaxınlığında xəritədə piyada küçəsi yoxdur.")); return; }
    setErr(""); (which === "a" ? setA : setB)({ lon, lat, name: nm }); setPicking(null);
  }, [nameAt, t]);
  useEffect(() => bus.onClick((e) => { const s = st.current, w = s.picking ?? (!s.a ? "a" : !s.b ? "b" : null); if (!w) return true; place(w, e.lngLat.lng, e.lngLat.lat); return true; }), [place]);

  useEffect(() => {
    if (!a || !b) { setRoutes(null); return; }
    let on = true; setBusy(true); setErr("");
    engine().then((e) => e.compare([a.lon, a.lat], [b.lon, b.lat], { age, mobility: mob, time, tempC: time === "evening" ? null : now?.tempC ?? null })).then((r) => {
      if (!on) return; setBusy(false);
      if (!r.length) { setRoutes(null); setErr(mob === "wheels" ? t("No step-free way was found in the map data. Try a nearby start or destination.", "Xəritə məlumatında pilləsiz yol tapılmadı. Yaxın başqa nöqtə seçin.") : t("No walking route was found between these points.", "Bu nöqtələr arasında piyada yolu tapılmadı.")); return; }
      setRoutes(r);
    }).catch((e) => { if (on) { setBusy(false); setErr(t("Routes could not be calculated: ", "Marşrut hesablanmadı: ") + e.message); } });
    return () => { on = false; };
  }, [a, b, age, mob, time, now?.tempC, t]);

  // fit once per pair of points, not on every setting
  const pair = a && b ? `${a.lon},${a.lat},${b.lon},${b.lat}` : "", fitted = useRef("");
  useEffect(() => {
    if (!routes) { bus.set({ routes: fc([]), pins: fc([]) }); return; }
    const key = (r: Route) => r.edges.join(), seen = new Map<string, number>();
    const f = routes.map((r, i) => { const k = key(r), dup = seen.get(k) ?? 0; seen.set(k, dup + 1); return lineFeature(r.coords, { mode: r.mode, colour: css(ROUTE_VAR[r.mode]), active: r.mode === sel ? 1 : 0, off: (i - 1.5) * 1.15 }); });
    const cur = routes.find((r) => r.mode === sel)!;
    bus.set({ routes: fc(f), pins: fc(cur.crossings.map((c) => pointFeature(c.lon, c.lat, { t: "cross", kind: c.kind }))) });
    if (fitted.current !== pair) { fitted.current = pair; const bb = boundsOf(fc(f)); if (bb) bus.fit(bb, { pitch: 40, bearing: 0, maxZoom: 16.5 }); }
  }, [routes, sel, theme, pair]);

  // draggable ends
  useEffect(() => { const off: (() => void)[] = []; if (a) off.push(gl.pin(a, "A", (x, y) => place("a", x, y))); if (b) off.push(gl.pin(b, "B", (x, y) => place("b", x, y))); return () => off.forEach((f) => f()); }, [a, b, place]);

  const cur = routes?.find((r) => r.mode === sel) ?? null, fast = routes?.[0] ?? null;
  const rows = useMemo(() => routes && ([
    [t("Walking time", "Piyada vaxtı"), (r: Route) => `${minutes(r.seconds)} ${t("min", "dəq")}`, (r: Route) => r.seconds, 1], [t("Distance", "Məsafə"), (r: Route) => metresText(r.metres, lang), (r: Route) => r.metres, 1],
    [t("Environmental score", "Ekoloji bal"), (r: Route) => n(r.score), (r: Route) => -(r.score ?? 0), 1], [t("Through roads crossed", "Kəsilən tranzit yollar"), (r: Route) => n(r.crossings.length), (r: Route) => r.crossings.length, 0],
    [t("…without a signal", "…işıqforsuz"), (r: Route) => n(r.uncontrolled), (r: Route) => r.uncontrolled, 0], [t("Tree cover", "Ağac örtüyü"), (r: Route) => `${n(r.canopy)}%`, (r: Route) => -r.canopy, 2],
    [t("Exhaust exposure", "İşlənmiş qaz"), (r: Route) => levelText(exposureLevel(r.traffic), t), (r: Route) => r.exposure, 0.03], [t("In shade", "Kölgədə"), (r: Route) => (time === "evening" ? "–" : `${n(r.shade)}%`), (r: Route) => (time === "evening" ? 0 : -r.shade), 2],
  ] as [string, (r: Route) => string, (r: Route) => number, number][]), [routes, t, n, lang, time]);
  const locate = () => navigator.geolocation?.getCurrentPosition((p) => place("a", p.coords.longitude, p.coords.latitude), () => setErr(t("Location was not shared.", "Yer paylaşılmadı.")), { timeout: 8000 });

  return (
    <Dock title={t("Safe Routes", "Təhlükəsiz marşrutlar")} sub={t("Four ways to walk, compared for a child. Calculated on this device: nobody sees the trip.", "Uşaq üçün müqayisə olunan dörd yol. Bu cihazda hesablanır: gedişi heç kim görmür.")}>
      <div className="flex gap-2">
        <div className="min-w-0 flex-1 space-y-2">
          <PlaceField label={t("Start", "Başlanğıc")} placeholder={t("Start: street, school, metro", "Haradan: küçə, məktəb, metro")} value={a?.name ?? ""} lead={<b className="text-[14px] text-ink">A</b>} onPick={(h) => setA({ lon: h.lon, lat: h.lat, name: h.name })} onClear={() => setA(null)} />
          <PlaceField label={t("Destination", "Təyinat")} placeholder={t("Destination", "Hara")} value={b?.name ?? ""} lead={<b className="text-[14px] text-ink">B</b>} onPick={(h) => setB({ lon: h.lon, lat: h.lat, name: h.name })} onClear={() => setB(null)} />
        </div>
        <div className="flex flex-col justify-between"><button type="button" className="icon-btn border border-line2" onClick={locate} aria-label={t("Start from my location", "Yerimdən başla")}><Icon name="locate" /></button><button type="button" className="icon-btn border border-line2" onClick={() => { setA(b); setB(a); }} aria-label={t("Swap start and destination", "Yerlərini dəyiş")}><Icon name="swap" /></button></div>
      </div>
      {(!a || !b) && <p className="mt-2.5 flex items-center gap-2 text-[13.5px] text-ink2"><Icon name="target" size={17} />{!a ? t("Or tap the map to set the start.", "Və ya başlanğıcı xəritədə seçin.") : t("Or tap the map to set the destination.", "Və ya təyinatı xəritədə seçin.")}</p>}
      {!a && !b && <div className="mt-3 flex flex-wrap gap-1.5">{EXAMPLES.map((x) => <button key={x.en} type="button" className="rounded-md border border-line2 px-2.5 py-1.5 text-[13.5px] hover:bg-sunk" onClick={() => { setA(x.a); setB(x.b); }}>{t(x.en, x.az)}</button>)}</div>}

      <div className="mt-4 space-y-3 border-t border-line pt-4">
        <div><div className="mb-1.5 text-[13.5px] font-medium">{t("Age of the child", "Uşağın yaşı")}</div><Segmented label={t("Age", "Yaş")} value={age} onChange={setAge} small options={[{ id: "6-9", label: "6–9" }, { id: "10-13", label: "10–13" }, { id: "14-17", label: "14–17" }]} /></div>
        <div><div className="mb-1.5 text-[13.5px] font-medium">{t("Time of day", "Günün vaxtı")}</div><Segmented label={t("Time of day", "Günün vaxtı")} value={time} onChange={setTime} small options={[{ id: "morning", label: "08:00" }, { id: "midday", label: "14:00" }, { id: "afternoon", label: "17:00" }, { id: "evening", label: t("Dark", "Qaranlıq") }]} /></div>
        <div><div className="mb-1.5 text-[13.5px] font-medium">{t("Getting around", "Hərəkət")}</div><Segmented label={t("Mobility", "Hərəkət imkanı")} value={mob} onChange={setMob} small options={[{ id: "walk", label: t("On foot", "Piyada"), icon: "kid" }, { id: "wheels", label: t("Wheelchair or pram", "Əlil arabası, uşaq arabası"), icon: "wheel" }]} /></div>
        {now && <p className="flex items-start gap-2 text-[13px] leading-snug text-ink2"><Icon name={now.tempC > 28 ? "sun" : "air"} size={17} className="mt-px shrink-0" /><span>{t(`${n(now.tempC)} °C in Baku now`, `Bakıda indi ${n(now.tempC)} °C`)}{now.tempC > 28 ? t(", so shade counts for more.", ", ona görə kölgə daha çox sayılır.") : "."} {now.pm10 != null && now.pm10 > 90 ? t("Dust is high today: prefer the healthiest route.", "Bu gün toz çoxdur: ən sağlam marşrutu seçin.") : ""} <a className="link text-ink3" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></span></p>}
      </div>

      {err && <div className="mt-4"><Note icon="warn" tone="warn">{err}</Note></div>}
      {busy && !routes && <Spinner label={t("Comparing the ways", "Yollar müqayisə olunur")} />}
      {routes && cur && fast && rows && (
        <div className={cx("mt-5 transition-opacity", busy && "opacity-60")}>
          <div role="radiogroup" aria-label={t("Route options", "Marşrut variantları")} className="grid grid-cols-2 gap-2">
            {routes.map((r) => { const on = r.mode === sel; return (
              <button key={r.mode} type="button" role="radio" aria-checked={on} onClick={() => setSel(r.mode)} className={cx("relative overflow-hidden rounded-lg border py-2.5 pl-4 pr-3 text-left transition-colors", on ? "border-ink bg-sunk" : "border-line2 hover:bg-sunk")}>
                <span className="absolute inset-y-0 left-0 w-[5px]" style={{ background: `var(${ROUTE_VAR[r.mode]})` }} />
                <span className="block text-[14px] font-semibold">{names[r.mode]}</span><span className="num mt-0.5 flex items-baseline gap-1.5"><b className="text-[21px] font-semibold tracking-tight">{minutes(r.seconds)}</b><span className="text-[13px] text-ink2">{t("min", "dəq")} · {metresText(r.metres, lang)}</span></span>
              </button>); })}
          </div>
          <p className="mt-4 text-[15.5px] leading-relaxed" aria-live="polite">{explain(cur, fast, t, lang)}</p>
          <div className="scroll -mx-4 mt-4 overflow-x-auto px-4">
            <table className="w-full border-collapse text-[13px]"><thead><tr><th className="sr-only">{t("Indicator", "Göstərici")}</th>{routes.map((r) => <th key={r.mode} scope="col" className="px-1 pb-1.5 text-right align-bottom font-semibold"><span className="mb-1 ml-auto block h-[4px] w-6 rounded-full" style={{ background: `var(${ROUTE_VAR[r.mode]})` }} />{names[r.mode].replace(/^Ən /, "")}</th>)}</tr></thead>
              <tbody>{rows.map(([label, f, key, tol]) => { const best = Math.min(...routes.map(key)), all = routes.every((r) => key(r) - best <= tol); return <tr key={label} className="border-t border-line"><th scope="row" className="py-2 pr-1 text-left font-normal text-ink2">{label}</th>{routes.map((r) => <td key={r.mode} className={cx("num px-1 py-2 text-right", !all && key(r) - best <= tol && "font-semibold", r.mode === sel && "bg-sunk")}>{f(r)}</td>)}</tr>; })}</tbody></table>
          </div>
          <p className="mt-2 text-[12.5px] leading-snug text-ink3">{t("Bold marks the best value. Scores and exposure are estimates for these streets, not a guarantee of safety. Walk a new route together first.", "Qalın yazı ən yaxşı dəyərdir. Bal və məruzqalma bu küçələr üçün təxmindir, təhlükəsizlik zəmanəti deyil. Yeni yolu əvvəlcə birlikdə keçin.")}</p>

          <div className="mt-4"><Fold title={t("Where to take care", "Harada diqqətli olmalı")} open count={cur.crossings.length || undefined}>
            {cur.crossings.length === 0 && <p className="text-[14px] text-ink2">{t("This way crosses no mapped through road.", "Bu yol xəritədəki heç bir tranzit yolu kəsmir.")}</p>}
            <ul className="space-y-2.5">{cur.crossings.map((c, i) => (
              <li key={i}><button type="button" className="flex w-full items-start gap-3 rounded-md text-left hover:bg-sunk" onClick={() => bus.fly([c.lon, c.lat], 17.6, { pitch: 45 })}><span className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-panel shadow-[0_0_0_1.5px_var(--line2)]" style={{ background: c.kind === "signals" ? "#2fae88" : c.kind === "marked" ? "#efc245" : "#dc4545" }} /><span className="min-w-0 text-[14px] leading-snug"><b className="font-semibold">{c.name || t("Unnamed road", "Adsız yol")}</b><span className="block text-ink2">{{ signals: t("signal-controlled", "işıqforlu keçid"), marked: t("marked, no signal", "nişanlı, işıqforsuz"), unspecified: t("a crossing is mapped, its kind is unknown", "keçid var, növü naməlum"), unmarked: t("unmarked", "nişansız"), none: t("no crossing mapped here", "burada xəritədə keçid yoxdur") }[c.kind]}, {c.speed} {t("km/h", "km/saat")}{c.lanes ? `, ${c.lanes} ${t("lanes", "zolaq")}` : ""}</span></span></button></li>))}</ul>
            {cur.worst && cur.worst.score < 45 && <button type="button" className="link mt-3 text-left text-[14px]" onClick={async () => { const k = await (await engine()).block(cur.worst!.edge), m = k.line[Math.floor(k.line.length / 2)]; bus.fly(m, 17); }}>{t(`Weakest block on the way: ${n(cur.worst.score)} / 100. Show it`, `Yolun ən zəif tini: ${n(cur.worst.score)} / 100. Göstər`)}</button>}
          </Fold>
          <Fold title={t("Way by street", "Küçələr üzrə yol")} count={cur.legs.length}><ol className="space-y-1.5 text-[14px]">{cur.legs.map((l, i) => <li key={i} className="flex gap-3"><span className="num w-14 shrink-0 text-right text-ink3">{metresText(l.metres, lang)}</span><span className="min-w-0">{l.name || <span className="text-ink2">{classLabel(["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "pedestrian", "footway", "path", "steps", "cycleway", "track"][l.cls], t)}</span>}</span></li>)}</ol></Fold>
          <Fold title={t("What is not known about this way", "Bu yol haqqında nə məlum deyil")}><ul className="space-y-1.5 text-[14px] text-ink2"><li>{t(`Sidewalk: unknown on ${n(cur.sidewalkUnknown * 100)}% of the way.`, `Səki: yolun ${n(cur.sidewalkUnknown * 100)}%-ində naməlumdur.`)}</li><li>{t(`Street lighting: unknown on ${n(100 - cur.litKnown * 100)}%.`, `İşıqlandırma: ${n(100 - cur.litKnown * 100)}%-də naməlumdur.`)}</li>{cur.steps > 0 && <li>{t(`Steps on the way: ${cur.steps}.`, `Yolda pilləkən: ${cur.steps}.`)}</li>}<li>{t(`The score of ${n(cur.score)} could be ${n(cur.low)} to ${n(cur.high)} once these gaps are filled.`, `Boşluqlar dolduqda ${n(cur.score)} balı ${n(cur.low)}–${n(cur.high)} ola bilər.`)}</li></ul></Fold></div>
          <button type="button" className="btn btn-line w-full" onClick={() => saveFile(`safesteps-route-${sel}.geojson`, JSON.stringify(fc(routes.map((r) => lineFeature(r.coords, { route: r.mode, minutes: minutes(r.seconds), metres: Math.round(r.metres), score: r.score == null ? null : Math.round(r.score), crossings: r.crossings.length, source: "SafeSteps Baku, © OpenStreetMap contributors (ODbL)" })))), "application/geo+json")}><Icon name="download" size={18} />{t("Save the routes (GeoJSON)", "Marşrutları saxla (GeoJSON)")}</button>
        </div>
      )}
      <span className="hidden">{scoreColour(50)}</span>
    </Dock>
  );
}
const EXAMPLES: { en: string; az: string; a: Place; b: Place }[] = [
  { en: "28 May to School 44", az: "28 May – 44 saylı məktəb", a: { lon: 49.84864, lat: 40.37986, name: "28 May" }, b: { lon: 49.83882, lat: 40.37944, name: "44 saylı Məktəb" } },
  { en: "Elmlər Akademiyası to School 21", az: "Elmlər Akademiyası – 21 saylı məktəb", a: { lon: 49.81548, lat: 40.37515, name: "Elmlər Akademiyası" }, b: { lon: 49.80681, lat: 40.37856, name: "21 saylı Məktəb" } },
  { en: "Nəriman Nərimanov to School 178", az: "Nəriman Nərimanov – 178 saylı məktəb", a: { lon: 49.87064, lat: 40.40282, name: "Nəriman Nərimanov" }, b: { lon: 49.87891, lat: 40.39867, name: "178 saylı Məktəb" } },
];
