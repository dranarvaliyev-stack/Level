"use client";
import { useId, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { useStore } from "@/state/store";
import { pick, useNum, useT, type Text } from "@/lib/i18n";
import { CESI, classify, confidenceLevel } from "@/engine/cesi";
import { scoreColour } from "@/map/ramps";
import { EVIDENCE, type Evidence } from "@/map/catalog";
import { className } from "@/lib/classes";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export function Switch({ on, onChange, label, id }: { on: boolean; onChange: (v: boolean) => void; label: string; id?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} id={id} onClick={() => onChange(!on)} className={cx("relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-200", on ? "bg-emerald" : "bg-line2")}>
      <span className={cx("absolute top-[3px] left-[3px] h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out", on && "translate-x-4")} />
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label, small }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; icon?: string }[]; label: string; small?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-sunk p-[3px]">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
          className={cx("flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-center leading-tight transition-colors", small ? "min-h-[30px] text-[13px]" : "min-h-[36px] text-[14px]", value === o.id ? "bg-raised font-semibold text-ink shadow-[0_1px_2px_rgb(0_0_0/0.12)]" : "text-ink2 hover:text-ink")}>
          {o.icon && <Icon name={o.icon} size={17} />}<span className="truncate">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Range({ value, min, max, step = 1, onChange, label, format }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; format?: (v: number) => string }) {
  const p = ((value - min) / (max - min)) * 100;
  return (
    <input type="range" aria-label={label} aria-valuetext={format?.(value)} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
      className="h-5 w-full cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-emerald [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-line2 [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-thumb]:mt-[-6px] [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-emerald [&::-webkit-slider-thumb]:shadow"
      style={{ ["--p" as string]: `${p}%`, backgroundImage: "linear-gradient(var(--color-emerald), var(--color-emerald)), linear-gradient(var(--line2), var(--line2))", backgroundSize: `${p}% 4px, 100% 4px`, backgroundPosition: "0 50%, 0 50%", backgroundRepeat: "no-repeat" }} />
  );
}

