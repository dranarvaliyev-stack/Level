// Hollowmere: boot, menus, the lobby by the fire, the game loop and the way out.

import * as THREE from 'three';
import { Renderer, QUALITY, guessQuality } from './render.js';
import { buildTextureLibrary, setTextureResolution } from './textures.js';
import { World, SPAWNS, ROOMS } from './world.js';
import { Puzzles } from './puzzles.js';
import { Player, Avatar } from './player.js';
import { Story, CHAPTERS, CHARACTERS_INFO, objectiveFor, TAPES } from './story.js';
import { audio } from './audio.js';
import { OnlineNet, PeerNet, BotNet, hasServer } from './net.js';
import { Voice } from './voice.js';
import { BotBrain } from './bot.js';
import { CompanionAI } from './ai.js';
import { CloudVoices, Listener, RadioVoice, SPEECH_ERRORS } from './speech.js';
import { LiveMic, OpenRecognition, LocalWhisper, MIC_ERRORS } from './mic.js';
import { loadCharacterAsset, CharacterRig } from './characters.js';
import { RadioPad } from './radiopad.js';
import { makeSolution } from '../shared/logic.js';

const $ = (id) => document.getElementById(id);
const OTHER = { mira: 'theo', theo: 'mira' };
const NAME = (c) => CHARACTERS_INFO[c]?.short || c;

// ---------- settings ----------

const DEFAULTS = { quality: guessQuality(), sens: 1, fov: 72, master: 0.9, music: 0.55, voice: 1, text: 1, fps: true, invert: false, name: '', speak: true, handsFree: true };
const settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('hollowmere.settings') || '{}') };
delete settings.tts;
const params = new URLSearchParams(location.search);
if (params.get('quality') && QUALITY[params.get('quality')]) settings.quality = params.get('quality');
function saveSettings() {
  localStorage.setItem('hollowmere.settings', JSON.stringify(settings));
}
function applyTextSize() {
  document.documentElement.style.setProperty('--subsize', String(settings.text || 1));
}
applyTextSize();

// Talking with the companion: its understanding, your microphone, and its voice.
const companionAI = new CompanionAI();
const cloudVoices = new CloudVoices();
const listener = new Listener();
const radioVoice = new RadioVoice(cloudVoices); // the companion
const narrator = new RadioVoice(cloudVoices); // Grandpa's broadcasts and tapes
radioVoice.yieldTo = narrator; // the companion waits for Grandpa to finish a line
const liveMic = new LiveMic(() => {
  audio.init();
  return audio.ctx;
});
const openRec = new OpenRecognition();
const whisper = new LocalWhisper();
const ears = { on: false, method: null, busy: 0, error: null, spoken: [] };
function applyVoiceVolume() {
  // Real voices go through the game's voice channel (already scaled by the volume sliders).
  for (const v of [radioVoice, narrator]) {
    v.volume = settings.speak ? 1 : 0;
    v.synthVolume = Math.min(1, settings.master * settings.voice);
  }
}
applyVoiceVolume();

// ---------- ui helpers ----------

const screens = ['loading', 'menu', 'lobby', 'settings', 'how', 'lock', 'pause', 'journal', 'doc', 'ending'];
function show(id, on = true) {
  $(id).classList.toggle('show', on);
}
function only(...ids) {
  for (const s of screens) show(s, ids.includes(s));
}

let toastTimer = 0;
const ui = {
  subtitle(who, text, radio) {
    const el = $('subtitle');
    game.speaking = who || null;
    if (!who) {
      el.classList.remove('show');
      return;
    }
    const w = $('sub-who');
    w.textContent = who;
    w.className = 'who ' + (/^mira/i.test(who) ? 'mira' : /^theo/i.test(who) ? 'theo' : '');
    $('sub-text').textContent = text;
    el.classList.toggle('radio', !!radio);
    el.classList.add('show');
    if (radio) radioLed('rx', 400);
  },
  toast(text, ms = 4200) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  },
};

let ledTimer = 0;
function radioLed(kind, ms = 0) {
  const el = $('radio-led');
  el.classList.remove('rx', 'tx');
  if (kind) el.classList.add(kind);
  clearTimeout(ledTimer);
  if (ms) ledTimer = setTimeout(() => el.classList.remove(kind), ms);
}

function radioLog(who, text, cls) {
  const li = document.createElement('li');
  li.className = cls || '';
  if (who) {
    const b = document.createElement('b');
    b.textContent = who;
    li.append(b);
  }
  li.append(document.createTextNode(text));
  const log = $('radio-log');
  log.append(li);
  while (log.children.length > 6) log.firstChild.remove();
  setTimeout(() => li.classList.add('old'), 25000);
}

// ---------- engine ----------

let R;
let scene;
let camera;
let world;
let puzzles;
let player;
let story;
let clock;
let pad;

const game = {
  mode: 'menu', // menu | lobby | playing | ending | restarting
  net: null,
  voice: null,
  bot: null,
  myId: null,
  lobby: null,
  lobbyCode: '',
  character: 'mira',
  view: null,
  avatar: null,
  avatars: {},
  rigs: {},
  chapter: 1,
  chapterTime: 0,
  hintShown: false,
  startedAt: 0,
  docOpen: false,
  chatOpen: false,
  partnerTalking: false,
  partnerLineT: 0,
  speaking: null,
  outside: false,
  ending: null,
  poseTimer: 0,
  hover: null,
  server: null, // does a Hollowmere server serve this page? (decided at boot)
};

async function boot() {
  setTextureResolution(QUALITY[settings.quality].textures);
  const serverCheck = hasServer().then((v) => (game.server = v));
  const lines = ['Lighting the lamps', 'Polishing the brass', 'Laying the floorboards', 'Hanging the wallpaper', 'Tuning the pipes', 'Winding the clocks'];
  const charLoad = loadCharacterAsset();
  const lib = await buildTextureLibrary((p) => {
    $('loading-bar').style.width = `${Math.round(p * 60)}%`;
    $('loading-line').textContent = lines[Math.min(lines.length - 1, Math.floor(p * lines.length))];
  });

  R = new Renderer($('view'), settings.quality);
  R.onContextLost = () => {
    // The graphics driver dropped us (usually out of video memory): come back one step lower.
    const order = ['low', 'medium', 'high', 'ultra'];
    const i = order.indexOf(settings.quality);
    if (i > 0) settings.quality = order[i - 1];
    saveSettings();
    try {
      document.exitPointerLock?.();
    } catch {
      /* not locked */
    }
    for (const el of document.querySelectorAll('.screen.show')) el.classList.remove('show');
    $('loading-line').textContent = `The graphics card reset. Restarting at ${QUALITY[settings.quality].label} quality…`;
    show('loading');
    setTimeout(() => location.reload(), 2500);
  };
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x080a10, 0.011);
  camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.03, 900);
  scene.add(camera);

  $('loading-line').textContent = 'Building the house';
  await tick();
  world = new World(scene, lib, R.q).build();
  world.moonBase0 = world.moonBase;
  $('loading-bar').style.width = '72%';
  $('loading-line').textContent = 'Waking Mira and Theo';
  await charLoad;
  await tick();

  story = new Story({ ui, character: () => game.character });
  story.onHeard = () => updateJournal();
  // Grandpa speaks in a real recorded voice when one is available (never a synthetic one).
  story.voice = (who, text) => (settings.speak !== false && narrator.real ? narrator.speak(who, text, { browser: false }) : null);
  story.hush = () => narrator.cancel();
  story.onLine = (speaker, text) => game.bot?.note(/^Elias/.test(speaker) ? 'Elias (recorded)' : speaker, text);
  puzzles = new Puzzles(world, {
    send: (a) => game.net && game.net.send({ t: 'action', a }),
    character: () => game.character,
    showDoc,
    story,
    toast: (t) => ui.toast(t),
    onMusicBox: () => {},
  });
  puzzles.build();
  puzzles.setSolution(makeSolution(7));
  puzzles.applyState({ puzzles: { solved: { fuses: true, glyphs: false, melody: false, valves: false, levers: false }, fuses: [0, 0, 0, 0, 0], glyphDials: [1, 4, 2, 6], melodyInput: [], valves: [1, 2, 1], levers: { mira: 0, theo: 0 } }, gauges: [4, 5, 3] }, true);
  world.onLightning = (d) => audio.thunder(d);

  player = new Player(camera, world);
  player.sensitivity = settings.sens;
  player.invertY = settings.invert;
  player.setCharacter('mira');

  // The two siblings for the lobby and the last scene; the partner avatars for play.
  for (const c of ['mira', 'theo']) {
    const rig = new CharacterRig(c);
    scene.add(rig.root);
    rig.root.visible = false;
    game.rigs[c] = rig;
    getAvatar(c);
  }
  // A soft key light for the faces in the lobby and the last scene (off the rest of the time).
  game.key = new THREE.PointLight(0xffd6a8, 0, 7, 1.6);
  scene.add(game.key);
  pad = new RadioPad($('radio-pad'), { send: (text) => sendChat(text, true) });

  makeEnvironment();
  R.buildComposer(scene, camera);
  $('loading-bar').style.width = '86%';
  $('loading-line').textContent = 'Warming the shaders';
  await tick();
  // Compile everything once (all zones, both people) so the first frames do not hitch.
  world.setVisibleZones(['mira', 'theo', 'cons']);
  for (const c of ['mira', 'theo']) {
    game.rigs[c].root.visible = true;
    game.avatars[c].g.visible = true;
  }
  player.view.root.visible = true;
  await R.compile(scene, camera);
  for (const c of ['mira', 'theo']) {
    game.rigs[c].root.visible = false;
    game.avatars[c].g.visible = false;
  }
  $('loading-bar').style.width = '100%';
  await serverCheck;

  clock = new THREE.Timer();
  clock.connect?.(document);
  addEventListener('resize', () => R.resize());
  bindInput();
  bindMenus();
  enterMenu();
  setTimeout(() => show('loading', false), 300);
  requestAnimationFrame(loop);
  setTimeout(prewarmZones, 1200);
}

