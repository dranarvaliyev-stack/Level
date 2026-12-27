"use client";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { useStore, type View as Page } from "@/state/store";
import { engine } from "@/engine/client";
import { useSchools } from "@/lib/school";
import { useT } from "@/lib/i18n";
import { go } from "@/lib/nav";
import { bus, boundsOf } from "@/map/bus";
import { Bars, Changes } from "@/ui/charts";
import { DayChart } from "@/ui/DayChart";
import { ASSISTANT_W, useWide } from "@/ui/Dock";
import { Icon } from "@/ui/icons";
import { cx, EvidenceTag } from "@/ui/kit";
import { answer, detectMode, forget, type Mode } from "./model";
import type { Evidence, Result, View } from "./tools";

interface Msg { id: number; q: string; text: string; results: Result[]; via?: Mode; note?: string; state: "busy" | "done" | "error"; step?: string }
const useChat = create<{ msgs: Msg[]; next: number }>(() => ({ msgs: [], next: 1 }));
const DOCKED: Page[] = ["map", "routes", "schools", "reimagine", "report"];

/** Put an answer on the map. Pages that cover the map give way to it. */
function show(r: Result) {
  if (!r.map) return;
  const s = useStore.getState(), highlight = { geojson: r.map };
  if (DOCKED.includes(s.view)) s.set({ highlight }); else go("map", { highlight, layers: {} });
  const b = boundsOf(r.map); if (b) setTimeout(() => bus.fit(b, { maxZoom: 16.2, duration: 1300 }), DOCKED.includes(s.view) ? 0 : 60);
}

