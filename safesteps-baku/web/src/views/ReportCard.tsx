"use client";
import { useState } from "react";
import { useStore } from "@/state/store";
import { day, pick, useT } from "@/lib/i18n";
import { CATEGORY, STATUS, STATUSES, type Status } from "@/lib/categories";
import { useReports, type Report } from "@/lib/reports";
import { Icon } from "@/ui/icons";
import { cx, Empty, Note } from "@/ui/kit";
import { DEMO_REPORTS } from "@/lib/demo";

export const useReport = (id: string): Report | undefined => useReports((s) => s.items).find((r) => r.id === id) ?? DEMO_REPORTS.find((r) => r.id === id);

export function StatusPill({ s }: { s: Status }) { const lang = useStore((x) => x.lang); return <span className="inline-flex items-center gap-1.5 text-[13px] font-medium"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS[s].colour }} />{pick(STATUS[s].name, lang)}</span>; }

export function ReportCard({ id }: { id: string }) {
  const r = useReport(id), lang = useStore((s) => s.lang), t = useT(), { confirm, remove } = useReports(), [msg, setMsg] = useState("");
  if (!r) return <Empty>{t("This report is no longer public.", "Bu müraciət artıq açıq deyil.")}</Empty>;
  const c = CATEGORY[r.category], at = STATUSES.indexOf(r.status);
  let seen: string[] = []; try { seen = JSON.parse(localStorage.getItem("safesteps.confirmed") ?? "[]"); } catch { /* no storage */ }
  return (
    <article>
      <div className="flex items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-sunk"><Icon name={c?.icon ?? "flag"} /></span><div className="min-w-0"><h2 className="text-[18px] font-semibold leading-tight">{c ? pick(c.name, lang) : r.category}</h2><StatusPill s={r.status} /></div></div>
      {r.demo && <div className="mt-3"><Note tone="warn" icon="warn">{t("Demonstration report. It was invented to show how this page works.", "Nümayiş müraciəti. Bu səhifənin necə işlədiyini göstərmək üçün uydurulub.")}</Note></div>}
      {r.local && <div className="mt-3"><Note icon="lock">{t("Stored only in this browser. Nobody else can see it.", "Yalnız bu brauzerdə saxlanılıb. Başqa heç kim görmür.")}</Note></div>}
      {r.photo && <img src={r.photo} alt={t("Photo of the hazard, people and number plates blurred", "Təhlükənin şəkli, insanlar və nömrələr bulanıqlaşdırılıb")} className="mt-4 w-full rounded-lg" />}
      {r.note && <p className="mt-4 text-[15px] leading-relaxed">{r.note}</p>}
      <p className="mt-2 text-[13.5px] text-ink2">{[r.street, day(r.created.slice(0, 10), lang)].filter(Boolean).join(" · ")}</p>
      <ol className="mt-5">{STATUSES.map((s, i) => { const h = r.history.find((x) => x.status === s), done = i <= at && (h || i === at || s !== "referred"); return (
        <li key={s} className="relative flex gap-3 pb-4 last:pb-0">{i < STATUSES.length - 1 && <span className={cx("absolute left-[7px] top-4 h-full w-[2px]", i < at ? "bg-emerald" : "bg-line")} />}<span className={cx("relative mt-1 h-4 w-4 shrink-0 rounded-full border-2", done ? "border-emerald bg-emerald" : "border-line2 bg-panel")} /><div className="min-w-0"><div className={cx("text-[14px]", i === at ? "font-semibold" : done ? "" : "text-ink3")}>{pick(STATUS[s].name, lang)}</div>{h && <div className="text-[13px] text-ink2">{day(h.at.slice(0, 10), lang)}{h.note ? ` · ${h.note}` : ""}</div>}{i === at && <div className="text-[13px] text-ink3">{pick(STATUS[s].what, lang)}</div>}</div></li>); })}</ol>
      {!r.demo && <div className="mt-5 flex gap-2">
        {r.status !== "resolved" && <button type="button" className="btn btn-line flex-1" disabled={seen.includes(r.id)} onClick={async () => { try { await confirm(r.id); localStorage.setItem("safesteps.confirmed", JSON.stringify([...seen, r.id])); setMsg(t("Thank you. Your confirmation is counted.", "Təşəkkürlər. Təsdiqiniz sayıldı.")); } catch (e) { setMsg(String((e as Error).message)); } }}><Icon name="eye" size={18} />{t("I have seen it too", "Mən də görmüşəm")}{r.confirmations > 0 && <span className="num text-ink3">{r.confirmations}</span>}</button>}
        {r.local && <button type="button" className="btn btn-line" onClick={() => { remove(r.id); useStore.getState().set({ selection: null }); }}><Icon name="bin" size={18} />{t("Delete", "Sil")}</button>}
      </div>}
      {msg && <p role="status" className="mt-3 text-[13.5px] text-ink2">{msg}</p>}
    </article>
  );
}