/**
 * Every set of rooms you can see has its own light count, and three.js builds a shader per
 * light count. Build them all quietly on the title screen and in the lobby, a few materials
 * per frame (one long compile would freeze the menu), so walking into a new part of the house
 * never stalls a frame.
 */
async function prewarmZones() {
  // A software renderer cannot build shaders in the background: there it would only slow
  // the title screen, so leave the work for the first visit to each room.
  const gl = R.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '')) return;
  const sets = [['mira'], ['mira', 'cons'], ['theo', 'cons'], ['theo'], ['cons']];
  const zoneOf = new Map(Object.entries(world.zones).map(([k, g]) => [g, k]));
  // One object per distinct shader: material plus the mesh features that change the program.
  const reps = new Map();
  scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material) return;
    let z = null;
    for (let p = o.parent; p && !z; p = p.parent) z = zoneOf.get(p) || null;
    const g = o.geometry?.attributes || {};
    for (const m of [].concat(o.material)) {
      const key = [z, m.uuid, o.isSkinnedMesh, o.isInstancedMesh, !!o.instanceColor, !!g.color, !!g.tangent, o.isPoints, o.isLine, o.isSprite].join();
      if (!reps.has(key)) reps.set(key, { o, z });
    }
  });
  const all = [...reps.values()];
  const live = () => game.mode === 'menu' || game.mode === 'lobby';
  for (const set of sets) {
    const todo = all.filter((r) => !r.z || r.z === 'outside' || set.includes(r.z));
    while (todo.length) {
      if (!live()) return;
      const shown = Object.entries(world.zones).map(([k, g]) => [g, g.visible]);
      world.setVisibleZones(set);
      const until = performance.now() + 6;
      try {
        while (todo.length && performance.now() < until) R.compileObject(todo.pop().o, camera, scene);
      } catch {
        todo.length = 0;
      }
      for (const [g, v] of shown) g.visible = v;
      await new Promise((r) => requestAnimationFrame(r));
    }
  }
}

function tick() {
  return new Promise((r) => setTimeout(r, 16));
}

/** A dim, warm reflection environment: a dark room with a few lamp-coloured panels. */
function makeEnvironment() {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.BoxGeometry(20, 8, 20), new THREE.MeshBasicMaterial({ color: 0x1a120c, side: THREE.BackSide })));
  const panel = (color, w, h, x, y, z, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    env.add(m);
  };
  panel(new THREE.Color(3.0, 1.9, 1.0), 2, 1.2, 0, 3.6, -9.5, 0);
  panel(new THREE.Color(2.4, 1.5, 0.8), 1.2, 1.2, -9.5, 2.5, 2, Math.PI / 2);
  panel(new THREE.Color(0.5, 0.6, 0.9), 3, 2.5, 9.5, 3, -2, -Math.PI / 2);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.9, 0.6) }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = 3.9;
  env.add(ceil);
  const pm = new THREE.PMREMGenerator(R.renderer);
  scene.environment = pm.fromScene(env, 0.04).texture;
  scene.environmentIntensity = 0.55;
  pm.dispose();
}

function getAvatar(c) {
  if (!game.avatars[c]) game.avatars[c] = new Avatar(scene, c);
  return game.avatars[c];
}

// ---------- title menu ----------

const cellar = (h) => ROOMS.workshop.y + h;
const MENU_SHOTS = [
  { from: [-4.2, 1.55, 4.2], to: [-3.6, 1.6, 2.6], look: [-9, 1.1, -5], zones: ['mira', 'cons'] },
  { from: [10.8, 1.7, 5.8], to: [9.6, 2.0, 4.0], look: [4.8, 2.2, -1.5], zones: ['mira', 'cons'] },
  { from: [-17.2, 1.5, 3.6], to: [-18.0, 1.6, 2.4], look: [-21, 1.0, -4.4], zones: ['mira', 'cons'] },
  { from: [25.5, 1.5, 4.6], to: [23.4, 1.8, 3.2], look: [12.5, 2.4, -0.5], zones: ['cons'] },
  { from: [23.4, cellar(1.55), 4.4], to: [22.6, cellar(1.6), 3.4], look: [18.3, cellar(1.4), 5.8], zones: ['theo'] },
];

function enterMenu() {
  game.mode = 'menu';
  game.menuT = 0;
  game.menuShot = 0;
  world.setPower(true, true);
  showRigs(false);
  only('menu');
  $('hud').classList.remove('show');
  if (params.get('join')) {
    $('join-form').classList.remove('hidden');
    $('join-code').value = params.get('join').toUpperCase().slice(0, 4);
  }
  $('player-name').value = settings.name || '';
}

function menuCamera(dt) {
  game.menuT += dt;
  const dur = 13;
  if (game.menuT > dur) {
    game.menuT = 0;
    game.menuShot = (game.menuShot + 1) % MENU_SHOTS.length;
  }
  const s = MENU_SHOTS[game.menuShot];
  world.setVisibleZones(s.zones);
  const t = game.menuT / dur;
  const e = t * t * (3 - 2 * t);
  camera.position.set(...s.from).lerp(new THREE.Vector3(...s.to), e);
  camera.lookAt(...s.look);
  return Math.min(1, Math.max(0, 1 - game.menuT / 1.2, (game.menuT - (dur - 1.2)) / 1.2));
}

function bindMenus() {
  document.querySelectorAll('[data-action]').forEach((b) =>
    b.addEventListener('click', () => {
      audio.init();
      const a = b.dataset.action;
      if (a === 'friend') startOnline('host');
      else if (a === 'join') {
        $('join-form').classList.toggle('hidden');
        $('join-code').focus();
      } else if (a === 'bot') startBot();
      else if (a === 'settings') openSettings();
      else if (a === 'how') show('how');
    }),
  );
  $('join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    audio.init();
    startOnline('join', $('join-code').value.trim().toUpperCase());
  });
  $('join-code').addEventListener('input', (e) => (e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '')));
  $('player-name').addEventListener('change', () => {
    settings.name = $('player-name').value.trim();
    saveSettings();
  });
  $('how-close').addEventListener('click', () => show('how', false));
  $('copy-link').addEventListener('click', async () => {
    const q = new URLSearchParams({ join: game.lobbyCode });
    if (params.get('peer')) q.set('peer', params.get('peer'));
    const url = `${location.origin}${location.pathname}?${q}`;
    try {
      await navigator.clipboard.writeText(url);
      $('copy-link').textContent = 'Copied';
    } catch {
      $('copy-link').textContent = url;
    }
    setTimeout(() => ($('copy-link').textContent = 'Copy invite link'), 2500);
  });
  document.querySelectorAll('.pick').forEach((c) => c.addEventListener('click', () => pick(c.dataset.character)));
  for (const c of ['mira', 'theo']) {
    const el = document.querySelector(`.pick[data-character="${c}"]`);
    el.querySelector('.role').textContent = CHARACTERS_INFO[c].traits[0];
    el.querySelector('.where').textContent = CHARACTERS_INFO[c].start;
  }
  $('ready-btn').addEventListener('click', () => {
    const me = game.lobby?.players.find((p) => p.id === game.myId);
    audio.click();
    game.net?.send({ t: 'ready', ready: !(me && me.ready) });
  });
  $('lobby-leave').addEventListener('click', leaveGame);

  $('settings-close').addEventListener('click', closeSettings);
  $('pause-resume').addEventListener('click', resume);
  $('pause-settings').addEventListener('click', openSettings);
  $('pause-how').addEventListener('click', () => show('how'));
  $('pause-journal').addEventListener('click', openJournal);
  $('pause-quit').addEventListener('click', leaveGame);
  $('journal-close').addEventListener('click', () => {
    show('journal', false);
    if (game.mode === 'playing' && !$('pause').classList.contains('show')) askLock();
  });
  $('lock-go').addEventListener('click', () => lockPointer());
  $('doc').addEventListener('click', closeDoc);
  $('ending-again').addEventListener('click', () => game.net?.send({ t: 'action', a: { type: 'restart' } }));
  $('ending-menu').addEventListener('click', leaveGame);
  $('radio-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('radio-text').value.trim();
    if (text) sendChat(text, true);
    else closeChat();
  });
}

