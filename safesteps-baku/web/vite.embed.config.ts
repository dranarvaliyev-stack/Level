import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { PACKED, partSize } from "./src/lib/parts";

/**
 * A second build of the same app that runs from any folder without knowing its address and with nothing but
 * common web file types: a claude.ai artifact, an iframe, a very plain host. One page, sections in the hash.
 *   npm run build:embed   →  web/embed-dist
 */
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url)), out = at("./embed-dist");

/** Published for reuse with the full site, never read by the app itself. */
const UNUSED = /\/(robots\.txt|manifest\.webmanifest|og\.jpg|icon-\d+\.png|climate\.json|transit\.geojson|(cesi|routing|interventions|guardian|audit|references|datasets)\.json)$/;

const plain: Plugin = {
  name: "plain-files", apply: "build",
  // the photo runtime is loaded from ml/, its second copy next to the code is not needed
  generateBundle(_, files) { for (const f in files) if (/ort-wasm.*\.wasm$/.test(f)) delete files[f]; },
  closeBundle() {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    for (const f of walk(out)) {
      if (UNUSED.test(f)) rmSync(f);
      else if (f.endsWith(".geojson")) renameSync(f, f.replace(/\.geojson$/, ".geo.json"));
      else if (PACKED.test(f)) {
        const b = readFileSync(f), size = partSize(f);
        for (let i = 0; i * size < b.length; i++) writeFileSync(`${f}.${i}.json`, JSON.stringify({ size: b.length, data: b.subarray(i * size, (i + 1) * size).toString("base64") }));
        rmSync(f);
      }
    }
  },
};

export default defineConfig({
  root: at("./embed"), base: "./", publicDir: at("./public"),
  resolve: { alias: { "@": at("./src"), "@shared": at("../shared"), html2canvas: at("./src/lib/empty.ts"), dompurify: at("./src/lib/empty.ts"), canvg: at("./src/lib/empty.ts") } },
  define: { "process.env.NEXT_PUBLIC_EMBED": '"1"', "process.env.NEXT_PUBLIC_BASE_PATH": '""', "process.env.NEXT_PUBLIC_API_URL": '""' },
  worker: { format: "es", rollupOptions: { output: { entryFileNames: "assets/worker.js" } } },
  plugins: [plain],
  build: { outDir: out, emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 2500, rollupOptions: { output: { entryFileNames: "assets/[name].js", chunkFileNames: "assets/[name].js", assetFileNames: "assets/[name][extname]" }, onwarn: (w, next) => { if (w.code !== "MODULE_LEVEL_DIRECTIVE") next(w); } } },
});
