"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import { useT } from "@/lib/i18n";
import { ASSISTANT_W, useWide } from "./Dock";
import { cx } from "./kit";

export interface Section { id: string; name: string }
/** A page that covers the map: contents at the side on wide screens, a row of links above on narrow ones. */
export function Page({ title, lead, sections, children, tools }: { title: ReactNode; lead?: ReactNode; sections: Section[]; children: ReactNode; tools?: ReactNode }) {
  const t = useT(), wide = useWide(1000), side = useWide(1120), assistant = useStore((s) => s.assistant), box = useRef<HTMLDivElement>(null), row = useRef<HTMLElement>(null), [at, setAt] = useState(sections[0]?.id);
  useEffect(() => {
    const root = box.current; if (!root) return;
    const f = () => { const y = root.getBoundingClientRect().top + 140; let cur = sections[0]?.id; for (const s of sections) { const e = document.getElementById(s.id); if (e && e.getBoundingClientRect().top <= y) cur = s.id; } if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) cur = sections[sections.length - 1]?.id; setAt(cur); };
    f(); root.addEventListener("scroll", f, { passive: true }); return () => root.removeEventListener("scroll", f);
  }, [sections]);
  // on narrow screens the row of links follows the reader
  useEffect(() => { if (side) return; const e = row.current?.querySelector<HTMLElement>('[aria-current="true"]'); if (e && row.current) row.current.scrollTo({ left: e.offsetLeft - 16, behavior: "smooth" }); }, [at, side]);
  const link = (s: Section) => <a key={s.id} href={`#${s.id}`} aria-current={at === s.id ? "true" : undefined} onClick={(e) => { e.preventDefault(); document.getElementById(s.id)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); }} className={side ? cx("block border-l-2 py-1.5 pl-3 text-[14px] leading-snug transition-colors", at === s.id ? "border-emerald font-semibold text-ink" : "border-line text-ink2 hover:text-ink") : cx("shrink-0 rounded-md px-2.5 py-1.5 text-[13.5px]", at === s.id ? "bg-tint font-semibold" : "text-ink2")}>{s.name}</a>;
  return (
    <div ref={box} className="scroll absolute bottom-0 left-0 top-14 z-20 bg-bg" style={{ right: assistant && wide ? ASSISTANT_W : 0 }}>
      <div className={cx("mx-auto max-w-[1180px] px-4 pb-20 sm:px-6", side && "grid grid-cols-[190px_minmax(0,1fr)] gap-x-12")}>
        {side ? <nav aria-label={t("On this page", "Bu səhifədə")} className="sticky top-0 self-start pt-12">{sections.map(link)}</nav> : <nav ref={row} aria-label={t("On this page", "Bu səhifədə")} className="sticky top-0 z-10 -mx-4 flex gap-1 overflow-x-auto border-b border-line bg-bg px-4 py-2 [scrollbar-width:none] sm:-mx-6 sm:px-6">{sections.map(link)}</nav>}
        <div className="min-w-0"><header className="pt-8 sm:pt-11"><h1 className="max-w-[24ch] text-[30px] font-semibold leading-[1.12] tracking-[-0.025em] sm:text-[38px]">{title}</h1>{lead && <div className="mt-3 max-w-[66ch] text-[16.5px] leading-relaxed text-ink2">{lead}</div>}{tools}</header>{children}</div>
      </div>
    </div>
  );
}
/** One part of a page: what was found first, then the evidence. */
export function Part({ id, title, finding, children }: { id: string; title: string; finding?: ReactNode; children: ReactNode }) {
  return <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-14 border-t border-line pt-8 mt-12"><h2 id={`${id}-h`} className="text-[23px] font-semibold leading-tight tracking-[-0.02em]">{title}</h2>{finding && <div className="mt-2 max-w-[68ch] text-[15.5px] leading-relaxed text-ink2">{finding}</div>}<div className="mt-7">{children}</div></section>;
}
