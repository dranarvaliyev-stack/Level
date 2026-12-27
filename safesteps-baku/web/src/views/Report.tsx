"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { engine } from "@/engine/client";
import { pick, useNum, useT } from "@/lib/i18n";
import { CATEGORIES, CATEGORY, STATUS, STATUSES, type Status } from "@/lib/categories";
import { DEMO_REPORTS } from "@/lib/demo";
import { reportMode, useReports, visible, type Report as R } from "@/lib/reports";
import { finish, type Prepared } from "@/lib/photo";
import { bus, fc, pointFeature } from "@/map/bus";
import { gl } from "@/map/marker";
import { DISTRICT_NAME } from "@/lib/search";
import { Dock } from "@/ui/Dock";
import { Icon } from "@/ui/icons";
import { cx, Empty, Note, Segmented, Stat, Switch } from "@/ui/kit";
import { PhotoField } from "@/ui/PhotoField";
import { ReportCard, StatusPill } from "./ReportCard";

type Tab = "new" | "impact" | "moderate";

export default function Report() {
  const t = useT(), { lang, demo, set, selection } = useStore(), { items, load, loaded, error } = useReports();
  const [tab, setTab] = useState<Tab>("new");
  useEffect(() => { useStore.getState().set({ layers: { waste: true }, selection: null }); load(); }, [load]);
  const shown = useMemo(() => [...items.filter(visible), ...(demo ? DEMO_REPORTS : [])], [items, demo]);
  useEffect(() => { bus.set({ reports: fc(shown.map((r) => pointFeature(r.lon, r.lat, { id: r.id, status: r.status, title: pick(CATEGORY[r.category]?.name ?? [r.category, r.category], lang) + (r.demo ? " (demo)" : "") }))) }); }, [shown, lang]);
  if (selection?.type === "report") return <Dock title={t("Hazard report", "Təhlükə müraciəti")} onBack={() => set({ selection: null })}><ReportCard id={selection.id} /></Dock>;
  return (
    <Dock title={t("Report a Hazard", "Təhlükəni bildir")} sub={t("Show what makes a street unsafe for children.", "Küçəni uşaqlar üçün təhlükəli edəni göstərin.")}>
      <Segmented label={t("Section", "Bölmə")} value={tab} onChange={setTab} options={[{ id: "new", label: t("New report", "Yeni") }, { id: "impact", label: t("Impact", "Təsir") }, { id: "moderate", label: t("Moderation", "Moderasiya") }]} />
      {error && <div className="mt-3"><Note tone="warn" icon="warn">{t("Reports could not be loaded: ", "Müraciətlər yüklənmədi: ")}{error}</Note></div>}
      <div className="mt-4">{tab === "new" ? <NewReport /> : tab === "impact" ? <Impact items={items} loaded={loaded} /> : <Moderate items={items} />}</div>
    </Dock>
  );
}