export default function Assistant() {
  const t = useT(), { lang, selection, set, panelOpen } = useStore(), { msgs } = useChat(), wide = useWide(1000), schools = useSchools();
  const [q, setQ] = useState(""), [mode, setMode] = useState<Mode | null>(null), [street, setStreet] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null), stop = useRef<AbortController | null>(null), busy = msgs.some((m) => m.state === "busy");
  const school = selection?.type === "school" ? schools?.[selection.index]?.name ?? null : null;

  useEffect(() => { detectMode().then(setMode); if (matchMedia("(hover: hover)").matches) box.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { let on = true; setStreet(null); if (selection?.type === "block") engine().then((e) => e.block(selection.id)).then((b) => { if (on) setStreet(b.name || null); }).catch(() => {}); return () => { on = false; }; }, [selection]);
  useEffect(() => { // the map keeps its centre between the panels
    bus.padding = { ...bus.padding, right: wide ? ASSISTANT_W : 0, ...(wide ? {} : { bottom: innerHeight * 0.62 }) };
    if (wide && innerWidth < 1240 && panelOpen) set({ panelOpen: false });
    return () => { bus.padding = { ...bus.padding, right: 0, ...(wide ? {} : { bottom: 0 }) }; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide]);
  // a finished answer is read from its first line, a running one is followed to its end
  useEffect(() => { const m = msgs[msgs.length - 1]; if (!m) return; if (m.state === "busy") end.current?.scrollIntoView({ block: "end" }); else document.getElementById(`msg-${m.id}`)?.scrollIntoView({ block: "start" }); }, [msgs]);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === "Escape" && !(e.target as HTMLElement).closest("[role=listbox]")) set({ assistant: false }); }; addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, [set]);

  const ask = async (text: string) => {
    const question = text.trim().slice(0, 500); if (!question || busy) return;
    const id = useChat.getState().next, put = (p: Partial<Msg>) => useChat.setState((s) => ({ msgs: s.msgs.map((m) => (m.id === id ? { ...m, ...p } : m)) }));
    useChat.setState((s) => ({ next: id + 1, msgs: [...s.msgs, { id, q: question, text: "", results: [], state: "busy" }] })); setQ(""); if (box.current) box.current.style.height = "44px";
    const c = new AbortController(); stop.current = c;
    try {
      const a = await answer(question, lang, { school, street }, { signal: c.signal, onText: (x) => put({ text: x }), onTool: (n) => put({ step: n }) });
      put({ text: a.text, results: a.results, via: a.via, note: a.note, state: "done" });
      detectMode().then(setMode);
      const last = [...a.results].reverse().find((r) => r.map); if (last) show(last);
    } catch (e) { put(c.signal.aborted ? { state: "done", note: t("Stopped.", "Dayandırıldı.") } : { state: "error", text: t("The answer could not be calculated. Check the connection and try again.", "Cavab hesablanmadı. Bağlantını yoxlayıb yenidən cəhd edin."), note: String((e as Error).message ?? "") }); }
  };
  const ideas = msgs.length ? follow(msgs[msgs.length - 1], t) : school ? [t("What would help most around this school?", "Bu məktəbin ətrafında ən çox nə kömək edər?"), t("Which parks are within a 15-minute walk of here?", "Buradan 15 dəqiqəlik məsafədə hansı parklar var?"), t("What if we close this street to cars at school hours?", "Bu küçə dərs saatlarında avtomobilsiz olsaydı, nə olar?")] : START.map((x) => t(...x));

  return (
    <aside aria-label="Baku Green Guardian" className={cx("rise absolute z-[25] flex flex-col bg-panel", wide ? "bottom-0 right-0 top-14 border-l border-line" : "inset-x-0 bottom-0 h-[62dvh] rounded-t-2xl border-t border-line shadow-float")} style={wide ? { width: ASSISTANT_W } : undefined}>
      <header className="flex items-start gap-3 border-b border-line px-4 pb-3 pt-3.5">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-forest text-mint"><Icon name="leaf" size={21} /></span>
        <div className="min-w-0 flex-1"><h2 className="text-[17px] font-semibold leading-tight">Baku Green Guardian</h2>
          <p className="mt-0.5 text-[12.5px] leading-snug text-ink3">{mode === "local" ? t("Calculated from this site's data. No language model is connected.", "Bu saytın məlumatından hesablanır. Dil modeli qoşulmayıb.") : mode ? t("Written by Claude, from this site's data only.", "Claude yazır, yalnız bu saytın məlumatı ilə.") : " "}</p></div>
        {msgs.length > 0 && <button type="button" className="icon-btn -mr-1 -mt-1" onClick={() => { stop.current?.abort(); useChat.setState({ msgs: [] }); forget(); set({ highlight: null }); }} aria-label={t("New conversation", "Yeni söhbət")} title={t("New conversation", "Yeni söhbət")}><Icon name="undo" /></button>}
        <button type="button" className="icon-btn -mr-2 -mt-1" onClick={() => set({ assistant: false })} aria-label={t("Close", "Bağla")}><Icon name="close" /></button>
      </header>
      <div className="scroll min-h-0 flex-1 px-4 py-4" role="log" aria-live="polite" aria-busy={busy}>
        {!msgs.length && <p className="text-[14.5px] leading-relaxed text-ink2">{t("Ask about streets, schools, parks, air or a walking route. Answers come with the places on the map and say what is measured, modelled, reported by people, or not known.", "Küçə, məktəb, park, hava və ya piyada yolu haqqında soruşun. Cavab yerləri xəritədə göstərir və nəyin ölçüldüyünü, modelləşdirildiyini, insanların bildirdiyini və ya naməlum olduğunu deyir.")}</p>}
        <ol className="space-y-6">{msgs.map((m) => (
          <li key={m.id} id={`msg-${m.id}`} className="scroll-mt-3">
            <p className="ml-auto w-fit max-w-[88%] rounded-xl rounded-br-sm bg-tint px-3.5 py-2 text-[14.5px] leading-snug">{m.q}</p>
            {m.text ? <div className="mt-3 space-y-2.5 text-[15px] leading-relaxed">{m.text.split(/\n{2,}/).filter((x) => x.trim()).map((x, i) => <p key={i}>{x}</p>)}</div> : m.state === "busy" && <p className="mt-3 flex items-center gap-2.5 text-[14px] text-ink2" role="status"><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line2 border-t-emerald" />{step(m.step, t)}</p>}
            {m.state !== "busy" && m.results.map((r, i) => <Card key={i} r={r} />)}
            {m.note && <p className="mt-2 text-[12.5px] leading-snug text-ink3">{m.note}</p>}
          </li>))}</ol>
        {!busy && <div className={cx("flex flex-col items-start gap-1.5", msgs.length ? "mt-5" : "mt-4")}>{ideas.map((x) => <button key={x} type="button" onClick={() => ask(x)} className="rounded-lg border border-line2 px-3 py-2 text-left text-[14px] leading-snug transition-colors hover:bg-sunk">{x}</button>)}</div>}
        <div ref={end} />
      </div>
      <form className="border-t border-line px-3 pb-3 pt-2.5" onSubmit={(e) => { e.preventDefault(); if (busy) stop.current?.abort(); else ask(q); }}>
        <div className="flex items-end gap-2"><textarea ref={box} rows={1} value={q} maxLength={500} aria-label={t("Your question", "Sualınız")} placeholder={t("Ask a question", "Sual verin")} className="field scroll max-h-28 min-h-[44px] flex-1 resize-none !py-[11px]" onChange={(e) => { setQ(e.target.value); e.target.style.height = "44px"; e.target.style.height = `${Math.min(112, e.target.scrollHeight + 2)}px`; }} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(q); } }} />
          <button type="submit" disabled={!busy && !q.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-accent text-accent-ink transition-opacity disabled:opacity-40" aria-label={busy ? t("Stop", "Dayandır") : t("Send", "Göndər")}><Icon name={busy ? "pause" : "send"} /></button></div>
        <p className="mt-1.5 px-1 text-[12px] leading-snug text-ink3">{t("Please do not type a child's name or address.", "Uşağın adını və ünvanını yazmayın.")} {mode && mode !== "local" && t("Questions go to Anthropic to be answered.", "Suallar cavab üçün Anthropic-ə göndərilir.")}</p>
      </form>
    </aside>
  );
}

