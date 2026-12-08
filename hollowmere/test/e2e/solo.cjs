// Browser playthrough test. Needs the game server running and Playwright with Chromium:
//   npm start            (in another terminal)
//   npm i -D playwright && npx playwright install chromium
//   node test/e2e/solo.cjs     (BASE=http://host:port/ to test another server, OUT=dir for screenshots)
const { chromium } = require('playwright');
const out = process.env.OUT || require('os').tmpdir();
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => localStorage.setItem('hollowmere.settings', JSON.stringify({ tts: false, quality: 'low' })));
  await page.goto(process.env.BASE || 'http://localhost:3000/');
  await page.waitForFunction(() => document.getElementById('menu').classList.contains('show'), null, { timeout: 120000 });
  await page.click('[data-action="solo"]');
  await page.waitForFunction(() => window.hollowmere.game.mode === 'playing');
  const H = (fn, arg) => page.evaluate(fn, arg);
  let failures = 0;
  const check = (name, ok) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); };

  // Walking: hold W, collide with the study's west wall.
  const p1 = await H(() => { const p = window.hollowmere.player; p.enabled = true; p.yaw = Math.PI / 2; p.keys.add('KeyW');
    for (let i = 0; i < 300; i++) p.update(1 / 60); p.keys.clear(); return p.pos.toArray(); });
  check(`walls stop the player (x=${p1[0].toFixed(2)} >= -24.15)`, p1[0] >= -24.15 && p1[0] < -23.5);

  // Hover + use the blueprint.
  await H(() => {
    const h = window.hollowmere; const p = h.player; const a = h.world.anchors.blueprint.pos;
    p.pos.set(-20.4, 0, -3.0); p.update(0.016);
    const eye = h.camera.position; const dx = a.x - eye.x, dy = a.y - eye.y, dz = a.z - eye.z;
    p.yaw = Math.atan2(-dx, -dz); p.pitch = Math.atan2(dy, Math.hypot(dx, dz)); p.update(0.016); h.camera.updateMatrixWorld();
  });
  const prompt = await H(() => { window.hollowmere.updateHover(); return document.getElementById('prompt-text').textContent; });
  check(`hover prompt on blueprint: "${prompt}"`, /wiring sketch/i.test(prompt));
  await H(() => window.hollowmere.useHover(0));
  const docShown = await H(() => document.getElementById('doc').classList.contains('show'));
  check('blueprint opens in reader', docShown);
  await page.screenshot({ path: `${out}/doc-blueprint.png` });
  await H(() => window.hollowmere.closeDoc());

  // Theo: solve fuses via the real lever handlers.
  await H(() => window.hollowmere.swapSibling());
  await page.waitForTimeout(300);
  await H(() => {
    const h = window.hollowmere;
    const S = h.game.view.solution;
    const hits = [];
    h.puzzles.fuseBox.traverse((o) => o.userData.interact && o.geometry?.type === 'BoxGeometry' && !o.material.visible && hits.push(o));
    S.fuses.forEach((v, i) => v && hits[i].userData.interact.use(0));
  });
  await page.waitForTimeout(800);
  let st = await H(() => window.hollowmere.game.view.puzzles.solved);
  check('fuses solved through lever handlers', st.fuses);
  check('power door opened', await H(() => window.hollowmere.puzzles.doors.power.open));

  const act = (a) => H((a) => window.hollowmere.game.net.send({ t: 'action', a }), a);
  const sol = await H(() => window.hollowmere.game.view.solution);
  for (let i = 0; i < 4; i++) for (let k = 0; k < sol.glyphs[i]; k++) await act({ type: 'glyph', index: i, dir: 1 });
  await act({ type: 'glyphSubmit' });
  await page.waitForTimeout(500);
  check('study door opens after glyphs', await H(() => window.hollowmere.puzzles.doors.study.open));
  for (const n of sol.melody) await act({ type: 'pipe', index: n });
  await page.waitForTimeout(500);
  check('gate lifts after the song', await H(() => window.hollowmere.puzzles.doors.gate.open));
  for (let i = 0; i < 3; i++) for (let k = 0; k < sol.valveSecret[i]; k++) await act({ type: 'valve', index: i, dir: 1 });
  await page.waitForTimeout(500);
  check('bookcase, hatch and stair gate open after valves', await H(() => { const d = window.hollowmere.puzzles.doors; return d.bookcase.open && d.stairGate.open && d.hatch[0].open; }));
  check('chapter 5', await H(() => window.hollowmere.game.chapter === 5));

  // Theo climbs the stairs into the conservatory.
  await page.waitForTimeout(3000);
  const p2 = await H(() => { const h = window.hollowmere; const p = h.player; p.pos.set(11.2, -4.2, 5.9); p.yaw = Math.PI / 2; p.pitch = 0; p.keys.add('KeyW');
    for (let i = 0; i < 300; i++) p.update(1 / 60); p.keys.clear(); return p.pos.toArray(); });
  check(`stairs climb to the conservatory (y=${p2[1].toFixed(2)}, x=${p2[0].toFixed(2)})`, p2[1] > -0.2 && p2[0] < 4.5);
  await page.screenshot({ path: `${out}/stairs-top.png` });

  await act({ type: 'lever', who: 'mira' });
  await act({ type: 'lever', who: 'theo' });
  await page.waitForTimeout(1000);
  check('ending begins', await H(() => window.hollowmere.game.mode === 'ending'));
  await page.waitForTimeout(12000);
  await page.screenshot({ path: `${out}/ending-cinematic.png` });
  for (let k = 0; k < 10; k++) { await H(() => window.hollowmere.story.skip()); await page.waitForTimeout(400); }
  await page.waitForTimeout(1500);
  check('ending screen', await H(() => document.getElementById('ending').classList.contains('show')));
  await page.screenshot({ path: `${out}/ending-screen.png` });
  await page.click('#ending-again');
  await page.waitForTimeout(1500);
  check('play again restarts at chapter 1', await H(() => window.hollowmere.game.mode === 'playing' && window.hollowmere.game.chapter === 1 && !window.hollowmere.game.view.puzzles.solved.fuses));
  console.log('errors:', errors.length ? errors : 'none');
  process.exitCode = failures || errors.length ? 1 : 0;
  await browser.close();
})();
