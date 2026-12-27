// Small static server for the finished site: node scripts/serve.mjs [folder] [port]
// Answers byte ranges, which the map tiles need, and keeps to its folder.
import http from "node:http";
import { createReadStream, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? "out"), port = Number(process.argv[3] ?? process.env.PORT ?? 4173);
const TYPE = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".geojson": "application/geo+json", ".woff2": "font/woff2", ".ttf": "font/ttf", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".wasm": "application/wasm", ".pbf": "application/x-protobuf", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json" };
const stat = (p) => { try { return statSync(p); } catch { return null; } };

http.createServer((req, res) => {
  let p = path.join(root, path.normalize(decodeURIComponent(new URL(req.url, "http://x").pathname))), s = stat(p);
  if (!p.startsWith(root)) { res.writeHead(403).end(); return; }
  if (s?.isDirectory()) { p = path.join(p, "index.html"); s = stat(p); }
  if (!s) { p = path.join(root, "404.html"); s = stat(p); res.statusCode = 404; if (!s) { res.end("Not found"); return; } }
  res.setHeader("Content-Type", TYPE[path.extname(p)] ?? "application/octet-stream"); res.setHeader("Accept-Ranges", "bytes");
  const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
  if (r && res.statusCode === 200) {
    const a = Number(r[1]), b = Math.min(s.size - 1, r[2] ? Number(r[2]) : s.size - 1);
    if (a > b) { res.writeHead(416, { "Content-Range": `bytes */${s.size}` }).end(); return; }
    res.writeHead(206, { "Content-Range": `bytes ${a}-${b}/${s.size}`, "Content-Length": b - a + 1 }); createReadStream(p, { start: a, end: b }).pipe(res); return;
  }
  res.setHeader("Content-Length", s.size); createReadStream(p).pipe(res);
}).listen(port, () => console.log(`SafeSteps Baku: http://localhost:${port}`));
