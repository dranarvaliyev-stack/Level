"use client";
import { useState } from "react";
import { INDICATORS, type Indicator } from "@/engine/network";
import type { Scores } from "@/engine/cesi";
import { useNum, useT } from "@/lib/i18n";
import { useIndicatorName } from "./kit";

export const radarPoint = (i: number, v: number, R: number, c: number, n = INDICATORS.length): [number, number] => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return [c + Math.cos(a) * R * (v / 100), c + Math.sin(a) * R * (v / 100)]; };
const SHORT: Record<Indicator, readonly [string, string]> = { road: ["Road safety", "Yol"], air: ["Air", "Hava"], walk: ["Sidewalks", "Səkilər"], green: ["Greenery", "Yaşıllıq"], noise: ["Quiet", "Sakitlik"], light: ["Lighting", "İşıq"], heat: ["Heat, shade", "İstilik, kölgə"], clean: ["Hazards", "Təhlükələr"] };

/** Eight indicators at once. An unknown one breaks the outline instead of pretending to be zero. */
export function Radar({ values, compare, compareLabel, label }: { values: Scores; compare?: Scores; compareLabel?: string; label: string }) {
  const [hot, setHot] = useState<number | null>(null), t = useT(), n = useNum(), name = useIndicatorName();
  const S = 330, C = S / 2, R = 112;
  const path = (s: Scores) => { const p = INDICATORS.map((k, i) => (s[k] == null ? null : radarPoint(i, s[k]!, R, C))); let d = "", pen = false; const N = p.length; for (let q = 0; q <= N; q++) { const x = p[q % N]; if (!x) { pen = false; continue; } if (q === N && !pen) break; d += `${pen ? "L" : "M"}${x[0].toFixed(1)} ${x[1].toFixed(1)}`; pen = true; } return d; };
  const full = (s: Scores) => INDICATORS.map((k, i) => radarPoint(i, s[k] ?? 0, R, C)).map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
  const act = hot == null ? null : INDICATORS[hot];
  return (
    <figure className="relative">
      <svg viewBox={`-38 0 ${S + 76} ${S - 26}`} className="w-full" role="img" aria-label={`${label}. ${INDICATORS.map((i) => `${name(i)}: ${values[i] == null ? t("unknown", "naməlum") : n(values[i])}`).join(", ")}`}>
        <g transform="translate(0,-13)">
          {[25, 50, 75, 100].map((v) => <polygon key={v} points={INDICATORS.map((_, i) => radarPoint(i, v, R, C).join(",")).join(" ")} fill="none" stroke="var(--line)" strokeWidth={v === 100 ? 1.4 : 1} />)}
          {INDICATORS.map((k, i) => { const [x, y] = radarPoint(i, 100, R, C), [lx, ly] = radarPoint(i, 121, R, C); const un = values[k] == null; return (
            <g key={k}><line x1={C} y1={C} x2={x} y2={y} stroke="var(--line)" strokeDasharray={un ? "3 3" : undefined} />
              <text x={lx} y={ly} textAnchor={Math.abs(lx - C) < 12 ? "middle" : lx > C ? "start" : "end"} dominantBaseline="middle" fontSize="12.500" fontWeight={hot === i ? 650 : 450} fill={un ? "var(--ink3)" : "var(--ink)"}>{t(...SHORT[k])}{un ? " ?" : ""}</text></g>); })}
          {[50, 100].map((v) => <text key={v} x={C + 4} y={C - (R * v) / 100 - 3} fontSize="10" fill="var(--ink3)" className="num">{v}</text>)}
          {compare && <path d={path(compare)} fill="none" stroke="var(--ink3)" strokeWidth="1.600" strokeDasharray="4 3" />}
          <polygon points={full(values)} fill="var(--color-ocean)" fillOpacity="0.16" />
          <path d={path(values)} fill="none" stroke="var(--color-ocean)" strokeWidth="2.200" strokeLinejoin="round" />
          {INDICATORS.map((k, i) => { if (values[k] == null) return null; const [x, y] = radarPoint(i, values[k]!, R, C); return <circle key={k} cx={x} cy={y} r={hot === i ? 6 : 4} fill="var(--color-ocean)" stroke="var(--panel)" strokeWidth="2" />; })}
          {INDICATORS.map((k, i) => { const a = radarPoint(i - 0.5, 135, R, C), b = radarPoint(i + 0.5, 135, R, C); return <path key={k} d={`M${C} ${C}L${a.join(" ")}L${b.join(" ")}Z`} fill="transparent" tabIndex={0} aria-label={`${name(k)}: ${values[k] == null ? t("unknown", "naməlum") : n(values[k])}`} onPointerEnter={() => setHot(i)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(i)} onBlur={() => setHot(null)} style={{ outline: "none" }} />; })}
        </g>
      </svg>
      <figcaption className="flex min-h-[42px] flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[13px] text-ink2">
        {act ? <span className="text-ink"><b className="font-semibold">{name(act)}</b>: {values[act] == null ? t("nobody has recorded it here", "burada heç kim qeyd etməyib") : <span className="num">{n(values[act])} / 100{compare?.[act] != null && ` · ${compareLabel}: ${n(compare[act])}`}</span>}</span>
          : <><span className="inline-flex items-center gap-1.5"><svg width="18" height="4"><line x1="0" y1="2" x2="18" y2="2" stroke="var(--color-ocean)" strokeWidth="3" /></svg>{label}</span>{compare && <span className="inline-flex items-center gap-1.5"><svg width="18" height="4"><line x1="0" y1="2" x2="18" y2="2" stroke="var(--ink3)" strokeWidth="2" strokeDasharray="4 3" /></svg>{compareLabel}</span>}</>}
      </figcaption>
    </figure>
  );
}
