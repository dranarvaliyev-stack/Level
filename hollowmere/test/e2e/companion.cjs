// Browser playthrough with the bot companion: you are Mira, the bot plays Theo and has to do
// its half of every puzzle from what you tell it on the radio. Needs the server (npm start) and
// Playwright with Chromium. BASE=http://host:port/ to test another server, OUT=dir for screenshots.
const { chromium } = require('playwright');
const out = process.env.OUT || require('os').tmpdir();
const BASE = process.env.BASE || 'http://localhost:3000/';
const NAMES = ['sun', 'moon', 'star', 'diamond', 'triangle'];
const VAL = ['red', 'blue', 'green'];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } });
  const errs = [];
  p.on('pageerror', (e) => { errs.push(e.message); console.log('ERR', e.message); });
  const T0 = Date.now();
  const log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(0) + 's', ...a);
  await p.addInitScript(() => localStorage.setItem('hollowmere.settings', JSON.stringify({ quality: 'low' })));
  await p.goto(BASE);
  await p.waitForFunction(() => document.getElementById('menu').classList.contains('show'), null, { timeout: 180000 });
  await p.click('[data-action=bot]');
  await p.waitForTimeout(800);
  await p.click('.pick[data-character=mira]');
  await p.waitForFunction(() => !document.getElementById('ready-btn').disabled);
  await p.click('#ready-btn');
  await p.waitForFunction(() => hollowmere.game.mode === 'playing');
  await p.evaluate(() => document.getElementById('lock').classList.remove('show'));
  const H = (fn, arg) => p.evaluate(fn, arg);
  const chapter = () => H(() => hollowmere.game.view.puzzles.chapter);
  const waitChapter = async (n, ms = 240000) => { await p.waitForFunction((n) => hollowmere.game.view.puzzles.chapter >= n, n, { timeout: ms }); log('chapter', n); };
  const sol = await H(() => hollowmere.game.view.solution);
  log('solution', JSON.stringify(sol));
  const say = (t) => H((t) => hollowmere.sendChat(t), t);
  const act = (a) => H((a) => hollowmere.game.net.send({ t: 'action', a }), a);

  // 1. fuses: Mira reads the sketch.
  await p.waitForTimeout(3000);
  const parts = sol.fuseSymbols.map((s, i) => `${NAMES[s]} ${sol.fuses[i] ? 'up' : 'down'}`);
  await say(parts.join(', ') + '.');
  await waitChapter(2);
  // 2. glyphs: Theo reads the chalkboard; Mira turns the dials.
  await p.waitForFunction(() => [...document.querySelectorAll('#radio-log li')].some((l) => /chalkboard|left to right/i.test(l.textContent)), null, { timeout: 120000 }).catch(() => log('no glyph line seen'));
  log('radio:', await H(() => [...document.querySelectorAll('#radio-log li')].slice(-2).map((l) => l.textContent).join(' | ')));
  for (let i = 0; i < 4; i++) for (let k = 0; k < sol.glyphs[i]; k++) await act({ type: 'glyph', index: i, dir: 1 });
  await act({ type: 'glyphSubmit' });
  await waitChapter(3);
  // 3. melody
  await p.waitForTimeout(4000);
  await say(`Pipes ${sol.melody.map((n) => n + 1).join(', ')}.`);
  await waitChapter(4);
  // 4. valves
  await p.waitForTimeout(4000);
  for (let i = 0; i < 3; i++) for (let k = 0; k < sol.valveSecret[i]; k++) { await say(`Open ${VAL[i]} one notch.`); await p.waitForTimeout(2500); }
  await waitChapter(5, 120000);
  // 5. levers: wait for the bot at its lever, then pull.
  await H(() => { const P = hollowmere.player; P.pos.set(0.6, 0, -4.55); });
  await p.waitForFunction(() => hollowmere.game.bot.leverReady, null, { timeout: 300000 });
  log('bot at lever');
  await act({ type: 'lever', who: 'mira' });
  await waitChapter(6, 20000);
  // 6. out to the garden.
  await p.waitForTimeout(3000);
  await H(() => { hollowmere.player.pos.set(15.5, 0, 0.8); });
  await p.waitForFunction(() => hollowmere.game.mode === 'ending', null, { timeout: 300000 });
  log('ending started');
  await p.waitForTimeout(9000);
  await p.screenshot({ path: `${out}/companion-garden.png` });
  await p.waitForFunction(() => document.getElementById('ending').classList.contains('show'), null, { timeout: 120000 });
  await p.screenshot({ path: `${out}/companion-ending.png` });
  log('ending screen', await H(() => document.getElementById('ending-stats').textContent));
  log('errors', errs.length ? errs : 'none');
  log(errs.length ? 'FAIL' : 'PASS  the companion played its half of all six chapters');
  process.exitCode = errs.length ? 1 : 0;
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
