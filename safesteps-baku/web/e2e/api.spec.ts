import { expect, test } from "@playwright/test";
import guardian from "../../shared/guardian.json" with { type: "json" };
import { clean, drawn, open, press, source } from "./helpers";

/**
 * The site together with its API. Needs both running, and a build that knows the address:
 *   NEXT_PUBLIC_API_URL=http://localhost:8000 npm run build
 *   E2E_API=http://localhost:8000 E2E_KEY=<moderator key> npm run e2e -- api
 */
const API = process.env.E2E_API ?? "", KEY = process.env.E2E_KEY ?? "";
test.skip(!API, "set E2E_API and E2E_KEY to run these"); test.describe.configure({ mode: "serial" });

test("a report with a photo is checked by a moderator before anybody sees it", async ({ page, request, browser }) => {
  const before = (await (await request.get(`${API}/reports`)).json()).items.length, words = `Cover missing, note ${[...String(Date.now())].map((d) => "abcdefghij"[Number(d)]).join("")}`; // letters, because the server takes out anything that looks like a phone number
  await open(page, "/en/report/"); await page.getByRole("button", { name: "Open manhole" }).click(); await drawn(page); await press(page, 49.85217, 40.37658, 16.5); await expect(page.getByText("Drag the pin to correct it.")).toBeVisible();
  await page.locator("input[type=file]").setInputFiles("e2e/fixtures/street.jpg"); await expect(page.getByText(/Anything left\? Drag over it/)).toBeVisible({ timeout: 60_000 }); await page.locator("#note").fill(words);
  const sent = page.waitForRequest((r) => r.method() === "POST" && r.url() === `${API}/reports`); await page.getByRole("button", { name: "Send report" }).click(); const body = (await sent).postDataBuffer()!; expect(body.includes(Buffer.from("SafeSteps test camera")), "the camera name must not leave the device").toBe(false); expect(body.includes(Buffer.from("Exif"))).toBe(false);
  await expect(page.getByText("A moderator will check it before it appears on the map.")).toBeVisible(); expect((await (await request.get(`${API}/reports`)).json()).items.length).toBe(before);
  await page.getByRole("button", { name: "Report another one" }).click(); await page.getByRole("radio", { name: "Moderation" }).click(); await page.getByRole("textbox", { name: "Moderator key" }).fill("wrong-key-wrong-key"); await page.getByRole("button", { name: "Sign in" }).click(); await expect(page.getByText("This key is not valid.")).toBeVisible();
  await page.getByRole("textbox", { name: "Moderator key" }).fill(KEY); await page.getByRole("button", { name: "Sign in" }).click(); const row = page.locator("li", { hasText: words }); await row.getByRole("button", { name: "Verified", exact: true }).click();
  await expect.poll(async () => (await (await request.get(`${API}/reports`)).json()).items.length).toBe(before + 1);
  const other = await (await browser.newContext()).newPage(); await open(other, "/en/report/"); await expect.poll(() => source(other, "d-reports"), { timeout: 30_000 }).toBeGreaterThan(0); await other.context().close();
});

test("a field audit reaches the server and is compared the same way there", async ({ page }) => {
  await open(page, "/en/research/"); const A = page.locator("#audit"); await A.locator("input[role=combobox]").fill("44"); await page.locator("[role=listbox] [role=option]").first().click(); await A.locator("select").first().selectOption({ index: 3 }); await A.getByLabel("Team code").fill("eco-7b");
  await A.getByRole("radio", { name: "On both sides" }).click(); await A.getByRole("radio", { name: "Painted, no light" }).click(); await A.getByRole("radio", { name: "All along" }).click(); await A.locator("#q-limit").fill("40"); await A.locator("#q-db").fill("66");
  const res = page.waitForResponse((r) => r.url() === `${API}/audits` && r.request().method() === "POST"); await A.getByRole("button", { name: "Save and compare" }).click(); const j = await (await res).json(); expect(j.comparison.length).toBeGreaterThan(2);
  const words: Record<string, string> = { sidewalk: "Sidewalk", crossing: "Crossing within 150 m", limit: "Speed limit", lamps: "Street lamps", db: "Noise" }; for (const c of j.comparison) await expect(A.getByRole("row", { name: new RegExp(words[c.item]) })).toContainText(c.verdict); await expect(A.getByText(/· sent/)).toBeVisible(); await clean(page);
});

test("with a language model the figures still come from the tools, and the conversation is only added to", async ({ page }) => {
  const asked: any[] = [], reply = (content: any[], stop_reason: string) => ({ json: { stop_reason, content } });
  await page.route(`${API}/assistant`, async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { available: true } });
    const m = r.request().postDataJSON().messages; asked.push(m); const last = m[m.length - 1];
    if (typeof last.content === "string") return r.fulfill(reply([{ type: "thinking", thinking: "", signature: `sig-${asked.length}` }, { type: "tool_use", id: `t${asked.length}`, name: "rank_schools", input: { by: "cesi", order: "worst", limit: 3 } }], "tool_use"));
    const d = JSON.parse(last.content[0].content); return r.fulfill(reply([{ type: "text", text: `The lowest score is ${d.schools[0].value}, near ${d.schools[0].school}.` }], "end_turn"));
  });
  await open(page, "/en/map/"); await page.getByRole("button", { name: "Ask the Guardian" }).click(); await expect(page.getByText("Written by Claude, from this site's data only.")).toBeVisible(); await expect(page.getByText("Questions go to Anthropic to be answered.")).toBeVisible();
  const box = page.getByRole("textbox", { name: "Your question" }), log = page.getByRole("log"); await box.fill("Which schools need help first?"); await page.keyboard.press("Enter"); await expect(log).toContainText(/The lowest score is \d+/); await expect(page.getByText("Rests on")).toBeVisible();
  await box.fill("And after those?"); await page.keyboard.press("Enter"); await expect.poll(() => asked.length).toBe(4); expect(asked[1].slice(0, 1)).toEqual(asked[0]); expect(asked[1][1].content[0].signature).toBe("sig-1"); expect(asked[2].slice(0, 3)).toEqual(asked[1]); expect(asked[3].slice(0, 5)).toEqual(asked[2]); expect(guardian.tools.map((t) => t.name)).toContain("rank_schools");
  await page.unroute(`${API}/assistant`); await page.route(`${API}/assistant`, (r) => r.fulfill({ status: 503, json: { detail: "The language model is not set up on this server." } })); await box.fill("Which streets lack trees?"); await page.keyboard.press("Enter"); await expect(log).toContainText("Answered without a language model."); await expect(log).toContainText("Most in need by tree cover");
});
