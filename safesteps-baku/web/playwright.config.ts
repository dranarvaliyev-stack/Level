import { defineConfig, devices } from "@playwright/test";

/** Runs against the finished static site: npm run build, then npm run e2e. */
export default defineConfig({
  testDir: "e2e", timeout: 90_000, expect: { timeout: 20_000 }, fullyParallel: true, workers: process.env.CI ? 2 : 3, retries: process.env.CI ? 1 : 0, reporter: [["list"]],
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:4173", viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", acceptDownloads: true, actionTimeout: 15_000, trace: "retain-on-failure",
    // software rendering, so that the 3D map also draws on machines without a graphics card
    launchOptions: { executablePath: process.env.PW_CHROMIUM || undefined, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
  },
  projects: [{ name: "desktop", testIgnore: /phone\.spec/ }, { name: "phone", testMatch: /phone\.spec/, use: { ...devices["Pixel 7"], reducedMotion: "reduce" } }],
  webServer: process.env.BASE_URL ? undefined : { command: "node scripts/serve.mjs out 4173", port: 4173, reuseExistingServer: true },
});
