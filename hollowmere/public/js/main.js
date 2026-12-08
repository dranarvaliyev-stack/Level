// Hollowmere: boot, menus, lobby, the game loop and the ending.

import * as THREE from 'three';
import { Renderer, QUALITY, guessQuality } from './render.js';
import { buildTextureLibrary, setTextureResolution } from './textures.js';
import { World, SPAWNS, ROOMS } from './world.js';
import { Puzzles } from './puzzles.js';
import { Player, Avatar } from './player.js';
import { Story, CHAPTERS, CHARACTERS_INFO, objectiveFor, TAPES } from './story.js';
import { audio } from './audio.js';
import { OnlineNet, LocalNet } from './net.js';
import { Voice } from './voice.js';
import { makeSolution } from '../shared/logic.js';

const $ = (id) => document.getElementById(id);
const OTHER = { mira: 'theo', theo: 'mira' };

// ---------- settings ----------

const DEFAULTS = { quality: guessQuality(), sens: 1, fov: 72, master: 0.9, music: 0.55, voice: 1, tts: true, invert: false, name: '' };
const settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('hollowmere.settings') || '{}') };
const params = new URLSearchParams(location.search);
if (params.get('quality') && QUALITY[params.get('quality')]) settings.quality = params.get('quality');
function saveSettings() {
  localStorage.setItem('hollowmere.settings', JSON.stringify(settings));
}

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
    if (!who) {
      el.classList.remove('show');
      return;
    }
    $('sub-who').textContent = who;
    $('sub-text').textContent = text;
    el.classList.toggle('radio', !!radio);
    el.classList.add('show');
    if (radio) radioLed('rx', 400);
  },
  toast(text, ms = 3800) {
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
  li.className = cls || who?.toLowerCase() || '';
  if (who) {
    const b = document.createElement('b');
    b.textContent = who;
    li.append(b);
  }
  li.append(document.createTextNode(text));
  const log = $('radio-log');
  log.append(li);
  while (log.children.length > 6) log.firstChild.remove();
  setTimeout(() => li.classList.add('old'), 20000);
}

// ---------- engine ----------

let R; // Renderer
let scene;
let camera;
let world;
let puzzles;
let player;
let story;
let clock;

const game = {
  mode: 'menu', // menu | lobby | playing | ending
  net: null,
  voice: null,
  myId: null,
  lobby: null,
  character: 'mira',
  solo: false,
  view: null,
  avatar: null,
  soloPoses: {},
  chapter: 1,
  chapterTime: 0,
  hintShown: false,
  startedAt: 0,
  docOpen: false,
  chatOpen: false,
  wantLock: false,
  partnerTalking: false,
  ending: null,
  poseTimer: 0,
  hover: null,
};

async function boot() {
  setTextureResolution(QUALITY[settings.quality].textures);
  const lines = ['Lighting the lamps', 'Polishing the brass', 'Laying the floorboards', 'Hanging the wallpaper', 'Tuning the pipes', 'Winding the clocks'];
  const lib = await buildTextureLibrary((p, name) => {
    $('loading-bar').style.width = `${Math.round(p * 70)}%`;
    $('loading-line').textContent = lines[Math.min(lines.length - 1, Math.floor(p * lines.length))];
  });

  R = new Renderer($('view'), settings.quality);
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x080a10, 0.011);
  camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.03, 900);
  scene.add(camera);

  $('loading-line').textContent = 'Building the house';
  await tick();
  world = new World(scene, lib, R.q).build();
  $('loading-bar').style.width = '82%';
  await tick();

  story = new Story({ ui, settings, character: () => game.character });
  story.onHeard = () => updateJournal();
  puzzles = new Puzzles(world, {
    send: (a) => game.net && game.net.send({ t: 'action', a }),
    character: () => game.character,
    solo: () => game.solo,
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

  makeEnvironment();
  R.buildComposer(scene, camera);
  $('loading-bar').style.width = '92%';
  $('loading-line').textContent = 'Warming the shaders';
  await tick();
  // Compile everything once (all zones visible) so the first frames do not hitch.
  world.setVisibleZones(['mira', 'theo', 'cons']);
  R.renderer.compile(scene, camera);
  $('loading-bar').style.width = '100%';

  clock = new THREE.Timer();
  clock.connect?.(document);
  addEventListener('resize', () => R.resize());
  bindInput();
  bindMenus();
  enterMenu();
  setTimeout(() => show('loading', false), 300);
  requestAnimationFrame(loop);
}

function tick() {
  return new Promise((r) => setTimeout(r, 16));
}

/** A dim, warm reflection environment: a dark room with a few lamp-coloured panels. */
function makeEnvironment() {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 8, 20), new THREE.MeshBasicMaterial({ color: 0x1a120c, side: THREE.BackSide }));
  env.add(room);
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