function openSettings() {
  $('set-quality').value = settings.quality;
  $('set-text').value = String(settings.text || 1);
  $('set-sens').value = settings.sens;
  $('set-fov').value = settings.fov;
  $('set-master').value = settings.master;
  $('set-music').value = settings.music;
  $('set-voice').value = settings.voice;
  $('set-fps').checked = settings.fps;
  $('set-invert').checked = settings.invert;
  $('set-speak').checked = settings.speak !== false;
  $('set-handsfree').checked = settings.handsFree !== false;
  $('set-aikey').value = companionAI.key;
  $('set-elkey').value = cloudVoices.keys.elevenlabs || '';
  $('set-fishkey').value = cloudVoices.keys.fish || '';
  aiStatus();
  voiceStatus();
  show('settings');
}

async function voiceStatus() {
  const el = $('voice-status');
  await cloudVoices.checking;
  const name = { elevenlabs: 'ElevenLabs', fish: 'Fish Audio' }[cloudVoices.provider];
  const voices = cloudVoices.mode === 'server' ? `Voices: real recorded voices from ${name}, through this game server.` : cloudVoices.mode === 'key' ? `Voices: real recorded voices from ${name}, with your key.` : 'Voices: this browser’s built-in voices. An ElevenLabs or Fish Audio key below gives every character a real human voice.';
  const how = earsMethod();
  const hearing = how === 'cloud' ? `Hearing you: ${name} speech recognition (any browser).` : how === 'browser' ? 'Hearing you: this browser’s speech recognition.' : 'Hearing you: Whisper, on this computer (a one-time 80 MB download).';
  el.textContent = `${voices} ${hearing}`;
}

async function aiStatus() {
  const el = $('ai-status');
  await companionAI.checking;
  el.textContent = companionAI.server
    ? 'Not needed here: this game server already lets the companion understand free speech.'
    : 'Kept only in this browser and sent only to Anthropic. Without a key the companion understands set phrases, like “sun up, moon down”.';
}

function closeSettings() {
  const q = $('set-quality').value;
  const qualityChanged = q !== settings.quality;
  Object.assign(settings, {
    quality: q,
    text: +$('set-text').value,
    sens: +$('set-sens').value,
    fov: +$('set-fov').value,
    master: +$('set-master').value,
    music: +$('set-music').value,
    voice: +$('set-voice').value,
    fps: $('set-fps').checked,
    invert: $('set-invert').checked,
    speak: $('set-speak').checked,
    handsFree: $('set-handsfree').checked,
  });
  const key = $('set-aikey').value.trim();
  if (key !== companionAI.key) companionAI.key = key;
  const vk = { elevenlabs: $('set-elkey').value.trim(), fish: $('set-fishkey').value.trim() };
  if (vk.elevenlabs !== (cloudVoices.keys.elevenlabs || '') || vk.fish !== (cloudVoices.keys.fish || '')) {
    cloudVoices.keys = vk;
    if (ears.on) restartEars();
  }
  if (game.mode === 'playing' && game.net?.kind === 'bot') {
    if (settings.handsFree && !ears.on) startEars();
    else if (!settings.handsFree && ears.on) stopEars();
    liveMic.auto = settings.handsFree;
  }
  if (!settings.speak) {
    radioVoice.cancel();
    narrator.cancel();
  }
  applyVoiceVolume();
  saveSettings();
  applyTextSize();
  player.sensitivity = settings.sens;
  player.invertY = settings.invert;
  camera.fov = settings.fov;
  camera.updateProjectionMatrix();
  audio.setVolume('master', settings.master);
  audio.setVolume('music', settings.music);
  audio.setVolume('voice', settings.voice);
  if (!settings.fps && R.scale < 1) R.setScale(1);
  show('settings', false);
  if (qualityChanged) {
    if (game.mode === 'menu') location.reload();
    else ui.toast('The new graphics setting applies the next time you open Hollowmere.');
  }
}

// ---------- starting a game ----------

async function startOnline(kind, code) {
  $('menu-error').textContent = '';
  const name = $('player-name').value.trim() || settings.name || '';
  if (kind === 'join' && !/^[A-Z]{4}$/.test(code || '')) {
    $('menu-error').textContent = 'House codes are four letters.';
    return;
  }
  // The Node server runs games itself; on a static host the host's browser does (peer to peer).
  const net = game.server ? new OnlineNet() : new PeerNet();
  $('menu-error').textContent = kind === 'host' ? 'Opening the house…' : 'Knocking…';
  try {
    await net.connect();
  } catch (err) {
    $('menu-error').textContent = /companion/.test(err.message) ? err.message : `${err.message} You can still play with a companion.`;
    return;
  }
  attachNet(net);
  if (kind === 'host') net.send({ t: 'create', name });
  else net.send({ t: 'join', code, name });
}

function startBot() {
  $('menu-error').textContent = '';
  const net = new BotNet();
  const brain = new BotBrain({ world, ai: companionAI, voiceBusy: () => radioVoice.speaking });
  net.attach(brain);
  attachNet(net);
  game.bot = brain;
  net.send({ t: 'create', name: settings.name || 'You' });
}

function attachNet(net) {
  if (game.net) game.net.close();
  game.net = net;
  game.bot = null;
  game.lobby = null;
  game.voice = net.online ? new Voice(net, { onState: () => updatePartnerLabel() }) : null;
  net.on(onMessage);
}

function leaveGame() {
  if (game.net) {
    game.net.send({ t: 'leave' });
    game.net.close();
  }
  game.voice?.setTalking(false);
  game.voice?.stop();
  listener.cancel();
  radioVoice.cancel();
  narrator.cancel();
  stopEars();
  micLine(null);
  game.botThinking = false;
  game.net = null;
  game.voice = null;
  game.bot = null;
  game.view = null;
  game.lobby = null;
  story.stopAll();
  audio.stopAllLoops();
  audio.stopScore();
  if (game.avatar) game.avatar.g.visible = false;
  game.avatar = null;
  resetEnding();
  document.exitPointerLock?.();
  closeChat(false);
  player.enabled = false;
  player.toggleTorch(false);
  $('radio-log').innerHTML = '';
  history.replaceState(null, '', location.pathname + (params.get('peer') ? `?peer=${params.get('peer')}` : ''));
  params.delete('join');
  enterMenu();
}

// ---------- the lobby: two people by the library fire ----------

const LOBBY = {
  cam: new THREE.Vector3(-9, 1.38, 0.6),
  look: new THREE.Vector3(-9, 1.02, -3.4),
  at: { mira: new THREE.Vector3(-10.25, 0, -3.25), theo: new THREE.Vector3(-7.75, 0, -3.25) },
  turn: { mira: 0.32, theo: -0.32 },
};

function showRigs(on) {
  for (const c of ['mira', 'theo']) game.rigs[c].root.visible = on;
  if (!on && game.key) game.key.intensity = 0;
}

