import refs from "../../../shared/references.json";

export interface Ref { id: string; short: string; kind: string; title: string; by: string; year: number | null; in: string; url: string | null; use: string[] }
export const REFS = refs.items as Ref[];
export const REF: Record<string, Ref> = Object.fromEntries(REFS.map((r) => [r.id, r]));
export const cite = (id: string) => REF[id]?.short ?? id;