/** Index with its range: what the figure could be if the gaps were known. */
export function ScoreDial({ score, low, high, size = 92 }: { score: number | null; low?: number | null; high?: number | null; size?: number }) {
  const lang = useStore((s) => s.lang), n = useNum(), t = useT();
  const r = 40, C = Math.PI * 1.5 * r, at = (v: number) => (v / 100) * C, col = scoreColour(score);
  const arc = "M 21.7 78.3 A 40 40 0 1 1 78.3 78.3";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={score == null ? t("Assessment unavailable", "Qiymətləndirmə mümkün deyil") : `${n(score)} / 100, ${className(classify(score), lang)}`}>
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <path d={arc} fill="none" stroke="var(--line)" strokeWidth="8" strokeLinecap="round" />
        {score != null && low != null && high != null && <path d={arc} fill="none" stroke={col} strokeOpacity="0.3" strokeWidth="8" strokeDasharray={`${at(high - low)} 400`} strokeDashoffset={-at(low)} />}
        {score != null && <path d={arc} fill="none" stroke={col} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${at(score)} 400`} style={{ transition: "stroke-dasharray 0.6s var(--ease-out)" }} />}
      </svg>
      <div className="absolute inset-0 grid place-items-center pb-1"><span className="num text-[30px] font-semibold leading-none tracking-tight" style={{ fontSize: size * 0.33 }}>{score == null ? "–" : n(score)}</span></div>
    </div>
  );
}

export function EvidenceTag({ kind }: { kind: Evidence | "unknown" }) {
  const lang = useStore((s) => s.lang);
  return <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium" style={{ color: `var(--${kind === "mapped" ? "modelled" : kind})` }}><EvidenceGlyph kind={kind} />{pick(EVIDENCE[kind], lang)}</span>;
}
/** Different shapes, so the kind of evidence does not depend on colour. */
export function EvidenceGlyph({ kind }: { kind: Evidence | "unknown" }) {
  const c = "currentColor";
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      {kind === "measured" ? <circle cx="6" cy="6" r="5" fill={c} /> : kind === "mapped" ? <path d="M6 1 11 6 6 11 1 6Z" fill={c} /> : kind === "modelled" ? <><circle cx="6" cy="6" r="4.300" fill="none" stroke={c} strokeWidth="1.500" /><path d="M6 1.700a4.300 4.300 0 0 1 0 8.600Z" fill={c} /></> : kind === "community" ? <rect x="1.500" y="1.500" width="9" height="9" rx="2" fill={c} /> : <circle cx="6" cy="6" r="4.300" fill="none" stroke={c} strokeWidth="1.500" strokeDasharray="2 1.700" />}
    </svg>
  );
}

export function Reliability({ value }: { value: number }) {
  const t = useT();
  const word = [t("Very low", "Çox aşağı"), t("Low", "Aşağı"), t("Medium", "Orta"), t("High", "Yüksək"), t("Very high", "Çox yüksək")][value - 1];
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink2" title={t("Data reliability", "Məlumatın etibarlılığı")}>
      <span className="flex items-end gap-[2px]" aria-hidden="true">{[1, 2, 3, 4, 5].map((i) => <span key={i} className="w-[3px] rounded-sm" style={{ height: 4 + i * 1.8, background: i <= value ? "var(--color-emerald)" : "var(--line2)" }} />)}</span>
      {word}
    </span>
  );
}

export function ConfidenceNote({ value }: { value: number }) {
  const t = useT(), n = useNum(), l = confidenceLevel(value);
  return <span>{t("Confidence", "Etibarlılıq")}: <b className="font-semibold">{l === "high" ? t("high", "yüksək") : l === "medium" ? t("medium", "orta") : t("low", "aşağı")}</b> <span className="num text-ink3">({n(value)}%)</span></span>;
}

const IND_ICON: Record<string, string> = { road: "traffic", air: "air", walk: "steps", green: "tree", noise: "noise", light: "lamp", heat: "heat", clean: "cone" };
export const indicatorIcon = (id: string) => IND_ICON[id] ?? "info";
export const useIndicatorName = () => { const lang = useStore((s) => s.lang); return (id: string) => { const i = CESI.indicators.find((x) => x.id === id); return i ? pick([i.en, i.az], lang) : id; }; };

/** One indicator as a labelled bar. Unknown is drawn as an empty, dashed track. */
export function IndicatorBar({ id, value, note, compare }: { id: string; value: number | null | undefined; note?: ReactNode; compare?: number | null }) {
  const name = useIndicatorName(), n = useNum(), t = useT();
  const w = CESI.indicators.find((i) => i.id === id)?.weight;
  return (
    <div className="py-[7px]">
      <div className="flex items-baseline gap-2">
        <Icon name={indicatorIcon(id)} size={17} className="relative top-[3px] shrink-0 text-ink3" />
        <span className="min-w-0 flex-1 text-[14px]">{name(id)} <span className="num text-[12.5px] text-ink3">{w}%</span></span>
        <span className={cx("num text-[14px]", value == null ? "text-ink3" : "font-semibold")}>{value == null ? t("unknown", "naməlum") : n(value)}</span>
      </div>
      <div className="relative mt-1.5 ml-[25px] h-[6px]">
        {value == null ? <div className="h-full rounded-full border border-dashed border-line2" /> : <><div className="h-full rounded-full bg-line" /><div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out" style={{ width: `${Math.max(2, value)}%`, background: scoreColour(value) }} /></>}
        {compare != null && <span className="absolute -top-[2px] h-[10px] w-[2px] bg-ink" style={{ left: `${compare}%` }} />}
      </div>
      {note && <div className="ml-[25px] mt-1 text-[13px] leading-snug text-ink2">{note}</div>}
    </div>
  );
}

export function Fold({ title, children, open: o = false, count }: { title: ReactNode; children: ReactNode; open?: boolean; count?: ReactNode }) {
  const [open, set] = useState(o), id = useId();
  return (
    <section className="border-t border-line">
      <h3><button type="button" aria-expanded={open} aria-controls={id} onClick={() => set(!open)} className="flex w-full items-center gap-2 py-3 text-left text-[15px] font-semibold"><span className="flex-1">{title}</span>{count != null && <span className="num text-[13px] font-normal text-ink3">{count}</span>}<Icon name="down" size={18} className={cx("text-ink3 transition-transform duration-200", open && "rotate-180")} /></button></h3>
      <div id={id} hidden={!open} className="pb-4">{children}</div>
    </section>
  );
}

export function Stat({ value, unit, label, tone }: { value: ReactNode; unit?: string; label: ReactNode; tone?: string }) {
  return <div className="min-w-0"><div className="num text-[24px] font-semibold leading-tight tracking-tight" style={tone ? { color: tone } : undefined}>{value}{unit && <span className="ml-1 text-[14px] font-medium text-ink2">{unit}</span>}</div><div className="text-[13px] leading-snug text-ink2">{label}</div></div>;
}
export function Note({ children, icon = "info", tone }: { children: ReactNode; icon?: string; tone?: "warn" }) {
  return <div className={cx("flex gap-2.5 rounded-lg px-3 py-2.5 text-[13.5px] leading-snug", tone === "warn" ? "bg-[color-mix(in_oklab,var(--color-warn)_18%,var(--panel))]" : "bg-sunk text-ink2")}><Icon name={icon} size={17} className="mt-[1px] shrink-0" /><div className="min-w-0">{children}</div></div>;
}
export function Spinner({ label }: { label: string }) {
  return <div className="flex items-center gap-3 py-6 text-[14px] text-ink2" role="status"><span className="h-4 w-4 animate-spin rounded-full border-2 border-line2 border-t-emerald" />{label}</div>;
}
export const T2 = ({ t: x }: { t: Text }) => { const lang = useStore((s) => s.lang); return <>{pick(x, lang)}</>; };
export function Empty({ children }: { children: ReactNode }) { return <p className="py-6 text-center text-[14px] text-ink3">{children}</p>; }
