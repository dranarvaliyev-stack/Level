// The bundler copies the photo runtime next to the code although the page loads it from /ml. Leave the copy out.
import { readdirSync, rmSync } from "node:fs";
const dir = "out/_next/static/media";
for (const f of readdirSync(dir)) if (/^ort-wasm.*\.wasm$|^maplibre-gl.*-dev\./.test(f)) rmSync(`${dir}/${f}`);
