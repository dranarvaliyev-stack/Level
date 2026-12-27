import { classify, type Scores } from "@/engine/cesi";
import { INDICATORS } from "@/engine/network";
import { CESI } from "@/engine/cesi";
import { bus } from "@/map/bus";
import { className } from "@/lib/classes";
import { scoreColour } from "@/map/ramps";
import { EVIDENCE } from "@/map/catalog";
import { radarPoint } from "@/ui/Radar";
import type { School } from "./data";
import { day, metresText, num, pick, trFor, type Lang } from "./i18n";
import { mapImage, saveFile } from "./download";
import { Doc, EMERALD, FOREST, hex, INK, LINE, OCEAN, SOFT } from "./pdf";
import { improvements, schoolName, zoneScores, type Radius } from "./school";
import { DISTRICT_NAME, fold } from "./search";

const EV: Record<string, keyof typeof EVIDENCE> = { road: "mapped", air: "modelled", walk: "mapped", green: "measured", noise: "modelled", light: "mapped", heat: "measured", clean: "mapped" };

export async function schoolPdf(s: School, R: Radius, med: Scores | undefined, lang: Lang) {
  const t = trFor(lang), n = (v: number | null | undefined, d = 0) => (v == null ? "–" : num(v, lang, d)), z = s.r[R]!, v = zoneScores(z);
  const today = new Date().toISOString().slice(0, 10), dist = R === "1000" ? "1 km" : `${R} m`;
  const p = await Doc.open(t("SafeSteps Baku. Street data © OpenStreetMap contributors (ODbL). Contains modified Copernicus Sentinel data and USGS Landsat data. An environmental estimate, not a guarantee of safety.", "SafeSteps Baku. Küçə məlumatı © OpenStreetMap iştirakçıları (ODbL). Copernicus Sentinel və USGS Landsat məlumatlarından istifadə olunub. Ekoloji qiymətləndirmədir, təhlükəsizlik zəmanəti deyil."));
  const { d, m } = p;
  p.header(`${t("School environment report", "Məktəb ətrafı hesabatı")}  ·  ${day(today, lang)}`);
  p.text(schoolName(s, t), { size: 20, bold: true, gap: 0.5, lead: 1.15 });
  p.text(`${pick(DISTRICT_NAME[s.district], lang)}, ${t("Baku", "Bakı")}  ·  ${t(`streets within a ${dist} walk (${n(z.km, 1)} km)`, `${dist} piyada məsafədəki küçələr (${n(z.km, 1)} km)`)}`, { color: SOFT, gap: 5 });

  // score, radar and map side by side
  const top = p.y, col = hex(scoreColour(z.score));
  d.setFillColor(...col); d.roundedRect(m, top, 34, 26, 2.5, 2.5, "F");
  d.setFont("Inter", "bold"); d.setFontSize(34); d.setTextColor(...(z.score != null && z.score > 48 && z.score < 70 ? INK : ([255, 255, 255] as [number, number, number]))); d.text(n(z.score), m + 17, top + 17.5, { align: "center" });
  d.setFont("Inter", "normal"); d.setFontSize(8); d.text("/ 100", m + 17, top + 22.5, { align: "center" });
  p.y = top + 30; p.text(className(classify(z.score), lang), { bold: true, size: 11.5, w: 40, gap: 1, keep: true });
  p.text(t(`Could be ${n(z.low)} to ${n(z.high)} once the gaps are filled. Confidence ${n(z.confidence)}%.`, `Boşluqlar dolduqda ${n(z.low)}–${n(z.high)} ola bilər. Etibarlılıq ${n(z.confidence)}%.`), { size: 8.5, color: SOFT, w: 40, gap: 1, keep: true });
  if (R === "500" && s.pct?.score != null) p.text(t(`Better than ${s.pct.score}% of Baku's mapped schools.`, `Xəritədəki məktəblərin ${s.pct.score}%-indən yaxşıdır.`), { size: 8.5, color: SOFT, w: 40, keep: true });
  const cx = m + 77, cy = top + 31, r = 19.5, P = (i: number, q: number) => { const [a, b] = radarPoint(i, q, r, 0); return [cx + a, cy + b] as [number, number]; };
  d.setDrawColor(...LINE); d.setLineWidth(0.2);
  for (const g of [25, 50, 75, 100]) INDICATORS.forEach((_, i) => { const a = P(i, g), b = P(i + 1, g); d.line(a[0], a[1], b[0], b[1]); });
  INDICATORS.forEach((_, i) => { const a = P(i, 100); d.line(cx, cy, a[0], a[1]); });
  const poly = (x: Scores, c: [number, number, number], w: number, dash: number[]) => { d.setDrawColor(...c); d.setLineWidth(w); d.setLineDashPattern(dash, 0); INDICATORS.forEach((k, i) => { const j = (i + 1) % 8, a = x[k], b = x[INDICATORS[j]]; if (a == null || b == null) return; const A = P(i, a), B = P(j, b); d.line(A[0], A[1], B[0], B[1]); }); d.setLineDashPattern([], 0); };
  if (med) poly(med, SOFT, 0.3, [1, 0.8]);
  poly(v, OCEAN, 0.7, []);
  d.setFillColor(...OCEAN); INDICATORS.forEach((k, i) => { if (v[k] != null) { const a = P(i, v[k]!); d.circle(a[0], a[1], 0.9, "F"); } });
  d.setFontSize(7); d.setTextColor(...SOFT);
  const S: Record<string, [string, string]> = { road: ["Roads", "Yol"], air: ["Air", "Hava"], walk: ["Sidewalks", "Səki"], green: ["Greenery", "Yaşıllıq"], noise: ["Quiet", "Sakitlik"], light: ["Lighting", "İşıq"], heat: ["Heat", "İstilik"], clean: ["Hazards", "Təhlükə"] };
  INDICATORS.forEach((k, i) => { const a = P(i, 119); d.text(t(...S[k]) + (v[k] == null ? " ?" : ""), a[0], a[1] + 1, { align: Math.abs(a[0] - cx) < 4 ? "center" : a[0] > cx ? "left" : "right" }); });
  const img = bus.map ? await mapImage(bus.map) : null;
  if (img && bus.map) { const c = bus.map.getCanvas(), w = 58, h = 56, pad = bus.padding, sc = c.width / c.clientWidth, x0 = (pad.left ?? 0) * sc, vw = c.width - x0, vh = c.height - (pad.top ?? 0) * sc, k = Math.max(w / vw, h / vh), cv = document.createElement("canvas"); cv.width = 900; cv.height = (900 * h) / w; const im = new Image(); im.src = img; await im.decode().catch(() => {}); const sw = w / k, sh = h / k; cv.getContext("2d")!.drawImage(im, x0 + (vw - sw) / 2, (pad.top ?? 0) * sc + (vh - sh) / 2, sw, sh, 0, 0, cv.width, cv.height); d.addImage(cv.toDataURL("image/jpeg", 0.85), "JPEG", p.W - m - w, top, w, h); d.setDrawColor(...LINE); d.rect(p.W - m - w, top, w, h); }
  p.y = top + 63;

  p.text(t("What would help most", "Ən çox nə kömək edər"), { bold: true, size: 13, gap: 2 });
  improvements(s, z, R, t, lang, n).forEach((f, i) => { p.need(14); const y = p.y; d.setFillColor(...FOREST); d.circle(m + 2.4, y + 2.1, 2.4, "F"); d.setFont("Inter", "bold"); d.setFontSize(8); d.setTextColor(255, 255, 255); d.text(String(i + 1), m + 2.4, y + 3.1, { align: "center" }); p.text(f.title, { bold: true, size: 10, x: m + 8, w: p.inner - 8, gap: 0.3 }); p.text(f.why, { size: 9, color: SOFT, x: m + 8, w: p.inner - 8, gap: 2.4 }); });

  p.need(70); p.y += 1; p.text(t("The eight indicators", "Səkkiz göstərici"), { bold: true, size: 13, gap: 2.5 });
  for (const i of CESI.indicators) { const k = i.id as (typeof INDICATORS)[number], y = p.y, q = v[k]; d.setFont("Inter", "normal"); d.setFontSize(9); d.setTextColor(...INK); d.text(pick([i.en, i.az], lang), m, y + 3); d.setTextColor(...SOFT); d.setFontSize(8); d.text(`${i.weight}%`, m + 66, y + 3, { align: "right" }); p.bar(m + 72, y + 1.6, 52, q ?? null, hex(scoreColour(q))); d.setFont("Inter", "bold"); d.setFontSize(9); d.setTextColor(...INK); d.text(q == null ? t("unknown", "naməlum") : n(q), m + 128, y + 3); d.setFont("Inter", "normal"); d.setFontSize(8); d.setTextColor(...SOFT); d.text(q == null ? t("too little recorded", "qeyd azdır") : `${pick(EVIDENCE[EV[k]], lang)}, ${t("known for", "məlum hissə")} ${z[`known_${k}`] ?? 0}%`, p.W - m, y + 3, { align: "right" }); p.y += 6.2; }
  p.y += 3; p.need(50); p.text(t("Facts", "Faktlar"), { bold: true, size: 13, gap: 2.5 });
  const rows: [string, string][] = [
    [t("Nearest main road", "Ən yaxın əsas yol"), `${s.major_name || "–"}, ${metresText(Math.max(5, s.major_m), lang)}, ${s.major_speed} ${t("km/h", "km/saat")}`],
    [t("Mapped crossings on through roads", "Tranzit yollarda keçidlər"), t(`${z.crossings} (${z.crossings_signal} with signals)`, `${z.crossings} (${z.crossings_signal} işıqforlu)`)],
    [t("Through roads over 150 m from a crossing", "Keçiddən 150 m-dən uzaq tranzit yollar"), `${n(z.gap_km, 1)} / ${n(z.through_km, 1)} km`],
    [t("Fine particles (PM2.5), 2020–2022 average", "İncə hissəciklər (PM2.5), 2020–2022 ortası"), `${n(z.pm25, 1)} µg/m³ (${t("WHO guideline 5", "ÜST norması 5")})`],
    [t("Tree crowns near the streets", "Küçə ətrafında ağac örtüyü"), `${n(z.canopy, 1)}%`], [t("Shade at 14:00 on 1 June", "1 iyun 14:00-da kölgə"), `${n(z.shade14)}%`],
    [t("Summer surface temperature", "Yay səth temperaturu"), `${n(z.lst, 1)} °C`], [t("Nearest park of 0.5 ha or more", "0,5 ha+ ən yaxın park"), s.park ? `${s.park.name ?? ""} ${metresText(s.park.m, lang)}`.trim() : t("over 1.4 km", "1,4 km-dən çox")],
    [t("Bus stops, construction sites", "Avtobus dayanacaqları, tikinti sahələri"), `${z.bus_stops}, ${z.construction}`], [t("Streets where the sidewalk is known", "Səkisi məlum olan küçələr"), `${z.sidewalk_known_pct}%`],
  ];
  for (const [a, b] of rows) { p.need(6); d.setFont("Inter", "normal"); d.setFontSize(9); d.setTextColor(...SOFT); d.text(a, m, p.y + 3); d.setTextColor(...INK); d.text(b, p.W - m, p.y + 3, { align: "right" }); p.y += 5; d.setDrawColor(...LINE); d.setLineWidth(0.15); d.line(m, p.y, p.W - m, p.y); p.y += 1; }
  p.y += 4; p.need(26); d.setFillColor(...EMERALD); d.rect(m, p.y, 0.8, 18, "F");
  p.text(t("How to read this", "Necə oxumaq lazımdır"), { bold: true, size: 9.5, x: m + 4, w: p.inner - 4, gap: 0.6 });
  p.text(t("The Child Environmental Safety Index combines eight indicators with fixed weights. A missing indicator is counted at 50 or at the average of the known ones, whichever is lower, so gaps never raise a score. Air and noise near streets are models. Crossings, sidewalks and lighting come from volunteers' mapping and may be incomplete: check them on site.", "Uşaqlar üçün Ekoloji Təhlükəsizlik İndeksi səkkiz göstəricini sabit çəkilərlə birləşdirir. Məlum olmayan göstərici 50 və ya məlumların ortası kimi (hansı azdırsa) sayılır, ona görə boşluqlar balı heç vaxt artırmır. Küçə havası və səs-küy modeldir. Keçid, səki və işıqlandırma könüllü xəritəçilərdən gəlir və natamam ola bilər: yerində yoxlayın."), { size: 8.5, color: SOFT, x: m + 4, w: p.inner - 4 });
  await saveFile(`safesteps-${fold(schoolName(s, t)).replace(/ /g, "-") || "school"}-${R}m.pdf`, p.blob());
}
