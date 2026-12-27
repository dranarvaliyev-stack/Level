"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { engine } from "@/engine/client";
import { middle, type Block } from "@/engine/engine";
import { AUDIT, answered, agreement, auditCsv, compare, digitalOf, ITEMS, listAudits, removeAudit, saveAudit, TEAM, type Answers, type Audit as Entry, type Item, type Pair } from "@/lib/audit";
import { API } from "@/lib/base";
import { saveFile } from "@/lib/download";
import { day, metresText, pick, useNum, useT, type Tr } from "@/lib/i18n";
import { go } from "@/lib/nav";
import { schoolName, useSchools } from "@/lib/school";
import { Icon } from "@/ui/icons";
import { cx, Note, Spinner } from "@/ui/kit";
import { PlaceField } from "@/ui/PlaceField";
import { classLabel } from "./BlockCard";

interface Near { id: number; line: [number, number][]; name: string; cls: string; metres: number }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Structured street audit: choose a block near a school, answer what two people can see in ten minutes, compare with the map. */
export function FieldAudit() {
  const t = useT(), n = useNum(), lang = useStore((s) => s.lang), given = useStore((s) => s.auditSchool), set = useStore((s) => s.set), schools = useSchools();
  const [at, setAt] = useState<{ lon: number; lat: number; school: number | null; name: string } | null>(null), [near, setNear] = useState<Near[] | null>(null), [block, setBlock] = useState<Block | null>(null);
  const [team, setTeam] = useState(""), [date, setDate] = useState(today), [hour, setHour] = useState(() => new Date().getHours()), [a, setA] = useState<Answers>({}), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false), [done, setDone] = useState<Entry | null>(null), [all, setAll] = useState<Entry[]>([]);
  const refresh = useCallback(() => { listAudits().then(setAll).catch(() => {}); }, []);
  useEffect(() => { refresh(); try { setTeam(localStorage.getItem("safesteps.team") ?? ""); } catch { /* no storage */ } }, [refresh]);
  const choose = useCallback((i: number) => { const s = schools?.[i]; if (s) { setAt({ lon: s.lon, lat: s.lat, school: i, name: schoolName(s, t) }); setBlock(null); setDone(null); } }, [schools, t]);
  useEffect(() => { if (given != null && schools?.length) { choose(given); set({ auditSchool: null }); setTimeout(() => document.getElementById("audit")?.scrollIntoView({ block: "start" }), 60); } }, [given, schools, choose, set]);
  useEffect(() => {
    if (!at) { setNear(null); return; } let on = true; setNear(null); setMsg("");
    (async () => { const e = await engine(), ids = await e.streetsAround(at.lon, at.lat, 320), sh = await e.shapes(ids), B = await Promise.all(ids.map((i) => e.block(i))); if (on) setNear(ids.map((id, i) => ({ id, line: sh[i].line, cls: sh[i].cls, metres: sh[i].metres, name: B[i].name })).filter((x) => x.metres > 25)); })().catch(() => on && setMsg(t("The streets could not be loaded.", "Küçələr yüklənmədi.")));
    return () => { on = false; };
  }, [at, t]);
  const pickBlock = async (id: number) => { try { setBlock(await (await engine()).block(id)); setMsg(""); } catch { setMsg(t("The streets could not be loaded.", "Küçələr yüklənmədi.")); } };
  const locate = () => navigator.geolocation?.getCurrentPosition(async (p) => { const { longitude: lon, latitude: lat } = p.coords, r = await (await engine()).nearest(lon, lat, 80); if (!r) { setMsg(t("No mapped street within 80 m of you.", "80 m yaxınlığınızda xəritədə küçə yoxdur.")); return; } setAt({ lon, lat, school: null, name: t("Near me", "Yaxınlığım") }); pickBlock(r.id); }, () => setMsg(t("Location was not shared. Search for the school instead.", "Yer paylaşılmadı. Məktəbi axtarın.")), { enableHighAccuracy: true, timeout: 9000 });

  const save = async () => {
    if (!block || !at) return; if (!TEAM.test(team)) { setMsg(t("Give the team a code of 2 to 20 letters or numbers, for example eco-7b. Never a name.", "Komandaya 2–20 hərf və ya rəqəmdən ibarət kod verin, məsələn eko-7b. Ad yazmayın.")); return; } if (answered(a) < 4) { setMsg(t("Please answer at least four questions.", "Ən azı dörd suala cavab verin.")); return; } if (date > today()) { setMsg(t("The date lies in the future.", "Tarix gələcəkdədir.")); return; }
    setBusy(true); setMsg(""); const m = middle(block.line), s = at.school != null ? schools?.[at.school] : null;
    try { try { localStorage.setItem("safesteps.team", team); } catch { /* no storage */ } const r = await saveAudit({ id: `a-${crypto.randomUUID().slice(0, 8)}`, team, date, hour, school: s ? schoolName(s, t) : null, schoolId: s?.id ?? null, block: block.id, lon: m[0], lat: m[1], answers: a, digital: digitalOf(block) }); setDone(r.audit); refresh(); if (r.warning) setMsg(t(`Kept on this device only. The server said: ${r.warning}`, `Yalnız bu cihazda saxlanıldı. Server cavabı: ${r.warning}`)); } catch { setMsg(t("The audit could not be saved on this device.", "Audit bu cihazda saxlanılmadı.")); }
    setBusy(false);
  };
  const next = () => { setDone(null); setBlock(null); setA({}); setMsg(""); };
  const paper = async () => { setBusy(true); try { await saveFile("safesteps-field-audit.pdf", await (await import("@/lib/auditPdf")).auditForm(lang), "application/pdf"); } catch (e) { setMsg((e as Error).message); } setBusy(false); };
  const agree = useMemo(() => agreement(all), [all]);

  return (
    <div>
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[1fr_300px]"><div className="text-[15px] leading-relaxed"><p>{t("Two pupils can check a street block in about ten minutes. The site puts their answers next to what the digital map says and shows where the two agree, where they differ, and where the map knew nothing.", "İki şagird bir küçə tinini təxminən on dəqiqəyə yoxlaya bilər. Sayt onların cavablarını rəqəmsal xəritə ilə yan-yana qoyur: harada üst-üstə düşür, harada fərqlənir, harada xəritə heç nə bilmirdi.")}</p><p className="mt-2 text-ink2">{API ? t("Audits are kept on this device and sent to the project's server with the team code.", "Auditlər bu cihazda saxlanılır və komanda kodu ilə layihənin serverinə göndərilir.") : t("Audits stay in this browser. Export them as a file to share them.", "Auditlər bu brauzerdə qalır. Paylaşmaq üçün fayl kimi çıxarın.")}</p><button type="button" className="btn btn-line mt-4" disabled={busy} onClick={paper}><Icon name="print" size={18} />{t("Paper form (PDF)", "Kağız forma (PDF)")}</button></div>
        <div className="rounded-lg bg-sunk px-4 py-3.5"><h3 className="flex items-center gap-2 text-[14px] font-semibold"><Icon name="shield" size={18} />{t("Safety first", "Əvvəlcə təhlükəsizlik")}</h3><ul className="mt-1.5 space-y-1.5 text-[13.5px] leading-snug text-ink2">{AUDIT.safety[lang].map((s) => <li key={s}>{s}</li>)}</ul></div></div>

      <div className="mt-7 rounded-xl border border-line2 bg-panel">
        {done ? <Result e={done} t={t} n={n} lang={lang} onNext={next} msg={msg} /> : (
          <div className="p-4 sm:p-6">
            <Step k={1} title={t("Choose the street block", "Küçə tinini seçin")} />
            <div className="mt-3 flex gap-2"><div className="min-w-0 flex-1"><PlaceField kinds={KINDS} label={t("School", "Məktəb")} placeholder={t("School name or number", "Məktəbin adı və ya nömrəsi")} value={at?.school != null ? at.name : ""} lead={<Icon name="school" size={18} />} onPick={(h) => choose(h.extra)} onClear={() => { setAt(null); setBlock(null); }} /></div><button type="button" className="btn btn-line shrink-0" onClick={locate}><Icon name="locate" size={18} /><span className="max-sm:sr-only">{t("I am on the street", "Mən küçədəyəm")}</span></button></div>
            {at && !near && !msg && <Spinner label={t("Loading the streets", "Küçələr yüklənir")} />}
            {at && near && <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"><Sketch near={near} at={at} picked={block?.id ?? -1} onPick={pickBlock} label={t("Streets around the school. Choose one.", "Məktəbin ətrafındakı küçələr. Birini seçin.")} />
              <div><label className="block text-[13.5px] text-ink2">{t("Tap a line in the sketch, or choose here", "Sxemdə xəttə toxunun və ya buradan seçin")}<select className="field mt-1 !text-ink" value={block?.id ?? ""} onChange={(e) => e.target.value && pickBlock(Number(e.target.value))}><option value="">{t("Street block", "Küçə tini")}</option>{near.slice().sort((p, q) => (p.name || "яя").localeCompare(q.name || "яя")).map((s) => <option key={s.id} value={s.id}>{s.name || classLabel(s.cls, t)}, {metresText(s.metres, lang)}</option>)}</select></label>
                {block && <p className="mt-3 text-[14.5px] leading-snug"><b className="font-semibold">{block.name || classLabel(block.cls, t)}</b>, {metresText(block.metres, lang)}. {t("Walk it from one junction to the next.", "Bir yolayrıcından o birinə keçin.")} <a className="link" href={`https://www.openstreetmap.org/way/${block.way}`} target="_blank" rel="noreferrer">{t("See it on OpenStreetMap", "OpenStreetMap-də bax")}</a></p>}
                <div className="mt-4 grid grid-cols-2 gap-3 text-[13.5px] text-ink2"><label>{t("Team code", "Komanda kodu")}<input className="field mt-1 !text-ink" value={team} maxLength={20} placeholder="eco-7b" autoComplete="off" onChange={(e) => setTeam(e.target.value)} /></label><label>{t("Date", "Tarix")}<input type="date" className="field mt-1 !text-ink" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label><label>{t("Hour", "Saat")}<select className="field mt-1 !text-ink" value={hour} onChange={(e) => setHour(Number(e.target.value))}>{[...Array(24).keys()].map((h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}</select></label></div></div></div>}
            {block && <>
              {AUDIT.sections.map((s, i) => <fieldset key={s.id} className="mt-8 border-t border-line pt-6"><legend className="sr-only">{pick([s.en, s.az], lang)}</legend><Step k={i + 2} title={pick([s.en, s.az], lang)} /><div className="mt-4 grid gap-x-10 gap-y-6 md:grid-cols-2">{s.items.map((q) => <Question key={q.id} q={q} v={a[q.id]} lang={lang} onChange={(v) => setA((x) => ({ ...x, [q.id]: v }))} />)}</div></fieldset>)}
              <div className="mt-8 flex flex-wrap items-center gap-4 border-t border-line pt-5"><button type="button" className="btn btn-main" disabled={busy} onClick={save}>{busy ? t("Saving", "Saxlanılır") : t("Save and compare", "Saxla və müqayisə et")}</button><span className="num text-[13.5px] text-ink3">{t(`${answered(a)} of ${Object.keys(ITEMS).length} answered`, `${Object.keys(ITEMS).length} sualdan ${answered(a)} cavab`)}</span></div></>}
            {msg && <div className="mt-4"><Note icon="warn" tone="warn">{msg}</Note></div>}
          </div>)}
      </div>

      {all.length > 0 && <div className="mt-8"><div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-[16px] font-semibold">{t(`Audits on this device (${all.length})`, `Bu cihazdakı auditlər (${all.length})`)}</h3><button type="button" className="link text-[14px]" onClick={() => saveFile("safesteps-field-audits.csv", auditCsv(all), "text/csv;charset=utf-8")}>{t("Export all (CSV)", "Hamısını çıxar (CSV)")}</button></div>
        {all.length > 1 && agree.length > 0 && <table className="mt-3 w-full max-w-[640px] text-[13.5px]"><thead className="text-[12.5px] text-ink3"><tr><th className="py-1 text-left font-normal">{t("Question", "Sual")}</th>{[t("agree", "uyğun"), t("differ", "fərqli"), t("new to the map", "xəritə üçün yeni")].map((x) => <th key={x} className="py-1 pl-3 text-right font-normal">{x}</th>)}</tr></thead><tbody>{agree.map((g) => <tr key={g.item} className="border-t border-line"><th scope="row" className="py-1.5 text-left font-normal">{short(g.item, t)}</th><td className="num pl-3 text-right">{g.agree}</td><td className="num pl-3 text-right">{g.differ}</td><td className="num pl-3 text-right">{g.new}</td></tr>)}</tbody></table>}
        <ul className="mt-3 divide-y divide-line border-y border-line">{all.map((e) => { const P = compare(e.answers, e.digital); return <li key={e.id} className="flex items-center gap-3 py-2.5"><button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setDone(e); document.getElementById("audit")?.scrollIntoView({ block: "start" }); }}><span className="block truncate text-[14.5px] font-medium">{e.digital.street || classLabel(e.digital.cls, t)}{e.school ? `, ${e.school}` : ""}</span><span className="block text-[13px] text-ink2">{day(e.date, lang)} · {e.team} · {t(`${P.filter((p) => p.verdict === "differ").length} differ, ${P.filter((p) => p.verdict === "new").length} new`, `${P.filter((p) => p.verdict === "differ").length} fərqli, ${P.filter((p) => p.verdict === "new").length} yeni`)}{e.sent ? ` · ${t("sent", "göndərilib")}` : ""}</span></button><button type="button" className="icon-btn" aria-label={t("Delete this audit from the device", "Bu auditi cihazdan sil")} onClick={() => removeAudit(e.id).then(refresh)}><Icon name="bin" size={19} /></button></li>; })}</ul></div>}
    </div>
  );
}
const KINDS = ["school"];
const Step = ({ k, title }: { k: number; title: string }) => <h3 className="flex items-center gap-2.5 text-[16px] font-semibold"><span className="num grid h-7 w-7 place-items-center rounded-full bg-tint text-[14px]">{k}</span>{title}</h3>;
const short = (id: string, t: Tr) => ({ sidewalk: t("Sidewalk", "Səki"), crossing: t("Crossing within 150 m", "150 m daxilində keçid"), limit: t("Speed limit", "Sürət həddi"), lamps: t("Street lamps", "Küçə lampaları"), db: t("Noise", "Səs-küy"), count: t("Vehicles per hour", "Saatda avtomobil") })[id] ?? id;

