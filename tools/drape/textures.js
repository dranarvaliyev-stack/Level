// Paint every top's fabric with js/cloth.js and save it for the product shoot.
//   node textures.js <out dir> [product id ...]
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

(async () => {
  const root = path.join(__dirname, '..', '..');
  const [out, ...only] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const srv = http
    .createServer((q, r) => {
      if (q.url === '/') {
        r.writeHead(200, { 'content-type': 'text/html' });
        return r.end('<script src="js/catalog.js"></script><script src="js/cloth.js"></script>');
      }
      fs.readFile(path.join(root, q.url), (e, b) => {
        r.writeHead(e ? 404 : 200, { 'content-type': 'text/javascript' });
        r.end(b);
      });
    })
    .listen(0);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`http://localhost:${srv.address().port}/`);
  const list = await page.evaluate(() => window.Level.catalog.PRODUCTS.filter((p) => p.slot === 'top').map((p) => ({ id: p.id, file: p.kind === 'jacket' && p.rib ? 'bomber' : p.kind, color: p.color })));
  const jobs = list.filter((p) => !only.length || only.includes(p.id));
  for (const file of new Set(jobs.map((p) => p.file))) await page.addScriptTag({ url: `/js/data/${file}.js` });
  for (const p of jobs) {
    const r = await page.evaluate(({ id, file }) => {
      const L = window.Level;
      const a = L.cloth.paint(L.catalog.byId(id), L.drape[file].meta, 3072);
      return { color: a.color.toDataURL('image/jpeg', 0.95), height: a.height.toDataURL('image/png'), cloth: a.cloth, kind: a.kind };
    }, p);
    fs.writeFileSync(`${out}/${p.id}.color.jpg`, Buffer.from(r.color.split(',')[1], 'base64'));
    fs.writeFileSync(`${out}/${p.id}.height.png`, Buffer.from(r.height.split(',')[1], 'base64'));
    Object.assign(p, r.cloth, { cloth: r.kind });
  }
  fs.writeFileSync(`${out}/list.json`, JSON.stringify(list.map((p) => jobs.find((j) => j.id === p.id) || p)));
  await browser.close();
  srv.close();
  console.log(jobs.length, 'painted');
})();
