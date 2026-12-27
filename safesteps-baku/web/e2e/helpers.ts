import { expect, type Page } from "@playwright/test";

export const VIEWS = ["", "map", "routes", "schools", "dashboard", "reimagine", "report", "research", "about"] as const;
const trouble = new WeakMap<Page, string[]>();

/** Open a page and note everything that goes wrong on it. Weather is answered here, so that the tests do not depend on another service. */
export async function open(page: Page, path: string) {
  const bad: string[] = []; trouble.set(page, bad);
  page.on("pageerror", (e) => bad.push(`error: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/open-meteo|net::ERR_/.test(m.text())) bad.push(`console: ${m.text().slice(0, 300)}`); });
  page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("localhost")) bad.push(`${r.status()} ${r.url()}`); });
  await page.route(/open-meteo\.com/, (r) => r.fulfill({ json: r.request().url().includes("air-quality") ? { current: { time: "2026-06-01T10:00", pm10: 40, pm2_5: 18, dust: 20 } } : { current: { time: "2026-06-01T10:00", temperature_2m: 31.4, apparent_temperature: 33, relative_humidity_2m: 45, wind_speed_10m: 12, uv_index: 7 } } }));
  await page.goto(path);
}
export const clean = (page: Page) => expect(trouble.get(page) ?? []).toEqual([]);
/** The map has drawn what it was asked to draw. */
export const drawn = (page: Page) => page.waitForFunction(() => { const m = (window as any).__map; return m && m.isStyleLoaded() && !m.isMoving() && m.areTilesLoaded(); }, null, { timeout: 45_000 });
export const layerThere = (page: Page, id: string) => page.waitForFunction((x) => !!(window as any).__map?.getLayer(x), id, { timeout: 20_000 });
export const source = (page: Page, id: string) => page.evaluate((x) => { const s = (window as any).__map?.getSource(x); return s?.serialize?.().data?.features?.length ?? s?._data?.geojson?.features?.length ?? 0; }, id);
/** Put a place in the middle of the visible map and press on it. */
export async function press(page: Page, lon: number, lat: number, zoom = 17) {
  await page.evaluate(([x, y, z]) => (window as any).__map.jumpTo({ center: [x, y], zoom: z, pitch: 0, bearing: 0, padding: { left: 0, right: 0, top: 0, bottom: 0 } }), [lon, lat, zoom]); await drawn(page);
  const p = await page.evaluate(([x, y]) => { const m = (window as any).__map, q = m.project([x, y]), b = m.getCanvas().getBoundingClientRect(); return [q.x + b.left, q.y + b.top]; }, [lon, lat]);
  await page.mouse.click(p[0], p[1]);
}
/** Suggestions under a search box, not the entries of a drop-down. */
export const hits = (page: Page) => page.locator("[role=listbox] [role=option]");
export async function saved(page: Page, act: () => Promise<unknown>) { const d = page.waitForEvent("download"); await act(); const f = await d; const { readFileSync } = await import("node:fs"); return { name: f.suggestedFilename(), data: readFileSync((await f.path())!) }; }
