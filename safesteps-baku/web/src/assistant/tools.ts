/**
 * What the assistant can look up. Every tool runs in this browser, on the data of this site, and
 * returns three things: figures for a language model, pictures for the person, and a plain answer
 * for when no model is connected. The kind of evidence is attached here, so it is shown whoever writes the text.
 */
import { engine } from "@/engine/client";
import type { RankQuery, StreetSummary } from "@/engine/engine";
import { classify, type Scores } from "@/engine/cesi";
import { INDICATORS } from "@/engine/network";
import type { Age, Mobility, Mode, TimeOfDay } from "@/engine/router";
import { INTERVENTIONS as IV, type Plan } from "@/engine/simulate";
import { loadJson, type Air, type District, type Research, type School } from "@/lib/data";
import { cityLosses } from "@/lib/city";
import { exposureLevel, explain, levelText, minutes } from "@/lib/explain";
import { day, metresText, num, pick, trFor, type Lang, type Tr } from "@/lib/i18n";
import { go } from "@/lib/nav";
import { CATEGORY, STATUS } from "@/lib/categories";
import { useReports, visible } from "@/lib/reports";
import { improvements, schoolName } from "@/lib/school";
import { DISTRICT_NAME, find, fold, type Hit } from "@/lib/search";
import { fc, lineFeature, pointFeature } from "@/map/bus";
import { className } from "@/lib/classes";
import { scoreColour } from "@/map/ramps";
import { CESI } from "@/engine/cesi";
import { useStore } from "@/state/store";

export type Ev = "measured" | "mapped" | "modelled" | "community" | "unknown";
export interface Bar { label: string; value: number; text?: string; colour?: string }
export type View =
  | { kind: "bars"; title: string; rows: Bar[]; max?: number }
  | { kind: "table"; title: string; cols: { label: string; colour?: string }[]; rows: { label: string; cells: string[] }[] }
  | { kind: "hours"; title: string; values: number[] }
  | { kind: "change"; title: string; before: number | null; after: number | null; rows: { id: string; before: number | null; after: number | null }[] };
