/** Field audits: the questions, how an answer is compared with the digital data, storage and the paper form. */
import spec from "../../../shared/audit.json";
import { CESI } from "@/engine/cesi";
import type { Block } from "@/engine/engine";
import { API } from "./base";
import { db } from "./reports";

export interface Item { id: string; type: "choice" | "number" | "multi"; en: string; az: string; options?: string[][]; min?: number; max?: number; map?: string }
export interface SectionSpec { id: string; en: string; az: string; items: Item[] }
export const AUDIT = spec as unknown as { version: string; safety: { en: string[]; az: string[] }; sections: SectionSpec[] };
export const ITEMS: Record<string, Item> = Object.fromEntries(AUDIT.sections.flatMap((s) => s.items).map((i) => [i.id, i]));
export type Answers = Record<string, string | number | string[] | undefined>;
export type Verdict = "agree" | "differ" | "new" | "context";
export interface Pair { item: string; field: string | number; digital: string | number | null; verdict: Verdict }
/** What the map said about the block on the day of the audit. Kept with the audit, because the data changes with every release. */
export interface Digital { street: string; district: string; cls: string; speed: number; speedSource: Block["speedSource"]; walk: number | null; light: number | null; crossM: number | null; db: number | null; canopy: number | null; shade14: number | null; construction: boolean; score: number | null }
export interface Audit { id: string; team: string; date: string; hour: number | null; school: string | null; schoolId: string | null; block: number; lon: number; lat: number; answers: Answers; digital: Digital; sent?: boolean }

export const digitalOf = (b: Block): Digital => ({ street: b.name, district: b.district, cls: b.cls, speed: b.speed, speedSource: b.speedSource, walk: b.sub.walk ?? null, light: b.sub.light ?? null, crossM: b.crossM, db: b.db, canopy: b.canopy, shade14: b.shade[14], construction: b.construction, score: b.score });

/** The same rules as the server (backend/app/routers/audits.py), plus the traffic count, which only the browser compares. "new" means the map knew nothing before. */
export function compare(a: Answers, d: Digital): Pair[] {
  const out: Pair[] = [], add = (item: string, field: string | number, digital: string | number | null, ok: boolean | null) => out.push({ item, field, digital, verdict: ok == null ? "new" : ok ? "agree" : "differ" });
  if (a.sidewalk) add("sidewalk", String(a.sidewalk), d.walk == null ? null : d.walk >= 40 ? "yes" : "no", d.walk == null ? null : (a.sidewalk !== "none") === d.walk >= 40);
  if (a.crossing && d.crossM != null) add("crossing", String(a.crossing), Math.round(d.crossM), (a.crossing !== "none") === d.crossM <= 150);
  if (typeof a.limit === "number" && d.speed) add("limit", a.limit, d.speed, d.speedSource === "assumed" ? null : Math.abs(a.limit - d.speed) <= 5);
  if (a.lamps) add("lamps", String(a.lamps), d.light == null ? null : d.light >= 50 ? "yes" : "no", d.light == null ? null : (a.lamps !== "none") === d.light >= 50);
  if (typeof a.db === "number" && d.db != null) add("db", a.db, Math.round(d.db), Math.abs(a.db - d.db) <= 6);
  const flow = (CESI.traffic_assumed.flow as Record<string, number>)[d.cls];
  if (typeof a.count === "number" && flow) { const v = a.count * 12; add("count", v, flow, v >= flow / 2 && v <= flow * 2); }
  return out;
}
export const answered = (a: Answers) => Object.values(a).filter((v) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)).length;
export const TEAM = /^[A-Za-z0-9-]{2,20}$/;

export async function listAudits(): Promise<Audit[]> { return ((await (await db()).getAll("audits")) as Audit[]).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)); }
export async function removeAudit(id: string) { await (await db()).delete("audits", id); }
/** Always kept on this device. Also sent to the project's server when there is one. */
export async function saveAudit(a: Audit): Promise<{ audit: Audit; warning?: string }> {
  let warning: string | undefined;
  if (API) {
    try {
      const r = await fetch(`${API}/audits`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ team: a.team, audited_on: a.date, hour: a.hour, lon: a.lon, lat: a.lat, school_id: a.schoolId, answers: a.answers }) });
      if (r.ok) a = { ...a, sent: true }; else { const j = await r.json().catch(() => null); warning = typeof j?.detail === "string" ? j.detail : `HTTP ${r.status}`; }
    } catch (e) { warning = (e as Error).message; }
  }
  await (await db()).put("audits", a); return { audit: a, warning };
}
export function auditCsv(all: Audit[]): string {
  const q = Object.keys(ITEMS), cell = (v: unknown) => { const s = v == null ? "" : Array.isArray(v) ? v.join("; ") : String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${/^[=+\-@]/.test(s) ? "'" : ""}${s.replace(/"/g, '""')}"` : s; };
  const M: (keyof Digital)[] = ["cls", "speed", "speedSource", "walk", "light", "crossM", "db", "canopy", "shade14", "construction", "score"];
  return [["team", "date", "hour", "school", "street", "district", "lon", "lat", ...q, ...M.map((k) => `map_${k}`)].join(","), ...all.map((a) => [a.team, a.date, a.hour, a.school, a.digital.street, a.digital.district, a.lon, a.lat, ...q.map((k) => a.answers[k]), ...M.map((k) => a.digital[k])].map(cell).join(","))].join("\n");
}
/** How often field and map agree, by question. */
export function agreement(all: Audit[]) {
  const t = new Map<string, { agree: number; differ: number; new: number }>();
  for (const a of all) for (const p of compare(a.answers, a.digital)) { const x = t.get(p.item) ?? { agree: 0, differ: 0, new: 0 }; if (p.verdict !== "context") x[p.verdict]++; t.set(p.item, x); }
  return [...t].map(([item, v]) => ({ item, ...v }));
}
