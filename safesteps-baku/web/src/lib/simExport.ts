import { classify } from "@/engine/cesi";
import { INDICATORS } from "@/engine/network";
import { INTERVENTIONS as IV, MEASURES, type Plan, type SimResult } from "@/engine/simulate";
import { CESI } from "@/engine/cesi";
import { bus } from "@/map/bus";
import { className } from "@/map/MapView";
import { scoreColour } from "@/map/ramps";
import { day, metresText, num, pick, trFor, type Lang } from "./i18n";
import { mapImage, saveFile } from "./download";
import { Doc, FOREST, hex, INK, LINE, SOFT } from "./pdf";
import { cite, REF } from "./refs";
import { fold } from "./search";

export interface SimShot { res: SimResult; plan: Plan; years: number; hour: number; x: number; title: string; sub: string; lang: Lang; left: number; bottom: number }
const NOTE = ["Hypothetical scenario", "Fərziyyə ssenarisi"] as const;
const amount = (p: Plan, k: (typeof MEASURES)[number], lang: Lang) => { const v = p[k]; return typeof v !== "number" ? "" : k === "speed" ? `${v} ${lang === "az" ? "km/saat" : "km/h"}` : k === "park" || k === "parking" ? `${num(v, lang)} m²` : num(v, lang); };

/** The map as it is on screen, without the panel, with the scores and the word "hypothetical" burnt in: the picture must never travel without them. */
async function picture(s: SimShot, wide = 1600): Promise<HTMLCanvasElement | null> {
  const map = bus.map!, raw = await mapImage(map); if (!raw) return null;
  const im = new Image(); im.src = raw; await im.decode();
  const c = map.getCanvas(), k = c.width / c.clientWidth, x0 = s.left * k, y0 = 56 * k, w = c.width - x0, h = c.height - y0 - s.bottom * k, cv = document.createElement("canvas"), f = wide / w, t = trFor(s.lang);
  const band = 96, H = Math.round(h * f); cv.width = wide; cv.height = H + band; const g = cv.getContext("2d")!; g.drawImage(im, x0, y0, w, h, 0, 0, wide, H);
  const X = wide * s.x; g.fillStyle = "#fff"; g.fillRect(X - 1.5, 0, 3, H);
  const tag = (text: string, v: number | null, right: boolean) => { g.font = "600 26px Inter,sans-serif"; const q = `${text}  ${v == null ? "–" : num(v, s.lang)}`, W = g.measureText(q).width + 58, px = right ? X + 16 : X - 16 - W; g.fillStyle = "#182522"; g.beginPath(); g.roundRect(px, 18, W, 46, 9); g.fill(); g.fillStyle = scoreColour(v); g.beginPath(); g.arc(px + 23, 41, 9, 0, 7); g.fill(); g.fillStyle = "#fff"; g.textBaseline = "middle"; g.fillText(q, px + 42, 42); };
  tag(t("Today", "Bu gün"), s.res.before.score, false); tag(t("Proposal", "Təklif"), s.res.after.score, true);
  g.fillStyle = "#0b3d32"; g.fillRect(0, H, wide, band); g.fillStyle = "#fff"; g.textBaseline = "alphabetic"; g.font = "650 28px Inter,sans-serif"; g.fillText(`${s.title}. ${t(...NOTE)}`, 28, H + 40);
  g.font = "400 21px Inter,sans-serif"; g.fillStyle = "#ddf4e8"; g.fillText(MEASURES.filter((m) => s.plan[m]).map((m) => { const a = amount(s.plan, m, s.lang); return `${t(IV.measures[m].en, IV.measures[m].az)}${a ? ` (${a})` : ""}`; }).join("; "), 28, H + 74, wide - 56);
  g.font = "400 15px Inter,sans-serif"; const credit = "SafeSteps Baku. © OpenStreetMap contributors, Overture Maps, Meta/WRI"; g.fillStyle = "#b9d8ca"; g.fillText(credit, wide - 28 - g.measureText(credit).width, H + 30);
  return cv;
}
const file = (s: SimShot, ext: string) => `safesteps-scenario-${fold(s.title).replace(/ /g, "-") || "street"}.${ext}`;

export async function simPicture(s: SimShot) {
  const c = await picture(s); if (!c) throw new Error("map"); const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png")); if (b) await saveFile(file(s, "png"), b);
}

