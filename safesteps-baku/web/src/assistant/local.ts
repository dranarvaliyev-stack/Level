/**
 * Understands a question without a language model: folds the text to plain letters, recognises what
 * is asked in English or Azerbaijani and names the tool that answers it. It never guesses a figure,
 * and when it does not understand it says so.
 */
import { DISTRICT_IDS, DISTRICT_NAME, fold } from "@/lib/search";

export interface Call { tool: string; input: Record<string, unknown>; ask?: "origin" | "place" | "school" }
export interface Context { school?: string | null; street?: string | null }

const DISTRICT_WORDS: [string, string][] = DISTRICT_IDS.flatMap((d) => DISTRICT_NAME[d].map((n) => [fold(n), d] as [string, string]));
const has = (q: string, ...w: string[]) => w.some((x) => new RegExp(`(^| )${x}`).test(q));
const clean = (s: string) => s.replace(/[?.!,;:]+$/g, "").replace(/^(the|a|an)\s+/i, "").replace(/\s+(please|with|for|in the|avoiding|that|which|where|by)\b.*$/i, "").trim();
const HERE = /^(here|this (street|school|place)|it|bura(da|dan|ya)?|bu (kuce|mekteb)\w*)$/;

export function parse(question: string, ctx: Context = {}): Call | null {
  const raw = question.trim().replace(/\s+/g, " "), q = fold(raw);
  if (!q) return null;
  const district = DISTRICT_WORDS.find(([w]) => new RegExp(`(^| )${w}`).test(q))?.[1], D = district ? { district } : {};
  const best = has(q, "best", "safest", "greenest", "cleanest", "quietest", "coolest", "good ", "favou?rable", "most trees", "en yaxsi", "en temiz", "en yasil", "en sakit", "en serin", "en tehlukesiz", "elverisli") && !has(q, "worst", "en pis");
  const num = (re: RegExp) => { const m = q.match(re); return m ? Number(m[1]) : undefined; };
  const no = q.match(/\b(\d{1,3}) (?:sayli |nomreli |n li )?(?:tam orta )?(?:mekteb|school)/) ?? q.match(/(?:school|mekteb)(?: (?:no|number|nomre))? (\d{1,3})\b(?! ?(?:min|deq|metr|m\b|km))/), school = no ? `${no[1]} saylı məktəb` : null;
  const place = (s: string | undefined): string | undefined => { if (!s) return undefined; const v = clean(s); return HERE.test(fold(v)) ? ctx.school ?? ctx.street ?? undefined : v || undefined; };

  // ---- what if
  if (has(q, "what (would|will|happens?|if)", "what s the effect", "effect of", "if we", "if you", "if \\d", "simulate", "imagine", "ne (olar|bas ver)", "nece deyis", "tesir\\w* ne", "eksek", "ekilse", "salsaq", "cekilse", "endirsek", "azaltsaq", "olsaydi")) {
    const input: Record<string, unknown> = {}, trees = num(/(\d[\d ]{0,5}?) ?(?:new |street |more |yeni )*(?:trees?|agac)/), cross = num(/(\d{1,2}) (?:new |more |signal\w* |yeni |isiqforlu )*(?:pedestrian )?(?:crossings?|kecid)/), speed = num(/\b(20|30|40|50) ?km/) ?? num(/(?:limit|heddi?|surat\w*|speed)\D{0,16}\b(20|30|40|50)\b/);
    if (trees) input.trees = trees; else if (has(q, "tree", "plant", "agac", "ekilse", "eksek")) input.trees = 100;
    if (cross) input.crossings = cross; else if (has(q, "crossing", "kecid")) input.crossings = 1;
    if (speed) input.speed_limit = speed; else if (has(q, "slow", "speed limit", "surat")) input.speed_limit = 30;
    if (has(q, "sidewalk", "seki", "pavement")) input.sidewalks = true; if (has(q, "light", "lamp", "isiqlandir")) input.lighting = true; if (has(q, "car free", "without cars", "closed to", "avtomobilsiz", "masinsiz")) input.car_free = true; if (has(q, "shade", "kolge")) input.shade = true; if (has(q, "(pocket |new |a |small |kicik |yeni )park")) input.park_m2 = 800;
    const at = school ?? place(raw.match(/\b(?:along|on|at|around|near|in|to)\s+(?!\d+\s*km)([^?]+?)(?:\?|$)/i)?.[1]) ?? place(raw.match(/^(.+?\S)(?:[dt][aə]|ndə|nda)\s/i)?.[1]) ?? ctx.school ?? ctx.street ?? undefined;
    if (Object.keys(input).length) return at ? { tool: "simulate", input: { place: at, ...input } } : { tool: "simulate", input, ask: "place" };
  }

  // ---- the broad questions
  if (!district && has(q, "everyday", "daily li", "affect", "prioriti[sz]", "main problem", "most important problem", "child friendly", "how can baku", "gundelik heyat", "prioritet", "usaq dostu")) return { tool: "city_overview", input: {} };

  // ---- a way from one place to another
  if (has(q, "routes?", "way (to|from)", "walk (to|from)", "get (to|from)", "path (to|from)", "marsrut", "yol\\w* (goster|tap)", "nece (gedim|getsin|gede)", "gedim") || /\bfrom .+ to .+/.test(q) || /\S(?:dan|den) .+(?:e|a) (?:en |qeder|marsrut|yol|nece|ged)/.test(q)) {
    const focus = has(q, "pollut", "clean", "healthy", "healthiest", "exhaust", "air", "cirk", "temiz", "saglam", "hava") ? "healthiest" : has(q, "green", "tree", "shad", "cool", "yasil", "agac", "kolge", "serin") ? "greenest" : has(q, "fast", "short", "quick", "suretli", "qisa") ? "fastest" : "safest";
    const input: Record<string, unknown> = { focus }; if (has(q, "wheelchair", "pram", "stroller", "elil arabasi", "usaq arabasi")) input.mobility = "wheels"; if (has(q, "evening", "dark", "night", "axsam", "qaranliq", "gece")) input.time = "evening"; else if (has(q, "afternoon", "gunorta")) input.time = "afternoon";
    const yr = num(/\b(\d{1,2}) (?:year|yas)/); if (yr) input.age = yr <= 9 ? "6-9" : yr <= 13 ? "10-13" : "14-17";
    let from: string | undefined, to: string | undefined; const en = raw.match(/\bfrom\s+(.+?)\s+to\s+([^?]+)/i), rev = raw.match(/\bto\s+(.+?)\s+from\s+([^?]+)/i), az = raw.match(/^(?:.*?(?:marşrut\w*|yol\w*)[:,]?\s+)?(.+?)[\s-]*(?:dan|dən|tan|tən)\s+(.+?)(?:\s+(?:qədər|ən|marşrut|yol|necə|gedən|gedim|gedir|təhlükəsiz|sağlam).*)?\??$/i);
    if (en) { from = place(en[1]); to = place(en[2]); } else if (rev) { from = place(rev[2]); to = place(rev[1]); } else if (az) { from = place(az[1]); to = place(az[2]); }
    if (from && to) return { tool: "compare_routes", input: { from, to, ...input } };
    const only = school ?? place(raw.match(/\bto\s+([^?]+)/i)?.[1]) ?? ctx.school ?? undefined;
    return { tool: "compare_routes", input: { ...(only && !/^(my |our |the )?school$/i.test(only) ? { to: only } : {}), ...input }, ask: "origin" };
  }

  // ---- parks and playgrounds nearby
  if (has(q, "parks?", "playgrounds?", "gardens?", "green spaces?", "bag", "oyun meydanca", "yasil saha")) {
    const m = num(/(\d{1,2}) ?(?:min|deq)/), at = school ?? place(raw.match(/\b(?:walk of|walk from|minutes of|minutes from|near|around|close to|next to|from)\s+(?!a\b|\d)([^?]+)/i)?.[1]) ?? place(raw.match(/^(.+?)(?:['’]?(?:nın|nin|nun|nün|ın|in|un|ün))?\s+(?:yaxınlığında|ətrafında|yanında|yaxın)/i)?.[1]) ?? place(raw.match(/^(.+?)[\s-]*(?:dan|dən)\s+\d/i)?.[1]);
    if (at) return { tool: "parks_near", input: { place: at, ...(m ? { minutes: m } : {}) } };
    if (has(q, "near", "walk", "within", "yaxin", "deqiqe", "piyada") && !has(q, "which district", "hansi rayon", "neighbo")) return ctx.school || ctx.street ? { tool: "parks_near", input: { place: ctx.school ?? ctx.street, ...(m ? { minutes: m } : {}) } } : { tool: "parks_near", input: m ? { minutes: m } : {}, ask: "place" };
    if (has(q, "district", "neighbo", "rayon", "mehelle", "access")) return { tool: "rank_districts", input: { by: "parks", order: best ? "best" : "worst" } };
  }

  // ---- how good is the data, and what people report
  if (has(q, "reliab", "accura", "trust", "how do you know", "data quality", "missing data", "sources?", "limitations?", "uncertain", "melumat\\w* (deqiq|etibar|keyf|haradan)", "etibarli", "deqiq", "menbe", "guven")) return { tool: "data_quality", input: {} };
  if (has(q, "report(s|ed)?( by| from|$)", "residents?", "community", "complaints?", "hazards? reported", "sakin", "sikayet", "bildiris")) return { tool: "community_reports", input: {} };

  // ---- priorities
  if (has(q, "sidewalk", "pavement", "footpath", "seki") && !has(q, "school \\d")) return { tool: "priorities", input: { measure: "sidewalks", ...D } };
  if (has(q, "crossing", "cross the", "traffic lights?", "zebra", "kecid", "isiqfor") && !school) return has(q, "which district", "districts", "rayonlar") ? { tool: "rank_districts", input: { by: "crossings", order: best ? "best" : "worst" } } : { tool: "priorities", input: { measure: "crossings", ...D } };

  // ---- one school, or many
  if (school) return { tool: "school_report", input: { school, ...(num(/\b(250|500|1000)\b/) ? { radius: String(num(/\b(250|500|1000)\b/)) } : {}) } };
  const metric = has(q, "air", "pollut", "pm", "hava", "cirk") ? "air" : has(q, "nois", "loud", "quiet", "ses", "sakit") ? "noise" : has(q, "hot", "heat", "warm", "cool", "temperature", "isti", "serin", "temperatur") ? "heat" : has(q, "tree", "green", "shad", "agac", "yasil", "kolge") ? "green" : has(q, "road safety", "traffic", "speed", "cars", "yol tehluk", "neqliyyat", "suret") ? "road" : "cesi";
  if (has(q, "schools?", "mekteb", "lyceum", "lisey")) {
    if (ctx.school && has(q, "this school", "bu mekteb")) return { tool: "school_report", input: { school: ctx.school } };
    if (has(q, "schools", "mekteblerin?", "mektebler", "which", "hansi", "worst", "best", "need", "urgent", "tecili")) return { tool: "rank_schools", input: { by: metric, order: best ? "best" : "worst", ...D } };
  }
  if (has(q, "tree", "shad", "plant", "canopy", "agac", "kolge", "ekmek") && has(q, "plant", "where should", "need", "ekmek", "ekilme", "lazim", "harada")) return { tool: "priorities", input: { measure: "trees", ...D } };

  // ---- when and how polluted
  if (metric === "air" && has(q, "when", "what time", "hour", "morning", "evening", "best time", "ne vaxt", "saat", "seher", "axsam")) return { tool: "air_data", input: { view: "hours" } };
  if (metric === "air" && has(q, "trend", "years?", "getting (better|worse)", "over time", "changed", "iller", "ilden", "meyil", "artib", "azalib")) return { tool: "air_data", input: { view: "years" } };

  // ---- streets and districts
  if (has(q, "streets?", "roads?", "avenues?", "kuce", "prospekt")) return { tool: "rank_streets", input: { by: metric === "green" ? "canopy" : metric === "heat" ? "lst" : metric, order: best ? "best" : "worst", ...D } };
  if (has(q, "district", "neighbo", "areas?", "where (is|are|in|do)", "live", "which part", "rayon", "mehelle", "erazi", "harada", "yasamaq")) return metric === "air" ? { tool: "air_data", input: { view: "districts" } } : { tool: "rank_districts", input: { by: metric, order: best || !has(q, "worst", "problem", "bad", "danger", "en pis", "problemli", "tehlukeli") ? "best" : "worst" } };
  if (has(q, "priorit", "most important", "main problem", "biggest", "problems?", "everyday", "daily life", "affect", "greener", "healthier", "child friendly", "improve baku", "how can baku", "gundelik", "problem", "vacib", "nece yaxsilas", "daha yasil", "saglam", "usaq dostu", "tesir")) return { tool: "city_overview", input: {} };
  if (metric === "air") return { tool: "air_data", input: { view: "hours" } };
  if (metric === "green") return { tool: "rank_streets", input: { by: "canopy", order: best ? "best" : "worst", ...D } };
  if (metric !== "cesi") return { tool: "rank_streets", input: { by: metric === "heat" ? "lst" : metric, order: best ? "best" : "worst", ...D } };
  if (district) return { tool: "rank_streets", input: { by: "cesi", order: best ? "best" : "worst", ...D } };
  return null;
}
