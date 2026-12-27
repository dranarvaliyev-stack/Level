"use client";
import { useEffect, useRef, useState } from "react";
import { useStore, type View } from "@/state/store";
import { go, pathFor, setLang, setTheme } from "@/lib/nav";
import { useT } from "@/lib/i18n";
import { Icon, Mark } from "./icons";
import { cx } from "./kit";
import { Search } from "./Search";

export function useNav() {
  const t = useT();
  return [
    { id: "home", icon: "home", short: t("Home", "Ana səhifə"), full: t("Home", "Ana səhifə") },
    { id: "map", icon: "map", short: t("Explore map", "Xəritə"), full: t("Explore Map", "Xəritəni araşdır") },
    { id: "routes", icon: "route", short: t("Safe routes", "Marşrutlar"), full: t("Safe Routes", "Təhlükəsiz marşrutlar") },
    { id: "schools", icon: "school", short: t("Schools", "Məktəblər"), full: t("School Environment", "Məktəb ətrafı") },
    { id: "dashboard", icon: "chart", short: t("Dashboard", "Göstəricilər"), full: t("Environmental Dashboard", "Ekoloji göstəricilər") },
    { id: "reimagine", icon: "cube", short: t("Reimagine Baku", "Bakını dəyiş"), full: t("Reimagine Baku", "Bakını yenidən təsəvvür et") },
    { id: "report", icon: "flag", short: t("Report a hazard", "Təhlükəni bildir"), full: t("Report a Hazard", "Təhlükəni bildir") },
    { id: "research", icon: "book", short: t("Research", "Tədqiqat"), full: t("Research & Methodology", "Tədqiqat və metodologiya") },
    { id: "about", icon: "info", short: t("About", "Haqqımızda"), full: t("About Us", "Haqqımızda") },
  ] as { id: View; icon: string; short: string; full: string }[];
}

export function TopBar() {
  const { view, lang, theme, menu, assistant, set } = useStore();
  const t = useT(), nav = useNav();
  const [find, setFind] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") set({ menu: false }); };
    const out = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest("[data-menu]")) set({ menu: false }); };
    addEventListener("keydown", esc); addEventListener("pointerdown", out);
    menuRef.current?.querySelector("a")?.focus();
    return () => { removeEventListener("keydown", esc); removeEventListener("pointerdown", out); };
  }, [menu, set]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); setFind(true); } }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);

  const link = (id: View) => ({ href: pathFor(id, lang), onClick: (e: React.MouseEvent) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(id); }, "aria-current": view === id ? ("page" as const) : undefined });
  return (
    <header className="absolute inset-x-0 top-0 z-30 border-b border-line bg-panel">
      <div className="flex h-14 items-center gap-1 pl-3 pr-2 sm:pl-4">
        <a {...link("home")} className="mr-2 flex shrink-0 items-center gap-2.5 rounded-md" aria-label="SafeSteps Baku">
          <Mark size={30} />
          <span className="text-[17px] font-semibold tracking-[-0.02em]">SafeSteps <span className="font-normal text-ink2">Baku</span></span>
        </a>
        <nav aria-label={t("Main", "Əsas")} className="hidden min-w-0 flex-1 items-stretch self-stretch min-[1272px]:flex">
          {nav.map((n) => (
            <a key={n.id} {...link(n.id)} className={cx("relative flex items-center whitespace-nowrap px-[7px] text-[14px] min-[1340px]:px-[11px] transition-colors", view === n.id ? "font-semibold text-ink" : "text-ink2 hover:text-ink")}>
              {n.short}{view === n.id && <span className="absolute inset-x-[7px] bottom-0 min-[1340px]:inset-x-[11px] h-[2.5px] rounded-t bg-emerald" />}
            </a>
          ))}
        </nav>
        <span className="min-w-0 flex-1 truncate text-center text-[14px] font-medium text-ink2 min-[1272px]:hidden max-sm:hidden">{view !== "home" && nav.find((n) => n.id === view)?.full}</span>
        <span className="flex-1 sm:hidden" />
        <button type="button" className="icon-btn" onClick={() => setFind(true)} aria-label={t("Search streets, schools and parks", "Küçə, məktəb və park axtar")} title={`${t("Search", "Axtarış")}  /`}><Icon name="search" /></button>
        <button type="button" className="icon-btn text-[13px] font-semibold" onClick={() => setLang(lang === "az" ? "en" : "az")} aria-label={lang === "az" ? "EN: Switch to English" : "AZ: Azərbaycan dilinə keç"}>{lang === "az" ? "EN" : "AZ"}</button>
        <button type="button" className="icon-btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? t("Light mode", "İşıqlı rejim") : t("Dark mode", "Tünd rejim")}><Icon name={theme === "dark" ? "sun" : "moon"} /></button>
        <button type="button" onClick={() => set({ assistant: !assistant })} aria-pressed={assistant} className="ml-1 flex h-10 items-center gap-2 rounded-lg bg-accent px-3 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-[color-mix(in_oklab,var(--accent)_86%,var(--color-emerald))]">
          <Icon name="chat" size={19} /><span className="max-md:sr-only">{t("Ask the Guardian", "Bələdçiyə sual ver")}</span>
        </button>
        <button type="button" data-menu className="icon-btn min-[1272px]:hidden" aria-expanded={menu} aria-label={t("Menu", "Menyu")} onClick={() => set({ menu: !menu })}><Icon name={menu ? "close" : "menu"} /></button>
      </div>
      {menu && (
        <div ref={menuRef} className="absolute right-2 top-[60px] w-[min(340px,calc(100vw-16px))] rounded-xl border border-line bg-panel p-2 shadow-float min-[1272px]:hidden">
          <nav aria-label={t("Sections", "Bölmələr")}>
            {nav.map((n) => <a key={n.id} {...link(n.id)} className={cx("flex min-h-[46px] items-center gap-3 rounded-lg px-3 text-[15.5px]", view === n.id ? "bg-tint font-semibold" : "hover:bg-sunk")}><Icon name={n.icon} className="text-ink2" />{n.full}</a>)}
          </nav>
        </div>
      )}
      {find && <Search onClose={() => setFind(false)} />}
    </header>
  );
}
