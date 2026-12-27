"use client";
import { cite, REF } from "@/lib/refs";
import { go } from "@/lib/nav";

/** Short citations. Outside sources open in a new tab, our own models lead to the methodology page. */
export function Cites({ ids }: { ids: string[] }) {
  return <>{ids.map((id, i) => { const r = REF[id]; if (!r) return null; return <span key={id}>{i > 0 && ", "}{r.url ? <a className="link" href={r.url} target="_blank" rel="noreferrer" title={r.title}>{cite(id)}</a> : <button type="button" className="link" title={r.title} onClick={() => go("research")}>{cite(id)}</button>}</span>; })}</>;
}
