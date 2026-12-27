import { AUDIT } from "./audit";
import { pick, trFor, type Lang } from "./i18n";
import { Doc, FOREST, INK, LINE, SOFT } from "./pdf";

/** The audit as a paper form, for classes that would rather not take phones into the street. */
export async function auditForm(lang: Lang): Promise<Blob> {
  const t = trFor(lang), p = await Doc.open(t("SafeSteps Baku field audit. Type the answers in under Research, Field audit. One form per street block.", "SafeSteps Baku sahə auditi. Cavabları Tədqiqat, Sahə auditi bölməsində daxil edin. Hər küçə tini üçün bir forma.")), { d, m } = p;
  p.header(t("Field audit, one street block", "Sahə auditi, bir küçə tini"));
  p.text(t("What is this street like for a child on foot?", "Bu küçə piyada uşaq üçün necədir?"), { size: 17, bold: true, gap: 2, lead: 1.15 });
  p.text(t("Walk the block from one junction to the next and back. About ten minutes.", "Tini bir yolayrıcından o birinə və geriyə keçin. Təxminən on dəqiqə."), { color: SOFT, gap: 3 });
  (lang === "az" ? AUDIT.safety.az : AUDIT.safety.en).forEach((s) => { const y = p.y; d.setFillColor(...FOREST); d.circle(m + 1.2, y + 2, 0.8, "F"); p.text(s, { size: 9.5, x: m + 5, w: p.inner - 5, gap: 0.8 }); });
  p.y += 3; const line = (label: string, x: number, w: number) => { d.setFont("Inter", "normal"); d.setFontSize(9); d.setTextColor(...SOFT); d.text(label, x, p.y + 4); d.setDrawColor(...LINE); d.line(x + d.getTextWidth(label) + 2, p.y + 4.6, x + w - 4, p.y + 4.6); };
  line(t("Team code", "Komanda kodu"), m, 60); line(t("Date", "Tarix"), m + 60, 50); line(t("Time", "Saat"), m + 110, 60); p.y += 9; line(t("School", "Məktəb"), m, 80); line(t("Street, from … to …", "Küçə, haradan … haraya …"), m + 80, p.inner - 80); p.y += 12;
  let q = 0;
  for (const s of AUDIT.sections) {
    p.need(30); p.text(pick([s.en, s.az], lang), { bold: true, size: 13, gap: 2 });
    for (const i of s.items) {
      q++; p.need(15); p.text(`${q}. ${pick([i.en, i.az], lang)}`, { size: 10, gap: 1.2 }); let x = m + 5; d.setFont("Inter", "normal"); d.setFontSize(9.5); d.setTextColor(...INK);
      if (i.options) for (const o of i.options) { const l = pick([o[1], o[2]], lang), w = d.getTextWidth(l) + 13; if (x + w > m + p.inner) { x = m + 5; p.y += 6; } d.setDrawColor(...INK); d.setLineWidth(0.3); if (i.type === "multi") d.rect(x, p.y + 0.4, 3.6, 3.6); else d.circle(x + 1.8, p.y + 2.2, 1.8); d.text(l, x + 5.5, p.y + 3.5); x += w; }
      else { d.setDrawColor(...INK); d.setLineWidth(0.3); d.rect(x, p.y, 24, 6.4); p.y += 1; }
      p.y += 8.4;
    }
    p.y += 1.5;
  }
  return p.blob();
}
