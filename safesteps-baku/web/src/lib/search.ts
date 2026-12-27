import type { SearchRow } from "./data";
import { loadJson } from "./data";

/** Fold case and the letters people type instead of Azerbaijani ones: "mekteb" finds "Məktəb". */
export const fold = (s: string) => s.toLocaleLowerCase("az").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ə/g, "e").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ö/g, "o").replace(/ü/g, "u").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export interface Hit { kind: string; name: string; alt: string; district: number; lon: number; lat: number; extra: number }
/** Kilometres from the centre of Baku. */
const far = (lon: number, lat: number) => Math.hypot((lon - 49.843) * 84.8, (lat - 40.377) * 111.1);
let index: Promise<{ row: SearchRow; key: string; words: string[] }[]> | null = null;
const BOOST: Record<string, number> = { school: 14, metro: 12, place: 10, park: 8, university: 4, library: 3, street: 6, rail: 2 };

export async function find(q: string, opt: { kinds?: string[]; limit?: number } = {}): Promise<Hit[]> {
  index ??= loadJson<SearchRow[]>("search.json").then((rows) => rows.map((row) => { const key = fold([row[1], row[2] || "", row[3] || ""].join(" ")); return { row, key, words: key.split(" ") }; }));
  const all = await index, f = fold(q);
  if (!f) return [];
  const want = f.split(" ");
  const out: [number, SearchRow][] = [];
  for (const { row, key, words } of all) {
    if (opt.kinds && !opt.kinds.includes(row[0])) continue;
    let s = 0, ok = true;
    for (const w of want) {
      const exact = words.includes(w), start = !exact && words.some((x) => x.startsWith(w));
      if (exact) s += 30; else if (start) s += 18; else if (w.length > 3 && key.includes(w)) s += 6; else { ok = false; break; }
    }
    if (!ok) continue;
    if (key.startsWith(f)) s += 12;
    // streets with a name in English are the ones people know, and of two with one name the central one is usually meant
    s += (BOOST[row[0]] ?? 0) + (row[0] === "street" ? Math.min(8, row[7] / 400) + (row[2] ? 6 : 0) - Math.min(6, far(row[5], row[6]) / 3) : 0) - Math.min(8, words.length);
    out.push([s, row]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, opt.limit ?? 8).map(([, r]) => ({ kind: r[0], name: r[1], alt: (r[2] || r[3] || "") as string, district: r[4], lon: r[5], lat: r[6], extra: r[7] }));
}
export const DISTRICT_IDS = ["yasamal", "nasimi", "sabail", "narimanov", "nizami", "khatai", "binagadi", "sabunchu", "surakhani", "khazar", "garadagh", "pirallahi"];
export const DISTRICT_NAME: Record<string, readonly [string, string]> = { yasamal: ["Yasamal", "Yasamal"], nasimi: ["Nasimi", "Nəsimi"], sabail: ["Sabail", "Səbail"], narimanov: ["Narimanov", "Nərimanov"], nizami: ["Nizami", "Nizami"], khatai: ["Khatai", "Xətai"], binagadi: ["Binagadi", "Binəqədi"], sabunchu: ["Sabunchu", "Sabunçu"], surakhani: ["Surakhani", "Suraxanı"], khazar: ["Khazar", "Xəzər"], garadagh: ["Garadagh", "Qaradağ"], pirallahi: ["Pirallahi", "Pirallahı"] };
