import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

/**
 * A second build of the same app that runs from any folder without knowing its address: a claude.ai
 * artifact, a USB stick with a small server, an iframe. One page, sections in the hash.
 *   npm run build:embed   →  web/embed-dist
 */
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  root: at("./embed"), base: "./", publicDir: at("./public"),
  resolve: { alias: { "@": at("./src"), "@shared": at("../shared"), html2canvas: at("./src/lib/empty.ts"), dompurify: at("./src/lib/empty.ts"), canvg: at("./src/lib/empty.ts") } },
  define: { "process.env.NEXT_PUBLIC_EMBED": '"1"', "process.env.NEXT_PUBLIC_BASE_PATH": '""', "process.env.NEXT_PUBLIC_API_URL": '""' },
  worker: { format: "es", rollupOptions: { output: { entryFileNames: "assets/worker.js" } } },
  // the photo runtime is loaded from ml/, its second copy next to the code is not needed
  plugins: [{ name: "no-second-runtime", generateBundle(_, files) { for (const f in files) if (/ort-wasm.*\.wasm$/.test(f)) delete files[f]; } }],
  build: { outDir: at("./embed-dist"), emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 2500, rollupOptions: { output: { entryFileNames: "assets/[name].js", chunkFileNames: "assets/[name].js", assetFileNames: "assets/[name][extname]" }, onwarn: (w, next) => { if (w.code !== "MODULE_LEVEL_DIRECTIVE") next(w); } } },
});
