"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/state/store";
import { loadJson, type Air, type Research } from "@/lib/data";
import { go } from "@/lib/nav";
import { useNum, useT } from "@/lib/i18n";
import { bus } from "@/map/bus";
import { HOME_CAMERA } from "@/map/camera";
import { Icon } from "@/ui/icons";
import { cx, EvidenceTag } from "@/ui/kit";
import { DayChart } from "@/ui/DayChart";
import { useWide } from "@/ui/Dock";

type Scene = "life" | "first" | "greener";

export default function Home() {
  const t = useT(), n = useNum(), lang = useStore((s) => s.lang), wide = useWide(1000);
  const [air, setAir] = useState<Air | null>(null), [res, setRes] = useState<Research | null>(null), [scene, setScene] = useState<Scene | null>(null);
  useEffect(() => { loadJson<Air>("air.json").then(setAir).catch(() => {}); loadJson<Research>("research.json").then(setRes).catch(() => {}); }, []);
  useEffect(() => { useStore.getState().set({ layers: { streets: true }, colourBy: "cesi", threeD: true, basemap: "streets" }); return () => { (window as any).__homeChapter = undefined; useStore.getState().set({ layers: { streets: true }, airMode: "background" }); }; }, []);

  const open = (s: Scene | null) => {
    setScene(s); (window as any).__homeChapter = s ? "off" : undefined;
    const set = useStore.getState().set, pad = wide ? { left: 560, right: 40, top: 56, bottom: 150 } : { left: 0, right: 0, top: 56, bottom: innerHeight * 0.55 };
    bus.padding = s ? pad : {};
    if (!s) { set({ layers: { streets: true } }); bus.fly(HOME_CAMERA.center, HOME_CAMERA.zoom, { pitch: HOME_CAMERA.pitch, bearing: HOME_CAMERA.bearing, duration: 2200 }); }
    if (s === "life") { set({ layers: { air: true }, airMode: "road" }); bus.fly([49.843, 40.387], 13.3, { pitch: 48, bearing: 12, duration: 2600 }); }
    if (s === "first") { set({ layers: { crossings: true, schools: true } }); bus.fly([49.9365, 40.3845], 14.4, { pitch: 45, bearing: -10, duration: 2600 }); }
    if (s === "greener") { set({ layers: { trees: true } }); bus.fly([49.8335, 40.3785], 15.1, { pitch: 56, bearing: -34, duration: 2600 }); }
  };

  const Q: { id: Scene; big: string; q: string; line: string }[] = [
    { id: "life", big: air ? `${n(air.days_over_15)}%` : "", q: t("How does Baku's environment affect a child's day?", "Bakının mühiti uşağın gününə necə təsir edir?"), line: t("of measured days have more fine dust in central Baku than the WHO daily guideline allows", "ölçülmüş günlərdə mərkəzi Bakıda incə toz ÜST-nin gündəlik normasından çoxdur") },
    { id: "first", big: res ? `${n(res.gap_pct)}%` : "", q: t("Which problems come first?", "Hansı problemlər birincidir?"), line: t("of through roads in built-up areas have no mapped pedestrian crossing within 150 m", "yaşayış ərazilərindəki tranzit yolların 150 m daxilində xəritədə piyada keçidi yoxdur") },
    { id: "greener", big: res ? `${n(res.shade_street_pct["14"])}%` : "", q: t("How can Baku become greener and kinder to children?", "Bakı uşaqlar üçün necə daha yaşıl ola bilər?"), line: t("of a street is in shade at 14:00 in June, when the second school shift begins", "küçənin kölgədə olan payı: iyunda 14:00, ikinci növbə başlayanda") },
  ];

  return (
    <div className="pointer-events-none absolute inset-0 top-14 z-10 flex flex-col">
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0" style={{ background: wide ? "linear-gradient(82deg, var(--bg) 0%, color-mix(in srgb, var(--bg) 88%, transparent) 26%, transparent 58%)" : "linear-gradient(0deg, var(--bg) 22%, color-mix(in srgb, var(--bg) 86%, transparent) 50%, transparent 76%)" }} aria-hidden="true" />
        {!scene ? (
          <div key="hero" className="rise pointer-events-none absolute bottom-7 left-5 right-5 max-w-[640px] sm:left-10 sm:bottom-10">
            <h1 className="text-[clamp(38px,6.1vw,82px)] font-semibold leading-[0.98] tracking-[-0.035em]" lang={lang}>{t("How safe is Baku for our children?", "Bakı uşaqlarımız üçün nə qədər təhlükəsizdir?")}</h1>
            <p className="mt-5 max-w-[470px] text-[clamp(16px,1.35vw,19px)] leading-[1.45] text-ink2">{t("Explore the streets children walk, the air they breathe and the spaces where they grow.", "Uşaqların keçdiyi küçələri, nəfəs aldığı havanı və böyüdüyü məkanları araşdırın.")}</p>
            <div className="pointer-events-auto mt-7 flex flex-wrap gap-3">
              <button type="button" className="btn btn-main !h-12 !px-6 !text-[16px]" onClick={() => go("map")}>{t("Explore Baku", "Bakını araşdır")}<Icon name="arrow" size={19} /></button>
              <button type="button" className="btn btn-line !h-12 !px-6 !text-[16px]" onClick={() => go("routes")}><Icon name="route" size={19} />{t("Find a Safer Route", "Daha təhlükəsiz yol tap")}</button>
            </div>
          </div>
        ) : (
          <section key={scene} aria-live="polite" className="rise scroll pointer-events-auto absolute bottom-6 left-5 right-5 max-h-[calc(100%-32px)] max-w-[500px] sm:left-10">
            <button type="button" className="btn-quiet btn !-ml-2.5 mb-3" onClick={() => open(null)}><Icon name="back" size={18} />{t("Back to the city", "Şəhərə qayıt")}</button>
            <h2 className="text-[clamp(26px,3vw,38px)] font-semibold leading-[1.08] tracking-[-0.025em]">{scene === "life" ? t("The evening air is twice as dusty as the early morning's", "Axşam havası səhər tezdən olandan iki dəfə tozludur") : scene === "first" ? t("On most main roads, children cross where nothing helps them", "Əksər əsas yollarda uşaqlar heç nəyin kömək etmədiyi yerdən keçir") : t("Tree by tree, the map shows where shade is missing", "Xəritə ağac-ağac göstərir ki, kölgə harada çatmır")}</h2>
            {scene === "life" && air && <><div className="mt-4 rounded-lg bg-panel p-3 shadow-float"><div className="mb-1 flex items-center justify-between text-[13px] text-ink2"><span>{t("Fine particles (PM2.5) by hour", "Saat üzrə incə hissəciklər (PM2.5)")}</span><EvidenceTag kind="measured" /></div><DayChart hourly={air.hourly} /></div>
              <p className="mt-3 text-[15px] leading-relaxed text-ink2">{t(`Average of ${n(air.monitor.days)} days at the reference monitor of the US Embassy in central Baku, ${air.monitor.first.slice(0, 4)}–${air.monitor.last.slice(0, 4)}. It describes that one place. The colours on the map show where exhaust from main roads adds to it.`, `Bakının mərkəzində, ABŞ səfirliyindəki etalon stansiyada ${n(air.monitor.days)} günün ortası, ${air.monitor.first.slice(0, 4)}–${air.monitor.last.slice(0, 4)}. Yalnız həmin yeri təsvir edir. Xəritədəki rənglər əsas yolların əlavə etdiyi çirklənməni göstərir.`)}</p>
              <Next onClick={() => go("dashboard")}>{t("See the air data", "Hava məlumatına bax")}</Next></>}
            {scene === "first" && res && <><p className="mt-4 text-[15px] leading-relaxed text-ink2">{t(`Baku has ${n(res.through_km)} km of through roads in built-up areas. On ${n(res.gap_pct)}% of that length no crossing is mapped within 150 m. A draft Road Traffic law, sent to parliament in December 2026, would require one every 150 to 300 m.`, `Bakıda yaşayış ərazilərində ${n(res.through_km)} km tranzit yol var. Bu uzunluğun ${n(res.gap_pct)}%-ində 150 m daxilində xəritədə keçid yoxdur. 2026-cı ilin dekabrında parlamentə göndərilən qanun layihəsi hər 150–300 m-dən bir keçid tələb edir.`)}</p>
              <p className="mt-3 text-[15px] leading-relaxed text-ink2">{t("The red lines are those gaps, the blue areas a 250 m walk from a school. Volunteers map the outer districts less well, so some crossings may exist and only be missing here.", "Qırmızı xətlər həmin boşluqlar, mavi sahələr məktəbdən 250 m piyada məsafədir. Kənar rayonlar zəif xəritələnib, ona görə bəzi keçidlər sadəcə burada qeyd olunmaya bilər.")}</p><Next onClick={() => go("schools")}>{t("Check a school", "Məktəbi yoxla")}</Next></>}
            {scene === "greener" && res && <><p className="mt-4 text-[15px] leading-relaxed text-ink2">{t("Every green shape is a tree crown seen from space. Where crowns are missing, the ground is hotter: in Baku's own data, ten more points of tree cover go with a surface half a degree cooler.", "Hər yaşıl forma kosmosdan görünən ağac çətiridir. Çətir olmayan yerdə torpaq daha istidir: Bakının öz məlumatında ağac örtüyünün 10 bənd çox olması səthin yarım dərəcə sərin olması ilə bağlıdır.")}</p>
              <p className="mt-3 text-[15px] leading-relaxed text-ink2">{t(`${n(res.children_park15_pct)}% of children live within a 15-minute walk of a park of half a hectare or more. Plant trees, slow a street or open a pocket park, and watch the index change.`, `Uşaqların ${n(res.children_park15_pct)}%-i yarım hektar və daha böyük parkdan 15 dəqiqəlik məsafədə yaşayır. Ağac əkin, küçəni sakitləşdirin, kiçik park açın və indeksin necə dəyişdiyinə baxın.`)}</p><Next onClick={() => go("reimagine")}>{t("Reimagine a street", "Küçəni dəyiş")}</Next></>}
          </section>
        )}
      </div>
      <nav aria-label={t("Three questions", "Üç sual")} className="scroll pointer-events-auto relative flex shrink-0 snap-x snap-mandatory overflow-x-auto border-t border-line bg-panel lg:grid lg:grid-cols-3">
        {Q.map((q) => (
          <button key={q.id} type="button" aria-pressed={scene === q.id} onClick={() => open(scene === q.id ? null : q.id)} className={cx("group relative flex w-[84vw] max-w-[400px] shrink-0 snap-start flex-col border-r border-line px-5 py-4 text-left transition-colors last:border-r-0 sm:px-6 lg:w-auto lg:max-w-none", scene === q.id ? "bg-tint" : "hover:bg-sunk")}>
            <span className="flex items-start gap-4"><span className="num w-[92px] shrink-0 text-[38px] font-semibold leading-none tracking-[-0.03em]">{q.big || "\u00a0"}</span><span className="min-w-0 text-[13.5px] leading-snug text-ink2">{q.line}</span></span>
            <span className="mt-auto flex items-center gap-2 pt-3 text-[15px] font-semibold leading-snug"><span className="min-w-0 flex-1">{q.q}</span><Icon name="arrow" size={18} className="shrink-0 text-ink3 transition-transform group-hover:translate-x-0.5" /></span>
          </button>
        ))}
      </nav>
    </div>
  );
}
const Next = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => <button type="button" className="btn btn-main mt-5" onClick={onClick}>{children}<Icon name="arrow" size={18} /></button>;
