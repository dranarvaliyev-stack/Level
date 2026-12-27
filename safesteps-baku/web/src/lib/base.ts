/** Where the site is served from. Works at a domain root, in a folder and inside a sandboxed preview. */
export const EMBED = process.env.NEXT_PUBLIC_EMBED === "1";
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function asset(path: string): string {
  const p = path.replace(/^\//, "");
  if (EMBED && typeof document !== "undefined") return new URL(p, document.baseURI.split("#")[0]).href;
  return `${BASE}/${p}`;
}
export function absolute(path: string): string {
  return typeof location === "undefined" ? asset(path) : new URL(asset(path), location.href).href;
}

/** Optional services. Each one is off until its variable is set, see docs/API_KEYS.md. */
export const API = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
export const KEYS = {
  mapbox: process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? "",
  google: process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ?? "",
  mapillary: process.env.NEXT_PUBLIC_MAPILLARY_TOKEN ?? "",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};
