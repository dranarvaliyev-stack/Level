/**
 * Three ways to answer, one set of tools:
 *  - "server": Claude through this project's own API, which holds the key (see backend/app/routers/assistant.py)
 *  - "claude": Claude through the page itself, when it is opened as an artifact on claude.ai
 *  - "local":  no language model at all. The question is matched to a tool and the tool writes the answer.
 * In every mode the figures come from the tools below, on this device.
 */
import spec from "../../../shared/guardian.json";
import { API, EMBED } from "@/lib/base";
import { trFor, type Lang } from "@/lib/i18n";
import { parse, type Context } from "./local";
import { NotFound, runTool, type Result } from "./tools";

export type Mode = "server" | "claude" | "local";
export interface Answer { text: string; results: Result[]; via: Mode; note?: string }
interface Hooks { onText: (t: string) => void; onTool: (name: string) => void; signal: AbortSignal }

let sample: any = null, mode: Promise<Mode> | null = null;
export function detectMode(): Promise<Mode> {
  return (mode ??= (async () => {
    if (API) { try { const r = await fetch(`${API}/assistant`, { signal: AbortSignal.timeout(6000) }); if (r.ok && (await r.json()).available) return "server"; } catch { /* the site works without it */ } }
    const c = (window as any).claude;
    if (EMBED && c?.use) { try { const s = await c.use("sample"); if (s && (await s.limits())?.tools?.maxCount >= spec.tools.length) { sample = s; return "claude"; } } catch { /* not offered in this view */ } }
    return "local";
  })());
}

/** The whole exchange with the server's model. Only ever appended to, because the model checks that its earlier turns come back unchanged. */
let history: any[] = [];
/** The same conversation as plain text, for the page's own access to Claude, which keeps nothing between calls. */
let turns: { role: "user" | "assistant"; content: string }[] = [];
export function forget() { history = []; turns = []; }

const failure = (e: unknown) => (e instanceof Error ? e.message : String((e as any)?.message ?? e));

async function viaServer(q: string, lang: Lang, h: Hooks): Promise<Answer> {
  const keep = history.length, results: Result[] = [], said: string[] = [];
  history.push({ role: "user", content: q });
  try {
    for (let i = 0; i < spec.max_turns; i++) {
      const r = await fetch(`${API}/assistant`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history }), signal: h.signal });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : `HTTP ${r.status}`);
      if (j.stop_reason === "refusal") throw new Error(trFor(lang)("The language model declined this question.", "Dil modeli bu sualı cavablandırmadı."));
      history.push({ role: "assistant", content: j.content });
      const text = j.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n\n").trim(); if (text) { said.push(text); h.onText(said.join("\n\n")); }
      if (j.stop_reason !== "tool_use") return { text: said.join("\n\n"), results, via: "server", note: j.stop_reason === "max_tokens" ? trFor(lang)("The answer was cut short.", "Cavab yarımçıq kəsildi.") : undefined };
      const out = await Promise.all(j.content.filter((b: any) => b.type === "tool_use").map(async (u: any) => { h.onTool(u.name); try { const x = await runTool(u.name, u.input, lang); results.push(x); return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify(x.data) }; } catch (e) { return { type: "tool_result", tool_use_id: u.id, content: failure(e), is_error: true }; } }));
      history.push({ role: "user", content: out });
    }
    throw new Error(trFor(lang)("The question needed too many steps.", "Sual çox addım tələb etdi."));
  } catch (e) { history.length = keep; throw e; } // drop the unfinished question, keep what came before it untouched
}

async function viaClaude(q: string, lang: Lang, h: Hooks): Promise<Answer> {
  const results: Result[] = [], rules = `${spec.system}\n\nThe person reads the page in ${lang === "az" ? "Azerbaijani" : "English"}.`;
  const r = await sample([{ role: "user", content: rules }, ...turns.slice(-12), { role: "user", content: q }], {
    cache: false, signal: h.signal, onText: ({ text }: { text: string }) => h.onText(text),
    tools: spec.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input_schema, execute: async (input: any) => { h.onTool(t.name); const x = await runTool(t.name, input, lang); results.push(x); return x.data; } })),
  });
  turns.push({ role: "user", content: q }, { role: "assistant", content: r.text });
  return { text: r.text, results, via: "claude", note: r.truncated ? trFor(lang)("The answer was cut short.", "Cavab yarımçıq kəsildi.") : undefined };
}

export async function answerLocally(q: string, lang: Lang, ctx: Context, onTool: (n: string) => void = () => {}): Promise<Answer> {
  const t = trFor(lang), c = parse(q, ctx), via = "local" as const;
  if (!c) return { via, results: [], text: t("I did not understand that question. I can answer questions about streets, schools, parks, air, heat, noise, trees, crossings and walking routes in Baku, and try out changes on a street. Try one of the examples below.", "Bu sualı başa düşmədim. Bakıda küçə, məktəb, park, hava, istilik, səs-küy, ağac, keçid və piyada yolları haqqında suallara cavab verə, küçədə dəyişikliyi sınaya bilərəm. Aşağıdakı nümunələrdən birini yoxlayın.") };
  if (c.ask) return { via, results: [], text: c.ask === "origin" ? t(`Where does the walk start${c.input.to ? "" : ", and where does it end"}? Write it like this: "from 28 May to School 44".`, `Yol haradan başlayır${c.input.to ? "" : " və harada bitir"}? Belə yazın: "28 May-dan 44 saylı məktəbə".`) : t(`Which place do you mean? Name a street or a school, for example "${c.tool === "simulate" ? "100 trees on Nizami Street" : "parks near School 44"}".`, `Hansı yeri nəzərdə tutursunuz? Küçə və ya məktəb adı yazın, məsələn "${c.tool === "simulate" ? "Nizami küçəsində 100 ağac" : "44 saylı məktəbin yaxınlığında parklar"}".`) };
  onTool(c.tool);
  try { const r = await runTool(c.tool, c.input, lang); return { via, results: [r], text: r.say }; } catch (e) {
    if (e instanceof NotFound) return { via, results: [], text: e.close.length ? t(`I could not find "${e.what}" on the map. Did you mean ${e.close.join(", ")}?`, `Xəritədə "${e.what}" tapılmadı. Bəlkə bunlardan biri: ${e.close.join(", ")}?`) : t(`I could not find "${e.what}" on the map. Try the full name of a street, a school number or a metro station.`, `Xəritədə "${e.what}" tapılmadı. Küçənin tam adını, məktəb nömrəsini və ya metro stansiyasını yazın.`) };
    throw e;
  }
}

export async function answer(q: string, lang: Lang, ctx: Context, h: Hooks): Promise<Answer> {
  const m = await detectMode(), t = trFor(lang);
  if (m === "local") return answerLocally(q, lang, ctx, h.onTool);
  const said = [ctx.school && `The school open on the page: ${ctx.school}.`, ctx.street && `The street open on the page: ${ctx.street}.`].filter(Boolean).join(" "), full = said ? `${q}\n\n(${said})` : q;
  try { return await (m === "server" ? viaServer(full, lang, h) : viaClaude(full, lang, h)); } catch (e) {
    if (h.signal.aborted) throw e;
    if (m === "claude" && ["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed", "tools_unavailable"].includes((e as any)?.code)) mode = Promise.resolve("local");
    const a = await answerLocally(q, lang, ctx, h.onTool); // the model is optional: the data still answers
    return { ...a, note: `${t("Answered without a language model.", "Dil modeli olmadan cavablandırıldı.")} ${m === "server" ? failure(e) : ""}`.trim() };
  }
}
