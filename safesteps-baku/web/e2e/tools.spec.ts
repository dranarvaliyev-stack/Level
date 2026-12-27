import { expect, test } from "@playwright/test";
import { clean, drawn, open, press, saved, source } from "./helpers";

const score = async (page: any, side: "Today" | "Proposal") => Number((await page.locator("span", { hasText: new RegExp(`^${side}\\d+$`) }).first().innerText()).replace(/\D/g, ""));

test("a street can be redesigned, compared and saved, and is always called hypothetical", async ({ page }) => {
  await open(page, "/en/reimagine/"); await page.locator("ul button").first().click(); await expect(page.getByText("Hypothetical scenario, not a plan of the city")).toBeVisible();
  await page.getByRole("button", { name: "Safer way to school" }).click(); await expect(page.getByRole("slider", { name: "Divider between today and the proposal" })).toBeVisible(); expect(await score(page, "Proposal")).toBeGreaterThan(await score(page, "Today"));
  await expect(page.getByText("Assumptions behind the scenario")).toBeVisible(); await expect(page.getByText(/Signal-controlled crossings bring the nearest crossing/)).toBeVisible(); expect(await page.evaluate(() => !!(window as any).__map.getLayer("sim3d"))).toBe(true);
  for (const n of ["Plant street trees", "Add a protected bicycle lane", "Create a pocket park", "Shade the walkway", "Turn parking into green space", "Car-free school street"]) { const s = page.getByRole("switch", { name: n }); if ((await s.getAttribute("aria-checked")) === "false") await s.click(); await expect(s).toHaveAttribute("aria-checked", "true"); }
  const png = await saved(page, () => page.getByRole("button", { name: "Save picture" }).click()); expect(png.name).toMatch(/\.png$/); expect(png.data.length).toBeGreaterThan(30_000);
  const pdf = await saved(page, () => page.getByRole("button", { name: "Save PDF" }).click()); expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-"); await page.getByRole("button", { name: "Reset" }).click(); await expect(page.getByRole("slider", { name: "Divider between today and the proposal" })).toHaveCount(0); await clean(page);
});

test("a hazard is saved on the device, followed through every status, and removed", async ({ page }) => {
  await open(page, "/en/report/"); await expect(page.locator("form [aria-pressed]")).toHaveCount(15); await page.getByRole("button", { name: "Open manhole" }).click(); await drawn(page); await press(page, 49.85217, 40.37658, 16.5); await expect(page.getByText("Drag the pin to correct it.")).toBeVisible();
  await page.locator("#note").fill("Cover missing next to the bus stop"); await page.getByRole("button", { name: "Save report on this device" }).click(); await expect(page.getByText("has not been sent to anyone")).toBeVisible(); expect(await source(page, "d-reports")).toBe(1);
  await page.getByRole("button", { name: "Report another one" }).click(); await page.getByRole("radio", { name: "Moderation" }).click(); await page.getByRole("button", { name: "Referred to authorities" }).click(); await expect(page.getByText(/reference number or letter/)).toBeVisible(); // not without proof that it was sent
  await page.getByRole("textbox", { name: "Note or reference number" }).fill("ASAN 2026-114"); await page.getByRole("button", { name: "Referred to authorities" }).click(); await page.getByRole("button", { name: "Resolved" }).click(); await expect(page.getByText("Resolved").first()).toBeVisible();
  await page.getByRole("radio", { name: "Impact" }).click(); await expect(page.getByText("resolved", { exact: true })).toBeVisible(); await page.getByRole("switch", { name: "Show demonstration data" }).click(); await expect(page.getByText("Everything below is invented.")).toBeVisible(); await clean(page);
});

test("the dashboard compares up to four districts and exports what it shows", async ({ page }) => {
  await open(page, "/en/dashboard/"); const chips = page.getByRole("group", { name: "Districts being compared" }); await expect(chips.getByRole("button")).toHaveCount(3); await page.getByRole("combobox", { name: "Add a district" }).selectOption("nasimi"); await expect(chips.getByRole("button")).toHaveCount(4);
  await page.getByRole("button", { name: /^Garadagh/ }).first().focus(); await page.keyboard.press("Enter"); await expect(page.getByText("Four is the most that can be compared at once.")).toBeVisible(); await chips.getByRole("button", { name: "Remove Nasimi" }).click(); await expect(chips.getByRole("button")).toHaveCount(3);
  const fig = page.locator("figure").first(); await fig.getByRole("button", { name: "Show as table" }).click(); await expect(fig.getByRole("row")).toHaveCount(13); const csv = await saved(page, () => fig.getByRole("button", { name: "CSV" }).click()); expect(csv.data.toString().split("\n")).toHaveLength(13);
  for (const [n, test] of [["Districts, all figures", (b: Buffer) => b.toString().split("\n").length === 13], ["Schools and their surroundings", (b: Buffer) => b.toString().split("\n").length > 400], ["Named streets, all indicators", (b: Buffer) => b.toString().split("\n").length > 3000], ["Districts with outlines", (b: Buffer) => JSON.parse(b.toString()).features.length === 12], ["Priority sites for crossings", (b: Buffer) => JSON.parse(b.toString()).features.length === 250], ["Summary report with the chosen districts", (b: Buffer) => b.subarray(0, 5).toString() === "%PDF-"]] as [string, (b: Buffer) => boolean][]) { const f = await saved(page, () => page.getByRole("button", { name: n }).click()); expect(test(f.data), n).toBe(true); }
  await clean(page);
});

test("a field audit is compared with the map and exported", async ({ page }) => {
  await open(page, "/en/research/"); const A = page.locator("#audit"); await A.locator("input[role=combobox]").fill("44"); await page.locator("[role=listbox] [role=option]").first().click(); await A.locator("select").first().selectOption({ index: 3 });
  await A.getByRole("button", { name: "Save and compare" }).click(); await expect(A.getByText("Give the team a code")).toBeVisible(); await A.getByLabel("Team code").fill("eco-7b"); await A.getByRole("button", { name: "Save and compare" }).click(); await expect(A.getByText("Please answer at least four questions.")).toBeVisible();
  await A.getByRole("radio", { name: "On both sides" }).click(); await A.getByRole("radio", { name: "All along" }).click(); await A.getByRole("radio", { name: "Clean", exact: true }).click(); await A.locator("#q-count").fill("42"); await A.getByRole("button", { name: "Save and compare" }).click();
  await expect(A.getByText(/Your team and the map agree on \d/)).toBeVisible(); await expect(A.getByRole("row", { name: /Vehicles per hour about 504/ })).toBeVisible(); const f = await saved(page, () => A.getByRole("button", { name: "Export all (CSV)" }).click()); expect(f.data.toString()).toContain("eco-7b"); await A.getByRole("button", { name: "Delete this audit from the device" }).click(); await expect(A.getByText("Audits on this device")).toHaveCount(0); await clean(page);
});

test("other weights change the ranking and say by how much", async ({ page }) => {
  await open(page, "/en/research/"); const W = page.locator("#weights"); await expect(W.getByText("20 / 20")).toBeVisible(); await W.getByRole("button", { name: "All equal" }).click(); await expect(W.getByText("20 / 20")).toHaveCount(0); await expect(W.getByText(/\d+ \/ 20/)).toBeVisible(); await W.getByRole("button", { name: "Original weights" }).click(); await expect(W.getByText("20 / 20")).toBeVisible(); await clean(page);
});
