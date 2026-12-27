import { INDICATORS } from "@/engine/network";
import { CESI } from "@/engine/cesi";
import { scoreColour } from "@/map/ramps";
import { cityLosses } from "./city";
import type { Air, District, Research } from "./data";
import { day, metresText, num, pick, trFor, type Lang } from "./i18n";
import { Doc, hex, INK, LINE, SOFT } from "./pdf";
import { REFS } from "./refs";
import { DISTRICT_NAME } from "./search";

/** Two or three pages for a council meeting: the key figures, the chosen districts side by side, what to fix first and where. */
export async function cityPdf(o: { D: District[]; R: Research; A: Air; chosen: string[]; lang: Lang; gaps: GeoJSON.Feature[]; trees: GeoJSON.Feature[] }): Promise<Blob> {
  const { D, R, A, lang } = o, t = trFor(lang), n = (v: number | null | undefined, d = 0) => (v == null ? "–" : num(v, lang, d)), nm = (id: string) => pick(DISTRICT_NAME[id], lang), C = o.chosen.map((id) => D.find((d) => d.id === id)!).filter(Boolean);
  const p = await Doc.open(t("SafeSteps Baku. Street data © OpenStreetMap contributors (ODbL). Contains modified Copernicus Sentinel data and USGS Landsat data. Estimates for planning, not a guarantee of safety.", "SafeSteps Baku. Küçə məlumatı © OpenStreetMap iştirakçıları (ODbL). Copernicus Sentinel və USGS Landsat məlumatlarından istifadə olunub. Planlaşdırma üçün təxmindir, təhlükəsizlik zəmanəti deyil.")), { d, m } = p;
  p.header(`${t("City summary", "Şəhər xülasəsi")}  ·  ${day(new Date().toISOString().slice(0, 10), lang)}`);
  p.text(t("What Baku's streets are like for children", "Bakının küçələri uşaqlar üçün necədir"), { size: 20, bold: true, lead: 1.15, gap: 3 });
  const key: [string, string][] = [
    [`${n(R.children_loud_pct)}%`, t("of children live on streets with about 65 dB of traffic noise or more (model)", "uşaq təxminən 65 dB və daha səsli küçələrdə yaşayır (model)")], [`${n(R.gap_pct)}%`, t("of built-up through roads are over 150 m from a mapped crossing", "məskən ərazidəki tranzit yol xəritədəki keçiddən 150 m-dən uzaqdır")], [`${n(R.children_park15_pct)}%`, t("of children can walk to a park of half a hectare in 15 minutes", "uşaq yarım hektarlıq parka 15 dəqiqəyə çata bilir")],
    [`${n(R.school_major100_pct)}%`, t("of schools stand within 100 m of a main road", "məktəb əsas yoldan 100 m-ə qədərdir")], [`${n(R.school_cross250_pct)}%`, t("of schools have a mapped crossing within a 250 m walk", "məktəbin 250 m piyada məsafəsində keçid var")], [`${n(A.days_over_15)}%`, t("of days at the one monitor were over the WHO daily guideline for PM2.5 (measured)", "gün yeganə cihazda ÜST-nin gündəlik PM2.5 normasından yuxarı olub (ölçülüb)")],
  ];
  const w = p.inner / 3, top = p.y; key.forEach(([v, l], i) => { const x = m + (i % 3) * w; p.y = top + Math.floor(i / 3) * 23; p.text(v, { x, w: w - 5, size: 19, bold: true, gap: 0, lead: 1.2, keep: true }); p.text(l, { x, w: w - 6, size: 8.5, color: SOFT, keep: true }); }); p.y = top + 48; p.rule(5);

  if (C.length) {
    p.text(t("Districts side by side", "Rayonlar yan-yana"), { bold: true, size: 13, gap: 2.5 });
    const cw = 27, x0 = m + p.inner - cw * C.length, line = (name: string, cells: string[], bold = false) => { p.need(6.4); const y = p.y; d.setFont("Inter", bold ? "bold" : "normal"); d.setFontSize(9); d.setTextColor(...(bold ? INK : SOFT)); d.text(name, m, y + 3.4); d.setTextColor(...INK); cells.forEach((c, i) => d.text(c, x0 + cw * (i + 1), y + 3.4, { align: "right" })); d.setDrawColor(...LINE); d.line(m, y + 5.4, m + p.inner, y + 5.4); p.y += 6.2; };
    line("", C.map((c) => nm(c.id)), true); line(t("Under-18s", "18 yaşadək"), C.map((c) => n(c.u18)));
    const y = p.y; line(t("Safety index, 0–100", "Təhlükəsizlik indeksi, 0–100"), C.map((c) => n(c.cesi, 1)), true); C.forEach((c, i) => { d.setFillColor(...hex(scoreColour(c.cesi))); d.roundedRect(x0 + cw * (i + 1) - 14, y + 0.7, 3, 3, 0.7, 0.7, "F"); });
    for (const i of CESI.indicators) line(pick([i.en, i.az], lang), C.map((c) => n(c.sub[i.id]?.score)));
    const F: [string, (c: District) => string][] = [[t("Through roads over 150 m from a crossing", "Keçiddən 150 m-dən uzaq tranzit yollar"), (c) => `${n(c.gap_pct)}%`], [t("Children within 15 minutes of a park", "Parka 15 dəqiqəlik məsafədə uşaqlar"), (c) => `${n(c.park15_pct)}%`], [t("Tree cover along the streets", "Küçə boyu ağac örtüyü"), (c) => `${n(c.canopy_street, 1)}%`], [t("Summer surface temperature", "Yay səth temperaturu"), (c) => `${n(c.lst, 1)} °C`], [t("PM2.5, yearly", "PM2.5, illik"), (c) => `${n(c.pm25, 1)} µg/m³`], [t("Schools near a main road", "Əsas yola yaxın məktəblər"), (c) => `${n(c.school_major100_pct)}%`]];
    for (const [k, f] of F) line(k, C.map(f)); p.y += 4;
  }

  p.need(60); p.text(t("What to fix first", "Əvvəlcə nəyi düzəltməli"), { bold: true, size: 13, gap: 1 }); p.text(t("Points of 100 that each indicator costs the index on the streets where children live.", "Uşaqların yaşadığı küçələrdə hər göstəricinin indeksdən apardığı bal, 100-dən."), { size: 9, color: SOFT, gap: 2.5 });
  const L = cityLosses(D); for (const x of L) { const i = CESI.indicators.find((q) => q.id === x.id)!, y = p.y; d.setFont("Inter", "normal"); d.setFontSize(9); d.setTextColor(...INK); d.text(pick([i.en, i.az], lang), m, y + 3); p.bar(m + 72, y + 1.5, 62, (x.lost / 12) * 100, x.known < 50 ? [168, 200, 214] : [36, 123, 160]); d.text(n(x.lost, 1), m + 145, y + 3, { align: "right" }); d.setTextColor(...SOFT); d.setFontSize(8); d.text(`${t("known for", "məlum hissə")} ${n(x.known)}%`, m + p.inner, y + 3, { align: "right" }); p.y += 5.6; }
  p.y += 4;
  const places = (title: string, f: GeoJSON.Feature[], what: (q: any) => string) => { const seen = new Set<string>(), T = f.filter((g) => { const q = g.properties!; if (!q.n || seen.has(q.n)) return false; seen.add(q.n); return true; }).slice(0, 10); if (!T.length) return; p.need(64); p.text(title, { bold: true, size: 12, gap: 2 }); T.forEach((g, i) => { const q = g.properties!, y = p.y; p.need(5.6); d.setFont("Inter", "normal"); d.setFontSize(9); d.setTextColor(...SOFT); d.text(String(i + 1), m + 3, y + 3, { align: "right" }); d.setTextColor(...INK); d.text(`${q.n}, ${nm(q.d)}`, m + 6, y + 3); d.setTextColor(...SOFT); d.text(what(q), m + p.inner, y + 3, { align: "right" }); p.y += 5.2; }); p.y += 4; };
  places(t("Where a new crossing would help most", "Yeni keçidin ən çox kömək edəcəyi yerlər"), o.gaps, (q) => t(`${metresText(q.m, lang)} to a crossing, limit ${q.v} km/h, school at ${metresText(Math.max(10, q.sm), lang)}`, `keçidə ${metresText(q.m, lang)}, hədd ${q.v} km/saat, məktəb ${metresText(Math.max(10, q.sm), lang)}`));
  places(t("Where shade trees would help most", "Kölgə ağaclarının ən çox kömək edəcəyi yerlər"), o.trees, (q) => t(`${n(q.ca, 1)}% tree cover, ${n(q.t)} °C ground, school at ${metresText(Math.max(10, q.sm), lang)}`, `ağac örtüyü ${n(q.ca, 1)}%, yer ${n(q.t)} °C, məktəb ${metresText(Math.max(10, q.sm), lang)}`));
  p.need(40); p.text(t("How far to trust this", "Buna nə qədər güvənmək olar"), { bold: true, size: 12, gap: 1.5 });
  p.text(t(`Sidewalks are recorded for ${n(R.known_pct.walk)}% of street length and lighting for ${n(R.known_pct.light, 1)}%. Crossings come from volunteer mapping, so a gap may be a crossing nobody mapped: check each site before acting. Baku publishes no traffic counts, so noise and exhaust exposure are models built on assumed traffic. A missing indicator never raises a score. The index has not yet been validated by field surveys.`, `Səkilər küçə uzunluğunun ${n(R.known_pct.walk)}%-i, işıqlandırma ${n(R.known_pct.light, 1)}%-i üçün qeyd olunub. Keçidlər könüllü xəritələmədəndir: boşluq qeyd olunmamış keçid ola bilər, hər yeri əvvəlcə yoxlayın. Bakı nəqliyyat sayımı dərc etmir, buna görə səs-küy və işlənmiş qaz fərz olunan axına əsaslanan modeldir. Çatmayan göstərici balı heç vaxt artırmır. İndeks hələ sahə müşahidələri ilə yoxlanmayıb.`), { size: 9, color: SOFT, gap: 4 });
  p.text(t("Main sources", "Əsas mənbələr"), { bold: true, size: 11, gap: 1.5 }); for (const r of REFS.filter((r) => ["osm", "shen2024", "chmv2", "landsat", "who2021", "who2018noise"].includes(r.id))) p.text(`${r.by}. ${r.title}. ${r.in}. ${r.url}`, { size: 8, color: SOFT, gap: 0.6 });
  void INDICATORS; return p.blob();
}