function Card({ r }: { r: Result }) {
  const t = useT(), [open, setOpen] = useState(false), kinds = [...new Set(r.evidence.map((e: Evidence) => e.kind))];
  return (
    <div className="mt-3.5">
      {r.views.map((v, i) => <figure key={i} className="rounded-lg border border-line px-3.5 pb-3.5 pt-3"><figcaption className="mb-2 text-[13px] font-semibold">{v.title}</figcaption><Chart v={v} /></figure>)}
      {kinds.length > 0 && <div className="mt-2.5"><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded text-left"><span className="text-[12.5px] text-ink3">{t("Rests on", "Əsası")}</span>{kinds.map((k) => <EvidenceTag key={k} kind={k} />)}<Icon name="down" size={15} className={cx("text-ink3 transition-transform", open && "rotate-180")} /></button>
        {open && <ul className="mt-2 space-y-1.5 border-l-2 border-line pl-3 text-[13px] leading-snug text-ink2">{r.evidence.map((e, i) => <li key={i}>{e.text}</li>)}</ul>}</div>}
      {(r.map || r.actions.length > 0) && <div className="mt-3 flex flex-wrap gap-1.5">{r.map && <button type="button" className="btn btn-line !min-h-9 !px-3 !text-[13.5px]" onClick={() => show(r)}><Icon name="target" size={16} />{t("Show on the map", "Xəritədə göstər")}</button>}{r.actions.map((a) => <button key={a.label} type="button" className="btn btn-line !min-h-9 max-w-full !px-3 !text-[13.5px]" onClick={a.run}><Icon name={a.icon} size={16} className="shrink-0" /><span className="truncate">{a.label}</span></button>)}</div>}
    </div>
  );
}