// ---------- menu & lobby ----------

const MENU_SHOTS = [
  { from: [-4.2, 1.55, 4.2], to: [-3.6, 1.6, 2.6], look: [-9, 1.1, -5], zones: ['mira', 'cons'] },
  { from: [10.8, 1.7, 5.8], to: [9.6, 2.0, 4.0], look: [4.8, 2.2, -1.5], zones: ['mira', 'cons'] },
  { from: [-17.2, 1.5, 3.6], to: [-18.0, 1.6, 2.4], look: [-21, 1.0, -4.4], zones: ['mira', 'cons'] },
  { from: [23.4, CELLAR_HEIGHT(1.55), 4.4], to: [22.6, CELLAR_HEIGHT(1.6), 3.4], look: [18.3, CELLAR_HEIGHT(1.4), 5.8], zones: ['theo'] },
];
function CELLAR_HEIGHT(h) {
  return ROOMS.workshop.y + h;
}

function enterMenu() {
  game.mode = 'menu';
  game.menuT = 0;
  game.menuShot = 0;
  world.setPower(true, true);
  world.setVisibleZones(['mira', 'cons', 'theo']);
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
  const dur = 14;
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
  const fade = Math.max(0, 1 - game.menuT / 1.2, (game.menuT - (dur - 1.2)) / 1.2);
  return Math.min(1, fade);
}

