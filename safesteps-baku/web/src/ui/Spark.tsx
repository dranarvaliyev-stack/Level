"use client";
import { useNum } from "@/lib/i18n";

/** Small line with its first and last value written out. */
export function Spark({ data, label, unit = "" }: { data: [number, number][]; label: string; unit?: string }) {
  const n = useNum(), W = 340, H = 92, px = 34, py = 18;
  const v = data.map((d) => d[1]), lo = Math.min(...v), hi = Math.max(...v), span = Math.max(hi - lo, 2);
  const x = (i: number) => px + (i / (data.length - 1)) * (W - 2 * px), y = (q: number) => H - py - 8 - ((q - lo) / span) * (H - 2 * py - 16);
  const d = data.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(" ");
  return (
    <figure>
      <figcaption className="mb-1 text-[13px] text-ink2">{label}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${label}: ${data.map((p) => `${p[0]} ${n(p[1], 1)}${unit}`).join(", ")}`}>
        <path d={d} fill="none" stroke="var(--color-emerald)" strokeWidth="2" strokeLinejoin="round" />
        {data.map((p, i) => <g key={p[0]}><circle cx={x(i)} cy={y(p[1])} r="4" fill="var(--color-emerald)" stroke="var(--panel)" strokeWidth="2" /><text x={x(i)} y={H - 3} textAnchor="middle" fontSize="11" fill="var(--ink3)" className="num">{p[0]}</text>{(i === 0 || i === data.length - 1) && <text x={x(i)} y={y(p[1]) - 9} textAnchor="middle" fontSize="12.500" fontWeight="600" fill="var(--ink)" className="num">{n(p[1], 1)}{unit}</text>}</g>)}
      </svg>
    </figure>
  );
}
