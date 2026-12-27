import { expect, test } from "@playwright/test";
import { clean, drawn, open, source } from "./helpers";

/** The questions of the brief, what the answer must contain, and whether it points at places. */
const ASKED: [string, RegExp, boolean][] = [
  ["Which neighborhoods are best for children?", /Best by safety index: \w+ \(\d/, true], ["Find a route to school with the lowest pollution from 28 May to School 44", /the healthiest way takes \d+ minutes/, true], ["Which parks are within a 15-minute walk of School 44?", /Within a 15-minute walk of 44 saylı Məktəb the map has \d+/, true],
  ["Where are more pedestrian crossings needed?", /New crossings would help most on/, true], ["Which streets lack trees?", /Most in need by tree cover/, true], ["Which schools require urgent environmental improvements?", /Surroundings most in need of improvement/, true],
  ["What would happen if 100 trees were planted along Nizami Street?", /Hypothetically, 100 trees on .*Nizami/, true], ["Which sidewalks should be improved first?", /sidewalk score where it is known/, true], ["How can Baku become a greener, healthier and more child-friendly city?", /slower streets and signal-controlled crossings near schools first/, false],
];
test.describe("the assistant answers the questions of the brief", () => {
  for (const [q, want, places] of ASKED) test(q, async ({ page }) => {
    await open(page, "/en/map/"); await drawn(page); await page.getByRole("button", { name: "Ask the Guardian" }).click(); const G = page.getByRole("complementary", { name: "Baku Green Guardian" });
    await G.getByRole("textbox", { name: "Your question" }).fill(q); await page.keyboard.press("Enter"); await expect(G.getByRole("log")).toContainText(want); await expect(G.getByText("Rests on")).toBeVisible(); await expect(G.getByRole("figure").first()).toBeVisible();
    if (places) await expect.poll(() => source(page, "d-highlight")).toBeGreaterThan(0); await clean(page);
  });
});
test("it says when it does not understand, and when a place is missing", async ({ page }) => {
  await open(page, "/az/map/"); await page.getByRole("button", { name: "Bələdçiyə sual ver" }).click(); const box = page.getByRole("textbox", { name: "Sualınız" }), log = page.getByRole("log");
  await box.fill("Dünən futbolda kim qalib gəldi?"); await page.keyboard.press("Enter"); await expect(log).toContainText("Bu sualı başa düşmədim"); await box.fill("Məktəbə ən təmiz hava ilə marşrut tap"); await page.keyboard.press("Enter"); await expect(log).toContainText("Yol haradan başlayır"); await box.fill("Qwertyuiop küçəsində 20 ağac əksək nə olar?"); await page.keyboard.press("Enter"); await expect(log).toContainText("tapılmadı"); await clean(page);
});
