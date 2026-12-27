import { EMBED } from "./base";
import { TITLES } from "./boot";
import { useStore, VIEWS, type View } from "@/state/store";
import type { Lang } from "./i18n";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function pathFor(view: View, lang: Lang): string {
  if (EMBED) return `#${view}`;
  return `${BASE}/${lang}/${view === "home" ? "" : `${view}/`}`;
}
export function parsePath(path: string): { lang: Lang | null; view: View } {
  const seg = path.replace(BASE, "").split("/").filter(Boolean);
  const lang = seg[0] === "az" || seg[0] === "en" ? (seg[0] as Lang) : null;
  const v = seg[lang ? 1 : 0] as View;
  return { lang, view: VIEWS.includes(v) ? v : "home" };
}

/** The tab's title follows the section, so that history and bookmarks can be told apart. */
export function retitle(view: View, lang: Lang) { const x = TITLES[view][lang === "az" ? 1 : 0]; document.title = view === "home" ? "SafeSteps Baku" : `${x} · SafeSteps Baku`; }

/** Switch view without reloading: the map stays alive and flies instead of restarting. */
export function go(view: View, extra: Partial<ReturnType<typeof useStore.getState>> = {}) {
  const s = useStore.getState();
  s.set({ view, menu: false, panelOpen: true, selection: null, highlight: null, timeline: { ...s.timeline, on: false }, ...extra });
  const url = pathFor(view, s.lang); retitle(view, s.lang);
  if (EMBED) history.replaceState(null, "", url);
  else if (location.pathname !== url) history.pushState(null, "", url);
}
export function setLang(lang: Lang) {
  const s = useStore.getState();
  s.set({ lang });
  try { localStorage.setItem("safesteps.lang", lang); } catch { /* private mode */ }
  document.documentElement.lang = lang; retitle(s.view, lang);
  if (!EMBED) history.replaceState(null, "", pathFor(s.view, lang));
}
export function setTheme(theme: "light" | "dark") {
  useStore.getState().set({ theme });
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem("safesteps.theme", theme); } catch { /* private mode */ }
}
