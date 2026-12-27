"use client";
import { useEffect, useId, useRef, useState } from "react";
import { find, DISTRICT_IDS, DISTRICT_NAME, type Hit } from "@/lib/search";
import { pick, useT } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { Icon } from "./icons";
import { cx } from "./kit";

export const KIND_ICON: Record<string, string> = { street: "steps", school: "school", park: "tree", metro: "traffic", place: "pin", university: "book", library: "book", rail: "bus" };

/** Search box with suggestions. Works on the device: nothing typed here is sent anywhere. */
export function PlaceField({ value, onPick, onClear, placeholder, label, kinds, autoFocus, lead, big }: { value: string; onPick: (h: Hit) => void; onClear?: () => void; placeholder: string; label: string; kinds?: string[]; autoFocus?: boolean; lead?: React.ReactNode; big?: boolean }) {
  const [q, setQ] = useState(value), [hits, setHits] = useState<Hit[]>([]), [open, setOpen] = useState(false), [at, setAt] = useState(0);
  const id = useId(), box = useRef<HTMLDivElement>(null), lang = useStore((s) => s.lang), t = useT();
  useEffect(() => setQ(value), [value]);
  useEffect(() => { let on = true; if (!open || q.trim().length < 2) { setHits([]); return; } find(q, { kinds, limit: 8 }).then((h) => { if (on) { setHits(h); setAt(0); } }).catch(() => {}); return () => { on = false; }; }, [q, open, kinds]);
  useEffect(() => { const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; addEventListener("pointerdown", f); return () => removeEventListener("pointerdown", f); }, []);
  const choose = (h: Hit) => { setQ(h.name); setOpen(false); onPick(h); };
  const kind: Record<string, string> = { street: t("Street", "Küçə"), school: t("School", "Məktəb"), park: t("Park", "Park"), metro: t("Metro", "Metro"), place: t("Area", "Ərazi"), university: t("University", "Universitet"), library: t("Library", "Kitabxana"), rail: t("Railway station", "Dəmiryol stansiyası") };
  return (
    <div ref={box} className="relative">
      <div className="relative flex items-center">
        {lead && <span className="pointer-events-none absolute left-3 grid place-items-center text-ink3">{lead}</span>}
        <input role="combobox" aria-expanded={open && hits.length > 0} aria-controls={id} aria-autocomplete="list" aria-label={label} aria-activedescendant={open && hits[at] ? `${id}-${at}` : undefined} autoFocus={autoFocus} autoComplete="off" spellCheck={false}
          className={cx("field", lead ? "!pl-10" : "", "!pr-10", big && "!h-12 !text-[17px]")} placeholder={placeholder} value={q}
          onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(hits.length - 1, a + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); } else if (e.key === "Enter" && hits[at]) { e.preventDefault(); choose(hits[at]); } else if (e.key === "Escape") setOpen(false); }} />
        {q && <button type="button" className="absolute right-1 grid h-8 w-8 place-items-center rounded-md text-ink3 hover:text-ink" aria-label={t("Clear", "Təmizlə")} onClick={() => { setQ(""); setHits([]); onClear?.(); }}><Icon name="close" size={17} /></button>}
      </div>
      {open && q.trim().length >= 2 && (
        <ul id={id} role="listbox" className="scroll absolute inset-x-0 top-[calc(100%+6px)] z-40 max-h-[340px] rounded-lg border border-line bg-panel py-1 shadow-float">
          {hits.length === 0 && <li className="px-3 py-2.5 text-[14px] text-ink3">{t("Nothing found. Try a street, a school number or a metro station.", "Heç nə tapılmadı. Küçə, məktəb nömrəsi və ya metro stansiyası yazın.")}</li>}
          {hits.map((h, i) => (
            <li key={i} id={`${id}-${i}`} role="option" aria-selected={i === at} onPointerEnter={() => setAt(i)} onPointerDown={(e) => { e.preventDefault(); choose(h); }} className={cx("flex cursor-pointer items-center gap-3 px-3 py-2", i === at && "bg-sunk")}>
              <Icon name={KIND_ICON[h.kind] ?? "pin"} size={18} className="shrink-0 text-ink3" />
              <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px]">{h.name}</span><span className="block truncate text-[12.5px] text-ink3">{kind[h.kind]}{h.district >= 0 && ` · ${pick(DISTRICT_NAME[DISTRICT_IDS[h.district]], lang)}`}{h.alt && h.alt !== h.name && lang === "en" ? ` · ${h.alt}` : ""}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
