import { describe, expect, it } from "vitest";
import guardian from "../../shared/guardian.json";
import { parse } from "@/assistant/local";

const cases: [string, string, Record<string, unknown>, string?][] = [
  // the questions named in the brief
  ["Which neighborhoods are best for children?", "rank_districts", { by: "cesi", order: "best" }],
  ["Find a route to school with the lowest pollution from 28 May to School 44", "compare_routes", { from: "28 May", to: "School 44", focus: "healthiest" }],
  ["Find a route to school with the lowest pollution", "compare_routes", { focus: "healthiest" }, "origin"],
  ["Which parks are within a 15-minute walk of School 44?", "parks_near", { minutes: 15, place: "44 saylı məktəb" }],
  ["Where are more pedestrian crossings needed?", "priorities", { measure: "crossings" }],
  ["Which streets lack trees?", "rank_streets", { by: "canopy", order: "worst" }],
  ["Which schools require urgent environmental improvements?", "rank_schools", { by: "cesi", order: "worst" }],
  ["What would happen if 100 trees were planted along Nizami Street?", "simulate", { trees: 100, place: "Nizami Street" }],
  ["Which sidewalks should be improved first?", "priorities", { measure: "sidewalks" }],
  // the same in Azerbaijani
  ["Uşaqlar üçün hansı rayonlar ən yaxşıdır?", "rank_districts", { by: "cesi", order: "best" }],
  ["28 May-dan 44 saylı məktəbə ən təmiz hava ilə marşrut", "compare_routes", { from: "28 May", to: "44 saylı məktəbə", focus: "healthiest" }],
  ["44 saylı məktəbdən 15 dəqiqəlik piyada məsafədə hansı parklar var?", "parks_near", { minutes: 15, place: "44 saylı məktəb" }],
  ["Harada daha çox piyada keçidi lazımdır?", "priorities", { measure: "crossings" }],
  ["Hansı küçələrdə ağac azdır?", "rank_streets", { by: "canopy", order: "worst" }],
  ["Hansı məktəblərin ətrafı təcili yaxşılaşdırılmalıdır?", "rank_schools", { by: "cesi", order: "worst" }],
  ["Nizami küçəsində 100 ağac əksək nə olar?", "simulate", { trees: 100, place: "Nizami küçəsi" }],
  ["Hansı səkilər birinci təmir olunmalıdır?", "priorities", { measure: "sidewalks" }],
  // broad research questions
  ["How does Baku's urban environment affect children's everyday lives?", "city_overview", {}],
  ["Which environmental problems should be prioritised?", "city_overview", {}],
  ["How can Baku become a greener, healthier and more child-friendly city?", "city_overview", {}],
  ["Bakı uşaqlar üçün necə daha yaşıl və sağlam şəhər ola bilər?", "city_overview", {}],
  // other forms
  ["How safe is school 21?", "school_report", { school: "21 saylı məktəb" }],
  ["Crossings needed in Khatai", "priorities", { measure: "crossings", district: "khatai" }],
  ["When is the air cleanest?", "air_data", { view: "hours" }],
  ["Is the air getting better over the years?", "air_data", { view: "years" }],
  ["Hava nə vaxt ən təmizdir?", "air_data", { view: "hours" }],
  ["Which streets are the hottest in Yasamal?", "rank_streets", { by: "lst", order: "worst", district: "yasamal" }],
  ["Where should we plant trees first?", "priorities", { measure: "trees" }],
  ["How reliable is this data?", "data_quality", {}],
  ["What have residents reported?", "community_reports", {}],
  ["What if we lower the speed limit to 30 km/h on Süleyman Rəhimov küçəsi?", "simulate", { speed_limit: 30, place: "Süleyman Rəhimov küçəsi" }],
];

describe("questions without a language model", () => {
  for (const [q, tool, input, ask] of cases) it(q, () => { const c = parse(q); expect(c?.tool).toBe(tool); expect(c!.input).toMatchObject(input); expect(c!.ask).toBe(ask); });
  it("admits what it does not understand", () => { for (const q of ["Who won the football match?", "Tell me a joke", "asdf"]) expect(parse(q)).toBeNull(); });
  it("uses the school that is open when somebody says 'this school'", () => { expect(parse("How good is this school?", { school: "44 saylı Məktəb" })).toMatchObject({ tool: "school_report", input: { school: "44 saylı Məktəb" } }); expect(parse("Which parks are near here?", { school: "44 saylı Məktəb" })?.input).toMatchObject({ place: "44 saylı Məktəb" }); });
  it("only names tools and arguments that the shared definition has", () => {
    const T = Object.fromEntries(guardian.tools.map((t) => [t.name, t.input_schema as any]));
    for (const [q] of cases) { const c = parse(q)!, s = T[c.tool]; expect(s, c.tool).toBeTruthy(); for (const [k, v] of Object.entries(c.input)) { if (k === "focus") continue; expect(Object.keys(s.properties), `${c.tool}.${k}`).toContain(k); if (s.properties[k].enum) expect(s.properties[k].enum).toContain(v); } if (!c.ask) for (const r of s.required ?? []) expect(c.input[r], `${c.tool} needs ${r}`).toBeDefined(); }
  });
});