export interface Evidence { kind: Ev; text: string }
export interface Action { label: string; icon: string; run: () => void }
export interface Result { data: unknown; views: View[]; map: GeoJSON.FeatureCollection | null; evidence: Evidence[]; actions: Action[]; say: string }
type In = Record<string, any>;

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const r1 = (v: number | null | undefined, d = 0) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
export const districts = () => loadJson<District[] | Record<string, District>>("districts.json").then((d) => (Array.isArray(d) ? d : Object.values(d)));
export const schoolsAll = () => loadJson<School[]>("schools.json");
const list = (a: string[], t: Tr) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} ${t("and", "və")} ${a[a.length - 1]}`);

// ---- finding places people name in their own way
const AZ_END = /(larinin|lerinin|sindan|sinden|sinda|sinde|sina|sine|sinin|nin|nun|dan|den|tan|ten|nda|nde|da|de|ta|te|ya|ye|na|ne|in|un|si|su|a|e|i|u)$/;
export class NotFound extends Error { constructor(readonly what: string, readonly close: string[]) { super(`Not found: "${what}".${close.length ? ` Closest names: ${close.join("; ")}` : " No similar name in the index."}`); } }
export async function lookup(phrase: string, kinds?: string[]): Promise<Hit> {
  const q = fold(phrase).replace(/\b(street|avenue|the|kucesi|kucesinde|prospekti|metrosu|metro|station|stansiyasi|rayonu|district|area)\b/g, " ").replace(/\s+/g, " ").trim(), all = await schoolsAll();
  const known = (x: Hit) => (x.alt ? 3 : 0) + Math.min(3, x.extra / 1000) - Math.hypot((x.lon - 49.843) * 84.8, (x.lat - 40.377) * 111.1) / 5; // a name in English, length and a central place
  const no = fold(phrase).match(/\b(\d{1,3})\b/), school = /mekteb|school|lisey|lyceum|gimnaziya/.test(fold(phrase));
  if (no && (school || (kinds?.length === 1 && kinds[0] === "school"))) { const i = all.findIndex((s) => s.num === Number(no[1])); if (i >= 0) { const s = all[i]; return { kind: "school", name: s.name ?? "", alt: s.name_en ?? "", district: 0, lon: s.lon, lat: s.lat, extra: i }; } }
  const street = /\b(street|avenue|kuc\w*|prospekt\w*)\b/.test(fold(phrase)), base = (s: string) => fold(s).replace(/\b(kucesi|kuc|prospekti|pr|street|avenue)\b/g, " ").replace(/\s+/g, " ").trim();
  const tries = [q]; let w = q; for (let i = 0; i < 3; i++) { const v = w.replace(AZ_END, ""); if (v === w || v.length < 3) break; tries.push(v); w = v; }
  for (const s of tries) {
    const h = await find(s, { kinds, limit: 40 });
    // several streets share a name: people mean the long one, not a lane with the same name in a suburb
    const same = h.filter((x) => x.kind === "street" && (base(x.name) === s || base(x.alt) === s)).sort((a, b) => known(b) - known(a))[0];
    const best = (street ? same : undefined) ?? h.find((x) => fold(x.name) === s) ?? same ?? h[0]; if (best) return best;
  }
  const close: string[] = []; for (const part of q.split(" ").filter((x) => x.length > 2)) for (const h of await find(part, { kinds, limit: 3 })) if (!close.includes(h.name)) close.push(h.name);
  throw new NotFound(phrase.trim(), close.slice(0, 5));
}
const schoolAt = async (h: Hit) => { const all = await schoolsAll(); return h.kind === "school" ? all[h.extra] : undefined; };

// ---- metrics that can be ranked
interface Metric { name: readonly [string, string]; unit: string; digits: number; high: "good" | "bad"; ev: Evidence["kind"][]; }
const E = (t: Tr, r: Research | null) => ({
  canopy: { kind: "measured", text: t("Tree cover: satellite images of autumn 2019, 1 m. Younger trees are missing.", "Ağac örtüyü: 2019 payız peyk görüntüləri, 1 m. Sonradan əkilənlər yoxdur.") },
  lst: { kind: "measured", text: t("Heat: surface temperature by Landsat, summers 2024–2026. The air is cooler than the ground.", "İstilik: Landsat səth temperaturu, 2024–2026 yayları. Hava yerdən sərindir.") },
  air: { kind: "modelled", text: t("Air: yearly PM2.5 for 1 km cells plus relative exposure to traffic. Not a street measurement.", "Hava: 1 km xanalar üzrə illik PM2.5 və nisbi yol təsiri. Küçə ölçməsi deyil.") },
  noise: { kind: "modelled", text: t("Noise: calculated from road class, speed and assumed traffic. Baku publishes no traffic counts.", "Səs-küy: yol sinfi, sürət və fərz olunan axına görə hesablanıb. Bakı nəqliyyat sayımı dərc etmir.") },
  shade: { kind: "modelled", text: t("Shade: shadows of buildings and trees on 1 June.", "Kölgə: 1 iyunda bina və ağacların kölgəsi.") },
  road: { kind: "mapped", text: t("Roads, speed limits and crossings: OpenStreetMap, 3 July 2026. Many limits come from a bulk edit nobody checked on site.", "Yollar, sürət hədləri və keçidlər: OpenStreetMap, 3 iyul 2026. Hədlərin çoxu yerində yoxlanmayıb.") },
  gap: { kind: "mapped", text: t("Crossings: OpenStreetMap, 3 July 2026. A crossing nobody has mapped looks like a gap, most of all in the outer districts.", "Keçidlər: OpenStreetMap, 3 iyul 2026. Qeyd olunmamış keçid boşluq kimi görünür, xüsusən kənar rayonlarda.") },
  parks: { kind: "mapped", text: t("Parks: OpenStreetMap, 3 July 2026. Walking distance along real streets.", "Parklar: OpenStreetMap, 3 iyul 2026. Məsafə real küçələr üzrə.") },
  unknown: { kind: "unknown", text: t(`Sidewalks are recorded for ${num(r?.known_pct.walk ?? 14, "en")}% of street length and lighting for ${num(r?.known_pct.light ?? 1, "en", 1)}%. Gaps never raise a score.`, `Səkilər küçə uzunluğunun ${num(r?.known_pct.walk ?? 14, "az")}%-i, işıqlandırma ${num(r?.known_pct.light ?? 1, "az", 1)}%-i üçün qeyd olunub. Boşluqlar balı artırmır.`) },
}) satisfies Record<string, Evidence>;
type EvKey = keyof ReturnType<typeof E>;
const evidence = async (t: Tr, keys: EvKey[]): Promise<Evidence[]> => { const r = await loadJson<Research>("research.json").catch(() => null), e = E(t, r); return [...new Set(keys)].map((k) => e[k]); };
const INDEX_EV: EvKey[] = ["canopy", "lst", "air", "noise", "road", "unknown"];
const EV_OF: Record<string, EvKey[]> = { cesi: INDEX_EV, road: ["road"], air: ["air"], green: ["canopy"], canopy: ["canopy"], noise: ["noise"], heat: ["lst", "shade"], lst: ["lst"], shade14: ["shade"], crossings: ["gap"], gap: ["gap"], parks: ["parks"], pm25: ["air"], walk: ["unknown"] };

const DM: Record<string, Metric & { f: (d: District) => number | null }> = {
  cesi: { name: ["safety index", "təhlükəsizlik indeksi"], unit: "", digits: 1, high: "good", ev: [], f: (d) => d.cesi }, road: { name: ["road safety score", "yol təhlükəsizliyi balı"], unit: "", digits: 0, high: "good", ev: [], f: (d) => d.sub.road.score }, air: { name: ["air score", "hava balı"], unit: "", digits: 0, high: "good", ev: [], f: (d) => d.sub.air.score },
  green: { name: ["greenery score", "yaşıllıq balı"], unit: "", digits: 0, high: "good", ev: [], f: (d) => d.sub.green.score }, noise: { name: ["quietness score", "sakitlik balı"], unit: "", digits: 0, high: "good", ev: [], f: (d) => d.sub.noise.score }, heat: { name: ["heat and shade score", "istilik və kölgə balı"], unit: "", digits: 0, high: "good", ev: [], f: (d) => d.sub.heat.score },
  crossings: { name: ["share of through roads over 150 m from a mapped crossing", "xəritədəki keçiddən 150 m-dən uzaq tranzit yolların payı"], unit: "%", digits: 0, high: "bad", ev: [], f: (d) => d.gap_pct }, parks: { name: ["share of children within a 15-minute walk of a park", "parka 15 dəqiqəlik məsafədə yaşayan uşaqların payı"], unit: "%", digits: 0, high: "good", ev: [], f: (d) => d.park15_pct },
  canopy: { name: ["tree cover along the streets", "küçə boyu ağac örtüyü"], unit: "%", digits: 1, high: "good", ev: [], f: (d) => d.canopy_street }, pm25: { name: ["yearly PM2.5", "illik PM2.5"], unit: " µg/m³", digits: 1, high: "bad", ev: [], f: (d) => d.pm25 },
};
const SM: Record<string, Metric> = {
  cesi: { name: ["safety index", "təhlükəsizlik indeksi"], unit: "", digits: 0, high: "good", ev: [] }, road: { name: ["road safety score", "yol təhlükəsizliyi balı"], unit: "", digits: 0, high: "good", ev: [] }, air: { name: ["air score", "hava balı"], unit: "", digits: 0, high: "good", ev: [] }, walk: { name: ["sidewalk score where it is known", "məlum olan yerlərdə səki balı"], unit: "", digits: 0, high: "good", ev: [] },
  green: { name: ["greenery score", "yaşıllıq balı"], unit: "", digits: 0, high: "good", ev: [] }, noise: { name: ["quietness score", "sakitlik balı"], unit: "", digits: 0, high: "good", ev: [] }, heat: { name: ["heat and shade score", "istilik və kölgə balı"], unit: "", digits: 0, high: "good", ev: [] }, canopy: { name: ["tree cover", "ağac örtüyü"], unit: "%", digits: 1, high: "good", ev: [] },
  lst: { name: ["summer surface temperature", "yay səth temperaturu"], unit: " °C", digits: 1, high: "bad", ev: [] }, shade14: { name: ["share in shade at 14:00 in June", "iyunda 14:00-da kölgə payı"], unit: "%", digits: 0, high: "good", ev: [] }, gap: { name: ["length over 150 m from a mapped crossing", "xəritədəki keçiddən 150 m-dən uzaq uzunluq"], unit: " m", digits: 0, high: "bad", ev: [] },
};
const cap = (s: string) => s[0].toLocaleUpperCase() + s.slice(1);
const cut = (v: unknown, d = 5) => Math.max(1, Math.min(10, Number(v) || d));

type Tool = (a: In, t: Tr, lang: Lang) => Promise<Result>;
const T: Record<string, Tool> = {
  async city_overview(_a, t, lang) {
    const [r, d] = await Promise.all([loadJson<Research>("research.json"), districts()]), n = (v: number, k = 0) => num(v, lang, k), L = cityLosses(d), top = L.filter((x) => x.known > 60), nm = (id: string) => { const i = CESI.indicators.find((q) => q.id === id)!; return pick([i.en, i.az], lang).toLocaleLowerCase(lang); };
    return {
      data: { children_under_18: r.children, street_km: r.street_km, share_of_children_by_street_class_pct: r.classes_pct, children_on_streets_at_65_dB_or_more_pct: r.children_loud_pct, children_within_15_min_walk_of_park_pct: r.children_park15_pct, through_roads_over_150m_from_mapped_crossing_pct: r.gap_pct, schools_within_100m_of_main_road_pct: r.school_major100_pct, schools_with_mapped_crossing_within_250m_pct: r.school_cross250_pct, street_in_shade_june_pct: r.shade_street_pct, known_share_of_street_length_pct: r.known_pct, index_points_lost_by_indicator: L.map((x) => ({ indicator: x.id, points: r1(x.lost, 1), known_pct: Math.round(x.known) })), note: "Points lost = weight x (100 - average score), averaged over the streets where children live. Indicators known for under 60% of street length cannot be ranked." },
      views: [{ kind: "bars", title: t("Where the index loses points, out of 100", "İndeks balı harada itirir, 100-dən"), rows: top.map((x) => ({ label: cap(nm(x.id)), value: x.lost, text: n(x.lost, 1), colour: "var(--color-ocean)" })) }],
      map: null, evidence: await evidence(t, INDEX_EV), actions: [{ label: t("Open the dashboard", "Göstəriciləri aç"), icon: "chart", run: () => go("dashboard") }, { label: t("Try it on a street", "Bir küçədə sına"), icon: "cube", run: () => go("reimagine") }],
      say: t(`Most of a child's walk in Baku happens beside traffic. ${n(r.children_loud_pct)}% of children live on streets with an estimated 65 dB or more, and ${n(r.gap_pct)}% of through-road length in built-up areas is over 150 m from any mapped crossing. ${n(r.children_park15_pct)}% can walk to a park of half a hectare within 15 minutes.\n\nThe index loses most points on ${nm(top[0].id)} (${n(top[0].lost, 1)}), ${nm(top[1].id)} (${n(top[1].lost, 1)}) and ${nm(top[2].id)} (${n(top[2].lost, 1)}). Noise, road danger and half of the air score share one cause, fast through traffic. The order that follows is: slower streets and signal-controlled crossings near schools first, then shade trees on the routes children use, then small parks where none is within reach.\n\nSidewalks and lighting cannot be ranked yet, because almost nobody has recorded them. Field audits by students would close that gap.`,
        `Bakıda uşağın yolu əsasən nəqliyyatın yanından keçir. Uşaqların ${n(r.children_loud_pct)}%-i təxminən 65 dB və daha səsli küçələrdə yaşayır, məskən ərazilərdə tranzit yolların ${n(r.gap_pct)}%-i xəritədəki keçiddən 150 m-dən uzaqdır. ${n(r.children_park15_pct)}%-i 15 dəqiqəyə yarım hektarlıq parka çata bilir.\n\nİndeks ən çox balı bu göstəricilərdə itirir: ${nm(top[0].id)} (${n(top[0].lost, 1)}), ${nm(top[1].id)} (${n(top[1].lost, 1)}) və ${nm(top[2].id)} (${n(top[2].lost, 1)}). Səs-küyün, yol təhlükəsinin və hava balının yarısının bir səbəbi var: sürətli tranzit nəqliyyat. Ardıcıllıq belədir: əvvəl məktəblərin yanında aşağı sürət və işıqforlu keçidlər, sonra uşaqların getdiyi yollarda kölgə ağacları, sonra yaxında park olmayan yerlərdə kiçik parklar.\n\nSəkiləri və işıqlandırmanı hələ sıralamaq olmur, çünki onları demək olar heç kim qeyd etməyib. Şagirdlərin sahə auditi bu boşluğu doldura bilər.`),
    };
  },

  async rank_districts(a, t, lang) {
    const by = DM[a.by] ? a.by : "cesi", m = DM[by], d = await districts(), n = (v: number) => `${num(v, lang, m.digits)}${m.unit}`, best = a.order !== "worst", up = (m.high === "good") === best;
    const rows = d.filter((x) => m.f(x) != null).sort((x, y) => (m.f(y)! - m.f(x)!) * (up ? 1 : -1)), nm = (x: District) => pick([x.en, x.az], lang), v = rows.map((x) => m.f(x)!), poly = await loadJson<GeoJSON.FeatureCollection>("districts.geojson");
    const score = !m.unit, span = `${n(Math.min(...v))}–${n(Math.max(...v))}`;
    return {
      data: { metric: m.name[0], higher_is: m.high, districts: rows.map((x) => ({ district: x.id, name: x.en, value: r1(m.f(x), m.digits), children: x.u18, confidence_pct: r1(x.confidence) })), caution: "Differences inside a district are larger than between districts." },
      views: [{ kind: "bars", title: cap(pick(m.name, lang)), max: score ? 100 : undefined, rows: rows.map((x) => ({ label: nm(x), value: m.f(x)!, text: n(m.f(x)!), colour: score ? scoreColour(m.f(x)) : "var(--color-ocean)" })) }],
      map: fc(rows.slice(0, 3).flatMap((x, i) => { const f = poly.features.find((q) => q.properties!.id === x.id)!; return [{ ...f, properties: {} } as GeoJSON.Feature, pointFeature(x.lon, x.lat, { label: String(i + 1) })]; })),
      evidence: await evidence(t, EV_OF[by]), actions: [{ label: t("Compare districts", "Rayonları müqayisə et"), icon: "chart", run: () => go("dashboard") }],
      say: t(`${best ? "Best" : "Weakest"} by ${m.name[0]}: ${nm(rows[0])} (${n(v[0])}), ${nm(rows[1])} (${n(v[1])}) and ${nm(rows[2])} (${n(v[2])}). All twelve districts lie between ${span}.\n\nDo not read this as a verdict on a neighbourhood: every district has both favourable streets and streets of very high concern. A single street or school tells you much more.`,
        `${cap(m.name[1])} üzrə ${best ? "ən yaxşı" : "ən zəif"}: ${nm(rows[0])} (${n(v[0])}), ${nm(rows[1])} (${n(v[1])}) və ${nm(rows[2])} (${n(v[2])}). On iki rayonun hamısı ${span} aralığındadır.\n\nBunu məhəlləyə hökm kimi oxumayın: hər rayonda həm əlverişli, həm də çox yüksək narahatlıq doğuran küçələr var. Ayrıca küçə və ya məktəb daha çox şey deyir.`),
    };
  },

  async rank_streets(a, t, lang) {
    const by = (SM[a.by] ? a.by : "cesi") as RankQuery["by"], m = SM[by], n = (v: number) => `${num(v, lang, m.digits)}${m.unit}`, e = await engine(), best = a.order === "best";
    const rows = await e.rank({ by, order: best ? "best" : "worst", district: a.district, limit: cut(a.limit), minMetres: 400, lived: true, kind: by === "gap" ? "through" : "all" });
    const nm = (s: StreetSummary) => s.name, dn = (s: StreetSummary) => pick(DISTRICT_NAME[s.district], lang), lines = await Promise.all(rows.map((s) => e.lines(s.ids)));
    const where = a.district ? t(` in ${DISTRICT_NAME[a.district][0]}`, ` (${DISTRICT_NAME[a.district][1]})`) : "";
    return {
      data: { metric: m.name[0], higher_is: m.high, only: "named streets of 400 m or more where children live", streets: rows.map((s) => ({ street: s.name, district: s.district, metres: Math.round(s.metres), value: r1(s.value, m.digits), index: r1(s.score), tree_cover_pct: r1(s.canopy, 1), surface_temp_c: r1(s.lst, 1) })) },
      views: rows.length ? [{ kind: "bars", title: cap(pick(m.name, lang)), max: m.unit ? undefined : 100, rows: rows.map((s) => ({ label: `${nm(s)}, ${dn(s)}`, value: s.value, text: n(s.value), colour: m.unit ? "var(--color-ocean)" : scoreColour(s.value) })) }] : [],
      map: fc([...lines.flatMap((L, i) => L.map((l) => lineFeature(l, { colour: m.unit ? css("--accent") : scoreColour(rows[i].value) }))), ...rows.map((s, i) => pointFeature(s.mid[0], s.mid[1], { label: String(i + 1) }))]),
      evidence: await evidence(t, EV_OF[by] ?? INDEX_EV), actions: rows[0] ? [{ label: t(`Change ${nm(rows[0])}`, `${nm(rows[0])}: dəyiş`), icon: "cube", run: () => go("reimagine", { simTarget: { type: "block", id: rows[0].ids[0] } }) }] : [],
      say: !rows.length ? t(`No named street${where} has this value on record.`, `Bu göstərici üzrə qeydə alınmış küçə yoxdur${where}.`)
        : t(`${best ? "Highest ranked" : "Most in need"}${where} by ${m.name[0]}: ${list(rows.slice(0, 3).map((s) => `${nm(s)} (${n(s.value)}${a.district ? "" : `, ${dn(s)}`})`), t)}. The list covers named streets of at least 400 m where children live.`,
          `${cap(m.name[1])} üzrə ${best ? "ən yaxşı" : "ən çox diqqət tələb edən"} küçələr${where}: ${list(rows.slice(0, 3).map((s) => `${nm(s)} (${n(s.value)}${a.district ? "" : `, ${dn(s)}`})`), t)}. Siyahıda uşaqların yaşadığı, ən azı 400 m uzunluqlu adlı küçələr var.`) + (by === "walk" ? t(" Sidewalks are recorded for few streets, so streets missing here are unknown, not fine.", " Səkilər az küçədə qeyd olunub: burada olmayan küçələr yaxşı deyil, naməlumdur.") : ""),
    };
  },

  async rank_schools(a, t, lang) {
    const all = await schoolsAll(), by = a.by === "cesi" || !a.by ? "score" : a.by, best = a.order === "best", n = (v: number, d = 0) => num(v, lang, d);
    const v = (s: School) => (by === "score" ? s.r["500"]?.score ?? null : s.r["500"]?.sub[by] ?? null), rows = all.map((s, i) => ({ s, i, v: v(s) })).filter((x) => x.v != null && (!a.district || x.s.district === a.district)).sort((x, y) => (best ? y.v! - x.v! : x.v! - y.v!)).slice(0, cut(a.limit));
    const fix = (s: School) => improvements(s, s.r["500"]!, "500", t, lang, (x, d) => num(x, lang, d))[0], where = a.district ? t(` in ${DISTRICT_NAME[a.district][0]}`, ` (${DISTRICT_NAME[a.district][1]})`) : "";
    const name = by === "score" ? t("Safety index, streets within a 500 m walk", "Təhlükəsizlik indeksi, 500 m piyada məsafədəki küçələr") : cap(pick(SM[by].name, lang));
    return {
      data: { scope: "streets within a 500 m walk of the school", schools: rows.map((x) => ({ school: x.s.name, district: x.s.district, value: r1(x.v), index: r1(x.s.r["500"]?.score), main_road_m: x.s.major_m, main_road: x.s.major_name, limit_kmh: x.s.major_speed, first_improvement: fix(x.s)?.title, because: fix(x.s)?.why })) },
      views: [{ kind: "bars", title: name, max: 100, rows: rows.map((x) => ({ label: schoolName(x.s, t), value: x.v!, text: n(x.v!), colour: scoreColour(x.v) })) }],
      map: fc(rows.map((x, i) => pointFeature(x.s.lon, x.s.lat, { label: String(i + 1), colour: scoreColour(x.v) }))), evidence: await evidence(t, by === "score" ? INDEX_EV : EV_OF[by]),
      actions: rows.slice(0, 2).map((x) => ({ label: schoolName(x.s, t), icon: "school", run: () => go("schools", { selection: { type: "school", index: x.i } }) })),
      say: !rows.length ? t("No school matches that.", "Uyğun məktəb yoxdur.") : t(`${best ? "Best surroundings" : "Surroundings most in need of improvement"}${where}: ${list(rows.slice(0, 3).map((x) => `${schoolName(x.s, t)} (${n(x.v!)})`), t)}.${best ? "" : `\n\nFor ${schoolName(rows[0].s, t)} the first step would be to ${lower(fix(rows[0].s)?.title)}. ${fix(rows[0].s)?.why ?? ""}`}\n\nThe score describes the streets around a school, not the school itself.`,
        `${best ? "Ən yaxşı ətraf" : "Ətrafı ən çox yaxşılaşma tələb edən məktəblər"}${where}: ${list(rows.slice(0, 3).map((x) => `${schoolName(x.s, t)} (${n(x.v!)})`), t)}.${best ? "" : `\n\n${schoolName(rows[0].s, t)} üçün ilk addım: ${lower(fix(rows[0].s)?.title)}. ${fix(rows[0].s)?.why ?? ""}`}\n\nBal məktəbin özünü yox, ətrafındakı küçələri təsvir edir.`),
    };
  },

  async school_report(a, t, lang) {
    const h = await lookup(String(a.school ?? ""), ["school"]), s = (await schoolAt(h))!, R = (["250", "500", "1000"].includes(a.radius) ? a.radius : "500") as "250" | "500" | "1000", z = s.r[R], n = (v: number | null | undefined, d = 0) => (v == null ? "–" : num(v, lang, d)), nm = schoolName(s, t);
    if (!z) throw new NotFound(nm, []);
    const F = improvements(s, z, R, t, lang, (x, d) => num(x, lang, d)), w = await loadJson<GeoJSON.FeatureCollection>("walksheds.geojson"), zone = w.features.find((f) => f.properties!.i === h.extra && String(f.properties!.r) === R), dist = R === "1000" ? "1 km" : `${R} m`;
    const sub = INDICATORS.filter((i) => z.sub[i] != null).map((i) => ({ i, v: z.sub[i]! })).sort((x, y) => x.v - y.v), nameOf = (id: string) => { const q = CESI.indicators.find((x) => x.id === id)!; return pick([q.en, q.az], lang); };
    return {
      data: { school: s.name, district: s.district, radius_m: Number(R), index: r1(z.score), range_if_gaps_were_known: [r1(z.low), r1(z.high)], confidence_pct: r1(z.confidence), better_than_pct_of_schools: s.pct?.score, indicators: z.sub, main_road: { name: s.major_name, metres: s.major_m, limit_kmh: s.major_speed }, crossings: { mapped: z.crossings, with_signals: z.crossings_signal }, through_roads_km: z.through_km, over_150m_from_crossing_km: z.gap_km, pm25: z.pm25, tree_cover_pct: z.canopy, shade_14h_pct: z.shade14, streets_65dB_pct: z.loud_pct, park: s.park, sidewalk_known_pct: z.sidewalk_known_pct, lighting_known_pct: z.light_known_pct, improvements: F.map((f) => ({ what: f.title, why: f.why })) },
      views: [{ kind: "bars", title: t(`Indicators within a ${dist} walk`, `${dist} piyada məsafədə göstəricilər`), max: 100, rows: sub.map((x) => ({ label: nameOf(x.i), value: x.v, text: n(x.v), colour: scoreColour(x.v) })) }],
      map: fc([...(zone ? [{ ...zone, properties: {} } as GeoJSON.Feature] : []), pointFeature(s.lon, s.lat, { colour: scoreColour(z.score) })]), evidence: await evidence(t, INDEX_EV),
      actions: [{ label: t("Full report", "Tam hesabat"), icon: "school", run: () => go("schools", { selection: { type: "school", index: h.extra } }) }, { label: t("Try improvements", "Dəyişiklikləri sına"), icon: "cube", run: () => go("reimagine", { simTarget: { type: "school", index: h.extra } }) }],
      say: t(`The streets within a ${dist} walk of ${nm} score ${n(z.score)} of 100 (${className(classify(z.score), "en").toLowerCase()}).${s.pct?.score != null && R === "500" ? ` That is better than ${n(s.pct.score)}% of Baku's mapped schools.` : ""} The weakest points are ${nameOf(sub[0].i).toLowerCase()} (${n(sub[0].v)}) and ${nameOf(sub[1].i).toLowerCase()} (${n(sub[1].v)}).\n\n${F.length ? `What would help most: ${lower(F[0].title)}. ${F[0].why}` : ""}\n\nThe true figure could lie between ${n(z.low)} and ${n(z.high)}, because sidewalks are recorded for only ${n(z.sidewalk_known_pct)}% of these streets.`,
        `${nm} ətrafında ${dist} piyada məsafədəki küçələrin balı 100-dən ${n(z.score)} (${className(classify(z.score), "az").toLowerCase()}).${s.pct?.score != null && R === "500" ? ` Bu, xəritədəki məktəblərin ${n(s.pct.score)}%-indən yaxşıdır.` : ""} Ən zəif cəhətlər: ${nameOf(sub[0].i).toLocaleLowerCase("az")} (${n(sub[0].v)}) və ${nameOf(sub[1].i).toLocaleLowerCase("az")} (${n(sub[1].v)}).\n\n${F.length ? `Ən çox nə kömək edər: ${lower(F[0].title)}. ${F[0].why}` : ""}\n\nƏsl rəqəm ${n(z.low)} ilə ${n(z.high)} arasında ola bilər, çünki səkilər bu küçələrin yalnız ${n(z.sidewalk_known_pct)}%-ində qeyd olunub.`),
    };
  },

  async compare_routes(a, t, lang) {
    const [A, B] = await Promise.all([lookup(String(a.from ?? "")), lookup(String(a.to ?? ""))]), e = await engine(), n = (v: number | null, d = 0) => (v == null ? "–" : num(v, lang, d));
    const age = (["6-9", "10-13", "14-17"].includes(a.age) ? a.age : "10-13") as Age, time = (["morning", "midday", "afternoon", "evening"].includes(a.time) ? a.time : "morning") as TimeOfDay, mobility = (a.mobility === "wheels" ? "wheels" : "walk") as Mobility;
    const R = await e.compare([A.lon, A.lat], [B.lon, B.lat], { age, mobility, time, tempC: null });
    if (!R.length) throw new NotFound(`${A.name} – ${B.name}`, []);
    const names: Record<Mode, string> = { fastest: t("Fastest", "Ən sürətli"), safest: t("Safest", "Ən təhlükəsiz"), healthiest: t("Healthiest", "Ən sağlam"), greenest: t("Greenest", "Ən yaşıl") }, col: Record<Mode, string> = { fastest: "--r1", safest: "--r2", healthiest: "--r3", greenest: "--r4" };
    const focus = R.find((r) => r.mode === a.focus) ?? R.find((r) => r.mode === "safest")!, min = t("min", "dəq");
    return {
      data: { from: A.name, to: B.name, for: { age, time, mobility }, routes: R.map((r) => ({ kind: r.mode, minutes: minutes(r.seconds), metres: Math.round(r.metres), index: r1(r.score), through_roads_crossed: r.crossings.length, without_signal: r.uncontrolled, tree_cover_pct: r1(r.canopy), exhaust_exposure: exposureLevel(r.traffic), exposure_vs_fastest_pct: Math.round(r.exposure * 100), shade_pct: r1(r.shade), noise_db: r1(r.db), steps: r.steps, sidewalk_unknown_pct: Math.round(r.sidewalkUnknown * 100), summary: explain(r, R[0], trFor("en"), "en") })) },
      views: [{ kind: "table", title: `${A.name} – ${B.name}`, cols: R.map((r) => ({ label: names[r.mode].replace(/^Ən /, ""), colour: `var(${col[r.mode]})` })), rows: [{ label: t("Time", "Vaxt"), cells: R.map((r) => `${minutes(r.seconds)} ${min}`) }, { label: t("Index", "İndeks"), cells: R.map((r) => n(r.score)) }, { label: t("Crossings without a signal", "İşıqforsuz keçid"), cells: R.map((r) => n(r.uncontrolled)) }, { label: t("Exhaust", "İşlənmiş qaz"), cells: R.map((r) => levelText(exposureLevel(r.traffic), t)) }, { label: t("Tree cover", "Ağac örtüyü"), cells: R.map((r) => `${n(r.canopy)}%`) }] }],
      map: fc([...R.map((r) => lineFeature(r.coords, { colour: css(col[r.mode]) })), pointFeature(A.lon, A.lat, { label: "A" }), pointFeature(B.lon, B.lat, { label: "B" })]),
      evidence: await evidence(t, ["road", "air", "canopy", "unknown"]), actions: [{ label: t("Open in Safe Routes", "Marşrutlarda aç"), icon: "route", run: () => go("routes", { routeFrom: { lon: A.lon, lat: A.lat, name: A.name }, routeTo: { lon: B.lon, lat: B.lat, name: B.name } }) }],
      say: t(`From ${A.name} to ${B.name}, the ${names[focus.mode].toLowerCase()} way takes ${minutes(focus.seconds)} minutes and ${metresText(focus.metres, lang)}. ${explain(focus, R[0], t, lang)}\n\nNo route can be promised to be safe. Sidewalks are unrecorded on ${n(focus.sidewalkUnknown * 100)}% of this one, so walk it together first.`, `${A.name} – ${B.name}: ${names[focus.mode].toLocaleLowerCase("az")} yol ${minutes(focus.seconds)} dəqiqə, ${metresText(focus.metres, lang)}. ${explain(focus, R[0], t, lang)}\n\nHeç bir yolun təhlükəsizliyinə söz vermək olmaz. Bu yolun ${n(focus.sidewalkUnknown * 100)}%-ində səki qeyd olunmayıb, əvvəlcə birlikdə keçin.`),
    };
  },

  async parks_near(a, t, lang) {
    const p = await lookup(String(a.place ?? "")), min = Math.max(5, Math.min(30, Number(a.minutes) || 15)), limit = min * (1000 / 15), e = await engine(), g = await loadJson<GeoJSON.FeatureCollection>("parks.geojson"), k = Math.cos((p.lat * Math.PI) / 180) * 111_320;
    const near = g.features.map((f) => ({ f, c: (f.geometry as GeoJSON.Point).coordinates as [number, number] })).filter((x) => Math.hypot((x.c[0] - p.lon) * k, (x.c[1] - p.lat) * 111_132) < limit), D = await e.distances([p.lon, p.lat], near.map((x) => x.c), limit);
    const rows = near.map((x, i) => ({ ...x, m: D[i] ?? Infinity })).filter((x) => x.m <= limit).sort((x, y) => (Number(y.f.properties!.ha >= 0.5) - Number(x.f.properties!.ha >= 0.5)) || x.m - y.m), kind = (q: string) => (q === "playground" ? t("Playground", "Oyun meydançası") : q === "garden" ? t("Garden", "Bağ") : t("Park", "Park")), big = rows.filter((x) => x.f.properties!.ha >= 0.5), nm = (x: (typeof rows)[0]) => x.f.properties!.n || kind(x.f.properties!.k), mins = (m: number) => Math.max(1, Math.round(m / (1000 / 15)));
    const top = rows.slice(0, 6);
    return {
      data: { place: p.name, minutes: min, pace: "4 km/h, a primary-school child", total: rows.length, of_half_a_hectare_or_more: big.length, playgrounds: rows.filter((x) => x.f.properties!.k === "playground").length, nearest: top.map((x) => ({ name: x.f.properties!.n ?? null, kind: x.f.properties!.k, hectares: x.f.properties!.ha, minutes: mins(x.m) })) },
      views: top.length ? [{ kind: "bars", title: t("Minutes on foot", "Piyada, dəqiqə"), max: min, rows: top.map((x) => ({ label: `${nm(x)}${x.f.properties!.ha >= 0.1 ? `, ${num(x.f.properties!.ha, lang, 1)} ha` : ""}`, value: mins(x.m), text: `${mins(x.m)} ${t("min", "dəq")}`, colour: "var(--color-emerald)" })) }] : [],
      map: fc([...rows.slice(0, 40).map((x, i) => pointFeature(x.c[0], x.c[1], { colour: "#16a578", ...(i < 6 ? { label: String(i + 1) } : {}) })), pointFeature(p.lon, p.lat, {})]), evidence: await evidence(t, ["parks"]), actions: top[0] ? [{ label: t("Walk to the first one", "Birincisinə marşrut"), icon: "route", run: () => go("routes", { routeFrom: { lon: p.lon, lat: p.lat, name: p.name }, routeTo: { lon: top[0].c[0], lat: top[0].c[1], name: nm(top[0]) } }) }] : [],
      say: rows.length ? t(`Within a ${min}-minute walk of ${p.name} the map has ${rows.length} green or play spaces, ${big.length} of them half a hectare or larger. The nearest: ${list(top.slice(0, 3).map((x) => `${nm(x)} (${mins(x.m)} min)`), t)}.\n\nThe pace is that of a primary-school child, 4 km/h, along real streets.`, `${p.name} yaxınlığında ${min} dəqiqəlik piyada məsafədə xəritədə ${rows.length} yaşıl və ya oyun yeri var, ${big.length}-i yarım hektar və daha böyükdür. Ən yaxınları: ${list(top.slice(0, 3).map((x) => `${nm(x)} (${mins(x.m)} dəq)`), t)}.\n\nSürət ibtidai sinif uşağının addımıdır: 4 km/saat, real küçələrlə.`) : t(`No park, garden or playground is mapped within a ${min}-minute walk of ${p.name}. That can mean there is none, or that nobody has mapped it.`, `${p.name} yaxınlığında ${min} dəqiqəlik məsafədə xəritədə park, bağ və ya oyun meydançası yoxdur. Ola bilər ki, həqiqətən yoxdur, ola bilər ki, qeyd olunmayıb.`),
    };
  },

  async priorities(a, t, lang) {
    if (a.measure === "sidewalks") {
      const r = await T.rank_streets({ by: "walk", order: "worst", district: a.district, limit: a.limit }, t, lang);
      return { ...r, actions: [{ label: t("Start a field audit", "Sahə auditinə başla"), icon: "book", run: () => go("research") }], say: `${r.say}\n\n${t("Start with the ones near a school, and check them on foot: a field audit takes about ten minutes per street.", "Məktəb yaxınlığındakılardan başlayın və yerində yoxlayın: sahə auditi hər küçə üçün təxminən on dəqiqə çəkir.")}` };
    }
    const trees = a.measure === "trees", g = await loadJson<GeoJSON.FeatureCollection>(trees ? "tree_sites.geojson" : "gaps.geojson"), all = await schoolsAll(), n = (v: number, d = 0) => num(v, lang, d), seen = new Set<string>();
    const rows = g.features.filter((f) => { const p = f.properties!; if (!p.n || (a.district && p.d !== a.district) || seen.has(p.n)) return false; seen.add(p.n); return true; }).slice(0, cut(a.limit)), P = rows.map((f) => f.properties!), sch = (p: any) => (p.sc != null ? schoolName(all[p.sc], t) : "");
    const where = a.district ? t(` in ${DISTRICT_NAME[a.district][0]}`, ` (${DISTRICT_NAME[a.district][1]})`) : "", one = (p: any) => trees ? t(`${p.n} (${n(p.ca, 1)}% tree cover, ${n(p.t)} °C surface)`, `${p.n} (${n(p.ca, 1)}% ağac örtüyü, səth ${n(p.t)} °C)`) : t(`${p.n} (${metresText(p.m, lang)} without a crossing, limit ${p.v} km/h)`, `${p.n} (${metresText(p.m, lang)} keçidsiz, hədd ${p.v} km/saat)`);
    return {
      data: { measure: a.measure, ranking: trees ? "nearness to a school, number of children, summer heat, missing canopy" : "nearness to a school, number of children, speed, distance to the next crossing", places: P.map((p) => ({ street: p.n, district: p.d, priority_0_100: p.p, nearest_school: sch(p), school_m: p.sm, limit_kmh: p.v, ...(trees ? { tree_cover_pct: p.ca, surface_temp_c: p.t } : { metres_to_mapped_crossing: p.m }) })) },
      views: rows.length ? [{ kind: "bars", title: t("Priority, 0–100", "Prioritet, 0–100"), max: 100, rows: P.map((p) => ({ label: `${p.n}, ${pick(DISTRICT_NAME[p.d], lang)}`, value: p.p, text: n(p.p), colour: "var(--color-ocean)" })) }] : [],
      map: fc(rows.flatMap((f, i) => { const c = (f.geometry as GeoJSON.LineString).coordinates as [number, number][]; return [lineFeature(c, { colour: trees ? "#16a578" : "#dc4545" }), pointFeature(c[0][0], c[0][1], { label: String(i + 1), colour: trees ? "#0f7a55" : "#b52f2f" })]; })),
      evidence: await evidence(t, trees ? ["canopy", "lst"] : ["gap", "road"]), actions: P[0] ? [{ label: t(`Try it on ${P[0].n}`, `${P[0].n}: sına`), icon: "cube", run: () => go("reimagine", { simTarget: { type: "block", id: P[0].i } }) }] : [],
      say: !rows.length ? t(`The top 250 sites hold no named street${where}.`, `İlk 250 yer arasında adlı küçə yoxdur${where}.`) : t(`${trees ? "Trees" : "New crossings"} would help most${where} on ${list(P.slice(0, 3).map(one), t)}.\n\nThe ranking weighs how close a school is, how many children live there, ${trees ? "summer heat and missing canopy" : "the speed limit and the distance to the next mapped crossing"}. ${P[0].sm < 400 ? `${sch(P[0])} is ${metresText(Math.max(10, P[0].sm), lang)} from the first one.` : ""}\n\n${trees ? "Pipes, cables and sight lines need checking before planting." : "Check on site first: a crossing may exist that nobody has mapped."}`,
        `${trees ? "Ağac" : "Yeni keçid"} ən çox burada kömək edər${where}: ${list(P.slice(0, 3).map(one), t)}.\n\nSıralama məktəbin yaxınlığını, yaşayan uşaqların sayını, ${trees ? "yay istisini və çatmayan ağac örtüyünü" : "sürət həddini və növbəti keçidə qədər məsafəni"} nəzərə alır. ${P[0].sm < 400 ? `Birincidən ${metresText(Math.max(10, P[0].sm), lang)} aralıda: ${sch(P[0])}.` : ""}\n\n${trees ? "Əkmədən əvvəl boru, kabel və görünüş yoxlanmalıdır." : "Əvvəlcə yerində yoxlayın: keçid ola bilər, sadəcə qeyd olunmayıb."}`),
    };
  },

  async simulate(a, t, lang) {
    const p = await lookup(String(a.place ?? "")), e = await engine(), s = p.kind === "school" ? await schoolAt(p) : undefined, n = (v: number | null, d = 0) => (v == null ? "–" : num(v, lang, d));
    let ids: number[], block = -1; if (s) ids = await e.streetsAround(p.lon, p.lat, 250); else { const x = await e.nearest(p.lon, p.lat, 400); if (!x) throw new NotFound(p.name, []); block = x.id; const st = await e.streetOf(x.id); ids = st && st.metres < 4000 ? st.ids : await e.stretch(x.id); }
    const plan: Plan = { trees: Number(a.trees) || undefined, crossing: Number(a.crossings) || undefined, speed: Number(a.speed_limit) || undefined, sidewalk: !!a.sidewalks || undefined, lights: !!a.lighting || undefined, carfree: !!a.car_free || undefined, shade: !!a.shade || undefined, park: Number(a.park_m2) || undefined };
    if (!Object.values(plan).some(Boolean)) plan.trees = 50;
    const r = await e.simulate(ids, plan), fits = Math.floor((r.metres * 2) / IV.tree.spacing_m), b = r.before, c = r.after, lines = await e.lines(ids), M = IV.measures, did = list([plan.trees && t(`${n(plan.trees)} trees`, `${n(plan.trees)} ağac`), plan.crossing && t(`${plan.crossing} signal-controlled crossing${plan.crossing > 1 ? "s" : ""}`, `${plan.crossing} işıqforlu keçid`), plan.speed && t(`a limit of ${plan.speed} km/h`, `${plan.speed} km/saat həddi`), plan.sidewalk && t("wide sidewalks", "geniş səkilər"), plan.lights && t("street lighting", "işıqlandırma"), plan.carfree && t("no through traffic at school hours", "dərs saatlarında tranzitsiz küçə"), plan.shade && t("a shaded walkway", "kölgəli piyada yolu"), plan.park && t(`a ${n(plan.park)} m² park`, `${n(plan.park)} m² park`)].filter(Boolean) as string[], t);
    const ch = [Math.abs(c.canopy - b.canopy) > 0.3 && t(`tree cover from ${n(b.canopy)}% to ${n(c.canopy)}%`, `ağac örtüyü ${n(b.canopy)}%-dən ${n(c.canopy)}%-ə`), Math.abs(c.shade - b.shade) > 1 && t(`afternoon shade from ${n(b.shade)}% to ${n(c.shade)}%`, `günorta kölgəsi ${n(b.shade)}%-dən ${n(c.shade)}%-ə`), Math.abs(c.lst - b.lst) > 0.05 && t(`the summer surface ${n(b.lst - c.lst, 1)} °C cooler`, `yay səthi ${n(b.lst - c.lst, 1)} °C sərin`), Math.abs(c.db - b.db) > 0.4 && t(`noise about ${n(b.db - c.db)} dB lower`, `səs-küy təxminən ${n(b.db - c.db)} dB az`)].filter(Boolean) as string[];
    return {
      data: { hypothetical: true, place: p.name, length_m: Math.round(r.metres), trees_that_fit_at_7m_spacing: fits, children_within_100m: Math.round(r.children), measures: plan, before: { index: r1(b.score, 1), indicators: b.sub, tree_cover_pct: r1(b.canopy, 1), surface_temp_c: r1(b.lst, 1), shade_pct: r1(b.shade), noise_db: r1(b.db) }, after: { index: r1(c.score, 1), indicators: c.sub, tree_cover_pct: r1(c.canopy, 1), surface_temp_c: r1(c.lst, 1), shade_pct: r1(c.shade), noise_db: r1(c.db) }, assumptions: Object.entries({ trees: plan.trees, crossing: plan.crossing, speed: plan.speed, sidewalk: plan.sidewalk, lights: plan.lights, carfree: plan.carfree, shade: plan.shade, park: plan.park }).filter(([, v]) => v).map(([k]) => (M as any)[k].why_en) },
      views: [{ kind: "change", title: t("Hypothetical: today and after", "Fərziyyə: bu gün və sonra"), before: b.score, after: c.score, rows: INDICATORS.filter((i) => i !== "clean" && c.sub[i] != null && Math.abs((c.sub[i] ?? 0) - (b.sub[i] ?? 0)) >= 0.5).map((i) => ({ id: i, before: b.sub[i] ?? null, after: c.sub[i] ?? null })) }],
      map: fc(lines.map((l) => lineFeature(l, { colour: scoreColour(c.score) }))), evidence: [{ kind: "modelled", text: t(`A scenario, not a forecast. Trees are taken at ${IV.tree.years_to_mature} years with ${IV.tree.survival * 100}% surviving, and cooling follows the link seen between Baku's own streets.`, `Ssenaridir, proqnoz deyil. Ağaclar ${IV.tree.years_to_mature} yaşında, ${IV.tree.survival * 100}% sağ qalma ilə götürülüb, sərinləmə Bakının öz küçələrindəki əlaqəyə əsaslanır.`) }, ...(await evidence(t, ["canopy", "unknown"]))],
      actions: [{ label: t("See it in 3D", "3D-də bax"), icon: "cube", run: () => go("reimagine", { simTarget: s ? { type: "school", index: p.extra } : { type: "block", id: block } }) }],
      say: t(`Hypothetically, ${did} on ${s ? `the streets within 250 m of ${p.name}` : `${p.name} (${metresText(r.metres, lang)})`} would move the index from ${n(b.score)} to ${n(c.score)}${ch.length ? `, with ${list(ch, t)}` : ""}.${(plan.trees ?? 0) > fits ? ` At 7 m apart only about ${n(fits)} trees would fit.` : ""}\n\n${plan.trees && !plan.crossing && !plan.speed && !plan.carfree ? "Trees bring shade and cooler ground. No gain in fine particles or noise is claimed, because studies find it small and uncertain. On most streets slower traffic and crossings move the index more." : "Only this street's own traffic changes in the model: cars that move elsewhere are not counted."}`, `Fərziyyə: ${s ? `${p.name} ətrafında 250 m daxilindəki küçələrdə` : `${p.name} (${metresText(r.metres, lang)}) üzərində`} ${did} indeksi ${n(b.score)}-dən ${n(c.score)}-ə dəyişərdi${ch.length ? `: ${list(ch, t)}` : ""}.${(plan.trees ?? 0) > fits ? ` 7 m məsafə ilə yalnız təxminən ${n(fits)} ağac yerləşər.` : ""}\n\n${plan.trees && !plan.crossing && !plan.speed && !plan.carfree ? "Ağaclar kölgə və sərin yer verir. İncə hissəciklər və səs-küy üzrə fayda iddia edilmir, çünki araşdırmalar onu kiçik və qeyri-müəyyən sayır. Əksər küçələrdə aşağı sürət və keçidlər indeksi daha çox dəyişir." : "Modeldə yalnız bu küçənin öz nəqliyyatı dəyişir: başqa yerə keçən avtomobillər sayılmır."}`),
    };
  },

  async air_data(a, t, lang) {
    const A = await loadJson<Air>("air.json"), n = (v: number, d = 0) => num(v, lang, d), hh = (i: number) => `${String(i).padStart(2, "0")}:00`, hi = A.hourly.indexOf(Math.max(...A.hourly)), lo = A.hourly.indexOf(Math.min(...A.hourly)), d = await districts();
    const mon: Evidence = { kind: "measured", text: t(`One reference monitor at the US Embassy, ${day(A.monitor.first, lang)} to ${day(A.monitor.last, lang)}, ${n(A.monitor.days)} valid days. It speaks for the centre, not for every street.`, `ABŞ səfirliyindəki bir istinad cihazı, ${day(A.monitor.first, lang)} – ${day(A.monitor.last, lang)}, ${n(A.monitor.days)} etibarlı gün. Mərkəzi təsvir edir, hər küçəni yox.`) }, sat: Evidence = { kind: "modelled", text: t("District averages: satellite-based estimate (ACAG V6), 1 km cells, 2020–2022.", "Rayon ortaları: peyk əsaslı təxmin (ACAG V6), 1 km xanalar, 2020–2022.") };
    const pt = fc([pointFeature(A.monitor.lon, A.monitor.lat, {})]), act: Action[] = [{ label: t("Air on the map", "Xəritədə hava"), icon: "air", run: () => go("map", { layers: { air: true } }) }];
    if (a.view === "districts") { const r = await T.rank_districts({ by: "pm25", order: "worst" }, t, lang); return { ...r, evidence: [sat, mon], actions: act, say: t(`Yearly fine particles differ little between districts: ${n(Math.min(...d.map((x) => x.pm25)), 1)} to ${n(Math.max(...d.map((x) => x.pm25)), 1)} µg/m³, all several times the WHO guideline of 5. The distance to a busy road matters more for a child than the district.`, `İllik incə hissəciklər rayonlar arasında az fərqlənir: ${n(Math.min(...d.map((x) => x.pm25)), 1)}–${n(Math.max(...d.map((x) => x.pm25)), 1)} µg/m³, hamısı ÜST norması olan 5-dən bir neçə dəfə çoxdur. Uşaq üçün sıx yoldan məsafə rayondan daha vacibdir.`) }; }
    if (a.view === "years") return { data: { unit: "µg/m³", monitor_by_year: A.yearly.map(([y, v, k]) => ({ year: y, mean: v, days: k })), satellite_estimate_at_monitor: A.satellite.years.map((y, i) => ({ year: y, mean: A.satellite.embassy_cell[i] })), who_annual_guideline: A.who.annual }, views: [{ kind: "bars", title: t("Mean PM2.5 at the monitor, µg/m³", "Cihazda orta PM2.5, µg/m³"), rows: A.yearly.map(([y, v, k]) => ({ label: `${y} (${k} ${t("days", "gün")})`, value: v, text: n(v, 1), colour: "var(--r3)" })) }], map: pt, evidence: [mon, { kind: "modelled", text: t("Before 2022 only the satellite-based estimate exists.", "2022-dən əvvəl yalnız peyk əsaslı təxmin var.") }], actions: act, say: t(`No clear trend can be claimed yet. The monitor averaged ${list(A.yearly.map(([y, v]) => `${n(v, 1)} in ${y}`), t)} µg/m³, but the years cover different numbers of days. All are far above the WHO yearly guideline of 5.`, `Hələ aydın meyil demək olmaz. Cihazın ortaları: ${list(A.yearly.map(([y, v]) => `${y}: ${n(v, 1)}`), t)} µg/m³, amma illər fərqli sayda günü əhatə edir. Hamısı ÜST-nin illik norması olan 5-dən xeyli yuxarıdır.`) };
    return { data: { unit: "µg/m³", place: "US Embassy, central Baku", mean: A.mean, by_hour: A.hourly, on_school_days: A.hourly_schooldays, days_over_WHO_daily_15_pct: A.days_over_15, days_over_35_pct: A.days_over_35, period: [A.monitor.first, A.monitor.last], valid_days: A.monitor.days }, views: [{ kind: "hours", title: t("PM2.5 by hour at the monitor", "Cihazda saatlıq PM2.5"), values: A.hourly }], map: pt, evidence: [mon], actions: act,
      say: t(`In central Baku fine particles are lowest around ${hh(lo)} (${n(A.hourly[lo])} µg/m³) and highest around ${hh(hi)} (${n(A.hourly[hi])}). The walk to school falls in a cleaner hour than the evening, when children play outside. On ${n(A.days_over_15)}% of days the average was above the WHO daily guideline of 15.\n\nFor sport and long walks, the morning is the better time.`, `Bakının mərkəzində incə hissəciklər saat ${hh(lo)} ətrafında ən az (${n(A.hourly[lo])} µg/m³), ${hh(hi)} ətrafında ən çoxdur (${n(A.hourly[hi])}). Məktəbə gediş saatı uşaqların həyətdə oynadığı axşamdan təmizdir. Günlərin ${n(A.days_over_15)}%-də orta göstərici ÜST-nin gündəlik norması olan 15-dən yuxarı olub.\n\nİdman və uzun gəzinti üçün səhər daha yaxşıdır.`) };
  },

  async data_quality(_a, t, lang) {
    const r = await loadJson<Research>("research.json"), n = (v: number, d = 0) => num(v, lang, d), nm = (id: string) => { const i = CESI.indicators.find((q) => q.id === id)!; return pick([i.en, i.az], lang); };
    return {
      data: { known_share_of_street_length_pct: r.known_pct, speed_limit_sources_pct: r.speed_source_pct, dates: { osm: "2026-07-03", canopy: "autumn 2019", surface_temperature: "summers 2024-2026", pm25_grid: "2020-2022", monitor: "2022-09 to 2026-12" }, resolution: { pm25: "1 km", surface_temperature: "100 m thermal band", canopy: "1 m", vegetation: "10 m" }, sensitivity: r.sensitivity, limits: ["No traffic counts are published, flows are assumed by road class", "Only one reference air monitor", "Crossings, sidewalks and lamps depend on volunteers", "Not yet checked by field observation at scale"] },
      views: [{ kind: "bars", title: t("Share of street length with data, %", "Məlumatı olan küçə uzunluğu, %"), max: 100, rows: INDICATORS.map((i) => ({ label: nm(i), value: r.known_pct[i], text: `${n(r.known_pct[i], r.known_pct[i] < 1 ? 1 : 0)}%`, colour: "var(--color-ocean)" })).sort((a, b) => b.value - a.value) }],
      map: null, evidence: await evidence(t, ["canopy", "lst", "air", "noise", "road", "unknown"]), actions: [{ label: t("Read the methodology", "Metodologiyanı oxu"), icon: "book", run: () => go("research") }],
      say: t(`Trust the overall picture more than single figures. Roads, trees, heat and the air estimate cover all streets. Sidewalks are recorded for only ${n(r.known_pct.walk)}% of street length and lighting for ${n(r.known_pct.light, 1)}%.\n\nChanging the weights at random by up to half barely changes the order of streets (rank correlation of at least ${n(r.sensitivity.rank_corr_min, 2)}). The weak points are traffic, which is assumed because Baku publishes no counts, and ${n(r.speed_source_pct.bulk_tagged)}% of speed limits, which come from a bulk edit nobody checked on site. Field audits are the way to improve this.`, `Ayrı rəqəmlərdən çox ümumi mənzərəyə güvənin. Yollar, ağaclar, istilik və hava təxmini bütün küçələri əhatə edir. Səkilər küçə uzunluğunun yalnız ${n(r.known_pct.walk)}%-i, işıqlandırma ${n(r.known_pct.light, 1)}%-i üçün qeyd olunub.\n\nÇəkiləri təsadüfi olaraq yarıya qədər dəyişmək küçələrin sırasını demək olar dəyişmir (sıra korrelyasiyası ən azı ${n(r.sensitivity.rank_corr_min, 2)}). Zəif yerlər: nəqliyyat axını fərz olunub, çünki Bakı sayım dərc etmir, sürət hədlərinin ${n(r.speed_source_pct.bulk_tagged)}%-i isə yerində yoxlanmamış toplu redaktədəndir. Bunu sahə auditləri yaxşılaşdıra bilər.`),
    };
  },

  async community_reports(a, t, lang) {
    const S = useReports.getState(); if (!S.loaded) await S.load();
    const items = useReports.getState().items.filter((r) => !r.demo && visible(r)), want = a.category ? fold(String(a.category)) : "", hit = want ? items.filter((r) => fold(CATEGORY[r.category]?.name.join(" ") ?? r.category).includes(want) || r.category === a.category) : items, by = new Map<string, number>(); for (const r of hit) by.set(r.category, (by.get(r.category) ?? 0) + 1);
    const rows = [...by].sort((x, y) => y[1] - x[1]), done = hit.filter((r) => r.status === "resolved").length;
    return {
      data: { reports: hit.length, by_category: Object.fromEntries(rows.map(([k, v]) => [CATEGORY[k]?.name[0] ?? k, v])), by_status: Object.fromEntries(Object.keys(STATUS).map((s) => [s, hit.filter((r) => r.status === s).length])), note: "Demonstration reports are never included." },
      views: rows.length ? [{ kind: "bars", title: t("Reports", "Bildirişlər"), rows: rows.map(([k, v]) => ({ label: pick(CATEGORY[k]?.name ?? [k, k], lang), value: v, text: String(v), colour: "var(--color-warn)" })) }] : [],
      map: hit.length ? fc(hit.map((r) => pointFeature(r.lon, r.lat, { colour: STATUS[r.status].colour }))) : null, evidence: [{ kind: "community", text: t("Reports from residents. Few reports from an area do not mean few problems.", "Sakinlərin bildirişləri. Bir yerdən az bildiriş problemin az olması demək deyil.") }], actions: [{ label: t("Report a hazard", "Təhlükəni bildir"), icon: "flag", run: () => go("report") }],
      say: hit.length ? t(`There ${hit.length === 1 ? "is 1 report" : `are ${hit.length} reports`} to show, ${done} resolved. Most are about ${pick(CATEGORY[rows[0][0]]?.name ?? ["", ""], lang).toLowerCase()}.`, `${hit.length} bildiriş var, ${done}-i həll olunub. Ən çoxu: ${pick(CATEGORY[rows[0][0]]?.name ?? ["", ""], lang).toLocaleLowerCase("az")}.`) : t("No checked reports exist yet, so residents' experience is still unknown here. You can add the first one: it takes about a minute and no name is asked.", "Hələ yoxlanmış bildiriş yoxdur, yəni sakinlərin təcrübəsi burada naməlumdur. Birincini siz əlavə edə bilərsiniz: bir dəqiqə çəkir, ad soruşulmur."),
    };
  },
};
const lower = (s?: string) => (s ? s[0].toLocaleLowerCase() + s.slice(1) : "");

export const TOOL_NAMES = Object.keys(T);
export async function runTool(name: string, input: In, lang: Lang = useStore.getState().lang): Promise<Result> { const f = T[name]; if (!f) throw new Error(`Unknown tool: ${name}`); return f(input ?? {}, trFor(lang), lang); }
void ({} as Scores);
