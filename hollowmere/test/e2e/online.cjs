// Browser playthrough test. Needs the game server running and Playwright with Chromium:
//   npm start            (in another terminal)
//   npm i -D playwright && npx playwright install chromium
//   node test/e2e/online.cjs     (BASE=http://host:port/ to test another server, OUT=dir for screenshots)
// Peer to peer (static hosting): serve public/ with any static server, run a PeerServer
// (npx peerjs --port 9000), then BASE='http://localhost:8124/?peer=localhost:9000/' node test/e2e/online.cjs
const { chromium } = require('playwright');
const out = process.env.OUT || require('os').tmpdir();
const URL = process.env.BASE || 'http://localhost:3000/';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const errors = [];
  const mk = async (name, url) => {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
    await page.addInitScript((n) => localStorage.setItem('hollowmere.settings', JSON.stringify({ quality: 'low', name: n })), name);
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById('menu').classList.contains('show'), null, { timeout: 120000 });
    // Software rendering draws a frame a second or so: let the menu finish fading in first.
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.menu-col')).opacity === '1', null, { timeout: 120000 });
    return page;
  };
  let failures = 0;
  const check = (name, ok) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); };
  const wait = (p, fn, arg, t = 25000) => p.waitForFunction(fn, arg, { timeout: t }).then(() => true, () => false);

  const A = await mk('Ana', URL);
  await A.fill('#player-name', 'Ana');
  await A.click('[data-action="friend"]');
  await wait(A, () => /^[A-Z]{4}$/.test(document.getElementById('room-code').textContent));
  const code = await A.textContent('#room-code');
  check(`host got a room code (${code})`, /^[A-Z]{4}$/.test(code));

  const joinUrl = new globalThis.URL(URL);
  joinUrl.searchParams.set('join', code);
  const B = await mk('Ben', joinUrl.href);
  await B.fill('#player-name', 'Ben');
  const joinShown = await B.evaluate(() => !document.getElementById('join-form').classList.contains('hidden'));
  if (!joinShown) await B.click('[data-action="join"]');
  const prefilled = await B.inputValue('#join-code');
  check(`invite link pre-fills the code (${prefilled})`, prefilled === code);
  await B.click('#join-form button[type="submit"]');
  check('guest reaches the lobby', await wait(B, () => document.getElementById('lobby').classList.contains('show')));
  check('host sees the guest', await wait(A, () => /Ben/.test(document.getElementById('lobby').textContent)));

  await A.click('[data-character="mira"]');
  await B.click('[data-character="theo"]');
  await A.waitForTimeout(500);
  // Picking a taken character swaps.
  await B.click('[data-character="mira"]');
  await A.waitForTimeout(500);
  const swapped = await A.evaluate(() => window.hollowmere.game.lobby?.players?.map((p) => `${p.name}:${p.character}`).join(','));
  console.log('   lobby after B picks mira:', swapped);
  await A.click('[data-character="mira"]');
  await A.waitForTimeout(500);
  await A.click('#ready-btn');
  await B.click('#ready-btn');
  const started = (await wait(A, () => window.hollowmere.game.mode === 'playing', null, 20000)) && (await wait(B, () => window.hollowmere.game.mode === 'playing', null, 20000));
  check('both players start', started);
  const chars = [await A.evaluate(() => window.hollowmere.game.character), await B.evaluate(() => window.hollowmere.game.character)];
  check(`characters are distinct (${chars})`, chars[0] !== chars[1] && chars.every(Boolean));
  const [PA, PB] = chars[0] === 'theo' ? [B, A] : [A, B]; // PA = Mira, PB = Theo

  // Voice: unlock audio with a click, connect peer to peer, push to talk.
  for (const P of [PA, PB]) await P.evaluate(() => window.hollowmere.audio?.init?.());
  const vc = (await wait(PA, () => window.hollowmere.game.voice?.status === 'connected', null, 20000)) && (await wait(PB, () => window.hollowmere.game.voice?.status === 'connected', null, 20000));
  check('voice connects peer to peer', vc);
  await PA.evaluate(() => window.hollowmere.setPTT(true));
  check('push-to-talk reaches the partner', await wait(PB, () => window.hollowmere.game.partnerTalking === true));
  check('partner audio is routed through the radio filter', await wait(PB, () => !!window.hollowmere.game.voice.remoteSrc, null, 8000));
  check('mic is live while talking', await PA.evaluate(() => window.hollowmere.game.voice.track?.enabled === true));
  await PA.evaluate(() => window.hollowmere.setPTT(false));
  check('release stops talking', await wait(PB, () => window.hollowmere.game.partnerTalking === false));

  // Pose sync
  await PB.evaluate(() => { const p = window.hollowmere.player; p.pos.set(26.0, -4.2, 1.5); p.yaw = 1.0; });
  check('Theo pose reaches Mira', await wait(PA, () => { const a = window.hollowmere.game.avatar; return a && a.has && Math.abs(a.target?.x ?? a.g.position.x - 26) < 0.6 || (a && Math.abs(a.g.position.x - 26) < 0.6); }, null, 8000));

  // Chat
  await PA.evaluate(() => window.hollowmere.game.net.send({ t: 'chat', text: 'Sun up, moon up, the rest down.' }));
  check('chat arrives on the other radio', await wait(PB, () => /Sun up, moon up/.test(document.getElementById('radio-log').textContent)));

  // Permissions: Mira cannot flip Theo's fuses.
  await PA.evaluate(() => window.hollowmere.game.net.send({ t: 'action', a: { type: 'fuse', index: 0 } }));
  await PA.waitForTimeout(400);
  check('Mira cannot touch the fuse box', await PB.evaluate(() => window.hollowmere.game.view.puzzles.fuses.every((v) => v === 0)));

  // Theo solves fuses; Mira's house lights up.
  await PB.evaluate(() => { const g = window.hollowmere.game; g.view.solution.fuses.forEach((v, i) => v && g.net.send({ t: 'action', a: { type: 'fuse', index: i } })); });
  check('power reaches Mira', await wait(PA, () => window.hollowmere.game.view.puzzles.solved.fuses && window.hollowmere.puzzles.doors.power.open !== undefined));
  await PA.waitForTimeout(2500);
  await PA.screenshot({ path: `${out}/online-mira-power.png` });

  const sol = await PA.evaluate(() => window.hollowmere.game.view.solution);
  const send = (P, a) => P.evaluate((a) => window.hollowmere.game.net.send({ t: 'action', a }), a);
  for (let i = 0; i < 4; i++) for (let k = 0; k < sol.glyphs[i]; k++) await send(PA, { type: 'glyph', index: i, dir: 1 });
  await send(PA, { type: 'glyphSubmit' });
  check('glyphs solved for both', await wait(PB, () => window.hollowmere.game.view.puzzles.solved.glyphs));
  for (const n of sol.melody) await send(PB, { type: 'pipe', index: n });
  check('melody solved', await wait(PA, () => window.hollowmere.game.view.puzzles.solved.melody));
  for (let i = 0; i < 3; i++) for (let k = 0; k < sol.valveSecret[i]; k++) await send(PA, { type: 'valve', index: i, dir: 1 });
  let v = await wait(PB, () => window.hollowmere.game.view.puzzles.solved.valves, null, 3000);
  if (!v) { for (let i = 0; i < 3; i++) for (let k = 0; k < sol.valveSecret[i]; k++) await send(PB, { type: 'valve', index: i, dir: 1 }); v = await wait(PB, () => window.hollowmere.game.view.puzzles.solved.valves); }
  check('valves solved', v || await PB.evaluate(() => window.hollowmere.game.view.puzzles.solved.valves));

  // Lever: a lone pull springs back.
  // The server lets it go after the timing window. The pull shows for only that long, which a
  // busy machine's polling from here can miss, so the page itself watches for it.
  await PA.evaluate(() => { window.__sawPull = false; window.__pullWatch = setInterval(() => { if (window.hollowmere.game.view.puzzles.levers.mira) window.__sawPull = true; }, 20); });
  await send(PA, { type: 'lever', who: 'mira' });
  const pulled = await wait(PA, () => window.__sawPull, null, 4000);
  const released = await wait(PA, () => !window.hollowmere.game.view.puzzles.levers.mira, null, 6000);
  await PA.evaluate(() => clearInterval(window.__pullWatch));
  check('a lone lever pull springs back', pulled && released && !(await PA.evaluate(() => window.hollowmere.game.view.puzzles.solved.levers)));
  await Promise.all([send(PA, { type: 'lever', who: 'mira' }), send(PB, { type: 'lever', who: 'theo' })]);
  check('pulling together opens the garden door (chapter six) on both', (await wait(PA, () => window.hollowmere.game.chapter === 6)) && (await wait(PB, () => window.hollowmere.game.chapter === 6)));
  // Getting out: one sibling outside is not enough; both outside ends the night.
  await PA.evaluate(() => window.hollowmere.player.pos.set(15.5, 0, -0.8));
  check('partner is told when you step outside', await wait(PB, () => /outside in the garden/.test(document.getElementById('toast').textContent)));
  check('one sibling outside does not end it', await PA.evaluate(() => window.hollowmere.game.mode === 'playing'));
  await PB.evaluate(() => window.hollowmere.player.pos.set(15.5, 0, 0.9));
  check('both outside starts the ending on both', (await wait(PA, () => window.hollowmere.game.mode === 'ending')) && (await wait(PB, () => window.hollowmere.game.mode === 'ending')));
  await PA.waitForTimeout(5000);
  await PA.screenshot({ path: `${out}/online-garden.png` });
  for (let k = 0; k < 12; k++) { for (const P of [PA, PB]) await P.evaluate(() => window.hollowmere.story.skip()); await PA.waitForTimeout(400); }
  check('ending screen on both', (await wait(PA, () => document.getElementById('ending').classList.contains('show'), null, 20000)) && (await wait(PB, () => document.getElementById('ending').classList.contains('show'), null, 20000)));
  await PB.screenshot({ path: `${out}/online-ending.png` });
  await PA.click('#ending-again');
  check('restart brings both back to chapter 1', (await wait(PA, () => window.hollowmere.game.mode === 'playing' && window.hollowmere.game.chapter === 1, null, 15000)) && (await wait(PB, () => window.hollowmere.game.mode === 'playing' && window.hollowmere.game.chapter === 1, null, 15000)));

  // Disconnect handling.
  await PB.close();
  check('partner leaving is reported', await wait(PA, () => /left|lost|gone|disconnect/i.test(document.body.innerText), null, 15000));
  await PA.screenshot({ path: `${out}/online-partner-left.png` });
  console.log('errors:', errors.length ? errors : 'none');
  process.exitCode = failures || errors.length ? 1 : 0;
  await browser.close();
})();