function enterLobby() {
  game.mode = 'lobby';
  only('lobby');
  $('hud').classList.remove('show');
  world.setVisibleZones(['mira']);
  world.setPower(true, true);
  for (const c of ['mira', 'theo']) {
    const r = game.rigs[c].root;
    r.position.copy(LOBBY.at[c]);
    const g = world.groundAt(r.position.x, r.position.z, 0.5);
    if (g.y > -Infinity) r.position.y = g.y;
    r.rotation.set(0, LOBBY.turn[c], 0);
  }
  showRigs(true);
  game.key.position.set(-9, 2.1, -1.2);
  game.key.intensity = 2.2;
  game.hello = { mira: 0, theo: 0 };
  const bot = game.net?.kind === 'bot';
  $('code-box').classList.toggle('hidden', bot);
  $('lobby-sub').textContent = bot ? 'Click Mira or Theo. Your companion plays the other.' : 'Click Mira or Theo. Your friend plays the other.';
  R.fadeKick = 1;
  renderLobby();
}

function pick(c) {
  if (game.mode !== 'lobby' || !game.net) return;
  audio.click();
  game.net.send({ t: 'pick', character: c });
}

function lobbyCamera(dt) {
  camera.position.copy(LOBBY.cam);
  camera.lookAt(LOBBY.look);
  for (const c of ['mira', 'theo']) {
    game.hello[c] = Math.max(0, game.hello[c] - dt);
    game.rigs[c].update(dt, { speed: 0, talking: game.hello[c] > 0, torch: false, pitch: game.hello[c] > 0 ? 0.05 : -0.05 });
  }
  // Labels sit under each sibling's feet. On a narrow screen the two stand close together, so
  // the labels narrow and, if they still would, move apart rather than print over each other.
  const v = new THREE.Vector3();
  const at = {};
  for (const c of ['mira', 'theo']) {
    v.copy(game.rigs[c].root.position);
    v.y -= 0.02;
    v.project(camera);
    at[c] = { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }
  const gap = Math.abs(at.theo.x - at.mira.x);
  const w = Math.max(140, Math.min(230, gap - 16));
  if (gap < w + 16) {
    const mid = (at.mira.x + at.theo.x) / 2;
    const s = Math.sign(at.theo.x - at.mira.x) || 1;
    at.mira.x = mid - (s * (w + 16)) / 2;
    at.theo.x = mid + (s * (w + 16)) / 2;
  }
  for (const c of ['mira', 'theo']) {
    const el = document.querySelector(`.pick[data-character="${c}"]`);
    const x = Math.max(w / 2 + 8, Math.min(innerWidth - w / 2 - 8, at[c].x));
    el.style.left = `${x}px`;
    el.style.width = `${w}px`;
    el.style.top = `${Math.max(innerHeight < 500 ? 70 : 120, Math.min(innerHeight - (innerHeight < 500 ? 170 : 230), at[c].y))}px`;
  }
}

function renderLobby() {
  const L = game.lobby;
  if (!L || game.mode !== 'lobby') return;
  const bot = game.net?.kind === 'bot';
  $('room-code').textContent = game.lobbyCode || '----';
  const me = L.players.find((p) => p.id === game.myId);
  const other = L.players.find((p) => p.id !== game.myId);
  for (const c of ['mira', 'theo']) {
    const el = document.querySelector(`.pick[data-character="${c}"]`);
    el.classList.toggle('mine', me?.character === c);
    el.classList.toggle('theirs', other?.character === c);
    const owner = L.players.find((p) => p.character === c);
    let who = '';
    if (owner?.id === game.myId) who = 'You';
    else if (owner) who = bot ? 'Your companion' : owner.name;
    el.querySelector('.taken').textContent = owner ? `${who}${owner.ready && !bot ? ' · ready' : ''}` : '';
    if (owner && game.lastOwner?.[c] !== owner.id) game.hello[c] = 1.4;
  }
  game.lastOwner = { mira: L.players.find((p) => p.character === 'mira')?.id, theo: L.players.find((p) => p.character === 'theo')?.id };
  $('ready-btn').classList.toggle('on', !!me?.ready);
  $('ready-btn').textContent = bot ? 'Begin' : me?.ready ? 'Ready ✓' : 'Ready';
  $('ready-btn').disabled = !me?.character || (bot && !other?.character);
  let status;
  if (bot) status = me?.character ? `You are ${NAME(me.character)}. Your companion plays ${NAME(OTHER[me.character])}.` : 'Pick who you want to be.';
  else if (!other) status = 'Waiting for your friend. Send them the house code or the invite link.';
  else if (!me?.character || !other.character) status = `${other.name} is here. Pick a sibling each.`;
  else if (!me.ready) status = `${other.name} plays ${NAME(other.character)}. Press Ready when you are.`;
  else if (!other.ready) status = `Waiting for ${other.name} to press Ready…`;
  else status = 'Opening the door…';
  $('lobby-status').textContent = status;
}

// ---------- network messages ----------

function onMessage(m) {
  switch (m.t) {
    case 'joined':
      game.myId = m.id;
      game.lobbyCode = m.code;
      $('menu-error').textContent = '';
      if (game.mode === 'menu') {
        history.replaceState(null, '', location.pathname + (params.get('peer') ? `?peer=${params.get('peer')}` : ''));
        enterLobby();
      }
      break;
    case 'lobby':
      game.lobby = m.lobby;
      renderLobby();
      break;
    case 'start':
      startGame(m.s);
      break;
    case 'state':
      if ((game.mode === 'lobby' || game.mode === 'restarting') && m.s.phase !== 'lobby') startGame(m.s);
      else onState(m.s);
      break;
    case 'event':
      onEvent(m.e, m.by === game.myId);
      break;
    case 'pose':
      if (game.avatar) game.avatar.setPose(m.p);
      break;
    case 'chat':
      onChat(m);
      break;
    case 'botThinking':
      game.botThinking = m.on;
      updatePartnerLabel();
      break;
    case 'ptt':
      game.partnerTalking = m.on;
      if (game.avatar) game.avatar.talking = m.on;
      radioLed(m.on ? 'rx' : null);
      player.view.recv = m.on ? 1 : 0;
      audio.squelch(m.on);
      updatePartnerLabel();
      break;
    case 'rtc':
      game.voice?.onSignal(m.data);
      break;
    case 'peer-left':
      if (game.mode === 'playing' || game.mode === 'ending') {
        radioLog(null, 'Static. Your partner’s radio went quiet: they left the game.', 'sys');
        ui.toast('Your partner left. Share the house code again and someone can take their place.', 6000);
      }
      if (game.avatar) {
        game.avatar.g.visible = false;
        game.avatar.has = false;
      }
      break;
    case 'error':
      if (game.mode !== 'playing') {
        game.net?.close();
        game.net = null;
        enterMenu();
      }
      $('menu-error').textContent = m.msg;
      break;
    case 'disconnected':
      if (game.mode !== 'menu') {
        leaveGame();
        $('menu-error').textContent = 'The connection to the other player was lost.';
      }
      break;
    default:
      break;
  }
}

function onChat(m) {
  const mine = m.id === game.myId;
  const who = mine ? 'You' : m.from === 'mira' || m.from === 'theo' ? NAME(m.from) : m.name;
  radioLog(who, m.text, m.from === 'mira' || m.from === 'theo' ? m.from : '');
  if (mine) return;
  if (game.net?.kind === 'bot' && (m.from === 'mira' || m.from === 'theo')) {
    ears.spoken.push(m.text);
    if (ears.spoken.length > 4) ears.spoken.shift();
    radioVoice.speak(m.from, m.text);
  }
  audio.squelch(true);
  setTimeout(() => audio.squelch(false), 220);
  radioLed('rx', 700);
  player.view.recv = 1;
  setTimeout(() => (player.view.recv = game.partnerTalking ? 1 : 0), 900);
  // Also as a subtitle, unless Elias is speaking: then it waits in the radio log.
  if (!story.busy && game.mode === 'playing') {
    ui.subtitle(`${who}, on the radio`, m.text, true);
    game.partnerLineT = Math.max(2.8, 1.2 + m.text.length / 13);
  }
}

function sendChat(text, close) {
  if (!game.net || !text) return;
  game.net.send({ t: 'ptt', on: true });
  game.net.send({ t: 'chat', text });
  setTimeout(() => game.net?.send({ t: 'ptt', on: false }), 1300);
  audio.squelch(true);
  setTimeout(() => audio.squelch(false), 200);
  player.view.talk = 1;
  setTimeout(() => (player.view.talk = 0), 1300);
  radioLed('tx', 1300);
  if (close) closeChat();
}

function updatePartnerLabel() {
  const other = NAME(OTHER[game.character]);
  let t;
  if (game.net?.kind === 'bot') t = game.partnerTalking ? `${other} is talking` : game.botThinking ? `${other} is thinking…` : `${other} · companion`;
  else if (game.partnerTalking) t = `${other} is talking`;
  else if (game.voice?.status === 'connected') t = `${other} · voice on`;
  else t = `${other} · text until someone talks`;
  $('radio-partner').textContent = t;
}

// ---------- game ----------

function startGame(view) {
  const restart = game.mode === 'restarting';
  game.mode = 'playing';
  game.view = view;
  game.chapter = view.puzzles.chapter;
  game.chapterTime = 0;
  game.hintShown = false;
  game.startedAt = performance.now();
  game.outside = false;
  story.heard.clear();
  showRigs(false);
  resetEnding();
  const me = game.lobby?.players.find((p) => p.id === game.myId);
  game.character = me?.character || 'mira';
  player.setCharacter(game.character);

  puzzles.setSolution(view.solution);
  puzzles.applyState(view, true);

  if (game.avatar) game.avatar.g.visible = false;
  game.avatar = getAvatar(OTHER[game.character]);
  game.avatar.has = false;
  game.avatar.talking = false;

  player.spawn(SPAWNS[game.character].pos, SPAWNS[game.character].yaw);
  player.toggleTorch(game.character === 'theo');
  player.enabled = true;
  updateZones();

  only();
  $('hud').classList.add('show');
  $('hud').classList.remove('cinematic');
  $('objective').style.opacity = '';
  const bot = game.net?.kind === 'bot';
  $('radio-help').innerHTML = bot ? 'Just talk · <kbd>V</kbd> hold to talk · <kbd>M</kbd> mic · <kbd>Enter</kbd> type' : 'Hold <kbd>V</kbd> to talk · <kbd>Enter</kbd> radio';
  updatePartnerLabel();
  updateObjective(true);
  updateJournal();

  audio.init();
  audio.setVolume('master', settings.master);
  audio.setVolume('music', settings.music);
  audio.setVolume('voice', settings.voice);
  audio.stopAllLoops();
  audio.loop('fire', 'fire', world.anchors.fireAudio, 0.5);
  audio.loop('boiler', 'boiler', world.anchors.boilerAudio, 0.35);
  audio.loop('clock', 'clock', world.anchors.clock.pos, 0.08);
  audio.loop('drip', 'drip', world.anchors.dripAudio, 0.25);
  if (view.puzzles.solved.fuses) audio.loop('hum', 'hum', new THREE.Vector3(31.5, -2.8, -2.3), 0.05);
  audio.startScore('house');

  if (game.voice && game.lobby) {
    const other = game.lobby.players.find((p) => p.id !== game.myId);
    // Keep a working connection across restarts; only (re)connect for a new partner.
    const v = game.voice;
    const live = v.pc && v.peerId === other?.id && !['failed', 'closed'].includes(v.pc.connectionState);
    if (other && !live) v.start(game.myId, other.id);
  }

  showChapter(game.chapter, () => {
    if (!restart || game.chapter === 1) story.broadcast('intro');
  });
  const sib = game.character === 'mira' ? 'brother' : 'sister';
  if (bot) {
    const how = settings.handsFree ? 'The mic is open: just talk to answer. Press M to mute it, or Enter to type' : 'Hold V and talk to answer, or press Enter to type';
    radioLog(null, `You are ${NAME(game.character)}. Your ${sib} ${NAME(OTHER[game.character])} is on the radio. ${how}.`, 'sys');
    companionAI.checking.then(() => {
      if (!companionAI.mode) radioLog(null, 'Tip: with Claude on the game server or a Claude API key in Settings, you can talk about anything and be understood. Without one, use short phrases like “sun up, moon down”.', 'sys');
    });
    liveMic.auto = settings.handsFree !== false;
    if (settings.handsFree !== false) startEars();
  }
  else radioLog(null, `You are ${NAME(game.character)}. Hold V to talk to your ${sib}, or press Enter to type.`, 'sys');
  askLock();
}

function updateZones() {
  const S = game.view?.puzzles.solved || {};
  world.setVisibleZones(S.valves ? ['mira', 'theo', 'cons'] : [game.character, 'cons']);
}

function onState(view) {
  if (game.mode !== 'playing' && game.mode !== 'ending') return;
  const prev = game.view;
  game.view = view;
  puzzles.applyState(view);
  if (view.puzzles.solved.fuses && !prev?.puzzles.solved.fuses) audio.loop('hum', 'hum', new THREE.Vector3(31.5, -2.8, -2.3), 0.05);
  updateZones();
  updateJournal();
}

function onEvent(e, mine) {
  puzzles.onEvent(e, mine);
  const partner = NAME(OTHER[game.character]);
  if (e.name === 'solved') {
    audio.solved();
    radioLed('rx', 1500);
    if (e.puzzle === 'escape') return beginEnding();
    const next = { fuses: 2, glyphs: 3, melody: 4, valves: 5, levers: 6 }[e.puzzle];
    story.broadcast(e.puzzle, () => {
      if (game.mode === 'playing') showChapter(next);
    });
    game.chapter = next;
    game.chapterTime = 0;
    game.hintShown = false;
    updateObjective(true);
    if (game.mode === 'playing' && !$('radio-open').classList.contains('hidden')) pad.build(game.chapter, game.character, OTHER[game.character]);
    if (e.puzzle === 'fuses') ui.toast('The power is back. Somewhere a door unlocks.');
    if (e.puzzle === 'valves') ui.toast('A bookcase grinds open upstairs. A gate swings wide below.', 5000);
    if (e.puzzle === 'levers') ui.toast('The garden door at the end of the conservatory swings open.', 6000);
  } else if (e.name === 'glyphWrong') {
    ui.toast('The lock shudders. Not that combination.');
  } else if (e.name === 'melodyWrong') {
    if (game.character === 'theo') ui.toast('A sour note. The lamps go dark: start the song again.');
  } else if (e.name === 'leverMiss') {
    if (e.who === game.character) ui.toast('The lever springs back. Pull them together, within a second.');
  } else if (e.name === 'lever' && !mine && e.who !== game.character) {
    ui.toast(`${partner} pulled their lever!`, 1500);
  } else if (e.name === 'outside' && e.who !== game.character) {
    ui.toast(e.on ? `${partner} is outside in the garden. Go and join them.` : `${partner} went back inside.`, 4000);
  } else if (e.name === 'restarted') {
    game.mode = 'restarting';
  }
}

let chapterTimer = 0;
function showChapter(n, after) {
  const c = CHAPTERS[n];
  if (!c) return after && after();
  $('chap-num').textContent = c.num;
  $('chap-title').textContent = c.title;
  $('chap-line').textContent = c.line;
  const el = $('chapter-card');
  el.classList.add('show');
  clearTimeout(chapterTimer);
  chapterTimer = setTimeout(() => {
    el.classList.remove('show');
    if (after) after();
  }, 3600);
}

function updateObjective(flash) {
  const o = objectiveFor(game.chapter, game.character);
  const c = CHAPTERS[game.chapter];
  $('obj-chap').textContent = c ? `${c.num} · you are ${NAME(game.character)}` : NAME(game.character);
  $('obj-title').textContent = o.title;
  $('obj-text').textContent = o.text;
  $('obj-hint').textContent = o.hint;
  $('obj-hint').classList.toggle('hidden', !game.hintShown || !o.hint);
  if (flash) {
    const el = $('objective');
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }
}

function updateJournal() {
  const S = game.view?.puzzles.solved || {};
  const order = [
    [1, 'fuses'],
    [2, 'glyphs'],
    [3, 'melody'],
    [4, 'valves'],
    [5, 'levers'],
    [6, 'escape'],
  ];
  let html = '';
  if (game.net?.kind === 'bot') html += `<p>You are <b>${NAME(game.character)}</b>. Your companion plays ${NAME(OTHER[game.character])}.</p>`;
  else html += `<p>House code <b>${game.lobbyCode || ''}</b>. You are <b>${NAME(game.character)}</b>.</p>`;
  html += '<h3>The night so far</h3>';
  for (const [n, key] of order) {
    if (n > game.chapter) break;
    const o = objectiveFor(n, game.character);
    html += `<div class="entry ${S[key] ? 'done' : ''}"><p class="t">${CHAPTERS[n].num}: ${o.title}</p><p>${o.text}</p></div>`;
  }
  html += '<h3>Tapes</h3>';
  const heard = [...story.heard];
  html += heard.length ? heard.map((id) => `<p class="tape">${TAPES[id].title}</p>`).join('') : '<p class="tape">None yet. Grandpa left tape recorders around the house.</p>';
  html += `<p>${heard.length} of ${Object.keys(TAPES).length} found.</p>`;
  $('journal-body').innerHTML = html;
}

function openJournal() {
  updateJournal();
  show('journal');
}

/** Chapter six: tell the house when you step through the garden door, and when you step back in. */
function checkOutside() {
  if (!game.view?.puzzles.solved.levers || game.view.puzzles.solved.escape) return;
  const p = player.pos;
  const out = p.y > -1 && (game.outside ? p.x > 12.3 : p.x > 12.8);
  if (out !== game.outside) {
    game.outside = out;
    game.net?.send({ t: 'action', a: { type: 'outside', who: game.character, on: out } });
    if (out && !game.avatarOutside()) ui.toast(`Wait here for ${NAME(OTHER[game.character])}.`, 3000);
  }
}
game.avatarOutside = () => !!game.view?.puzzles.outside?.[OTHER[game.character]];

// ---------- ending: the two of them in the garden at dawn ----------

function beginEnding() {
  game.mode = 'ending';
  player.enabled = false;
  closeChat(false);
  document.exitPointerLock?.();
  only();
  $('hud').classList.add('cinematic');
  setPrompt(null);
  story.stopAll();
  audio.stopScore();
  audio.endingMelody = game.view?.solution.melody;
  setTimeout(() => audio.startScore('ending'), 1200);
  world.setVisibleZones(['mira', 'theo', 'cons']);
  if (game.avatar) game.avatar.g.visible = false;
  // The two of them side by side on the terrace, looking back at the house.
  const spots = { mira: new THREE.Vector3(17.3, 0, -0.7), theo: new THREE.Vector3(17.1, 0, 0.75) };
  for (const c of ['mira', 'theo']) {
    const r = game.rigs[c].root;
    r.position.copy(spots[c]);
    const g = world.groundAt(r.position.x, r.position.z, 0.6);
    if (g.y > -Infinity) r.position.y = g.y;
    r.rotation.set(0, -Math.PI / 2 + (c === 'mira' ? 0.12 : -0.12), 0);
  }
  showRigs(true);
  game.key.position.set(19.5, 2.4, 0.4);
  game.key.intensity = 1.2;
  game.ending = { t: 0, done: false };
  R.fadeKick = 1.2;
  $('objective').style.opacity = 0;
  setTimeout(() => {
    if (game.mode === 'ending') story.broadcast('outside', () => setTimeout(finishEnding, 2200));
  }, 2600);
}

function resetEnding() {
  game.ending = null;
  world.sky.material.uniforms.uDawn.value = 0;
  world.moonBase = world.moonBase0 ?? world.moonBase;
  world.moonTint.setRGB(0.62, 0.7, 0.88);
  world.calm = false;
  world.rainMat.uniforms.uAlpha.value = 1;
  if (world.rain) world.rain.visible = true;
}

function finishEnding() {
  if (!game.ending || game.ending.done) return;
  game.ending.done = true;
  const mins = Math.max(1, Math.round((performance.now() - game.startedAt) / 60000));
  $('ending-stats').textContent = `${mins} minute${mins === 1 ? '' : 's'} in the house · ${story.heard.size} of ${Object.keys(TAPES).length} tapes found`;
  $('ending-line').textContent = game.net?.kind === 'bot' ? `Thank you for getting ${NAME(OTHER[game.character])} home.` : 'Thank you for playing together.';
  only('ending');
}

function endingCamera(dt) {
  const E = game.ending;
  E.t += dt;
  const k = Math.min(1, E.t / 45);
  const e = k * k * (3 - 2 * k);
  camera.position.set(21.6 + e * 3.4, 1.5 + e * 0.9, 1.6 + e * 1.4);
  camera.lookAt(12.6, 2.2 + e * 0.3, -0.4);
  const dawn = Math.min(1, E.t / 30);
  world.sky.material.uniforms.uDawn.value = dawn;
  world.moonBase = (world.moonBase0 ?? 1) * (1 + dawn * 0.5);
  world.moonTint.setRGB(0.62 + dawn * 0.4, 0.7 + dawn * 0.05, 0.88 - dawn * 0.3);
  world.calm = true;
  const rain = Math.max(0, 1 - E.t / 8);
  world.rainMat.uniforms.uAlpha.value = rain;
  if (world.rain) world.rain.visible = rain > 0.01;
  for (const c of ['mira', 'theo']) {
    const talking = game.speaking === NAME(c);
    game.rigs[c].update(dt, { speed: 0, talking: false, torch: false, pitch: talking ? 0.12 : 0.05 });
  }
}

// ---------- input ----------

function lockPointer() {
  audio.init();
  const c = $('view');
  try {
    const p = c.requestPointerLock?.({ unadjustedMovement: true });
    if (p && p.catch)
      p.catch(() => {
        const p2 = c.requestPointerLock();
        if (p2 && p2.catch) p2.catch(() => askLock());
      });
  } catch {
    askLock();
  }
}

function askLock() {
  if (game.mode !== 'playing') return;
  $('lock-title').textContent = 'Click to go on';
  $('lock-sub').textContent = `You are ${NAME(game.character)}. ${CHARACTERS_INFO[game.character].start}`;
  show('lock');
}

function resume() {
  show('pause', false);
  lockPointer();
}

function isLocked() {
  return document.pointerLockElement === $('view');
}

function showDoc(cv, title) {
  game.docOpen = true;
  $('doc-title').textContent = title;
  const holder = $('doc-holder');
  holder.innerHTML = '';
  const copy = document.createElement('canvas');
  copy.width = cv.width;
  copy.height = cv.height;
  copy.getContext('2d').drawImage(cv, 0, 0);
  holder.append(copy);
  show('doc');
  audio.burst({ dur: 0.25, freq: 3000, q: 0.4, gain: 0.08 });
}

function closeDoc() {
  if (!game.docOpen) return;
  game.docOpen = false;
  show('doc', false);
  if (!isLocked() && game.mode === 'playing') askLock();
}

/** Bring the radio up: reply buttons for this chapter, and a text box. The mouse is freed to click. */
function openChat() {
  if (game.chatOpen || game.mode !== 'playing') return;
  game.chatOpen = true;
  pad.build(game.chapter, game.character, OTHER[game.character]);
  $('radio-open').classList.remove('hidden');
  $('radio-help').classList.add('hidden');
  $('radio-text').value = '';
  player.keys.clear();
  player.view.talk = 0.6;
  document.exitPointerLock?.();
  setTimeout(() => $('radio-text').focus(), 0);
}

function closeChat(relock = true) {
  const was = game.chatOpen;
  game.chatOpen = false;
  $('radio-open').classList.add('hidden');
  $('radio-help').classList.remove('hidden');
  $('radio-text').blur();
  if (player) player.view.talk = 0;
  if (was && relock && game.mode === 'playing' && !isLocked()) lockPointer();
}

function bindInput() {
  document.addEventListener('pointerlockchange', () => {
    const locked = isLocked();
    if (locked) {
      show('lock', false);
      show('pause', false);
      if (game.chatOpen) closeChat(false);
    } else if (game.mode === 'playing') {
      player.keys.clear();
      setPTT(false);
      if (game.docOpen) closeDoc();
      else if (game.chatOpen) return;
      else if (!$('settings').classList.contains('show') && !$('journal').classList.contains('show')) {
        $('pause-code').textContent = game.net?.kind === 'bot' ? 'Playing with a companion' : `House code ${game.lobbyCode}`;
        show('pause');
      }
    }
  });
  document.addEventListener('pointerlockerror', () => game.mode === 'playing' && askLock());
  document.addEventListener('mousemove', (e) => {
    if (isLocked() && !game.docOpen && game.mode === 'playing') player.look(e.movementX, e.movementY);
  });
  $('view').addEventListener('mousedown', (e) => {
    if (game.mode === 'lobby') return pick(e.clientX < innerWidth / 2 ? 'mira' : 'theo');
    if (game.mode !== 'playing') return;
    if (game.chatOpen) return closeChat();
    if (!isLocked()) return;
    if (game.docOpen) return closeDoc();
    useHover(e.button);
  });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    if (game.chatOpen) {
      if (e.code === 'Escape') {
        e.preventDefault();
        closeChat();
      }
      return;
    }
    if (game.mode !== 'playing') return;
    if (e.target && e.target.tagName === 'INPUT') return;
    if (game.docOpen && (e.code === 'KeyE' || e.code === 'Escape' || e.code === 'Space')) {
      e.preventDefault();
      return closeDoc();
    }
    if (!isLocked()) return;
    if (e.repeat) return;
    player.keys.add(e.code);
    if (e.code === 'KeyE') useHover(0);
    if (e.code === 'KeyF') player.toggleTorch();
    if (e.code === 'KeyV') setPTT(true);
    if (e.code === 'KeyM' && game.net?.kind === 'bot') toggleOpenMic();
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      openChat();
    }
    if (e.code === 'KeyJ') {
      document.exitPointerLock();
      setTimeout(openJournal, 50);
    }
    if (e.code === 'KeyH') {
      game.hintShown = !game.hintShown;
      updateObjective(false);
    }
    if (e.code === 'KeyQ') story.skip();
  });
  document.addEventListener('keyup', (e) => {
    player.keys.delete(e.code);
    if (e.code === 'KeyV') setPTT(false);
  });
  addEventListener('blur', () => {
    player.keys.clear();
    setPTT(false);
  });
}

