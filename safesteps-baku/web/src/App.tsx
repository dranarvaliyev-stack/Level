"use client";
import { lazy, Suspense, useEffect, useState } from "react";
import { useStore, VIEWS, type View } from "@/state/store";
import { EMBED } from "@/lib/base";
import { parsePath, retitle } from "@/lib/nav";
import { useT, type Lang } from "@/lib/i18n";
import { TopBar } from "@/ui/TopBar";
import { Dock } from "@/ui/Dock";
import { MapControls } from "@/ui/MapControls";
import { Legend } from "@/ui/Legend";
import { Icon } from "@/ui/icons";
import { Spinner } from "@/ui/kit";
import { frameView } from "@/map/camera";

const MapView = lazy(() => import("@/map/MapView"));
const Home = lazy(() => import("@/views/Home"));
const Explore = lazy(() => import("@/views/Explore"));
const Routes = lazy(() => import("@/views/Routes"));
const Schools = lazy(() => import("@/views/Schools"));
const Dashboard = lazy(() => import("@/views/Dashboard"));
const Reimagine = lazy(() => import("@/views/Reimagine"));
const Report = lazy(() => import("@/views/Report"));
const Research = lazy(() => import("@/views/Research"));
const About = lazy(() => import("@/views/About"));
const Assistant = lazy(() => import("@/assistant/Assistant"));
const Compare = lazy(() => import("@/map/Compare"));

/** Views that sit beside the map, and pages that cover it. */
const DOCKED: View[] = ["map", "routes", "schools", "reimagine", "report"];

export default function App({ lang: l0, view: v0 }: { lang: Lang; view: View }) {
  const [boot] = useState(() => { useStore.setState({ lang: l0, view: v0, layers: v0 === "map" || v0 === "home" ? { streets: true } : {} }); return true; });
  const view = useStore((s) => s.view), assistant = useStore((s) => s.assistant), timeline = useStore((s) => s.timeline.on);
  const [mounted, setMounted] = useState(false);
  const t = useT();

  useEffect(() => {
    const s = useStore.getState();
    const theme = (document.documentElement.dataset.theme as "light" | "dark") || "light";
    s.set({ theme });
    if (EMBED) {
      const read = () => { const h = location.hash.slice(1) as View; if (VIEWS.includes(h) && h !== useStore.getState().view) useStore.getState().set({ view: h, selection: null, highlight: null }); };
      try { const sl = localStorage.getItem("safesteps.lang"); if (sl === "az" || sl === "en") s.set({ lang: sl }); } catch { /* no storage */ }
      read(); addEventListener("hashchange", read); setMounted(true);
      // the page around the frame may switch the theme at any time
      const watch = new MutationObserver(() => { const x = document.documentElement.dataset.theme; if ((x === "light" || x === "dark") && x !== useStore.getState().theme) useStore.getState().set({ theme: x }); });
      watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      return () => { removeEventListener("hashchange", read); watch.disconnect(); };
    }
    const pop = () => { const p = parsePath(location.pathname); useStore.getState().set({ view: p.view, ...(p.lang ? { lang: p.lang } : {}), selection: null, highlight: null }); retitle(p.view, p.lang ?? useStore.getState().lang); };
    addEventListener("popstate", pop); setMounted(true);
    return () => removeEventListener("popstate", pop);
  }, []);

  useEffect(() => { if (mounted) frameView(view); }, [view, mounted]);
  void boot;

  // the map starts with the first section that shows it and then stays: pages of text and charts do not wait for it
  const docked = DOCKED.includes(view), shown = docked || view === "home", [map, setMap] = useState(false);
  useEffect(() => { if (shown) setMap(true); }, [shown]);
  return (
    <div className="relative h-dvh w-full overflow-hidden bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-accent focus:px-4 focus:py-2 focus:text-accent-ink">{t("Skip to content", "Məzmuna keç")}</a>
      <div className="absolute inset-0">
        {mounted && map && <Suspense fallback={null}><MapView /></Suspense>}
        {timeline && <Suspense fallback={null}><Compare /></Suspense>}
      </div>
      <TopBar />
      <main id="main" tabIndex={-1} className="contents">
        <Suspense fallback={docked ? <Dock title=""><Spinner label={t("Loading", "Yüklənir")} /></Dock> : null}>
          {view === "home" && <Home />}
          {view === "map" && <Explore />}
          {view === "routes" && <Routes />}
          {view === "schools" && <Schools />}
          {view === "dashboard" && <Dashboard />}
          {view === "reimagine" && <Reimagine />}
          {view === "report" && <Report />}
          {view === "research" && <Research />}
          {view === "about" && <About />}
        </Suspense>
      </main>
      {docked && <><Legend /><MapControls /></>}
      {assistant && <Suspense fallback={null}><Assistant /></Suspense>}
      <NoMap />
    </div>
  );
}

/** Shown when the browser cannot draw the map. Lists, reports and charts still work. */
function NoMap() {
  const t = useT(), [bad, set] = useState(false);
  useEffect(() => { const c = document.createElement("canvas"); if (!c.getContext("webgl2")) set(true); }, []);
  if (!bad) return null;
  return <div role="alert" className="absolute bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg bg-panel px-4 py-3 text-[14px] shadow-float"><Icon name="warn" />{t("This browser cannot draw the map (WebGL 2 is off). Lists and reports still work.", "Bu brauzer xəritəni göstərə bilmir (WebGL 2 söndürülüb). Siyahılar və hesabatlar işləyir.")}</div>;
}