/** The streets as a simple drawing, so that the form also works where no map tiles load. */
function Sketch({ near, at, picked, onPick, label }: { near: Near[]; at: { lon: number; lat: number }; picked: number; onPick: (id: number) => void; label: string }) {
  const [hot, setHot] = useState(-1), S = 420, k = Math.cos((at.lat * Math.PI) / 180) * 111_320, R = 340, X = (p: [number, number]) => S / 2 + (((p[0] - at.lon) * k) / R) * (S / 2), Y = (p: [number, number]) => S / 2 - (((p[1] - at.lat) * 111_132) / R) * (S / 2), d = (l: [number, number][]) => l.map((p, i) => `${i ? "L" : "M"}${X(p).toFixed(1)} ${Y(p).toFixed(1)}`).join(""), big = new Set(["trunk", "primary", "secondary", "tertiary"]);
  return (
    <svg viewBox={`0 0 ${S} ${S}`} role="group" aria-label={label} className="aspect-square w-full rounded-lg bg-sunk">
      {near.map((s) => <path key={s.id} d={d(s.line)} fill="none" stroke="var(--line2)" strokeWidth={big.has(s.cls) ? 9 : 5} strokeLinecap="round" />)}
      {near.filter((s) => s.id === hot || s.id === picked).map((s) => <path key={s.id} d={d(s.line)} fill="none" stroke={s.id === picked ? "var(--color-emerald)" : "var(--ink3)"} strokeWidth={big.has(s.cls) ? 11 : 8} strokeLinecap="round" />)}
      <circle cx={S / 2} cy={S / 2} r="8" fill="var(--color-ocean)" stroke="var(--panel)" strokeWidth="3" />
      {near.map((s) => <path key={s.id} d={d(s.line)} fill="none" stroke="transparent" strokeWidth="18" className="cursor-pointer" onPointerEnter={() => setHot(s.id)} onPointerLeave={() => setHot(-1)} onClick={() => onPick(s.id)}><title>{s.name || s.cls}</title></path>)}
    </svg>
  );
}

