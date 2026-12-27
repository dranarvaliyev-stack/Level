"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { saveFile } from "@/lib/download";
import { useNum, useT } from "@/lib/i18n";
import type { Evidence } from "@/map/catalog";
import { scoreColour } from "@/map/ramps";
import { cx, EvidenceTag, useIndicatorName } from "./kit";

export interface BarRow { label: ReactNode; value: number; text?: string; colour?: string; onClick?: () => void; note?: string }
/** Horizontal bars with the name above and the value at the end: reads well with long street names and on a phone. */
export function Bars({ rows, max, numbered, dense, mark }: { rows: BarRow[]; max?: number; numbered?: boolean; dense?: boolean; mark?: { value: number; label: string } }) {
  const n = useNum(), top = max ?? Math.max(...rows.map((r) => r.value), 0.0001) * 1.02;
  return (
    <div>
      <ul className={dense ? "space-y-1.5" : "space-y-2.5"}>{rows.map((r, i) => {
        const body = <><span className="flex items-baseline gap-2 text-[13.5px]">{numbered && <span className="num w-4 shrink-0 text-right text-[12.5px] text-ink3">{i + 1}</span>}<span className="min-w-0 flex-1 truncate">{r.label}</span><span className="num shrink-0 font-semibold">{r.text ?? n(r.value)}</span></span>
          <span className={cx("relative mt-1 block h-[7px]", numbered && "ml-6")}><span className="absolute inset-0 rounded-full bg-line" /><span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out" style={{ width: `${Math.max(1.5, Math.min(100, (r.value / top) * 100))}%`, background: r.colour ?? "var(--color-ocean)" }} />{mark && <span className="absolute -top-[3px] h-[13px] w-[2px] bg-ink" style={{ left: `${Math.min(100, (mark.value / top) * 100)}%` }} />}</span></>;
        return <li key={i} title={r.note}>{r.onClick ? <button type="button" className="block w-full rounded text-left hover:bg-sunk" onClick={r.onClick}>{body}</button> : body}</li>;
      })}</ul>
      {mark && <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-ink3"><span className="h-3 w-[2px] bg-ink" />{mark.label}</p>}
    </div>
  );
}

/** Two values per indicator, before and after, as an arrow from one to the other. */
export function Changes({ before, after, rows }: { before: number | null; after: number | null; rows: { id: string; before: number | null; after: number | null }[] }) {
  const n = useNum(), t = useT(), name = useIndicatorName(), all = [{ id: "", before, after }, ...rows];
  return (
    <table className="w-full text-[13.5px]"><thead className="text-[12.5px] text-ink3"><tr><th className="sr-only">{t("Indicator", "Göstərici")}</th><th scope="col" className="pb-1 text-right font-normal">{t("Today", "Bu gün")}</th><th scope="col" className="pb-1 text-right font-normal">{t("After", "Sonra")}</th></tr></thead>
      <tbody>{all.map((r) => <tr key={r.id} className="border-t border-line"><th scope="row" className={cx("py-1.5 pr-2 text-left", r.id ? "font-normal text-ink2" : "font-semibold")}>{r.id ? name(r.id) : t("Safety index", "Təhlükəsizlik indeksi")}</th>{[r.before, r.after].map((v, i) => <td key={i} className="num py-1.5 pl-2 text-right"><span className="inline-flex items-center gap-1.5">{v == null ? <span className="text-ink3">{t("unknown", "naməlum")}</span> : <><span className="h-2 w-2 rounded-full" style={{ background: scoreColour(v) }} />{i ? <b className="font-semibold">{n(v)}</b> : n(v)}</>}</span></td>)}</tr>)}</tbody></table>
  );
}

// ---------------------------------------------------------------- frame
export interface TableData { file: string; head: string[]; rows: (string | number | null)[][] }
export const toCsv = (t: Pick<TableData, "head" | "rows">) => [t.head, ...t.rows].map((r) => r.map((v) => (v == null ? "" : typeof v === "number" ? String(v) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\n");

/** A chart with its title, where the figures come from, and the same figures as a table and a file. */
export function Figure({ title, sub, evidence, source, table, children, legend, className }: { title: ReactNode; sub?: ReactNode; evidence: Evidence; source: ReactNode; table?: TableData; children: ReactNode; legend?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false), t = useT(), n = useNum();
  return (
    <figure className={cx("min-w-0", className)}>
      <figcaption className="mb-3"><h3 className="text-[16px] font-semibold leading-snug">{title}</h3>{sub && <p className="mt-0.5 text-[13.5px] leading-snug text-ink2">{sub}</p>}</figcaption>
      {legend && <div className="mb-3">{legend}</div>}
      {open && table ? <div className="scroll max-h-[420px] overflow-x-auto rounded-lg border border-line"><table className="w-full text-[13px]"><thead className="sticky top-0 bg-panel"><tr>{table.head.map((h, i) => <th key={i} scope="col" className={cx("whitespace-nowrap border-b border-line px-3 py-2 font-semibold", i ? "text-right" : "text-left")}>{h}</th>)}</tr></thead><tbody>{table.rows.map((r, i) => <tr key={i} className="border-t border-line first:border-0">{r.map((v, j) => <td key={j} className={cx("num px-3 py-1.5", j ? "text-right" : "text-left")}>{typeof v === "number" ? n(v, Number.isInteger(v) ? 0 : 1) : v ?? "–"}</td>)}</tr>)}</tbody></table></div> : children}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink3"><EvidenceTag kind={evidence} /><span className="min-w-[180px] flex-1 leading-snug">{source}</span>
        {table && <span className="flex gap-3"><button type="button" className="link" aria-pressed={open} onClick={() => setOpen(!open)}>{open ? t("Show the chart", "Qrafiki göstər") : t("Show as table", "Cədvəl kimi göstər")}</button><button type="button" className="link" onClick={() => saveFile(`${table.file}.csv`, toCsv(table), "text/csv;charset=utf-8")}>CSV</button></span>}</div>
    </figure>
  );
}

export function Keys({ items, line }: { items: { name: ReactNode; colour: string; dash?: boolean }[]; line?: boolean }) {
  return <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">{items.map((k, i) => <li key={i} className="flex items-center gap-1.5">{line ? <svg width="18" height="6" aria-hidden="true"><line x1="1" y1="3" x2="17" y2="3" stroke={k.colour} strokeWidth="2.500" strokeLinecap="round" strokeDasharray={k.dash ? "4 3" : undefined} /></svg> : <span className="h-3 w-3 rounded-[3px]" style={{ background: k.colour }} />}{k.name}</li>)}</ul>;
}

/** Card that follows the pointer. Holds nothing that is not also in the table. */
export function Tip({ at, children }: { at: { x: number; y: number } | null; children: ReactNode }) {
  if (!at) return null;
  return <div role="status" className="pointer-events-none absolute z-10 w-max max-w-[230px] rounded-lg bg-raised px-3 py-2 text-[13px] leading-snug shadow-float" style={{ left: at.x, top: at.y, transform: `translate(${at.x > 0.62 * (typeof innerWidth === "number" ? Math.min(innerWidth, 760) : 760) ? "calc(-100% - 12px)" : "12px"}, -50%)` }}>{children}</div>;
}

// ---------------------------------------------------------------- lines
export interface Series { id: string; name: string; colour: string; values: (number | null)[]; quiet?: boolean }
/** Change over time on one axis. The pointer finds the date, the card lists every series there. */
export function Lines({ x, series, unit = "", digits = 0, min = 0, max, refs = [], height = 240, label, ticks }: { x: string[]; series: Series[]; unit?: string; digits?: number; min?: number; max?: number; refs?: { value: number; label: string }[]; height?: number; label: string; ticks?: number[] }) {
  const box = useRef<HTMLDivElement>(null), W = useWidth(box, 620), n = useNum(), [i, setI] = useState<number | null>(null);
  const loud = series.filter((s) => !s.quiet), end = loud.length > 1 && loud.length <= 4, l = 34, r = end ? 92 : 14, top = 14, b = 26, H = height;
  const hi = max ?? nice(Math.max(...series.flatMap((s) => s.values.filter((v): v is number => v != null)), ...refs.map((q) => q.value))), X = (k: number) => l + (x.length < 2 ? 0 : (k / (x.length - 1)) * (W - l - r)), Y = (v: number) => top + (1 - (v - min) / (hi - min)) * (H - top - b);
  const path = (v: (number | null)[]) => { let d = "", pen = false; v.forEach((q, k) => { if (q == null) { pen = false; return; } d += `${pen ? "L" : "M"}${X(k).toFixed(1)} ${Y(q).toFixed(1)}`; pen = true; }); return d; };
  const show = ticks ?? pickTicks(x.length, W < 460 ? 5 : 8), grid = [min, min + (hi - min) / 2, hi];
  const last = (s: Series) => { for (let k = s.values.length - 1; k >= 0; k--) if (s.values[k] != null) return k; return 0; };
  // names at the line ends, pushed apart just enough to be read
  const ends = end ? loud.map((s) => ({ s, y: Y(s.values[last(s)]!) })).sort((p, q) => p.y - q.y) : []; for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + 15); const over = ends.length ? Math.max(0, ends[ends.length - 1].y - (H - b)) : 0; ends.forEach((q) => { q.y -= over; });
  const move = (e: React.PointerEvent) => { const q = box.current!.getBoundingClientRect(), k = Math.round(((e.clientX - q.left - l) / (W - l - r)) * (x.length - 1)); setI(Math.max(0, Math.min(x.length - 1, k))); };
  return (
    <div ref={box} className="relative" onPointerMove={move} onPointerLeave={() => setI(null)}>
      <svg width={W} height={H} role="img" aria-label={label} tabIndex={0} className="block touch-pan-y select-none" onKeyDown={(e) => { if (e.key === "ArrowRight") setI((k) => Math.min(x.length - 1, (k ?? -1) + 1)); if (e.key === "ArrowLeft") setI((k) => Math.max(0, (k ?? x.length) - 1)); }} onBlur={() => setI(null)}>
        {grid.map((v) => <g key={v}><line x1={l} x2={W - r} y1={Y(v)} y2={Y(v)} stroke="var(--line)" /><text x={l - 7} y={Y(v) + 4} textAnchor="end" fontSize="11.500" fill="var(--ink3)" className="num">{n(v, Number.isInteger(v) ? 0 : 1)}</text></g>)}
        {show.map((k) => <text key={k} x={X(k)} y={H - 7} textAnchor={k === 0 ? "start" : k === x.length - 1 && !end ? "end" : "middle"} fontSize="11.500" fill="var(--ink3)" className="num">{x[k]}</text>)}
        {refs.map((q) => <g key={q.label}><line x1={l} x2={W - r} y1={Y(q.value)} y2={Y(q.value)} stroke="var(--ink2)" strokeWidth="1.500" strokeDasharray="6 4" /><text x={l + 4} y={Y(q.value) - 5} fontSize="11.500" fill="var(--ink2)">{q.label}</text></g>)}
        {series.filter((s) => s.quiet).map((s) => <path key={s.id} d={path(s.values)} fill="none" stroke="var(--line2)" strokeWidth="1.400" />)}
        {i != null && <line x1={X(i)} x2={X(i)} y1={top} y2={H - b} stroke="var(--ink3)" />}
        {loud.map((s) => <g key={s.id}><path d={path(s.values)} fill="none" stroke={s.colour} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />{(x.length <= 14 ? s.values.map((_, k) => k) : [last(s)]).map((k) => s.values[k] != null && <circle key={k} cx={X(k)} cy={Y(s.values[k]!)} r={i === k ? 5 : 4} fill={s.colour} stroke="var(--panel)" strokeWidth="2" />)}{i != null && x.length > 14 && s.values[i] != null && <circle cx={X(i)} cy={Y(s.values[i]!)} r="5" fill={s.colour} stroke="var(--panel)" strokeWidth="2" />}</g>)}
        {ends.map(({ s, y }) => <g key={s.id}><line x1={X(last(s)) + 6} x2={W - r + 9} y1={Y(s.values[last(s)]!)} y2={y} stroke="var(--line2)" /><circle cx={W - r + 14} cy={y} r="3.500" fill={s.colour} /><text x={W - r + 21} y={y + 4} fontSize="12" fill="var(--ink)">{s.name}</text></g>)}
      </svg>
      <Tip at={i == null ? null : { x: X(i), y: H / 2.4 }}><div className="mb-1 text-ink3">{x[i ?? 0]}</div>{loud.map((s) => <div key={s.id} className="flex items-center gap-2"><span className="h-[3px] w-3 rounded-full" style={{ background: s.colour }} /><b className="num font-semibold">{s.values[i ?? 0] == null ? "–" : `${n(s.values[i ?? 0], digits)}${unit}`}</b>{loud.length > 1 && <span className="text-ink2">{s.name}</span>}</div>)}{refs.map((q) => <div key={q.label} className="mt-1 text-[12px] text-ink3">{q.label}</div>)}</Tip>
    </div>
  );
}

// ---------------------------------------------------------------- spread of scores
export interface Spread { id: string; label: string; q: number[]; dots?: { v: number; name: string; onClick?: () => void }[]; mark?: string; strong?: boolean }
/** For every row the range in which most children live (10 to 90%), the middle half, the median, and one dot per school. */
export function Ranges({ rows, zones, label }: { rows: Spread[]; zones: { from: number; to: number; name: string; colour: string }[]; label: string }) {
  const box = useRef<HTMLDivElement>(null), W = useWidth(box, 900), n = useNum(), t = useT(), [hot, setHot] = useState<{ r: number; d: number } | null>(null);
  const narrow = W < 560, l = narrow ? 8 : 118, r = 12, top = 34, rowH = narrow ? 58 : 40, lo = 10, hi = 90, X = (v: number) => l + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (W - l - r), H = top + rows.length * rowH + 22;
  const jitter = (k: number) => ((k * 7919) % 13) / 13 - 0.5;
  const move = (e: React.PointerEvent) => { const q = box.current!.getBoundingClientRect(), px = e.clientX - q.left, k = Math.floor((e.clientY - q.top - top) / rowH), D = rows[k]?.dots; if (!D?.length) { setHot(null); return; } let best = 0, m = 18; let hit = -1; D.forEach((d, i) => { const g = Math.abs(X(d.v) - px); if (g < m) { m = g; best = i; hit = i; } }); setHot(hit < 0 ? null : { r: k, d: best }); };
  const cur = hot && rows[hot.r].dots![hot.d];
  return (
    <div ref={box} className="relative" onPointerMove={move} onPointerLeave={() => setHot(null)} onClick={() => cur?.onClick?.()} style={{ cursor: cur?.onClick ? "pointer" : undefined }}>
      <svg width={W} height={H} role="img" aria-label={label} className="block select-none">
        {zones.map((z) => { const a = X(z.from), b = X(z.to); return <g key={z.name}><rect x={a} y={top - 12} width={Math.max(0, b - a - 2)} height="4" rx="2" fill={z.colour} />{b - a > 74 && <text x={a} y={top - 18} fontSize="11.500" fill="var(--ink3)">{z.name}</text>}<line x1={a - 1} x2={a - 1} y1={top - 4} y2={H - 20} stroke="var(--line)" /></g>; })}
        {rows.map((s, i) => { const y = top + i * rowH + (narrow ? 34 : rowH / 2), ink = s.mark ?? "var(--ink2)"; return (
          <g key={s.id}>
            <text x={narrow ? l : l - 12} y={narrow ? y - 17 : y + 4} textAnchor={narrow ? "start" : "end"} fontSize="13" fontWeight={s.strong || s.mark ? 600 : 400} fill="var(--ink)">{s.label}</text>
            {s.dots?.map((d, k) => <circle key={k} cx={X(d.v)} cy={y + 9 + jitter(k) * 7} r={hot?.r === i && hot.d === k ? 5 : 2.6} fill={hot?.r === i && hot.d === k ? "var(--color-ocean)" : "var(--ink3)"} fillOpacity={hot?.r === i && hot.d === k ? 1 : 0.5} />)}
            <line x1={X(s.q[0])} x2={X(s.q[4])} y1={y - 3} y2={y - 3} stroke={ink} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.55" />
            <line x1={X(s.q[1])} x2={X(s.q[3])} y1={y - 3} y2={y - 3} stroke={ink} strokeWidth="7" strokeLinecap="round" />
            <circle cx={X(s.q[2])} cy={y - 3} r="4.500" fill="var(--panel)" stroke={ink} strokeWidth="2" />
          </g>); })}
        {[20, 40, 60, 80].map((v) => <text key={v} x={X(v)} y={H - 4} textAnchor="middle" fontSize="11.500" fill="var(--ink3)" className="num">{v}</text>)}
      </svg>
      <Tip at={cur ? { x: X(cur.v), y: top + hot!.r * rowH + rowH / 2 } : null}>{cur && <><b className="num font-semibold">{n(cur.v)} / 100</b><div className="text-ink2">{cur.name}</div>{cur.onClick && <div className="mt-0.5 text-[12px] text-ink3">{t("Click to open", "Açmaq üçün klikləyin")}</div>}</>}</Tip>
    </div>
  );
}

// ---------------------------------------------------------------- shares of a whole, one bar per row
export function Stacks({ rows, parts, label }: { rows: { id: string; label: string; values: number[]; strong?: boolean }[]; parts: { name: string; colour: string; ink: string }[]; label: string }) {
  const n = useNum(), box = useRef<HTMLDivElement>(null), W = useWidth(box, 600), narrow = W < 520;
  return (
    <div ref={box} role="img" aria-label={label}><Keys items={parts.map((p) => ({ name: p.name, colour: p.colour }))} />
      <ul className="mt-3 space-y-[7px]">{rows.map((r) => { const sum = r.values.reduce((a, b) => a + b, 0) || 1; return (
        <li key={r.id} className={cx("grid items-center gap-x-3", narrow ? "grid-cols-1" : "grid-cols-[106px_1fr]")}><span className={cx("truncate text-[13px]", !narrow && "text-right", r.strong && "font-semibold")}>{r.label}</span>
          <span className="flex h-[22px] gap-[2px]">{r.values.map((v, i) => { const w = (v / sum) * 100; return w > 0.2 && <span key={i} title={`${parts[i].name}: ${n(v, v < 10 ? 1 : 0)}%`} className="num grid min-w-[2px] place-items-center rounded-[4px] text-[11.5px] font-medium" style={{ width: `${w}%`, background: parts[i].colour, color: parts[i].ink }}>{(w / 100) * W > (narrow ? 34 : 44) ? `${n(v)}%` : ""}</span>; })}</span></li>); })}</ul></div>
  );
}

// ---------------------------------------------------------------- several places on the same eight scales
export function Dots({ rows, series, base, label }: { rows: { id: string; label: string; values: (number | null)[]; base?: number | null }[]; series: { name: string; colour: string }[]; base: string; label: string }) {
  const box = useRef<HTMLDivElement>(null), W = useWidth(box, 560), n = useNum(), [hot, setHot] = useState<number | null>(null), narrow = W < 480, l = narrow ? 6 : 176, r = 14, rowH = narrow ? 52 : 36, top = 8, H = top + rows.length * rowH + 22, X = (v: number) => l + (v / 100) * (W - l - r);
  return (
    <div ref={box} className="relative" onPointerMove={(e) => { const k = Math.floor((e.clientY - box.current!.getBoundingClientRect().top - top) / rowH); setHot(k >= 0 && k < rows.length ? k : null); }} onPointerLeave={() => setHot(null)}>
      <svg width={W} height={H} role="img" aria-label={label} className="block select-none">
        {[0, 25, 50, 75, 100].map((v) => <g key={v}><line x1={X(v)} x2={X(v)} y1={top} y2={H - 20} stroke="var(--line)" /><text x={X(v)} y={H - 4} textAnchor="middle" fontSize="11.500" fill="var(--ink3)" className="num">{v}</text></g>)}
        {rows.map((q, i) => { const y = top + i * rowH + (narrow ? 34 : rowH / 2), v = q.values.filter((a): a is number => a != null); return (
          <g key={q.id}>{hot === i && <rect x="0" y={top + i * rowH} width={W} height={rowH} fill="var(--sunk)" rx="6" />}
            <text x={narrow ? l : l - 14} y={narrow ? y - 16 : y + 4} textAnchor={narrow ? "start" : "end"} fontSize="13" fill="var(--ink)">{q.label}</text>
            {v.length > 1 && <line x1={X(Math.min(...v))} x2={X(Math.max(...v))} y1={y} y2={y} stroke="var(--line2)" strokeWidth="3" strokeLinecap="round" />}
            {q.base != null && <line x1={X(q.base)} x2={X(q.base)} y1={y - 9} y2={y + 9} stroke="var(--ink)" strokeWidth="2" />}
            {q.values.map((a, k) => a != null && <circle key={k} cx={X(a)} cy={y} r="6" fill={series[k].colour} stroke={hot === i ? "var(--sunk)" : "var(--panel)"} strokeWidth="2" />)}
          </g>); })}
      </svg>
      <Tip at={hot == null ? null : { x: X(Math.max(...rows[hot].values.map((v) => v ?? 0), 10)) + 4, y: top + hot * rowH + rowH / 2 }}>{hot != null && <>{rows[hot].values.map((v, k) => <div key={k} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: series[k].colour }} /><b className="num font-semibold">{n(v)}</b><span className="text-ink2">{series[k].name}</span></div>)}{rows[hot].base != null && <div className="mt-0.5 flex items-center gap-2"><span className="ml-1 h-3 w-[2px] bg-ink" /><b className="num ml-1 font-semibold">{n(rows[hot].base)}</b><span className="text-ink2">{base}</span></div>}</>}</Tip>
    </div>
  );
}

// ---------------------------------------------------------------- two measures against each other
export interface Point { x: number; y: number; name: string; colour?: string; onClick?: () => void }
export function Scatter({ points, xLabel, yLabel, xUnit = "", yUnit = "", height = 330, label }: { points: Point[]; xLabel: string; yLabel: string; xUnit?: string; yUnit?: string; height?: number; label: string }) {
  const box = useRef<HTMLDivElement>(null), W = useWidth(box, 560), n = useNum(), [hot, setHot] = useState<number | null>(null), l = 40, r = 12, top = 26, b = 40, H = height;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y), x0 = 0, x1 = nice(Math.max(...xs, 1)), y0 = Math.floor(Math.min(...ys, 100)), y1 = Math.ceil(Math.max(...ys, 0)), X = (v: number) => l + ((v - x0) / (x1 - x0)) * (W - l - r), Y = (v: number) => top + (1 - (v - y0) / Math.max(1, y1 - y0)) * (H - top - b);
  const N = points.length, mx = xs.reduce((a, c) => a + c, 0) / N, my = ys.reduce((a, c) => a + c, 0) / N, k = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / Math.max(1e-9, points.reduce((a, p) => a + (p.x - mx) ** 2, 0)), c = my - k * mx;
  const move = (e: React.PointerEvent) => { const q = box.current!.getBoundingClientRect(); let m = 30, best = -1; points.forEach((p, i) => { const g = Math.hypot(X(p.x) - (e.clientX - q.left), Y(p.y) - (e.clientY - q.top)); if (g < m) { m = g; best = i; } }); setHot(best < 0 ? null : best); };
  const order = points.map((p, i) => ({ p, i })).sort((a, z) => Number(!!a.p.colour) - Number(!!z.p.colour)), h = hot == null ? null : points[hot], yt = [y0, Math.round((y0 + y1) / 2), y1];
  return (
    <div ref={box} className="relative" onPointerMove={move} onPointerLeave={() => setHot(null)} onClick={() => h?.onClick?.()} style={{ cursor: h?.onClick ? "pointer" : undefined }}>
      <svg width={W} height={H} role="img" aria-label={label} className="block select-none">
        <text x="0" y="12" fontSize="12" fill="var(--ink2)">{yLabel}</text><text x={W - r} y={H - 4} textAnchor="end" fontSize="12" fill="var(--ink2)">{xLabel}</text>
        {yt.map((v) => <g key={v}><line x1={l} x2={W - r} y1={Y(v)} y2={Y(v)} stroke="var(--line)" /><text x={l - 7} y={Y(v) + 4} textAnchor="end" fontSize="11.500" fill="var(--ink3)" className="num">{v}</text></g>)}
        {[0, x1 / 2, x1].map((v) => <text key={v} x={X(v)} y={H - b + 17} textAnchor={v === 0 ? "start" : v === x1 ? "end" : "middle"} fontSize="11.500" fill="var(--ink3)" className="num">{n(v)}{xUnit}</text>)}
        {order.map(({ p, i }) => <circle key={i} cx={X(p.x)} cy={Y(p.y)} r={hot === i ? 7 : p.colour ? 4.5 : 3.6} fill={p.colour ?? "var(--ink3)"} fillOpacity={p.colour || hot === i ? 0.95 : 0.42} stroke="var(--panel)" strokeWidth={p.colour || hot === i ? 1.5 : 0.6} />)}
        <line x1={X(x0)} x2={X(x1)} y1={Y(k * x0 + c)} y2={Y(k * x1 + c)} stroke="var(--ink)" strokeWidth="1.500" strokeDasharray="6 4" clipPath="none" />
      </svg>
      <Tip at={h ? { x: X(h.x), y: Y(h.y) } : null}>{h && <><b className="num font-semibold">{n(h.x, 1)}{xUnit}, {n(h.y, 1)}{yUnit}</b><div className="text-ink2">{h.name}</div></>}</Tip>
    </div>
  );
}

// ---------------------------------------------------------------- helpers
export function useWidth(ref: React.RefObject<HTMLElement | null>, first: number) {
  const [w, set] = useState(first);
  useEffect(() => { const el = ref.current; if (!el) return; const f = () => set(Math.max(240, Math.floor(el.clientWidth))); f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect(); }, [ref]);
  return w;
}
export function nice(v: number): number { const p = 10 ** Math.floor(Math.log10(Math.max(v, 1e-9))), q = v / p; return Number(((STEP.find((s) => q <= s + 1e-9) ?? 10) * p).toPrecision(6)); }
const STEP = [1, 1.2, 1.5, 2, 2.4, 3, 4, 5, 6, 8, 10];
const pickTicks = (n: number, want: number) => { if (n <= want) return [...Array(n).keys()]; const s = Math.ceil((n - 1) / (want - 1)), a: number[] = []; for (let i = 0; i < n; i += s) a.push(i); return a; };
