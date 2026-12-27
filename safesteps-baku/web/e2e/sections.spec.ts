import { expect, test } from "@playwright/test";
import { clean, drawn, hits, layerThere, open, press, source, VIEWS } from "./helpers";

test.describe("every section opens in both languages", () => {
  for (const lang of ["en", "az"]) for (const v of VIEWS) test(`${lang} ${v || "home"}`, async ({ page }) => {
    await open(page, `/${lang}/${v ? `${v}/` : ""}`);
    await expect(page.locator("html")).toHaveAttribute("lang", lang); await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.getByText(/^(soon|undefined|NaN)$/)).toHaveCount(0); expect(await page.locator("main").innerText()).not.toMatch(/undefined|NaN|\[object/);
    await clean(page);
  });
});

test("the headline and the two ways in are as agreed", async ({ page }) => {
  await open(page, "/en/"); await expect(page.locator("h1")).toHaveText("How safe is Baku for our children?");
  await expect(page.getByText("Explore the streets children walk, the air they breathe and the spaces where they grow.")).toBeVisible();
  await page.getByRole("button", { name: "Find a Safer Route" }).or(page.getByRole("link", { name: "Find a Safer Route" })).first().click(); await expect(page).toHaveURL(/routes/);
  await page.goBack(); await expect(page).toHaveURL(/\/en\/$/); await page.getByRole("button", { name: "Explore Baku" }).or(page.getByRole("link", { name: "Explore Baku" })).first().click(); await expect(page).toHaveURL(/\/map/); await clean(page);
});

test("language and theme change and are remembered", async ({ page }) => {
  await open(page, "/en/map/"); await page.getByRole("button", { name: "AZ: Azərbaycan dilinə keç" }).click(); await expect(page).toHaveURL(/\/az\/map/); await expect(page.locator("h1")).toHaveText("Xəritəni araşdır");
  await page.getByRole("button", { name: "Tünd rejim" }).click(); await expect(page.locator("html")).toHaveAttribute("data-theme", "dark"); await page.reload(); await expect(page.locator("html")).toHaveAttribute("data-theme", "dark"); await clean(page);
});

test("a street answers with score, indicators, problems and sources", async ({ page }) => {
  await open(page, "/en/map/"); await drawn(page); await press(page, 49.85217, 40.37658);
  await expect(page.getByText("Main problems and what would help").or(page.getByText("Measurements and records")).first()).toBeVisible(); await expect(page.getByText("Confidence:")).toBeVisible(); await expect(page.getByText("Road and pedestrian safety")).toBeVisible();
  await page.getByRole("button", { name: "Measurements and records" }).click(); await expect(page.getByRole("link", { name: /OpenStreetMap \d+/ })).toHaveAttribute("href", /openstreetmap\.org\/way\/\d+/); await expect(page.getByRole("link", { name: "Google Street View" })).toBeVisible(); await clean(page);
});

test("the years of the satellite pictures can be compared", async ({ page }) => {
  await open(page, "/en/map/"); await drawn(page); await page.getByRole("button", { name: "Compare" }).click();
  const s = page.getByRole("slider", { name: /Divider between 2016 and 2026/ }); await expect(s).toBeVisible(); const before = Number(await s.getAttribute("aria-valuenow")); await s.focus(); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft"); expect(Number(await s.getAttribute("aria-valuenow"))).toBeLessThan(before); await clean(page);
});

test("search finds a street, a school and a metro station", async ({ page }) => {
  await open(page, "/en/map/"); await drawn(page);
  for (const [q, want] of [["nizami kucesi", "Nizami küçəsi"], ["mekteb 44", "44 saylı Məktəb"], ["28 may", "28 May"]]) { await page.keyboard.press("Escape"); await page.getByRole("button", { name: "Search streets, schools and parks" }).click(); await page.locator("input[role=combobox]").last().fill(q); await expect(hits(page).first()).toContainText(want); await page.keyboard.press("Enter"); }
  await clean(page);
});

test("four routes, explained and compared", async ({ page }) => {
  await open(page, "/en/routes/"); await page.getByRole("button", { name: "28 May to School 44" }).click();
  const group = page.getByRole("radiogroup", { name: "Route options" }); await expect(group.getByRole("radio")).toHaveCount(4); for (const n of ["Fastest", "Safest", "Healthiest", "Greenest"]) await expect(group.getByRole("radio", { name: new RegExp(n) })).toBeVisible();
  await expect(page.getByText(/Walking \d+ more minute|For the same time|Here the fastest way/)).toBeVisible(); expect(await source(page, "d-routes")).toBe(4);
  await group.getByRole("radio", { name: /Fastest/ }).click(); await expect(page.getByText(/^The shortest walk/)).toBeVisible(); await page.getByRole("radio", { name: "Wheelchair or pram" }).click(); await expect(group.getByRole("radio")).toHaveCount(4); await page.getByRole("radio", { name: "6–9" }).click(); await page.getByRole("radio", { name: "Dark" }).click(); await expect(group.getByRole("radio")).toHaveCount(4);
  const d = page.waitForEvent("download"); await page.getByRole("button", { name: /Save the routes/ }).click(); expect((await d).suggestedFilename()).toMatch(/\.geojson$/); await clean(page);
});

test("a school has a report, a radar chart and a PDF", async ({ page }) => {
  await open(page, "/en/schools/"); await page.getByRole("combobox", { name: "Find a school" }).fill("44"); await hits(page).first().click(); await expect(page.locator("h1")).toHaveText("44 saylı Məktəb");
  await expect(page.getByRole("img", { name: /This school\. Road and pedestrian safety: \d+/ })).toBeVisible(); await expect(page.getByText("Improvements that would help most")).toBeVisible(); await layerThere(page, "walkshed"); for (const r of ["250 m", "1 km"]) await page.getByRole("radio", { name: r, exact: true }).click();
  const d = page.waitForEvent("download"); await page.getByRole("button", { name: "PDF report" }).click(); const f = await d; expect(f.suggestedFilename()).toMatch(/school|mekteb/); const { readFileSync } = await import("node:fs"); const b = readFileSync((await f.path())!); expect(b.subarray(0, 5).toString()).toBe("%PDF-"); expect(b.length).toBeGreaterThan(20_000); await clean(page);
});