function NewReport() {
  const t = useT(), lang = useStore((s) => s.lang), add = useReports((s) => s.add);
  const [cat, setCat] = useState<string | null>(null), [at, setAt] = useState<{ lon: number; lat: number; street: string; district: string } | null>(null), [photo, setPhoto] = useState<Prepared | null>(null), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [done, setDone] = useState<R | null>(null);
  const put = useCallback(async (lon: number, lat: number) => {
    setAt({ lon, lat, street: "", district: "" });
    try { const e = await engine(), x = await e.nearest(lon, lat, 200); if (x) { const b = await e.block(x.id); setAt({ lon, lat, street: b.name, district: b.district }); } } catch { /* the pin still counts */ }
  }, []);
  useEffect(() => bus.onClick((e) => { if (done) return; put(e.lngLat.lng, e.lngLat.lat); return true; }), [put, done]);
  useEffect(() => (at && !done ? gl.pin(at, "!", put, "var(--color-hazard)") : undefined), [at, put, done]);
  const c = cat ? CATEGORY[cat] : null;
  const send = async () => {
    if (!cat || !at) return; setBusy(true); setErr("");
    try { const r = await add({ category: cat, note: note.trim(), lon: at.lon, lat: at.lat, street: at.street, district: at.district, photo: photo ? await finish(photo) : null }); setDone(r); useStore.getState().set({ highlight: null }); }
    catch (e) { setErr(String((e as Error).message)); } finally { setBusy(false); }
  };
  if (done) return (
    <div className="rise">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-full bg-emerald text-white"><Icon name="check" size={24} /></span><div><h2 className="text-[18px] font-semibold">{t("Thank you", "Təşəkkürlər")}</h2><p className="text-[14px] text-ink2">{done.local ? t("Saved on this device.", "Bu cihazda saxlanıldı.") : t("A moderator will check it before it appears on the map.", "Xəritədə görünməzdən əvvəl moderator yoxlayacaq.")}</p></div></div>
      {done.local && <div className="mt-4"><Note icon="lock">{t("This copy of SafeSteps runs without a server, so your report stays in this browser and has not been sent to anyone.", "SafeSteps-in bu nüsxəsi serversiz işləyir, müraciətiniz bu brauzerdə qalır və heç kimə göndərilməyib.")}</Note></div>}
      <div className="mt-5"><ReportCard id={done.id} /></div>
      <button type="button" className="btn btn-main mt-5 w-full" onClick={() => { setDone(null); setCat(null); setAt(null); setPhoto(null); setNote(""); }}>{t("Report another one", "Başqasını bildir")}</button>
    </div>
  );
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(); }}>
      <fieldset><legend className="mb-2 text-[15px] font-semibold">{t("What is the problem?", "Problem nədir?")}</legend>
        <div className="grid grid-cols-3 gap-1.5">{CATEGORIES.map((x) => <button key={x.id} type="button" aria-pressed={cat === x.id} onClick={() => setCat(x.id)} className={cx("flex min-h-[78px] flex-col items-center justify-start gap-1.5 rounded-lg border px-1 pb-2 pt-2.5 text-center text-[12.5px] leading-[1.2] transition-colors", cat === x.id ? "border-ink bg-tint font-semibold" : "border-line hover:bg-sunk")}><Icon name={x.icon} size={21} className={cat === x.id ? "" : "text-ink2"} />{pick(x.name, lang)}</button>)}</div>
      </fieldset>
      <div className="mt-5"><h2 className="mb-2 text-[15px] font-semibold">{t("Where is it?", "Haradadır?")}</h2>
        <div className="flex items-center gap-3 rounded-lg bg-sunk px-3 py-2.5"><Icon name="pin" className="shrink-0 text-ink2" /><p className="min-w-0 flex-1 text-[14px] leading-snug">{at ? <>{at.street || t("Unnamed street", "Adsız küçə")}{at.district && <span className="text-ink2">, {pick(DISTRICT_NAME[at.district], lang)}</span>}<span className="block text-[13px] text-ink3">{t("Drag the pin to correct it.", "Düzəltmək üçün işarəni sürüşdürün.")}</span></> : t("Tap the place on the map.", "Yeri xəritədə seçin.")}</p><button type="button" className="icon-btn" aria-label={t("Use my location", "Yerimi işlət")} onClick={() => navigator.geolocation?.getCurrentPosition((p) => { put(p.coords.longitude, p.coords.latitude); bus.fly([p.coords.longitude, p.coords.latitude], 17); }, () => setErr(t("Location was not shared.", "Yer paylaşılmadı.")))}><Icon name="locate" /></button></div></div>
      <div className="mt-5"><h2 className="mb-2 text-[15px] font-semibold">{t("Photo", "Şəkil")} <span className="font-normal text-ink3">{t("optional", "istəyə bağlı")}</span></h2><PhotoField value={photo} onChange={setPhoto} /></div>
      <div className="mt-5"><label htmlFor="note" className="mb-2 block text-[15px] font-semibold">{t("Details", "Təfərrüat")} <span className="font-normal text-ink3">{t("optional", "istəyə bağlı")}</span></label><textarea id="note" className="field" rows={3} maxLength={500} placeholder={c ? pick(c.ask, lang) : ""} value={note} onChange={(e) => setNote(e.target.value)} /><p className="mt-1 text-[13px] text-ink3">{t("Please leave out names, phone numbers and anything about a particular child.", "Ad, telefon və konkret uşaq haqqında məlumat yazmayın.")}</p></div>
      {err && <div className="mt-3"><Note tone="warn" icon="warn">{err}</Note></div>}
      <button type="submit" className="btn btn-main mt-5 w-full !min-h-12" disabled={!cat || !at || busy}>{busy ? t("Sending", "Göndərilir") : reportMode === "server" ? t("Send report", "Müraciəti göndər") : t("Save report on this device", "Bu cihazda saxla")}</button>
      {(!cat || !at) && <p className="mt-2 text-center text-[13px] text-ink3">{!cat ? t("Choose a problem first.", "Əvvəlcə problemi seçin.") : t("Now mark the place on the map.", "İndi yeri xəritədə göstərin.")}</p>}
      <p className="mt-4 text-[13px] leading-snug text-ink3">{t("In danger now? Call 112. SafeSteps is not an emergency service.", "Dərhal təhlükə var? 112-yə zəng edin. SafeSteps təcili xidmət deyil.")}</p>
    </form>
  );
}

