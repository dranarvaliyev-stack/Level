import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { clean, open, VIEWS } from "./helpers";

/** Automatic accessibility rules (WCAG 2 A and AA) on every section, in light and dark. */
for (const theme of ["light", "dark"] as const) for (const v of VIEWS) test(`${v || "home"}, ${theme}`, async ({ page }) => {
  await page.addInitScript((x) => localStorage.setItem("safesteps.theme", x), theme); await open(page, `/en/${v ? `${v}/` : ""}`); await page.waitForTimeout(1500);
  // panels are 0.4% see-through (app/globals.css): make them solid here, so that every contrast is measured instead of skipped
  await page.addStyleTag({ content: ":root{--color-panel:var(--panel)!important;--color-raised:var(--raised)!important}" });
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).exclude(".maplibregl-map").analyze();
  expect(r.violations.map((x) => `${x.id}: ${x.nodes.length}× ${x.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} — ${n.failureSummary?.split("\n").slice(1, 2).join(" ").trim().slice(0, 170)}`).join(" | ")}`)).toEqual([]); await clean(page);
});

test("the whole journey works with the keyboard", async ({ page }) => {
  await open(page, "/en/map/"); await page.keyboard.press("Tab"); await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused(); await page.keyboard.press("Enter");
  await page.keyboard.press("/"); await page.keyboard.type("mekteb 44"); await expect(page.locator("[role=listbox] [role=option]").first()).toBeVisible(); await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("Enter"); await expect(page.locator("h1")).toHaveText("44 saylı Məktəb"); await clean(page);
});