async function setPTT(on) {
  if (!game.net) return;
  if (game.net.kind === 'bot') return companionPTT(on);
  if (!game.voice) {
    if (on) openChat();
    return;
  }
  const ok = await game.voice.setTalking(on);
  if (on && !ok) {
    ui.toast('No microphone. Press Enter to type over the radio instead.', 4000);
    return;
  }
  player.view.talk = on ? 1 : 0;
  radioLed(on ? 'tx' : null);
}

/**
 * Talking to the companion. Your words reach it one of three ways, best first:
 *   'cloud'   ElevenLabs / Fish Audio hear a recording of what you said (any browser);
 *   'browser' the browser's own speech recognition (Chrome, Edge, Safari);
 *   'whisper' Whisper running in this browser (downloads once, then works offline).
 * With the open mic you just talk; holding V does the same on demand.
 */
function earsMethod() {
  if (ears.forced) return ears.forced;
  if (cloudVoices.canHear) return 'cloud';
  if (openRec.supported) return 'browser';
  return 'whisper';
}

async function startEars() {
  if (game.net?.kind !== 'bot' || game.mode !== 'playing' || ears.on || ears.starting) return;
  ears.starting = true;
  try {
    await cloudVoices.checking;
    const method = earsMethod();
    if (method === 'browser' && settings.handsFree === false) return; // V uses the one-shot listener
    ears.method = method;
    ears.error = null;
    if (method === 'browser' && settings.handsFree !== false) {
      openRec.onPhrase = (t) => heard(t, 'browser');
      openRec.onWords = (t) => {
        ears.interim = t;
        micState();
      };
      if (!openRec.start()) return earsFailed('unsupported');
      // The level meter and the mic permission come from our own capture, too.
      liveMic.auto = false;
      await liveMic.start();
    } else if (method !== 'browser') {
      liveMic.auto = settings.handsFree !== false;
      liveMic.onUtterance = (wav) => transcribe(wav);
      liveMic.onState = () => micState();
      liveMic.onStartSpeech = () => {
        // Talking over the companion stops it, like on a real radio.
        if (radioVoice.speaking) radioVoice.cancel();
        micState();
      };
      if (!(await liveMic.start())) return earsFailed(liveMic.error);
      if (method === 'whisper') warmWhisper();
    }
    ears.on = true;
    micState();
  } finally {
    ears.starting = false;
  }
}