export async function simPdf(s: SimShot) {
  const t = trFor(s.lang), n = (v: number | null | undefined, d = 0) => (v == null ? "–" : num(v, s.lang, d)), { before: a, after: b } = s.res;
  const p = await Doc.open(t("SafeSteps Baku. Hypothetical scenario: a model run, not a plan or a promise. Street data © OpenStreetMap contributors (ODbL), buildings © Overture Maps.", "SafeSteps Baku. Fərziyyə ssenarisi: model hesablaması, plan və ya vəd deyil. Küçə məlumatı © OpenStreetMap iştirakçıları (ODbL), binalar © Overture Maps."));
  const { d, m } = p;
  p.header(`${t(...NOTE)}  ·  ${day(new Date().toISOString().slice(0, 10), s.lang)}`);
  p.text(s.title, { size: 20, bold: true, gap: 0.5, lead: 1.15 }); p.text(`${s.sub}  ·  ${metresText(s.res.metres, s.lang)}`, { color: SOFT, gap: 4 });
  const pic = await picture(s, 1500);
  if (pic) { const w = p.inner, h = Math.min(100, (w * pic.height) / pic.width), W = (h * pic.width) / pic.height; d.addImage(pic.toDataURL("image/jpeg", 0.88), "JPEG", m + (w - W) / 2, p.y, W, h); p.y += h + 5; }
  p.text(t(`The index would move from ${n(a.score)} (${className(classify(a.score), "en").toLowerCase()}) to ${n(b.score)} (${className(classify(b.score), "en").toLowerCase()}), ${s.years} years after planting.`, `Əkindən ${s.years} il sonra indeks ${n(a.score)}-dən (${className(classify(a.score), "az").toLowerCase()}) ${n(b.score)}-ə (${className(classify(b.score), "az").toLowerCase()}) dəyişərdi.`), { size: 11.5, bold: true, gap: 4 });
  for (const i of CESI.indicators) { const k = i.id as (typeof INDICATORS)[number]; if (k === "clean") continue; const y = p.y, u = a.sub[k], v = b.sub[k]; d.setFont("Inter", "normal"); d.setFontSize(9); d.setTextColor(...INK); d.text(pick([i.en, i.az], s.lang), m, y + 3); p.bar(m + 72, y + 1.6, 60, v ?? null, hex(scoreColour(v))); if (u != null) { d.setFillColor(...INK); d.rect(m + 72 + 0.6 * u - 0.25, y + 0.9, 0.5, 3, "F"); } d.text(`${u == null ? t("unknown", "naməlum") : n(u)}  →  ${v == null ? t("unknown", "naməlum") : n(v)}`, p.W - m, y + 3, { align: "right" }); p.y += 5.8; }
  p.text(t("The dark tick marks today's value.", "Tünd xətt bugünkü dəyərdir."), { size: 8, color: SOFT, gap: 4 });
  p.text(t("Measures and assumptions", "Tədbirlər və fərziyyələr"), { bold: true, size: 13, gap: 2 });
  const used = new Set<string>();
  for (const k of MEASURES) if (s.plan[k]) { const q = IV.measures[k], v = amount(s.plan, k, s.lang); p.need(12); p.text(`${t(q.en, q.az)}${v ? `: ${v}` : ""}`, { bold: true, size: 10, gap: 0.3 }); q.refs.forEach((r) => used.add(r)); p.text(`${t(q.why_en, q.why_az)} (${q.refs.map(cite).join(", ")})`, { size: 9, color: SOFT, gap: 2.2 }); }
  p.text(t("Only this street's own traffic changes. Cars that move to other streets are not modelled, and the city's background PM2.5 stays the same. Pipes, cables, sight lines and ownership need a survey.", "Yalnız bu küçənin nəqliyyatı dəyişir. Başqa küçələrə keçən avtomobillər modelləşdirilmir, şəhərin fon PM2.5 səviyyəsi eyni qalır. Borular, kabellər, görünüş və mülkiyyət yoxlanmalıdır."), { size: 9, color: SOFT, gap: 4 });
  p.text(t("Sources", "Mənbələr"), { bold: true, size: 11, gap: 1.5 });
  for (const id of used) { const r = REF[id]; p.text(`${r.by}. ${r.title}. ${r.in}${r.year ? `, ${r.year}` : ""}.${r.url ? ` ${r.url}` : ""}`, { size: 8, color: SOFT, gap: 0.8 }); }
  await saveFile(file(s, "pdf"), p.blob()); void FOREST; void LINE;
}