function Chart({ v }: { v: View }) {
  if (v.kind === "bars") return <Bars rows={v.rows} max={v.max} numbered={v.rows.length > 1} />;
  if (v.kind === "hours") return <DayChart hourly={v.values} />;
  if (v.kind === "change") return <Changes before={v.before} after={v.after} rows={v.rows} />;
  return <div className="scroll -mx-1 overflow-x-auto px-1"><table className="w-full text-[13px]"><thead><tr><th />{v.cols.map((c) => <th key={c.label} scope="col" className="px-1 pb-1.5 text-right align-bottom text-[12.5px] font-semibold"><span className="mb-1 ml-auto block h-[4px] w-6 rounded-full" style={{ background: c.colour }} />{c.label}</th>)}</tr></thead><tbody>{v.rows.map((r) => <tr key={r.label} className="border-t border-line"><th scope="row" className="py-1.5 pr-1 text-left font-normal text-ink2">{r.label}</th>{r.cells.map((c, i) => <td key={i} className="num px-1 py-1.5 text-right">{c}</td>)}</tr>)}</tbody></table></div>;
}

type Tr = ReturnType<typeof useT>;
const step = (n: string | undefined, t: Tr) => (n === "compare_routes" ? t("Comparing four ways", "Dörd yol müqayisə olunur") : n === "simulate" ? t("Trying the change", "Dəyişiklik sınanır") : n?.startsWith("rank") || n === "priorities" ? t("Ranking the streets of Baku", "Bakının küçələri sıralanır") : n ? t("Reading the data", "Məlumat oxunur") : t("Thinking", "Düşünür"));
const START: [string, string][] = [
  ["Which neighbourhoods are best for children?", "Uşaqlar üçün hansı rayonlar ən yaxşıdır?"], ["Where are more pedestrian crossings needed?", "Harada daha çox piyada keçidi lazımdır?"], ["Which streets lack trees?", "Hansı küçələrdə ağac azdır?"],
  ["Find the route with the lowest pollution from 28 May to School 44", "28 May-dan 44 saylı məktəbə ən təmiz hava ilə marşrut"], ["What would happen if 100 trees were planted along Nizami Street?", "Nizami küçəsində 100 ağac əksək nə olar?"], ["Which environmental problems should be prioritised?", "Hansı ekoloji problemlər prioritet olmalıdır?"],
];
/** What people tend to want next, by what they have just seen. */
function follow(m: Msg, t: Tr): string[] {
  if (m.state === "busy") return []; const a = m.results[0]?.data as any; if (!a) return START.slice(0, 3).map((x) => t(...x));
  if (a.routes) return [t("Which parks are within a 15-minute walk of here?", "Buradan 15 dəqiqəlik məsafədə hansı parklar var?"), t("When is the air cleanest?", "Hava nə vaxt ən təmizdir?")].slice(1).concat(t("How reliable is this data?", "Bu məlumat nə qədər etibarlıdır?"));
  if (a.hypothetical) return [t(`What if we lower the speed limit to 30 km/h on ${a.place}?`, `${a.place} üzərində sürət həddini 30 km/saat etsək, nə olar?`), t("Where should we plant trees first?", "Ağacı ilk harada əkməliyik?")];
  if (a.schools) return [t(`How are the surroundings of ${a.schools[0]?.school}?`, `${a.schools[0]?.school} ətrafı necədir?`), t("Where are more pedestrian crossings needed?", "Harada daha çox piyada keçidi lazımdır?")];
  if (a.districts) return [t("Which schools need urgent improvements?", "Hansı məktəblərin ətrafı təcili yaxşılaşdırılmalıdır?"), t("How reliable is this data?", "Bu məlumat nə qədər etibarlıdır?")];
  return [t("Which schools need urgent improvements?", "Hansı məktəblərin ətrafı təcili yaxşılaşdırılmalıdır?"), t("When is the air cleanest?", "Hava nə vaxt ən təmizdir?"), t("How reliable is this data?", "Bu məlumat nə qədər etibarlıdır?")];
}