function stopEars() {
  ears.on = false;
  ears.interim = '';
  openRec.stop();
  liveMic.stop();
  micState();
}

function restartEars() {
  stopEars();
  ears.forced = null;
  startEars();
}

function earsFailed(code) {
  ears.on = false;
  ears.error = code;
  openRec.stop();
  liveMic.stop();
  ui.toast(MIC_ERRORS[code] || SPEECH_ERRORS[code] || 'The microphone did not start. Press M to try again, or Enter to type.', 6000);
  micState();
}

function toggleOpenMic() {
  const open = ears.on && (ears.method === 'browser' ? openRec.on : liveMic.auto);
  settings.handsFree = !open;
  saveSettings();
  stopEars();
  if (settings.handsFree) startEars().then(() => ears.on && ui.toast('Open mic on: just talk.', 2000));
  else ui.toast('Open mic off. Hold V to talk.', 2400);
}

function warmWhisper() {
  if (whisper.ready || whisper.failed) return;
  let shown = -1;
  whisper.onProgress = (p) => {
    const pct = Math.round((p.loaded / p.total) * 100);
    if (pct >= shown + 10 || pct === 100) {
      shown = pct;
      micLine(`Getting speech recognition ready (one time): ${pct}%`, true);
    }
  };
  whisper
    .load()
    .then(() => {
      micState();
      ui.toast('Speech recognition is ready. Just talk.', 2600);
    })
    .catch((e) => {
      console.warn('Whisper:', e?.message || e);
      ui.toast('Speech recognition could not load here. Press Enter to type.', 5000);
      stopEars();
    });
}

