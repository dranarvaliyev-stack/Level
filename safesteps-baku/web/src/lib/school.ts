import { useEffect, useState } from "react";
import { INDICATORS, type Indicator } from "@/engine/network";
import type { Scores } from "@/engine/cesi";
import { loadJson, type School, type Zone } from "./data";
import { metresText, type Lang, type Tr } from "./i18n";

export type Radius = "250" | "500" | "1000";
export function useSchools() {
  const [s, set] = useState<School[] | null>(null);
  useEffect(() => { loadJson<School[]>("schools.json").then(set).catch(() => set([])); }, []);
  return s;
}
export const schoolName = (s: School | null | undefined, t: Tr) => s?.name || t("Unnamed school", "Adsız məktəb");

const med = new Map<Radius, Scores>();
export function median(all: School[], R: Radius): Scores {
  if (!med.has(R)) med.set(R, Object.fromEntries(INDICATORS.map((i) => { const v = all.map((s) => s.r[R]?.sub[i]).filter((x): x is number => x != null).sort((a, b) => a - b); return [i, v.length > all.length * 0.3 ? v[Math.floor(v.length / 2)] : null]; })) as Scores);
  return med.get(R)!;
}

export interface Fix { title: string; why: string; measure: string; weight: number }
/** What would help most near this school. Every item quotes the figure that triggered it. */
export function improvements(s: School, z: Zone, R: Radius, t: Tr, lang: Lang, n: (v: number, d?: number) => string): Fix[] {
  const out: Fix[] = [], within = t(`within a ${R === "1000" ? "1 km" : `${R} m`} walk`, `${R === "1000" ? "1 km" : `${R} m`} piyada məsafədə`), kmh = t("km/h", "km/saat");
  if (z.gap_km > 0.15 && z.through_km > 0) out.push({ measure: "crossing", weight: 34 * Math.min(1, z.gap_km / 0.8) + (s.major_m < 120 ? 10 : 0), title: t("Add signal-controlled crossings", "İşıqforlu keçidlər əlavə etmək"), why: t(`${n(z.gap_km, 1)} km of the ${n(z.through_km, 1)} km of through roads ${within} is more than 150 m from any mapped crossing.`, `${within} olan ${n(z.through_km, 1)} km tranzit yolun ${n(z.gap_km, 1)} km-i xəritədəki keçidlərdən 150 m-dən uzaqdır.`) });
  if (s.major_m <= 150 && s.major_speed > 30) out.push({ measure: "speed", weight: 30 * (s.major_speed / 60), title: t("Slow traffic on the nearest main road", "Ən yaxın əsas yolda sürəti azaltmaq"), why: t(`${s.major_name || "A main road"} passes ${metresText(Math.max(10, s.major_m), lang)} from the school with a limit of ${s.major_speed} ${kmh}. A pedestrian hit at 30 km/h survives in about 95 of 100 cases, at 60 km/h in about half.`, `${s.major_name || "Əsas yol"} məktəbdən ${metresText(Math.max(10, s.major_m), lang)} məsafədən keçir, hədd ${s.major_speed} ${kmh}. 30 km/saatda vurulan piyada 100 haldan təxminən 95-də sağ qalır, 60 km/saatda isə təxminən yarısında.`) });
  if ((z.canopy ?? 0) < 12) out.push({ measure: "trees", weight: 26 * (1 - (z.canopy ?? 0) / 14), title: t("Plant shade trees on the walking routes", "Piyada marşrutlarında kölgə ağacları əkmək"), why: t(`Tree crowns cover ${n(z.canopy ?? 0)}% of the street surroundings ${within}, and ${n(z.shade14 ?? 0)}% of the ground is in shade at 14:00 in June.`, `${within} ağac çətirləri küçə ətrafının ${n(z.canopy ?? 0)}%-ni örtür, iyunda saat 14:00-da yerin ${n(z.shade14 ?? 0)}%-i kölgədədir.`) });
  if (z.sidewalk_known_pct < 60) out.push({ measure: "audit", weight: 22 * (1 - z.sidewalk_known_pct / 100), title: t("Check and repair the sidewalks", "Səkiləri yoxlamaq və təmir etmək"), why: t(`The map knows about walking space on only ${z.sidewalk_known_pct}% of the streets ${within}. A field audit by students would show where sidewalks are missing.`, `Xəritə ${within} küçələrin yalnız ${z.sidewalk_known_pct}%-ində piyada yerini tanıyır. Şagirdlərin sahə auditi səkilərin harada çatmadığını göstərər.`) });
  if (z.light_known_pct < 40) out.push({ measure: "audit", weight: 9, title: t("Record the street lighting after dark", "Qaranlıqda işıqlandırmanı qeyd etmək"), why: t(`Lighting is recorded for ${z.light_known_pct}% of the streets. It matters for the second shift, which ends after dark in winter.`, `İşıqlandırma küçələrin ${z.light_known_pct}%-i üçün qeyd olunub. Qışda qaranlıqda bitən ikinci növbə üçün vacibdir.`) });
  if (z.loud_pct >= 25) out.push({ measure: "speed", weight: 14, title: t("Calm the noisiest streets", "Ən səs-küylü küçələri sakitləşdirmək"), why: t(`Traffic noise is estimated at 65 dB or more on ${z.loud_pct}% of the streets ${within}.`, `${within} küçələrin ${z.loud_pct}%-ində səs-küy 65 dB və daha çox qiymətləndirilir.`) });
  if (z.construction > 0) out.push({ measure: "site", weight: 15, title: t("Keep a safe way past the building sites", "Tikinti sahələrinin yanından təhlükəsiz keçid saxlamaq"), why: t(`${z.construction} construction site${z.construction > 1 ? "s are" : " is"} mapped ${within}.`, `${within} ${z.construction} tikinti sahəsi qeyd olunub.`) });
  if (!s.park || s.park.m > 1000) out.push({ measure: "park", weight: 12, title: t("Create a small park nearby", "Yaxınlıqda kiçik park salmaq"), why: t("No park or garden of half a hectare or more lies within a 15-minute walk.", "15 dəqiqəlik piyada məsafədə yarım hektar və daha böyük park və ya bağ yoxdur.") });
  return out.sort((a, b) => b.weight - a.weight).slice(0, 5);
}
export const zoneScores = (z: Zone): Scores => Object.fromEntries(INDICATORS.map((i: Indicator) => [i, z.sub[i] ?? null])) as Scores;
