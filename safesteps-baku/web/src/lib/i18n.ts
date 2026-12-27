import { useStore } from "@/state/store";

export type Lang = "en" | "az";
export const LANGS: Lang[] = ["en", "az"];
/** English and Azerbaijani side by side, so that no text can exist in one language only. */
export type Text = readonly [en: string, az: string];

export const pick = (t: Text, lang: Lang) => t[lang === "az" ? 1 : 0];
export type Tr = (en: string, az: string) => string;

/** One function per language for the whole life of the page, so that effects may depend on it. */
const TR: Record<Lang, Tr> = { en: (en) => en, az: (_, az) => az };
export const trFor = (lang: Lang): Tr => TR[lang];
export const useT = (): Tr => TR[useStore((s) => s.lang)];

const nf = new Map<string, Intl.NumberFormat>();
/** Azerbaijani writes 1 234,5 and English 1,234.5. */
export function num(v: number, lang: Lang, digits = 0): string {
  const k = `${lang}${digits}`;
  if (!nf.has(k)) nf.set(k, new Intl.NumberFormat(lang === "az" ? "de-DE" : "en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  return nf.get(k)!.format(v);
}
type Num = (v: number | null | undefined, digits?: number) => string;
const NUM: Record<Lang, Num> = { en: (v, d = 0) => (v == null || !Number.isFinite(v) ? "–" : num(v, "en", d)), az: (v, d = 0) => (v == null || !Number.isFinite(v) ? "–" : num(v, "az", d)) };
export const useNum = (): Num => NUM[useStore((s) => s.lang)];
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
