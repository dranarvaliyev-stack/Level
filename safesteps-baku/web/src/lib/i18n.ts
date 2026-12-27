import { useStore } from "@/state/store";

export type Lang = "en" | "az";
export const LANGS: Lang[] = ["en", "az"];
/** English and Azerbaijani side by side, so that no text can exist in one language only. */
export type Text = readonly [en: string, az: string];

export const pick = (t: Text, lang: Lang) => t[lang === "az" ? 1 : 0];
export type Tr = (en: string, az: string) => string;

export function useT(): Tr {
  const lang = useStore((s) => s.lang);
  return (en, az) => (lang === "az" ? az : en);
}
export const trFor = (lang: Lang): Tr => (en, az) => (lang === "az" ? az : en);

const nf = new Map<string, Intl.NumberFormat>();
/** Azerbaijani writes 1 234,5 and English 1,234.5. */
export function num(v: number, lang: Lang, digits = 0): string {
  const k = `${lang}${digits}`;
  if (!nf.has(k)) nf.set(k, new Intl.NumberFormat(lang === "az" ? "de-DE" : "en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  return nf.get(k)!.format(v);
}
export function useNum() {
  const lang = useStore((s) => s.lang);
  return (v: number | null | undefined, digits = 0) => (v == null || !Number.isFinite(v) ? "–" : num(v, lang, digits));
}
const MONTHS: Record<Lang, string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  az: ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avq", "sen", "okt", "noy", "dek"],
};
/** "2026-07-03" to "3 Jul 2026" */
export function day(iso: string, lang: Lang): string {
  const [y, m, d] = iso.split("-").map(Number);
  return d ? `${d} ${MONTHS[lang][m - 1]} ${y}` : m ? `${MONTHS[lang][m - 1]} ${y}` : `${y}`;
}
export const metresText = (m: number, lang: Lang) => (m >= 995 ? `${num(m / 1000, lang, 1)} km` : `${num(Math.round(m / 10) * 10, lang)} m`);