async function transcribe(wav) {
  ears.busy++;
  micState();
  let text = '';
  try {
    text = ears.method === 'cloud' ? await cloudVoices.hear(wav) : await whisper.hear(wav);
  } catch (e) {
    console.warn('Speech to text:', e?.status || '', e?.message || e);
    if (ears.method === 'cloud' && !cloudVoices.canHear) {
      // The voice service stopped answering: carry on with what this browser can do.
      ears.forced = openRec.supported ? 'browser' : 'whisper';
      ears.busy = 0;
      ui.toast('Speech recognition switched to this browser.', 3000);
      stopEars();
      startEars();
      return;
    }
  }
  ears.busy = Math.max(0, ears.busy - 1);
  heard(text, ears.method);
  micState();
}

// What a microphone hears in a quiet room when nobody speaks, or Whisper's guesses at silence.
const NOT_SPEECH = /^(uh+|um+|hm+|mm+|ah+|oh|you|thank you\.?|thanks for watching!?|\.+|\s*)$/i;

/** Words that came from you: send them over the radio, unless it was the companion's own echo. */
function heard(raw, method) {
  const text = String(raw || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  ears.interim = '';
  if (!text || NOT_SPEECH.test(text) || game.mode !== 'playing' || game.net?.kind !== 'bot') return micState();
  // A speaker next to the microphone: drop what is just the companion's last line coming back.
  const words = (t) => t.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
  const mine = words(text);
  for (const line of ears.spoken) {
    const theirs = new Set(words(line));
    const same = mine.filter((w) => theirs.has(w)).length;
    if (mine.length >= 3 && same / mine.length > 0.75) return micState();
  }
  if (method === 'browser' && radioVoice.speaking) radioVoice.cancel();
  sendChat(text.charAt(0).toUpperCase() + text.slice(1));
  micState();
}

/** The line above the subtitles: what the microphone is doing right now. */
function micState() {
  if (game.mode !== 'playing' || game.net?.kind !== 'bot') return micLine(null);
  if (pttHeld && ears.method === 'browser') return; // the hold-to-talk path draws its own line
  if (!ears.on) {
    if (ears.error) return micLine('Mic off. Press M to try again, or Enter to type.', true, 'muted');
    return micLine(null);
  }
  if (ears.method === 'browser') {
    if (ears.interim) return micLine(ears.interim, false, 'live');
    return micLine(game.botThinking ? 'Listening…' : 'Listening. Just talk.', false, 'idle live');
  }
  if (liveMic.state === 'hearing') return micLine('Hearing you…', false, 'live');
  if (ears.busy > 0) return micLine('…', true, 'live');
  if (ears.method === 'whisper' && !whisper.ready) return;
  return micLine(liveMic.auto ? 'Listening. Just talk.' : 'Hold V to talk.', false, 'idle live');
}

/**
 * Holding V with the companion. With a recorder (cloud or Whisper) it records until you let
 * go; with the browser's recognition, your words show above the subtitles as you speak.
 */
let pttHeld = false;
async function companionPTT(on) {
  if (game.mode !== 'playing' || game.chatOpen) return;
  const method = ears.on ? ears.method : (await cloudVoices.checking, earsMethod());
  if (method !== 'browser' || !listener.supported) {
    if (on) {
      if (pttHeld) return;
      pttHeld = true;
      if (!ears.on) {
        const auto = settings.handsFree !== false;
        await startEars();
        liveMic.auto = auto;
        if (!ears.on) {
          pttHeld = false;
          openChat();
          return;
        }
      }
      radioVoice.cancel();
      liveMic.hold(true);
      player.view.talk = 1;
      radioLed('tx');
      audio.squelch(true);
      micState();
      return;
    }
    if (!pttHeld) return;
    pttHeld = false;
    liveMic.hold(false);
    player.view.talk = 0;
    radioLed(null);
    audio.squelch(false);
    micState();
    return;
  }
  // The browser's recognition. With the open mic it is already listening.
  if (ears.on && openRec.on) {
    if (on && !game.openMicTold) {
      game.openMicTold = true;
      ui.toast('The mic is open: just talk. (M turns it off.)', 2600);
    }
    return;
  }
  if (on) {
    if (pttHeld) return;
    pttHeld = true;
    radioVoice.cancel(); // talking over the companion stops it, like on a real radio
    const ok = listener.start((words) => micLine(words || '…', false, 'live'));
    if (!ok) {
      pttHeld = false;
      openChat();
      return;
    }
    micLine('…', false, 'live');
    player.view.talk = 1;
    radioLed('tx');
    audio.squelch(true);
    return;
  }
  if (!pttHeld) return;
  pttHeld = false;
  player.view.talk = 0;
  radioLed(null);
  audio.squelch(false);
  micLine('…', true);
  const text = await listener.stop();
  micState();
  if (listener.error) {
    ui.toast(SPEECH_ERRORS[listener.error] || 'The microphone did not work. Press Enter to type.', 4200);
    return;
  }
  if (text) sendChat(text.charAt(0).toUpperCase() + text.slice(1));
}

function micLine(text, waiting = false, kind = '') {
  const el = $('mic-line');
  if (!el) return;
  el.classList.toggle('show', !!text);
  el.classList.toggle('wait', waiting);
  for (const k of ['idle', 'live', 'muted']) el.classList.toggle(k, !!text && kind.split(' ').includes(k));
  if (text) $('mic-text').textContent = text;
}

// ---------- interaction ----------

const ray = new THREE.Raycaster();
ray.far = 4;
const center = new THREE.Vector2(0, 0);

function visibleInScene(o) {
  while (o) {
    if (!o.visible) return false;
    o = o.parent;
  }
  return true;
}

function updateHover() {
  game.hover = null;
  if (game.mode !== 'playing' || game.docOpen) return setPrompt(null);
  ray.setFromCamera(center, camera);
  const hits = ray.intersectObjects(puzzles.interactables, true);
  for (const h of hits) {
    const it = h.object.userData.interact;
    if (!it) continue;
    if (h.distance > it.range) break;
    if (!visibleInScene(h.object)) continue;
    const label = typeof it.label === 'function' ? it.label() : it.label;
    if (!label) break;
    const usable = puzzles.canUse(it.who);
    game.hover = { it, usable };
    return setPrompt(usable ? label : `${label} (${NAME(it.who)}’s job)`, usable);
  }
  setPrompt(null);
}

function setPrompt(text, usable = true) {
  const el = $('prompt');
  $('crosshair').classList.toggle('active', !!text);
  if (!text) {
    el.classList.remove('show');
    return;
  }
  $('prompt-text').textContent = text;
  el.classList.add('show');
  el.classList.toggle('info', !usable);
}

function useHover(button) {
  const h = game.hover;
  if (!h) return;
  if (!h.usable) {
    ui.toast(`Only ${NAME(h.it.who)} can do that. Tell them over the radio.`, 2500);
    return;
  }
  h.it.use(button);
}

// ---------- loop ----------

const fpsEl = params.has('fps') ? Object.assign(document.body.appendChild(document.createElement('div')), { className: 'fps' }) : null;
let fpsAcc = 0;
let fpsN = 0;
const camPos = new THREE.Vector3();

function loop() {
  requestAnimationFrame(loop);
  clock.update();
  const raw = clock.getDelta();
  const dt = Math.min(raw, 0.05);
  const t = clock.getElapsed();
  player.view.root.visible = game.mode === 'playing';
  let fade = 0;

  if (game.mode === 'menu') {
    fade = menuCamera(dt);
  } else if (game.mode === 'lobby') {
    lobbyCamera(dt);
  } else if (game.mode === 'playing') {
    player.update(dt);
    game.chapterTime += dt;
    if (!game.hintShown && game.chapterTime > 240) {
      game.hintShown = true;
      updateObjective(true);
      ui.toast('A hint has been added under your objective (H hides it).');
    }
    game.poseTimer -= dt;
    if (game.poseTimer <= 0 && game.net) {
      game.poseTimer = 1 / 15;
      const p = player.pos;
      game.net.send({ t: 'pose', c: game.character, p: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3), +player.yaw.toFixed(3), +player.pitch.toFixed(3), player.torchOn ? 1 : 0] });
    }
    checkOutside();
    updateHover();
    // How much of the storm you hear depends on where you are.
    const x = player.pos.x;
    const y = player.pos.y;
    audio.setOutdoorness(x > 12.3 && y > -1 ? 1.4 : y < -2 ? 0.12 : x > -1.6 ? 1 : 0.5);
    if (game.partnerLineT > 0) {
      game.partnerLineT -= dt;
      if (game.partnerLineT <= 0 && radioVoice.speaking) game.partnerLineT = 0.2; // still talking
      if (game.partnerLineT <= 0 && !story.busy) ui.subtitle(null);
    }
  } else if (game.mode === 'ending' && game.ending) {
    endingCamera(dt);
  }

  if (R.fadeKick) {
    R.fadeKick = Math.max(0, R.fadeKick - dt * 2);
    fade = Math.max(fade, Math.min(1, R.fadeKick));
  }

  game.bot?.update(dt);
  if (ears.on) {
    const busyVoice = radioVoice.speaking || narrator.speaking;
    const away = game.mode !== 'playing' || game.chatOpen || $('settings').classList.contains('show');
    liveMic.paused = away;
    liveMic.raised = busyVoice;
    openRec.paused = away || busyVoice;
    const lvl = $('mic-level');
    if (lvl) lvl.style.width = `${Math.round(Math.min(1, liveMic.level * 1.6) * 100)}%`;
    if (ears.method === 'browser' && !openRec.on && !away) {
      // Recognition gave up (blocked, or the service is unreachable): try another way to hear.
      const err = openRec.error;
      stopEars();
      if (err === 'network' || err === 'service-not-allowed' || err === 'language-not-supported') {
        ears.forced = 'whisper';
        startEars();
      } else earsFailed(err);
    }
  }
  world.update(dt, t);
  puzzles.update(dt, t);
  story.update(dt);
  game.voice?.flush();
  if (game.avatar && game.mode === 'playing') {
    const A = game.avatar;
    const S = game.view?.puzzles.solved || {};
    A.g.visible = A.has && (S.valves || Math.abs(A.g.position.y - player.pos.y) < 2);
    A.update(dt, t, camera.getWorldPosition(camPos));
  }
  // A partner who is not shown keeps their torch light in the list, just dark.
  for (const A of Object.values(game.avatars)) if (!A.g.visible) A.rig.beam.intensity = 0;
  if (audio.ready) audio.setListener(camera.getWorldPosition(camPos), new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())));
  world.occlude(camera.getWorldPosition(camPos));
  R.govern(raw, settings.fps && game.mode !== 'menu');
  R.render(t, { fade, flash: world.flash });

  if (fpsEl) {
    fpsAcc += raw;
    fpsN++;
    if (fpsAcc > 0.5) {
      fpsEl.textContent = `${Math.round(fpsN / fpsAcc)} fps · ${Math.round(R.scale * 100)}%`;
      fpsAcc = 0;
      fpsN = 0;
    }
  }
}

boot().catch((err) => {
  console.error(err);
  $('loading-line').textContent = `Something went wrong while opening the house: ${err.message}`;
});

// For automated checks and debugging from the console.
window.hollowmere = {
  game,
  get world() {
    return world;
  },
  get puzzles() {
    return puzzles;
  },
  get player() {
    return player;
  },
  get camera() {
    return camera;
  },
  get R() {
    return R;
  },
  get story() {
    return story;
  },
  startBot,
  startOnline,
  pick,
  sendChat,
  openChat,
  closeChat,
  updateHover,
  useHover,
  closeDoc,
  setPTT,
  audio,
};
