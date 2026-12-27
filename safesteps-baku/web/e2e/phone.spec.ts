import { expect, test } from "@playwright/test";
import { clean, open, VIEWS } from "./helpers";

test.describe("on a phone nothing sticks out sideways", () => {
  for (const v of VIEWS) for (const lang of ["en", "az"]) test(`${lang} ${v || "home"}`, async ({ page }) => {
    await open(page, `/${lang}/${v ? `${v}/` : ""}`); await page.waitForTimeout(1200); await expect(page.locator("h1").first()).toBeVisible();
    const out = await page.evaluate(() => [...document.querySelectorAll("main *, header *, aside *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1.5 && r.left < innerWidth && !e.closest(".overflow-x-auto, svg, .sr-only, .maplibregl-map") && getComputedStyle(e).visibility !== "hidden"; }).slice(0, 5).map((e) => `${e.tagName}.${String((e as HTMLElement).className).slice(0, 60)} → ${Math.round(e.getBoundingClientRect().right)}`));
    expect(out).toEqual([]); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const small = await page.evaluate(() => [...document.querySelectorAll("header button, header a, main button.btn, main [role=switch]")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 22; }).length); expect(small).toBe(0); await clean(page);
  });
});
test("the menu, the panel and the assistant work by touch", async ({ page }) => {
  await open(page, "/en/map/"); await page.getByRole("button", { name: "Menu" }).tap(); await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Safe Routes" }).tap(); await expect(page).toHaveURL(/routes/);
  await page.getByRole("button", { name: "28 May to School 44" }).tap(); await expect(page.getByRole("radiogroup", { name: "Route options" }).getByRole("radio")).toHaveCount(4); const s = page.locator("section[aria-label='Safe Routes']"), h = (await s.boundingBox())!.height; await page.getByRole("button", { name: "Make the panel larger" }).tap(); await expect.poll(async () => (await s.boundingBox())!.height).toBeGreaterThan(h + 60);
  await page.getByRole("button", { name: "Ask the Guardian" }).tap(); await page.getByRole("button", { name: "Which streets lack trees?" }).tap(); await expect(page.getByRole("log")).toContainText("Most in need by tree cover"); await clean(page);
});