function Question({ q, v, lang, onChange }: { q: Item; v: Answers[string]; lang: "en" | "az"; onChange: (v: Answers[string]) => void }) {
  const text = pick([q.en, q.az], lang), id = `q-${q.id}`;
  if (q.type === "number") return <div><label htmlFor={id} className="block text-[14.5px] leading-snug">{text}</label><input id={id} type="number" inputMode="numeric" min={q.min} max={q.max} className="field num mt-2 !w-32" value={typeof v === "number" ? v : ""} onChange={(e) => { const x = e.target.value === "" ? undefined : Math.max(q.min ?? 0, Math.min(q.max ?? 1e6, Number(e.target.value))); onChange(x); }} /></div>;
  const multi = q.type === "multi", on = (x: string) => (multi ? Array.isArray(v) && v.includes(x) : v === x);
  return (
    <div role={multi ? "group" : "radiogroup"} aria-labelledby={id}><div id={id} className="text-[14.5px] leading-snug">{text}</div>
      <div className="mt-2 flex flex-wrap gap-1.5">{q.options!.map(([val, en, az]) => <button key={val} type="button" role={multi ? "checkbox" : "radio"} aria-checked={on(val)} onClick={() => onChange(multi ? (on(val) ? (v as string[]).filter((x) => x !== val) : [...((v as string[]) ?? []), val]) : on(val) ? undefined : val)} className={cx("min-h-10 rounded-lg border px-3 py-1.5 text-left text-[14px] leading-snug transition-colors", on(val) ? "border-accent bg-accent text-accent-ink" : "border-line2 hover:bg-sunk")}>{pick([en, az], lang)}</button>)}</div></div>
  );
}

