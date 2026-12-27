"use client";
import { useEffect, useMemo, useState } from "react";
import { loadJson } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { DISTRICT_NAME } from "@/lib/search";
import { useStore } from "@/state/store";

/** The twelve districts as a small map. Colour is the chosen figure, an outline marks the ones being compared. */
export function DistrictMap({ fill, picked, onPick, label, value }: { fill: (id: string) => string; picked: Record<string, string>; onPick: (id: string) => void; label: string; value: (id: string) => string }) {
  const lang = useStore((s) => s.lang), [g, setG] = useState<GeoJSON.FeatureCollection | null>(null), [hot, setHot] = useState<string | null>(null);
  useEffect(() => { loadJson<GeoJSON.FeatureCollection>("districts.geojson").then(setG).catch(() => {}); }, []);
  const S = useMemo(() => {
    if (!g) return null; const k = Math.cos((40.4 * Math.PI) / 180); let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    const P = g.features.map((f) => { const m = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon, polys = m.type === "Polygon" ? [m.coordinates] : m.coordinates; for (const p of polys) for (const [x, y] of p[0]) { a = Math.min(a, x * k); c = Math.max(c, x * k); b = Math.min(b, -y); d = Math.max(d, -y); } return { id: f.properties!.id as string, polys, lon: f.properties!.lon as number, lat: f.properties!.lat as number }; });
    const W = 620, s = W / (c - a), H = (d - b) * s, X = (x: number) => (x * k - a) * s, Y = (y: number) => (-y - b) * s;
    return { W, H, shapes: P.map((p) => ({ id: p.id, x: X(p.lon), y: Y(p.lat), d: p.polys.map((q) => q.map((r) => `M${r.map(([x, y]) => `${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join("L")}Z`).join("")).join("") })) };
  }, [g]);
  if (!S) return <div className="aspect-[1.5] w-full rounded-lg bg-sunk" />;
  const order = [...S.shapes].sort((p, q) => Number(p.id in picked) - Number(q.id in picked) || Number(p.id === hot) - Number(q.id === hot)), small = new Set(["yasamal", "nasimi", "sabail", "narimanov", "nizami"]);
  return (
    <div className="relative">
      <svg viewBox={`-4 -4 ${S.W + 8} ${S.H + 8}`} className="w-full" role="group" aria-label={label}>
        {order.map((p) => <path key={p.id} d={p.d} fillRule="evenodd" fill={fill(p.id)} stroke={picked[p.id] ?? (hot === p.id ? "var(--ink)" : "var(--bg)")} strokeWidth={p.id in picked ? 3.4 : 1.4} strokeLinejoin="round" role="button" tabIndex={0} aria-pressed={p.id in picked} aria-label={`${pick(DISTRICT_NAME[p.id], lang)}: ${value(p.id)}`} className="cursor-pointer outline-none" onClick={() => onPick(p.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(p.id); } }} onPointerEnter={() => setHot(p.id)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(p.id)} onBlur={() => setHot(null)} />)}
        {S.shapes.filter((p) => !small.has(p.id) || p.id in picked || p.id === hot).map((p) => <text key={p.id} x={p.x} y={p.y} textAnchor="middle" fontSize="14.500" fontWeight="600" fill="#182522" stroke="#ffffff" strokeOpacity="0.85" strokeWidth="3.500" paintOrder="stroke" className="pointer-events-none select-none">{pick(DISTRICT_NAME[p.id], lang)}</text>)}
      </svg>
      <p className="min-h-[22px] text-[13px] text-ink2" aria-live="polite">{hot ? <><b className="font-semibold text-ink">{pick(DISTRICT_NAME[hot], lang)}</b>: <span className="num">{value(hot)}</span></> : " "}</p>
    </div>
  );
}
