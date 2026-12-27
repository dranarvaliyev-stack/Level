import type { Route } from "@/engine/router";
import { num, type Lang, type Tr } from "./i18n";

export type Level = "low" | "moderate" | "high" | "very_high";
/** Exhaust exposure class for a route. The figure is relative, so classes follow the spread across Baku's own streets. */
export const exposureLevel = (traffic: number): Level => (traffic < 25 ? "low" : traffic < 50 ? "moderate" : traffic < 75 ? "high" : "very_high");
export const levelText = (l: Level, t: Tr) => ({ low: t("Low", "Aşağı"), moderate: t("Moderate", "Orta"), high: t("High", "Yüksək"), very_high: t("Very high", "Çox yüksək") })[l];
export const minutes = (s: number) => Math.max(1, Math.round(s / 60));

/** One or two sentences a parent can act on, made only from the numbers of the two routes. */
export function explain(r: Route, fast: Route, t: Tr, lang: Lang): string {
  const n = (v: number) => num(v, lang), extra = minutes(r.seconds) - minutes(fast.seconds);
  const pct = (a: number, b: number) => Math.round((1 - a / Math.max(b, 0.01)) * 100);
  if (r.mode === "fastest") {
    const c = r.crossings.length, u = r.uncontrolled;
    return c === 0 ? t("The shortest walk. It crosses no through road.", "Ən qısa yol. Heç bir tranzit yolu kəsmir.")
      : t(`The shortest walk. It crosses ${n(c)} through road${c > 1 ? "s" : ""}${u ? `, ${u === c ? (c > 1 ? "none of them" : "not") : `${n(u)} not`} at a signal` : ", always at a signal"}.`, `Ən qısa yol. ${n(c)} tranzit yolu kəsir${u ? `, bunlardan ${n(u)}-i işıqforsuzdur` : ", hamısı işıqforludur"}.`);
  }
  const same = r.edges.length === fast.edges.length && r.edges.every((e, i) => e === fast.edges[i]);
  if (same) return t("Here the fastest way is also the best one for this goal.", "Burada ən sürətli yol bu məqsəd üçün də ən yaxşısıdır.");
  const gains: string[] = [], dc = fast.crossings.length - r.crossings.length, du = fast.uncontrolled - r.uncontrolled;
  if (du > 0) gains.push(t(`avoids ${n(du)} crossing${du > 1 ? "s" : ""} without a signal`, `${n(du)} işıqforsuz keçiddən yan keçir`));
  else if (dc > 0) gains.push(t(`avoids ${n(dc)} crossing${dc > 1 ? "s" : ""} of a through road`, `${n(dc)} tranzit yol keçidindən yan keçir`));
  const mr = fast.mainRoadMetres - r.mainRoadMetres; if (mr > 120) gains.push(t(`spends ${n(Math.round(mr / 10) * 10)} m less beside main roads`, `əsas yolların yanında ${n(Math.round(mr / 10) * 10)} m az gedir`));
  const ex = pct(r.exposure, 1); if (ex >= 6) gains.push(t(`takes in about ${n(ex)}% less exhaust`, `təxminən ${n(ex)}% az işlənmiş qaz udur`));
  const dt = Math.round(r.canopy - fast.canopy); if (dt >= 3) gains.push(t(`has tree cover of ${n(r.canopy)}% instead of ${n(fast.canopy)}%`, `ağac örtüyü ${n(fast.canopy)}% əvəzinə ${n(r.canopy)}%-dir`));
  const ds = Math.round(r.shade - fast.shade); if (ds >= 5 && gains.length < 3) gains.push(t(`is in shade for ${n(r.shade)}% of the way`, `yolun ${n(r.shade)}%-i kölgədədir`));
  const db = fast.db - r.db; if (db >= 2 && gains.length < 3) gains.push(t(`is about ${n(db)} dB quieter`, `təxminən ${n(db)} dB sakitdir`));
  const head = extra <= 0 ? t("For the same time, this way", "Eyni vaxta bu yol") : t(`Walking ${n(extra)} more minute${extra > 1 ? "s" : ""}, your child`, `${n(extra)} dəqiqə artıq getməklə uşağınız`);
  if (!gains.length) return extra <= 0 ? t("Very close to the fastest way here.", "Burada ən sürətli yola çox yaxındır.") : t(`${n(extra)} minute${extra > 1 ? "s" : ""} longer, with only a small gain here.`, `${n(extra)} dəqiqə uzundur, burada fayda azdır.`);
  const g = gains.slice(0, 3), last = g.pop()!;
  return `${head} ${g.length ? `${g.join(", ")} ${t("and", "və")} ${last}` : last}.`;
}