function Impact({ items, loaded }: { items: R[]; loaded: boolean }) {
  const t = useT(), n = useNum(), { lang, demo, set } = useStore();
  const src = demo ? DEMO_REPORTS : items.filter((r) => !r.demo), by = (s: Status) => src.filter((r) => r.status === s).length;
  const cats = CATEGORIES.map((c) => ({ c, k: src.filter((r) => r.category === c.id).length })).filter((x) => x.k).sort((a, b) => b.k - a.k), max = Math.max(1, ...cats.map((x) => x.k));
  const fixed = src.filter((r) => r.status === "resolved"), days = fixed.map((r) => (new Date(r.updated).getTime() - new Date(r.created).getTime()) / 864e5).sort((a, b) => a - b);
  return (
    <div>
      <div className="flex items-center gap-3 rounded-lg border border-line2 px-3 py-2.5"><div className="min-w-0 flex-1 text-[14px] leading-snug"><b className="font-semibold">{t("Demonstration data", "Nümayiş məlumatı")}</b><span className="block text-[13px] text-ink2">{t("Twelve invented reports that show how this page looks in use.", "Səhifənin necə göründüyünü göstərən on iki uydurma müraciət.")}</span></div><Switch on={demo} onChange={(v) => set({ demo: v })} label={t("Show demonstration data", "Nümayiş məlumatını göstər")} /></div>
      {demo && <div className="mt-3"><Note tone="warn" icon="warn">{t("Everything below is invented. Real reports are hidden while this is on.", "Aşağıdakıların hamısı uydurmadır. Bu açıq olanda real müraciətlər gizlədilir.")}</Note></div>}
      <div className="mt-5 grid grid-cols-3 gap-4"><Stat value={n(by("verified") + by("referred"))} label={t("open hazards on the map", "xəritədə açıq təhlükə")} /><Stat value={n(by("resolved"))} label={t("resolved", "həll olunub")} tone="var(--color-emerald)" /><Stat value={days.length ? n(days[Math.floor(days.length / 2)]) : "–"} unit={days.length ? t("days", "gün") : undefined} label={t("typical time to fix", "adi düzəliş müddəti")} /></div>
      {!src.length && loaded && <div className="mt-4"><Empty>{t("No reports yet. The first one could be yours.", "Hələ müraciət yoxdur. Birincisi sizinki ola bilər.")}</Empty></div>}
      {cats.length > 0 && <section className="mt-6"><h2 className="mb-2 text-[15px] font-semibold">{t("By kind of hazard", "Təhlükə növü üzrə")}</h2><ul className="space-y-2">{cats.map(({ c, k }) => <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_110px_20px] items-center gap-3 text-[14px]"><span className="flex min-w-0 items-center gap-2"><Icon name={c.icon} size={17} className="shrink-0 text-ink3" /><span className="truncate">{pick(c.name, lang)}</span></span><span className="h-2 rounded-r bg-ocean" style={{ width: `${(k / max) * 100}%` }} /><span className="num text-right">{k}</span></li>)}</ul></section>}
      {src.length > 0 && <section className="mt-6"><h2 className="mb-1 text-[15px] font-semibold">{t("Latest", "Son müraciətlər")}</h2><ul className="divide-y divide-line">{src.slice(0, 12).map((r) => <li key={r.id}><button type="button" className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-sunk" onClick={() => { set({ selection: { type: "report", id: r.id } }); bus.fly([r.lon, r.lat], 16); }}><Icon name={CATEGORY[r.category]?.icon ?? "flag"} className="shrink-0 text-ink2" /><span className="min-w-0 flex-1 truncate text-[14.5px]">{pick(CATEGORY[r.category]?.name ?? ["", ""], lang)}</span><StatusPill s={r.status} /></button></li>)}</ul></section>}
    </div>
  );
}

function Moderate({ items }: { items: R[] }) {
  const t = useT(), { lang, set } = useStore(), { setStatus, load } = useReports(), [token, setToken] = useState(""), [note, setNote] = useState<Record<string, string>>({}), [msg, setMsg] = useState(""), [queue, setQueue] = useState<R[] | null>(null);
  const server = reportMode === "server", list = server ? queue ?? [] : items;
  const signIn = async () => { setMsg(""); try { const { API } = await import("@/lib/base"); const r = await fetch(`${API}/moderation/reports`, { headers: { Authorization: `Bearer ${token}` } }); if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? t("This key is not valid.", "Bu açar etibarlı deyil.") : String(r.status)); setQueue((await r.json()).items); } catch (e) { setMsg(String((e as Error).message)); } };
  const act = async (r: R, s: Status) => { const x = note[r.id]?.trim(); setMsg(""); if (s === "referred" && !x) { setMsg(t("Write the reference number or letter of the submission first. A report counts as referred only once it has really been sent.", "Əvvəlcə göndərişin nömrəsini yazın. Müraciət yalnız həqiqətən göndərildikdən sonra belə sayılır.")); return; } try { await setStatus(r.id, s, x, token); setNote({ ...note, [r.id]: "" }); if (server) signIn(); else load(); } catch (e) { setMsg(String((e as Error).message)); } };
  return (
    <div>
      <p className="text-[14px] leading-snug text-ink2">{server ? t("For moderators. A report becomes public only when someone here has checked it.", "Moderatorlar üçün. Müraciət yalnız burada yoxlandıqdan sonra açıq olur.") : t("This copy has no server, so you can try the whole workflow on the reports in this browser.", "Bu nüsxədə server yoxdur, bütün prosesi bu brauzerdəki müraciətlərdə sınaya bilərsiniz.")}</p>
      {server && !queue && <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); signIn(); }}><input className="field" type="password" autoComplete="off" aria-label={t("Moderator key", "Moderator açarı")} placeholder={t("Moderator key", "Moderator açarı")} value={token} onChange={(e) => setToken(e.target.value)} /><button className="btn btn-main" type="submit">{t("Sign in", "Daxil ol")}</button></form>}
      {msg && <div className="mt-3"><Note tone="warn" icon="warn">{msg}</Note></div>}
      {(!server || queue) && !list.length && <Empty>{t("Nothing to check.", "Yoxlanılacaq müraciət yoxdur.")}</Empty>}
      <ul className="mt-3 divide-y divide-line">{list.map((r) => { const i = STATUSES.indexOf(r.status), next = STATUSES.slice(i + 1); return (
        <li key={r.id} className="py-4"><div className="flex items-center gap-3"><Icon name={CATEGORY[r.category]?.icon ?? "flag"} className="shrink-0 text-ink2" /><button type="button" className="min-w-0 flex-1 truncate text-left text-[15px] font-semibold hover:underline" onClick={() => { bus.fly([r.lon, r.lat], 17); set({ selection: { type: "report", id: r.id } }); }}>{pick(CATEGORY[r.category]?.name ?? ["", ""], lang)}</button><StatusPill s={r.status} /></div>
          {r.note && <p className="mt-1.5 text-[14px] text-ink2">{r.note}</p>}
          {next.length > 0 && <><input className="field mt-2 !h-9 !text-[14px]" aria-label={t("Note or reference number", "Qeyd və ya göndəriş nömrəsi")} placeholder={t("Note or reference number", "Qeyd və ya göndəriş nömrəsi")} value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} /><div className="mt-2 flex flex-wrap gap-1.5">{next.map((s) => <button key={s} type="button" className="rounded-md border border-line2 px-2.5 py-1.5 text-[13px] hover:bg-sunk" onClick={() => act(r, s)}>{pick(STATUS[s].name, lang)}</button>)}</div></>}
        </li>); })}</ul>
    </div>
  );
}
