"use client";
import { useState } from "react";
import { useNum, useT } from "@/lib/i18n";

/** Fine particles by hour of the day, with the hours when children are on the street. */
export function DayChart({ hourly, limit = 15, height = 190 }: { hourly: number[]; limit?: number; height?: number }) {
  const t = useT(), n = useNum(), [h, setH] = useState<number | null>(null);
  const W = 520, H = height, l = 34, r = 10, top = 14, b = 26, max = Math.ceil(Math.max(...hourly) / 10) * 10;
  const x = (i: number) => l + (i / 23) * (W - l - r), y = (v: number) => top + (1 - v / max) * (H - top - b);
  const d = hourly.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const spans: [number, number, string][] = [[7.3, 8.5, t("to school", "məktəbə")], [12.7, 14.2, t("shift change", "növbə dəyişir")], [17, 21, t("clubs, playing out", "dərnək, həyət")]];
  const at = h ?? hourly.indexOf(Math.max(...hourly)), xx = (q: number) => l + (q / 23) * (W - l - r);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y select-none" role="img" aria-label={t(`Fine particles by hour. Lowest ${n(Math.min(...hourly), 0)} at ${hourly.indexOf(Math.min(...hourly))}:00, highest ${n(Math.max(...hourly), 0)} at ${hourly.indexOf(Math.max(...hourly))}:00.`, `Saat üzrə incə hissəciklər. Ən az ${n(Math.min(...hourly), 0)}, ən çox ${n(Math.max(...hourly), 0)}.`)}
      onPointerMove={(e) => { const b_ = e.currentTarget.getBoundingClientRect(); setH(Math.max(0, Math.min(23, Math.round(((((e.clientX - b_.left) / b_.width) * W - l) / (W - l - r)) * 23)))); }} onPointerLeave={() => setH(null)}>
      {spans.map(([a, z, name]) => <g key={name}><rect x={xx(a)} y={top} width={xx(z) - xx(a)} height={H - top - b} fill="var(--color-ocean)" fillOpacity="0.1" /><text x={(xx(a) + xx(z)) / 2} y={H - b - 6} textAnchor="middle" fontSize="11" fill="var(--ink2)">{name}</text></g>)}
      {[0, max / 2, max].map((v) => <g key={v}><line x1={l} x2={W - r} y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x={l - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--ink3)" className="num">{v}</text></g>)}
      <line x1={l} x2={W - r} y1={y(limit)} y2={y(limit)} stroke="var(--ink2)" strokeWidth="1.500" strokeDasharray="6 4" /><text x={l + 4} y={y(limit) + 13} fontSize="11" fill="var(--ink2)">{t("WHO daily guideline, 15", "ÜST gündəlik norması, 15")}</text>
      <path d={`${d}L${x(23)} ${y(0)}L${x(0)} ${y(0)}Z`} fill="var(--r3)" fillOpacity="0.1" /><path d={d} fill="none" stroke="var(--r3)" strokeWidth="2.200" strokeLinejoin="round" />
      {[0, 6, 12, 18, 23].map((i) => <text key={i} x={x(i)} y={H - 8} textAnchor={i === 23 ? "end" : i === 0 ? "start" : "middle"} fontSize="11" fill="var(--ink3)" className="num">{String(i).padStart(2, "0")}:00</text>)}
      <line x1={x(at)} x2={x(at)} y1={top} y2={H - b} stroke="var(--ink3)" strokeWidth={h == null ? 0 : 1} /><circle cx={x(at)} cy={y(hourly[at])} r="5" fill="var(--r3)" stroke="var(--panel)" strokeWidth="2" />
      <text x={Math.min(x(at), W - 70)} y={Math.max(12, y(hourly[at]) - 10)} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink)" className="num">{`${n(hourly[at], 0)} µg/m³`}</text>
    </svg>
  );
}
