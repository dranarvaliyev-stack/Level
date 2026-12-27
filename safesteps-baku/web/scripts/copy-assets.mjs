/** MapLibre loads its worker as a real file, so the site ships its own copy. Runs before dev and build. */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const from = "node_modules/maplibre-gl/dist", to = "public/map/gl";
mkdirSync(to, { recursive: true });
for (const f of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]) {
  copyFileSync(`${from}/${f}`, `${to}/${f}`);
  const s = readFileSync(`${to}/${f}`, "utf8").replace(/\n\/\/# sourceMappingURL=.*$/m, "");
  writeFileSync(`${to}/${f}`, s);
}
// runtime for the photo privacy models, loaded only when someone adds a photo
mkdirSync("public/ml", { recursive: true });
for (const f of ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"]) copyFileSync(`node_modules/onnxruntime-web/dist/${f}`, `public/ml/${f}`);
console.log("map worker and photo runtime copied");