function Result({ e, t, n, lang, onNext, msg }: { e: Entry; t: Tr; n: (v: number | null) => string; lang: "en" | "az"; onNext: () => void; msg: string }) {
  const P = compare(e.answers, e.digital), c = (v: Pair["verdict"]) => P.filter((p) => p.verdict === v).length, opt = (item: string, v: string | number) => { const o = ITEMS[item]?.options?.find((x) => x[0] === String(v)); return o ? pick([o[1], o[2]], lang) : String(v); }, yes: Record<string, string> = { yes: t("recorded", "qeyd olunub"), no: t("recorded as missing", "olmadığı qeyd olunub") };
  const field = (p: Pair) => (p.item === "limit" ? `${p.field} ${t("km/h", "km/saat")}` : p.item === "db" ? `${p.field} dB` : p.item === "count" ? t(`about ${n(p.field as number)} an hour`, `saatda təxminən ${n(p.field as number)}`) : opt(p.item, p.field));
  const map = (p: Pair) => (p.digital == null ? t("no record", "qeyd yoxdur") : p.item === "crossing" ? t(`nearest at ${metresText(p.digital as number, lang)}`, `ən yaxını ${metresText(p.digital as number, lang)}`) : p.item === "limit" ? `${p.digital} ${t("km/h", "km/saat")}${p.verdict === "new" ? t(", legal default", ", qanuni hədd") : ""}` : p.item === "db" ? t(`about ${p.digital} dB, model`, `təxminən ${p.digital} dB, model`) : p.item === "count" ? t(`${n(p.digital as number)}, assumed`, `${n(p.digital as number)}, fərz olunan`) : yes[String(p.digital)] ?? String(p.digital));
  const V = { agree: { s: t("agree", "uyğundur"), i: "check", c: "var(--measured)" }, differ: { s: t("differ", "fərqlidir"), i: "warn", c: "var(--community)" }, new: { s: t("new", "yenidir"), i: "plus", c: "var(--modelled)" }, context: { s: "", i: "info", c: "" } } as const;
  return (
    <div className="p-4 sm:p-6"><h3 className="text-[18px] font-semibold">{e.digital.street || classLabel(e.digital.cls, t)}</h3><p className="text-[13.5px] text-ink2">{day(e.date, lang)}{e.hour != null ? `, ${String(e.hour).padStart(2, "0")}:00` : ""} · {e.team}{e.school ? ` · ${e.school}` : ""}</p>
      <p className="mt-3 text-[15.5px] leading-relaxed">{P.length ? t(`Your team and the map agree on ${c("agree")} point${c("agree") === 1 ? "" : "s"} and differ on ${c("differ")}. ${c("new")} answer${c("new") === 1 ? " is" : "s are"} new: nobody had recorded ${c("new") === 1 ? "it" : "them"}.`, `Komandanız və xəritə ${c("agree")} məsələdə uyğundur, ${c("differ")} məsələdə fərqlidir. ${c("new")} cavab yenidir: əvvəl heç kim qeyd etməyib.`) : t("None of the answered questions has a counterpart in the map data.", "Cavab verilən sualların xəritədə qarşılığı yoxdur.")}</p>
      {P.length > 0 && <div className="scroll mt-4 overflow-x-auto"><table className="w-full min-w-[460px] text-[14px]"><thead className="text-[12.5px] text-ink3"><tr>{[t("Question", "Sual"), t("On the street", "Küçədə"), t("In the map", "Xəritədə"), ""].map((x, i) => <th key={i} className="pb-1.5 pr-3 text-left font-normal">{x}</th>)}</tr></thead><tbody>{P.map((p) => <tr key={p.item} className="border-t border-line align-top"><th scope="row" className="py-2 pr-3 text-left font-normal text-ink2">{short(p.item, t)}</th><td className="py-2 pr-3 font-medium">{field(p)}</td><td className="py-2 pr-3">{map(p)}</td><td className="whitespace-nowrap py-2"><span className="inline-flex items-center gap-1.5 font-medium" style={{ color: V[p.verdict].c }}><Icon name={V[p.verdict].i} size={16} />{V[p.verdict].s}</span></td></tr>)}</tbody></table></div>}
      {c("differ") + c("new") > 0 && <p className="mt-4 text-[14px] leading-snug text-ink2">{t("You can put what you saw into OpenStreetMap. The next data update will then use it for this site and for every other map.", "Gördüklərinizi OpenStreetMap-ə əlavə edə bilərsiniz. Növbəti yenilənmədə həm bu sayt, həm də bütün digər xəritələr onu istifadə edəcək.")} <a className="link" href={`https://www.openstreetmap.org/edit#map=19/${e.lat}/${e.lon}`} target="_blank" rel="noreferrer">{t("Open the editor", "Redaktoru aç")}</a></p>}
      {msg && <div className="mt-4"><Note icon="warn" tone="warn">{msg}</Note></div>}
      <div className="mt-5 flex flex-wrap gap-2"><button type="button" className="btn btn-main" onClick={onNext}>{t("Audit the next block", "Növbəti tini yoxla")}</button><button type="button" className="btn btn-line" onClick={() => go("map", { selection: { type: "block", id: e.block }, layers: { streets: true } })}><Icon name="map" size={18} />{t("Open this block on the map", "Bu tini xəritədə aç")}</button></div></div>
  );
}
