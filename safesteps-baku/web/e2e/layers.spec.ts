import { expect, test } from "@playwright/test";
import { clean, drawn, layerThere, open } from "./helpers";

/** Name on the switch, a style layer that must appear, and the zoom at which it is drawn. */
const LAYERS: [string, string, number?][] = [
  ["Air pollution", "r-pm25"], ["Traffic intensity", "traffic-flow", 13], ["Green spaces", "r-vegetation", 13], ["Urban heat islands", "r-lst"], ["Noise pollution", "r-noise"], ["School zones", "school-zones"], ["Dangerous crossings", "crossings-bad", 14],
  ["Construction hazards", "construction", 14], ["Street lighting", "lit", 14], ["Tree coverage", "r-canopy", 14], ["Accessibility", "access", 15], ["Waste and reported hazards", "reports"], ["Child-friendly areas", "friendly"],
];
test.describe("every layer switches on and names its source, date and reliability", () => {
  for (const [name, id, zoom] of LAYERS) test(name, async ({ page }) => {
    await open(page, "/en/map/"); await drawn(page); if (zoom) await page.evaluate((z) => (window as any).__map.jumpTo({ center: [49.846, 40.378], zoom: z }), zoom);
    const before = await page.evaluate(() => (window as any).__map.getStyle().layers.length); await page.getByRole("switch", { name: "Pedestrian safety" }).click(); await page.getByRole("switch", { name, exact: true }).click(); await expect(page.getByRole("switch", { name, exact: true })).toHaveAttribute("aria-checked", "true");
    if (id) await page.waitForFunction((x) => (window as any).__map.getStyle().layers.some((l: any) => l.id === x || l.id.startsWith(x)), id, { timeout: 15_000 }).catch(async () => { throw new Error(`no layer "${id}", there are: ${(await page.evaluate(() => (window as any).__map.getStyle().layers.map((l: any) => l.id))).slice(-24).join(", ")}`); });
    const legend = page.getByRole("complementary", { name: "Legend" }); await expect(legend).toContainText(name); await expect(legend).toContainText(/Measured|Mapped|Modelled|Community/); await expect(legend).toContainText(/Very low|Low|Medium|High/); await expect(legend).toContainText(/20\d\d|Live/); expect(before).toBeGreaterThan(10); await clean(page);
  });
});

test("streets can be coloured by each of the eight indicators", async ({ page }) => {
  await open(page, "/en/map/"); await drawn(page); const s = page.locator("select#by"), v = await s.locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)); expect(v).toHaveLength(9);
  const paint = () => page.evaluate(() => JSON.stringify((window as any).__map.getPaintProperty("cells", "fill-color"))), seen = new Set<string>(); for (const k of v) { await s.selectOption(k); await page.waitForTimeout(120); seen.add(await paint()); } expect(seen.size).toBe(9); await clean(page);
});

test("map, satellite and flat view", async ({ page }) => {
  await open(page, "/en/map/"); await drawn(page); await page.evaluate(() => (window as any).__map.jumpTo({ center: [49.846, 40.378], zoom: 15.5, pitch: 50 })); await layerThere(page, "buildings-3d");
  await page.getByRole("button", { name: "Satellite" }).click(); await page.waitForFunction(() => (window as any).__map.getStyle().layers.some((l: any) => l.type === "raster")); await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: "3D" }).click(); await layerThere(page, "buildings-flat"); const z = await page.evaluate(() => (window as any).__map.getZoom()); await page.getByRole("button", { name: "Zoom in" }).click(); await page.waitForFunction((q) => (window as any).__map.getZoom() > q + 0.5, z); await clean(page);
});
