import type { Text } from "./i18n";
export interface Category { id: string; icon: string; name: Text; ask: Text }
/** The fifteen kinds of hazard. `ask` is the one detail that helps whoever has to fix it. */
export const CATEGORIES: Category[] = [
  { id: "sidewalk_broken", icon: "brick", name: ["Broken sidewalk", "Sınıq səki"], ask: ["How long is the damaged part?", "Zədələnmiş hissə nə qədərdir?"] },
  { id: "crossing_missing", icon: "crossing", name: ["Missing pedestrian crossing", "Piyada keçidi yoxdur"], ask: ["Where do children cross now?", "Uşaqlar indi haradan keçir?"] },
  { id: "cars_on_sidewalk", icon: "parking", name: ["Cars blocking the sidewalk", "Səkini tutan avtomobillər"], ask: ["At what time of day?", "Günün hansı vaxtı?"] },
  { id: "dumping", icon: "bin", name: ["Illegal dumping", "Qanunsuz zibil atılması"], ask: ["What kind of waste?", "Hansı növ tullantı?"] },
  { id: "litter", icon: "bin", name: ["Excessive litter", "Həddən artıq zibil"], ask: ["Is there a bin nearby?", "Yaxında zibil qabı var?"] },
  { id: "air", icon: "air", name: ["Air pollution", "Hava çirklənməsi"], ask: ["Smoke, dust or a smell? From where?", "Tüstü, toz, yoxsa qoxu? Haradan?"] },
  { id: "playground", icon: "swing", name: ["Damaged playground", "Zədələnmiş oyun meydançası"], ask: ["Which part is damaged?", "Hansı hissə zədələnib?"] },
  { id: "construction", icon: "cone", name: ["Dangerous construction site", "Təhlükəli tikinti sahəsi"], ask: ["Is there a fence and a safe way past?", "Hasar və təhlükəsiz keçid var?"] },
  { id: "streetlight", icon: "lamp", name: ["Broken streetlight", "Yanmayan küçə lampası"], ask: ["How many lamps are out?", "Neçə lampa yanmır?"] },
  { id: "manhole", icon: "manhole", name: ["Open manhole", "Açıq quyu"], ask: ["Is it marked in any way?", "Hər hansı işarə qoyulub?"] },
  { id: "flood", icon: "drop", name: ["Flooded street", "Su basmış küçə"], ask: ["Does it flood after every rain?", "Hər yağışdan sonra basır?"] },
  { id: "greenery", icon: "tree", name: ["Not enough greenery", "Yaşıllıq azdır"], ask: ["Is there room to plant?", "Əkməyə yer var?"] },
  { id: "intersection", icon: "warn", name: ["Dangerous intersection", "Təhlükəli yolayrıcı"], ask: ["What makes it dangerous?", "Onu təhlükəli edən nədir?"] },
  { id: "noise", icon: "noise", name: ["Excessive noise", "Həddən artıq səs-küy"], ask: ["What is the source, and when?", "Mənbə nədir və nə vaxt?"] },
  { id: "dogs", icon: "dog", name: ["Aggressive stray animals", "Aqressiv sahibsiz heyvanlar"], ask: ["How many, and where do they stay?", "Neçədir və harada qalırlar?"] },
];
export const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<string, Category>;

export const STATUSES = ["reported", "verifying", "verified", "referred", "resolved"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS: Record<Status, { name: Text; what: Text; colour: string }> = {
  reported: { name: ["Reported", "Bildirilib"], what: ["Received. Not public yet.", "Qəbul olunub. Hələ açıq deyil."], colour: "#8a9992" },
  verifying: { name: ["Under verification", "Yoxlanılır"], what: ["A moderator is checking the place and the photo.", "Moderator yeri və şəkli yoxlayır."], colour: "#8a9992" },
  verified: { name: ["Verified", "Təsdiqlənib"], what: ["Checked and shown on the public map.", "Yoxlanılıb və açıq xəritədə göstərilir."], colour: "#f59e42" },
  referred: { name: ["Referred to authorities", "Qurumlara göndərilib"], what: ["Sent to the responsible body, with a reference on file.", "Məsul quruma göndərilib, istinad nömrəsi var."], colour: "#247ba0" },
  resolved: { name: ["Resolved", "Həll olunub"], what: ["Fixed, and confirmed on site.", "Düzəldilib və yerində təsdiqlənib."], colour: "#16a578" },
};
