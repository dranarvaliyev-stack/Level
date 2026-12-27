/** Where the site is served from. Works at a domain root, in a folder and inside a sandboxed preview. */
export const EMBED = process.env.NEXT_PUBLIC_EMBED === "1";
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function asset(path: string): string {
  let p = path.replace(/^\//, "");
  if (EMBED) p = p.replace(/\.geojson$/, ".geo.json"); // a file type every host knows
  if (EMBED && typeof document !== "undefined") return new URL(p, document.baseURI.split("#")[0]).href;
  return `${BASE}/${p}`;
}
export function absolute(path: string): string {
  return typeof location === "undefined" ? asset(path) : new URL(asset(path), location.href).href;
}

/** The optional API: shared hazard reports, field audits and the language model. Without it the site works on this device alone, see docs/API_KEYS.md. */
export const API = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