function bindMenus() {
  document.querySelectorAll('[data-action]').forEach((b) =>
    b.addEventListener('click', () => {
      audio.init();
      const a = b.dataset.action;
      if (a === 'host') startOnline('host');
      else if (a === 'join') {
        $('join-form').classList.toggle('hidden');
        $('join-code').focus();
      } else if (a === 'solo') startSolo();
      else if (a === 'settings') openSettings();
      else if (a === 'how') show('how');
    }),
  );
  $('join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    audio.init();
    startOnline('join', $('join-code').value.trim().toUpperCase());
  });
  $('player-name').addEventListener('change', () => {
    settings.name = $('player-name').value.trim();
    saveSettings();
  });
  $('how-close').addEventListener('click', () => show('how', false));
  $('copy-link').addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}?join=${game.lobbyCode}`;
    try {
      await navigator.clipboard.writeText(url);
      $('copy-link').textContent = 'Link copied';
    } catch {
      $('copy-link').textContent = url;
    }
    setTimeout(() => ($('copy-link').textContent = 'Copy invite link'), 2500);
  });
  document.querySelectorAll('.card').forEach((c) =>
    c.addEventListener('click', () => {
      audio.click();
      game.net?.send({ t: 'pick', character: c.dataset.character });
    }),
  );
  for (const c of ['mira', 'theo']) {
    const card = document.querySelector(`.card[data-character="${c}"]`);
    const info = CHARACTERS_INFO[c];
    card.querySelector('.role').textContent = info.role;
    card.querySelector('.start').textContent = info.start;
    card.querySelector('.traits').innerHTML = info.traits.map((t) => `<li>${t}</li>`).join('');
  }
  $('ready-btn').addEventListener('click', () => {
    const me = game.lobby?.players.find((p) => p.id === game.myId);
    game.net?.send({ t: 'ready', ready: !(me && me.ready) });
  });
  $('lobby-leave').addEventListener('click', leaveGame);

  // Settings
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
    if (text) {
      if (game.solo) radioLog(CHARACTERS_INFO[game.character].short, text, game.character);
      else game.net.send({ t: 'chat', text });
      audio.squelch(true);
    }
    closeChat();
  });
}

function openSettings() {
  $('set-quality').value = settings.quality;
  $('set-sens').value = settings.sens;
  $('set-fov').value = settings.fov;
  $('set-master').value = settings.master;
  $('set-music').value = settings.music;
  $('set-voice').value = settings.voice;
  $('set-tts').checked = settings.tts;
  $('set-invert').checked = settings.invert;
  show('settings');
}

function closeSettings() {
  const q = $('set-quality').value;
  const qualityChanged = q !== settings.quality;
  Object.assign(settings, {
    quality: q,
    sens: +$('set-sens').value,
    fov: +$('set-fov').value,
    master: +$('set-master').value,
    music: +$('set-music').value,
    voice: +$('set-voice').value,
    tts: $('set-tts').checked,
    invert: $('set-invert').checked,
  });
  saveSettings();
  player.sensitivity = settings.sens;
  player.invertY = settings.invert;
  camera.fov = settings.fov;
  camera.updateProjectionMatrix();
  audio.setVolume('master', settings.master);
  audio.setVolume('music', settings.music);
  audio.setVolume('voice', settings.voice);
  if (!settings.tts && 'speechSynthesis' in window) speechSynthesis.cancel();
  show('settings', false);
  if (qualityChanged) {
    if (game.mode === 'menu') location.reload();
    else ui.toast('Graphics quality will change the next time you open Hollowmere.');
  }
}

async function startOnline(kind, code) {
  $('menu-error').textContent = '';
  const name = $('player-name').value.trim() || settings.name || '';
  const net = new OnlineNet();
  try {
    await net.connect();
  } catch (err) {
    $('menu-error').textContent = `${err.message} You can still play alone.`;
    return;
  }
  attachNet(net, false);
  if (kind === 'host') net.send({ t: 'create', name });
  else {
    if (!/^[A-Z]{4}$/.test(code || '')) {
      $('menu-error').textContent = 'House codes are four letters.';
      net.close();
      return;
    }
    net.send({ t: 'join', code, name });
  }
}

function startSolo() {
  const net = new LocalNet();
  attachNet(net, true);
  net.send({ t: 'create', name: settings.name || 'You' });
  net.send({ t: 'ready', ready: true });
}

function attachNet(net, solo) {
  if (game.net) game.net.close();
  game.net = net;
  game.solo = solo;
  game.voice = new Voice(net, { onState: (s) => updatePartnerLabel(s) });
  net.on(onMessage);
}

function leaveGame() {
  if (game.net) {
    game.net.send({ t: 'leave' });
    game.net.close();
  }
  game.voice?.setTalking(false);
  game.voice?.stop();
  game.net = null;
  game.view = null;
  story.stopAll();
  audio.stopAllLoops();
  audio.stopScore();
  if (game.avatar) {
    scene.remove(game.avatar.g);
    game.avatar = null;
  }
  document.exitPointerLock?.();
  player.enabled = false;
  player.toggleTorch(false);
  $('radio-log').innerHTML = '';
  enterMenu();
}

function renderLobby() {
  const L = game.lobby;
  if (!L) return;
  only('lobby');
  $('room-code').textContent = game.lobbyCode || '----';
  const me = L.players.find((p) => p.id === game.myId);
  const other = L.players.find((p) => p.id !== game.myId);
  for (const c of ['mira', 'theo']) {
    const card = document.querySelector(`.card[data-character="${c}"]`);
    card.classList.toggle('mine', me?.character === c);
    card.classList.toggle('theirs', other?.character === c);
    const owner = L.players.find((p) => p.character === c);
    card.querySelector('.taken').textContent = owner ? `${owner.id === game.myId ? 'You' : owner.name}${owner.ready ? ' · ready' : ''}` : 'Free';
  }
  $('ready-btn').classList.toggle('on', !!me?.ready);
  $('ready-btn').textContent = me?.ready ? 'Ready ✓' : "I'm ready";
  $('ready-btn').disabled = !me?.character;
  let status;
  if (!other) status = 'Waiting for someone to knock… Share the house code.';
  else if (!me?.character || !other.character) status = `${other.name} is here. Each of you pick a sibling.`;
  else if (!me.ready) status = `${other.name} will play ${CHARACTERS_INFO[other.character].short}. Ready when you are.`;
  else if (!other.ready) status = `Waiting for ${other.name}…`;
  else status = 'Opening the door…';
  $('lobby-status').textContent = status;
}

// ---------- network messages ----------

function onMessage(m) {
  switch (m.t) {
    case 'joined':
      game.myId = m.id;
      game.lobbyCode = m.code;
      if (!game.solo) {
        game.mode = 'lobby';
        history.replaceState(null, '', location.pathname);
      }
      break;
    case 'lobby':
      game.lobby = m.lobby;
      if (game.mode === 'lobby') renderLobby();
      break;
    case 'start':
      startGame(m.s);
      break;
    case 'state':
      if (game.mode === 'lobby' && m.s.phase !== 'lobby') startGame(m.s);
      else onState(m.s);
      break;
    case 'event':
      onEvent(m.e, m.by === game.myId);
      break;
    case 'pose':
      if (game.avatar && !game.solo) game.avatar.setPose(m.p);
      break;
    case 'chat': {
      const who = m.from === 'mira' || m.from === 'theo' ? CHARACTERS_INFO[m.from].short : m.name;
      radioLog(who, m.text, m.from);
      if (m.id !== game.myId) {
        audio.squelch(true);
        radioLed('rx', 600);
        player.view.recv = 1;
      }
      break;
    }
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
        radioLog(null, 'Static. Your partner’s radio went silent (they left the game).', 'sys');
        ui.toast('Your partner left. Their side of the house is waiting for someone new; share the code again.', 6000);
      }
      if (game.avatar) game.avatar.g.visible = false;
      break;
    case 'error':
      $('menu-error').textContent = m.msg;
      if (game.mode !== 'playing') {
        game.net?.close();
        game.net = null;
        enterMenu();
        $('menu-error').textContent = m.msg;
      }
      break;
    case 'disconnected':
      if (game.mode === 'playing' || game.mode === 'lobby') {
        ui.toast('Lost the connection to the house.', 6000);
        leaveGame();
        $('menu-error').textContent = 'The connection to the server was lost.';
      }
      break;
    default:
      break;
  }
}

function updatePartnerLabel() {
  const other = OTHER[game.character];
  let t = '';
  if (game.solo) t = 'Solo';
  else if (game.partnerTalking) t = `${CHARACTERS_INFO[other].short} is talking`;
  else if (game.voice?.status === 'connected') t = `${CHARACTERS_INFO[other].short} · voice ready`;
  else t = `${CHARACTERS_INFO[other].short} · text only until someone talks`;
  $('radio-partner').textContent = t;
}

// ---------- game ----------

function startGame(view) {
  const restart = game.mode === 'ending' || game.mode === 'playing';
  game.mode = 'playing';
  game.view = view;
  game.chapter = view.puzzles.chapter;
  game.chapterTime = 0;
  game.hintShown = false;
  game.startedAt = performance.now();
  game.ending = null;
  story.heard.clear();
  const me = game.lobby?.players.find((p) => p.id === game.myId);
  game.character = game.solo ? 'mira' : me?.character || 'mira';
  player.setCharacter(game.character);

  puzzles.setSolution(view.solution);
  puzzles.applyState(view, true);
  world.sky.material.uniforms.uDawn.value = 0;
  world.moonBase = 0.55;

  // Partner avatar (in solo: the sibling you are not playing right now).
  if (game.avatar) scene.remove(game.avatar.g);
  game.avatar = new Avatar(scene, OTHER[game.character]);
  game.soloPoses = {};
  for (const c of ['mira', 'theo']) game.soloPoses[c] = { pos: SPAWNS[c].pos.clone(), yaw: SPAWNS[c].yaw, pitch: -0.05, torch: c === 'theo' };
  if (game.solo) placeSoloAvatar();

  player.spawn(SPAWNS[game.character].pos, SPAWNS[game.character].yaw);
  player.toggleTorch(game.character === 'theo');
  player.enabled = true;
  updateZones();

  only();
  $('hud').classList.add('show');
  $('hud').classList.remove('cinematic');
  $('swap-hint').classList.toggle('hidden', !game.solo);
  $('radio-help').innerHTML = game.solo ? 'Solo game · <kbd>Tab</kbd> switches sibling · <kbd>Enter</kbd> notes' : 'Hold <kbd>V</kbd> to talk · <kbd>Enter</kbd> to type';
  $('radio-label').textContent = 'Radio · channel 7';
  updateSwapHint();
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

  if (!game.solo && game.voice && game.lobby) {
    const other = game.lobby.players.find((p) => p.id !== game.myId);
    // Keep a working connection across restarts; only (re)connect for a new partner.
    const v = game.voice;
    const live = v.pc && v.peerId === other?.id && !['failed', 'closed'].includes(v.pc.connectionState);
    if (other && !live) v.start(game.myId, other.id);
  }

  showChapter(game.chapter, () => {
    if (!restart || game.chapter === 1) story.broadcast('intro');
  });
  if (game.solo) radioLog(null, 'Playing alone: press Tab to switch between Mira and Theo.', 'sys');
  else radioLog(null, `You are ${CHARACTERS_INFO[game.character].short}. Hold V to talk to your ${game.character === 'mira' ? 'brother' : 'sister'}.`, 'sys');
  askLock();
}

function placeSoloAvatar() {
  const o = OTHER[game.character];
  const p = game.soloPoses[o];
  game.avatar.has = false;
  game.avatar.setPose([p.pos.x, p.pos.y, p.pos.z, p.yaw, p.pitch, p.torch ? 1 : 0]);
  game.avatar.g.visible = true;
}

function swapSibling() {
  if (!game.solo || game.mode !== 'playing') return;
  const cur = game.character;
  game.soloPoses[cur] = { pos: player.pos.clone(), yaw: player.yaw, pitch: player.pitch, torch: player.torchOn };
  const next = OTHER[cur];
  game.character = next;
  player.setCharacter(next);
  const p = game.soloPoses[next];
  player.spawn(p.pos, p.yaw);
  player.pos.y = p.pos.y;
  player.pitch = p.pitch;
  player.torchOn = p.torch;
  scene.remove(game.avatar.g);
  game.avatar = new Avatar(scene, cur);
  placeSoloAvatar();
  updateZones();
  updateObjective(true);
  updateSwapHint();
  ui.toast(`You are now ${CHARACTERS_INFO[next].short}.`, 1800);
  audio.staticBurst(0.25, 0.06);
  R.fadeKick = 0.6;
}

function updateSwapHint() {
  $('swap-name').textContent = CHARACTERS_INFO[OTHER[game.character]].short;
}

function updateZones() {
  const S = game.view?.puzzles.solved || {};
  let zones;
  if (S.valves) zones = ['mira', 'theo', 'cons'];
  else zones = [game.character, 'cons'];
  world.setVisibleZones(zones);
  if (game.avatar) game.avatar.g.visible = game.avatar.has && (S.valves || game.solo);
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
  if (e.name === 'solved') {
    audio.solved();
    radioLed('rx', 1500);
    if (e.puzzle === 'levers') {
      beginEnding();
      return;
    }
    const next = { fuses: 2, glyphs: 3, melody: 4, valves: 5 }[e.puzzle];
    story.broadcast(e.puzzle, () => {
      if (game.mode === 'playing') showChapter(next);
    });
    game.chapter = next;
    game.chapterTime = 0;
    game.hintShown = false;
    updateObjective(true);
    if (e.puzzle === 'fuses') ui.toast('The power is back. Somewhere a door unlocks.');
    if (e.puzzle === 'valves') ui.toast('A bookcase grinds open upstairs. A gate swings wide below.', 5000);
  } else if (e.name === 'glyphWrong') {
    ui.toast('The lock shudders. Not that combination.');
  } else if (e.name === 'melodyWrong') {
    if (game.character === 'theo' || game.solo) ui.toast('A sour note. The lamps go dark: start the song again.');
  } else if (e.name === 'leverMiss') {
    if (e.who === game.character || game.solo) ui.toast('The lever springs back. Pull them together, within a second.');
  } else if (e.name === 'lever' && !mine && !game.solo) {
    ui.toast(`${CHARACTERS_INFO[e.who].short} pulled their lever!`, 1500);
  } else if (e.name === 'restarted') {
    // The new state arrives right after; startGame runs from 'state' via mode switch.
    game.mode = 'lobby';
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
  $('obj-chap').textContent = c ? `${c.num} · ${CHARACTERS_INFO[game.character].short}` : CHARACTERS_INFO[game.character].short;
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
  ];
  let html = '';
  if (game.solo) html += '<p>A solo visit: you are playing both siblings.</p>';
  else html += `<p>House code <b>${game.lobbyCode || ''}</b>. You are <b>${CHARACTERS_INFO[game.character].short}</b>.</p>`;
  html += '<h3>The night so far</h3>';
  for (const [n, key] of order) {
    if (n > game.chapter) break;
    const o = objectiveFor(n, game.character);
    html += `<div class="entry ${S[key] ? 'done' : ''}"><p class="t">${CHAPTERS[n].num}: ${o.title}</p><p>${o.text}</p></div>`;
  }
  html += '<h3>Tapes</h3>';
  const heard = [...story.heard];
  html += heard.length ? heard.map((id) => `<p class="tape">${TAPES[id].title}</p>`).join('') : '<p class="tape">None yet. Grandpa left tape recorders around the house.</p>';
  html += `<p class="tape">${heard.length} of ${Object.keys(TAPES).length} found.</p>`;
  $('journal-body').innerHTML = html;
}

function openJournal() {
  updateJournal();
  show('journal');
}

// ---------- ending ----------

function beginEnding() {
  game.mode = 'ending';
  player.enabled = false;
  document.exitPointerLock?.();
  only();
  $('hud').classList.add('cinematic');
  setPrompt(null);
  story.stopAll();
  audio.stopScore();
  audio.endingMelody = game.view?.solution.melody;
  setTimeout(() => audio.startScore('ending'), 1500);
  world.setVisibleZones(['mira', 'theo', 'cons']);
  const res = world.anchors.resonator.pos;
  game.ending = { t: 0, from: camera.position.clone(), res, done: false };
  $('objective').style.opacity = 0;
  showChapter(6);
  $('chap-num').textContent = 'Epilogue';
  $('chap-title').textContent = 'Keep It Loud';
  $('chap-line').textContent = '';
  setTimeout(() => story.broadcast('ending', () => finishEnding()), 2500);
}

function finishEnding() {
  if (!game.ending || game.ending.done) return;
  game.ending.done = true;
  const mins = Math.max(1, Math.round((performance.now() - game.startedAt) / 60000));
  $('ending-stats').textContent = `${mins} minute${mins === 1 ? '' : 's'} in the house · ${story.heard.size} of ${Object.keys(TAPES).length} tapes found`;
  $('ending-line').textContent = game.solo ? 'Thank you for keeping both of them company.' : 'Thank you for playing together.';
  only('ending');
}

function endingCamera(dt) {
  const E = game.ending;
  E.t += dt;
  // A slow orbit that stays well clear of the planters and the lemon tree.
  const ang = -0.35 + E.t * 0.1;
  const r = 3.6 - Math.min(E.t, 30) * 0.025;
  const target = new THREE.Vector3(E.res.x + Math.cos(ang) * r, 2.0 + Math.sin(E.t * 0.2) * 0.25, E.res.z + Math.sin(ang) * r * 0.85);
  const k = Math.min(1, E.t / 4);
  camera.position.lerpVectors(E.from, target, k * k * (3 - 2 * k));
  camera.lookAt(E.res.x, 2.3, E.res.z);
  const dawn = Math.min(1, E.t / 40);
  world.sky.material.uniforms.uDawn.value = dawn;
  world.moonBase = 0.55 + dawn * 0.6;
  world.moon.color.setRGB(0.62 + dawn * 0.4, 0.7, 0.88 - dawn * 0.3);
}

// ---------- input ----------

function lockPointer() {
  audio.init();
  game.wantLock = true;
  const c = $('view');
  const p = c.requestPointerLock?.({ unadjustedMovement: true });
  if (p && p.catch) p.catch(() => c.requestPointerLock());
}

function askLock() {
  if (game.mode !== 'playing') return;
  $('lock-title').textContent = 'Click to enter the house';
  $('lock-sub').textContent = `You are ${CHARACTERS_INFO[game.character].short}. ${CHARACTERS_INFO[game.character].start}`;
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

function openChat() {
  game.chatOpen = true;
  $('radio-form').classList.remove('hidden');
  $('radio-help').classList.add('hidden');
  $('radio-text').value = '';
  setTimeout(() => $('radio-text').focus(), 0);
  player.keys.clear();
}

function closeChat() {
  game.chatOpen = false;
  $('radio-form').classList.add('hidden');
  $('radio-help').classList.remove('hidden');
  $('radio-text').blur();
  if (!isLocked() && game.mode === 'playing') askLock();
}

function bindInput() {
  document.addEventListener('pointerlockchange', () => {
    const locked = isLocked();
    if (locked) {
      show('lock', false);
      show('pause', false);
    } else if (game.mode === 'playing') {
      player.keys.clear();
      setPTT(false);
      if (game.docOpen) closeDoc();
      else if (game.chatOpen) closeChat();
      else if (!$('settings').classList.contains('show') && !$('journal').classList.contains('show')) {
        $('pause-code').textContent = game.solo ? 'Solo game' : `House code ${game.lobbyCode}`;
        show('pause');
      }
    }
  });
  document.addEventListener('mousemove', (e) => {
    if (isLocked() && !game.docOpen && game.mode === 'playing') player.look(e.movementX, e.movementY);
  });
  $('view').addEventListener('mousedown', (e) => {
    if (game.mode !== 'playing') return;
    if (!isLocked()) return;
    if (game.docOpen) return closeDoc();
    useHover(e.button);
  });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    if (game.chatOpen) {
      if (e.code === 'Escape') closeChat();
      return;
    }
    if (game.mode !== 'playing') return;
    if (e.target && e.target.tagName === 'INPUT') return;
    if (game.docOpen && (e.code === 'KeyE' || e.code === 'Escape' || e.code === 'Space')) {
      e.preventDefault();
      return closeDoc();
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      swapSibling();
      return;
    }
    if (!isLocked()) return;
    if (e.repeat) return;
    player.keys.add(e.code);
    if (e.code === 'KeyE') useHover(0);
    if (e.code === 'KeyF') player.toggleTorch();
    if (e.code === 'KeyV') setPTT(true);
    if (e.code === 'Enter') {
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
  if (!game.voice) return;
  if (game.solo) {
    if (on) ui.toast('Voice needs a partner. Host or join a game to talk.', 2500);
    return;
  }
  const ok = await game.voice.setTalking(on);
  if (on && !ok) {
    ui.toast('Microphone unavailable. Use Enter to type over the radio instead.', 4000);
    return;
  }
  player.view.talk = on ? 1 : 0;
  radioLed(on ? 'tx' : null);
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
    return setPrompt(usable ? label : `${label}  (${CHARACTERS_INFO[it.who].short}’s job)`, usable);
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
    ui.toast(`Only ${CHARACTERS_INFO[h.it.who].short} can do that. Tell them over the radio.`, 2500);
    return;
  }
  h.it.use(button);
}

// ---------- loop ----------

function loop() {
  requestAnimationFrame(loop);
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.getElapsed();
  player.view.root.visible = game.mode === 'playing';
  let fade = 0;

  if (game.mode === 'menu' || game.mode === 'lobby') {
    fade = menuCamera(dt);
  } else if (game.mode === 'playing') {
    player.update(dt);
    game.chapterTime += dt;
    if (!game.hintShown && game.chapterTime > 240) {
      game.hintShown = true;
      updateObjective(true);
      ui.toast('A hint has been added to your objective (H to hide).');
    }
    game.poseTimer -= dt;
    if (game.poseTimer <= 0 && game.net && !game.solo) {
      game.poseTimer = 1 / 15;
      const p = player.pos;
      game.net.send({ t: 'pose', c: game.character, p: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3), +player.yaw.toFixed(3), +player.pitch.toFixed(3), player.torchOn ? 1 : 0] });
    }
    updateHover();
    // How much of the storm you hear depends on where you are.
    const x = player.pos.x;
    const y = player.pos.y;
    const outdoor = y < -2 ? 0.12 : x > -1.6 ? 1 : 0.5;
    audio.setOutdoorness(outdoor);
  } else if (game.mode === 'ending' && game.ending) {
    endingCamera(dt);
  }

  if (R.fadeKick) {
    R.fadeKick = Math.max(0, R.fadeKick - dt * 2);
    fade = Math.max(fade, R.fadeKick);
  }

  world.update(dt, t);
  puzzles.update(dt, t);
  story.update(dt);
  game.voice?.flush();
  if (game.avatar) {
    game.avatar.update(dt, t);
    if (!game.solo && game.view) game.avatar.g.visible = game.avatar.has && (game.view.puzzles.solved.valves || Math.abs(game.avatar.g.position.y - player.pos.y) < 2);
  }
  if (audio.ready) audio.setListener(camera.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())));
  R.render(t, { fade, flash: world.flash });
}

boot().catch((err) => {
  console.error(err);
  $('loading-line').textContent = `Something went wrong while opening the house: ${err.message}`;
});

// For automated checks and debugging from the console.
window.hollowmere = { game, get world() { return world; }, get puzzles() { return puzzles; }, get player() { return player; }, get camera() { return camera; }, get R() { return R; }, get story() { return story; }, swapSibling, startSolo, updateHover, useHover, closeDoc, setPTT, audio };
