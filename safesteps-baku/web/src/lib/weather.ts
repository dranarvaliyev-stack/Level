import { useEffect, useState } from "react";
import { EMBED } from "./base";

export interface Now { tempC: number; feelsC: number | null; uv: number | null; pm25: number | null; pm10: number | null; dust: number | null; at: string }
let p: Promise<Now | null> | null = null;
/** Weather and the regional air background right now, from Open-Meteo. No key, no personal data: one fixed point for the whole city. */
export function now(): Promise<Now | null> {
  return (p ??= (async () => {
    if (EMBED) return null; // the preview host blocks other sites
    try {
      const at = "latitude=40.40&longitude=49.87&timezone=Asia%2FBaku";
      const [w, a] = await Promise.all([
        fetch(`https://api.open-meteo.com/v1/forecast?${at}&current=temperature_2m,apparent_temperature,uv_index`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${at}&current=pm2_5,pm10,dust`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (!w?.current) return null;
      return { tempC: w.current.temperature_2m, feelsC: w.current.apparent_temperature ?? null, uv: w.current.uv_index ?? null, pm25: a?.current?.pm2_5 ?? null, pm10: a?.current?.pm10 ?? null, dust: a?.current?.dust ?? null, at: w.current.time };
    } catch { return null; }
  })());
}
export function useNow() { const [n, set] = useState<Now | null>(null); useEffect(() => { let on = true; now().then((x) => on && set(x)); return () => { on = false; }; }, []); return n; }
