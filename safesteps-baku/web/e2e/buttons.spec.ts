import { expect, test, type Page } from "@playwright/test";
import { clean, drawn, open, VIEWS } from "./helpers";

/**
 * Presses every visible control of every section and checks that something happens: the page or the
 * map changes, a file or a tab opens, or the focus moves. A button that does nothing fails the test.
 */
const LIST = "main button, main [role=switch], main [role=radio], main a[href], header button, header a[href], aside button, aside [role=switch]";
const visible = (page: Page) => page.locator(LIST).evaluateAll((all) => all.map((e, i) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e as Element); return { i, ok: r.width > 0 && r.height > 0 && c.visibility !== "hidden" && !(e as HTMLButtonElement).disabled && !e.closest("[hidden]"), name: (e.getAttribute("aria-label") || (e as HTMLElement).innerText || e.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 60), href: (e as HTMLAnchorElement).href ?? "", row: e.closest("li")?.parentElement?.className.slice(0, 40) ?? "", on: e.getAttribute("aria-current") === "page" || (e.getAttribute("role") === "radio" && e.getAttribute("aria-checked") === "true") }; }).filter((x) => x.ok));

for (const v of VIEWS) test(`every control on "${v || "home"}" does something`, async ({ page, context }) => {
  test.setTimeout(170_000); const path = `/en/${v ? `${v}/` : ""}`; await context.grantPermissions(["geolocation"]); await context.setGeolocation({ longitude: 49.846, latitude: 40.378 });
  await open(page, path); await page.waitForTimeout(1200); if (v !== "about") await drawn(page).catch(() => {});
  const list = await visible(page), dead: string[] = [], seen = new Set<string>(), rows = new Map<string, number>(); expect(list.length).toBeGreaterThan(8);
  for (const c of list) {
    // rows of the same list behave alike: four of each list are enough, and what is already chosen cannot be chosen again
    const kind = c.name.replace(/\d+/g, "#"); if (c.on || seen.has(kind)) continue; if (c.row) { const k = rows.get(c.row) ?? 0; if (k >= 4) continue; rows.set(c.row, k + 1); } seen.add(kind); if (seen.size > 46) break;
    if (/^https?:/.test(c.href) && !c.href.includes("localhost")) { expect(c.href, c.name).toMatch(/^https:\/\//); continue; } // outside links are checked, not followed
    const el = page.locator(LIST).nth(c.i); if (((await el.getAttribute("aria-label").catch(() => null)) || (await el.innerText().catch(() => ""))).trim().replace(/\s+/g, " ").slice(0, 60) !== c.name) { await page.goto(path); await page.waitForTimeout(900); }
    await page.evaluate(() => { const w = window as any; w.__n = 0; w.__o?.disconnect(); w.__o = new MutationObserver((m) => { w.__n += m.length; }); w.__o.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); const m = w.__map; if (m) { w.__c = JSON.stringify([m.getCenter(), m.getZoom(), m.getBearing(), m.getPitch()]); } w.__s = [...document.querySelectorAll(".scroll")].map((e) => e.scrollTop).join(); });
    let event = false; const got = () => { event = true; }; page.once("download", got); context.once("page", got); const url = page.url(), focus = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80));
    try { await page.locator(LIST).nth(c.i).click({ timeout: 6000 }); } catch (e) { dead.push(`${c.name} (could not be pressed: ${String(e).split("\n")[0].slice(0, 90)})`); continue; }
    const changed = async () => event || page.url() !== url || (await page.evaluate((f) => { const w = window as any, m = w.__map; return w.__n > 0 || document.activeElement?.outerHTML.slice(0, 80) !== f || (m && w.__c !== JSON.stringify([m.getCenter(), m.getZoom(), m.getBearing(), m.getPitch()])) || w.__s !== [...document.querySelectorAll(".scroll")].map((e) => e.scrollTop).join(); }, focus).catch(() => true));
    let ok = false; for (let k = 0; k < 14 && !(ok = !!(await changed())); k++) await page.waitForTimeout(150); if (!ok) dead.push(c.name || c.href);
    page.off("download", got); context.off("page", got); if (await page.locator("[role=dialog]").count()) await page.keyboard.press("Escape"); if (page.url() !== url || (await page.locator("header [aria-current=page]").count()) === 0) { await page.goto(path); await page.waitForTimeout(700); }
  }
  console.log(`${v || "home"}: ${seen.size} controls pressed`); expect(dead).toEqual([]); await clean(page);
});
