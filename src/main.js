/**
 * Composition root: wires lobby → room → session → town → game controller → voice.
 * URL options: ?fakemic=1 (test tone instead of a mic), ?bots=N (host adds N bots),
 * ?touch=1 / ?touch=0 (force phone controls on or off), ?scale=0.6 (render resolution).
 */
import { initPhysics, PhysicsWorld } from './sim/physics.js';
import { buildLevel } from './sim/level.js';
import { buildLevelColliders } from './sim/levelPhysics.js';
import { Room } from './net/room.js';
import { HostSession } from './net/hostSession.js';
import { ClientSession } from './net/clientSession.js';
import { VoiceChat } from './voice/voiceChat.js';
import { Renderer } from './render/renderer.js';
import { Assets } from './render/assets.js';
import { Input } from './input/input.js';
import { LobbyUI } from './ui/lobby.js';
import { HUD } from './ui/hud.js';
import { GameController } from './game/gameController.js';
import { FixedClock } from './core/clock.js';
import { CFG } from './config.js';
import { IS_TOUCH, QUALITY, applyGfx } from './core/device.js';
import { TouchControls } from './input/touchControls.js';
import { LayoutEditor } from './ui/layoutEditor.js';
import { SquadLobby } from './ui/squadLobby.js';
import { keepAwake } from './core/wakeLock.js';
import { Sfx } from './audio/sfx.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const renderer = new Renderer(canvas);
const input = new Input(canvas, { touch: IS_TOUCH });
const hud = new HUD();
const sfx = new Sfx();
let touch = null;
let editor = null;
if (IS_TOUCH) {
  document.documentElement.classList.add('touch');
  touch = new TouchControls(input, document.getElementById('touch'));
  editor = new LayoutEditor(touch, touch.layout, () => { if (app?.controller.mode !== 'game') touch.setVisible(false); });
  touch.onLayout = () => editor.show();
}
// Browsers only allow sound after the first tap or click.
addEventListener('pointerdown', () => sfx.unlock(), { capture: true });
const lobby = new LobbyUI();
lobby.on('gfx', (name) => { applyGfx(name); renderer.applyQuality(); if (QUALITY.realChars) Assets.loadReal(); });
const squad = new SquadLobby();
let app = null;   // { session, controller, voice, clock }

lobby.status('Loading physics…');
lobby.busy(true);
await initPhysics();
lobby.status('Loading 3D models and textures…');
await Assets.load((done, total) => lobby.status(`Loading 3D models and textures… ${Math.round(done / total * 100)}%`));
lobby.status('');
lobby.busy(false);

function buildWorld(seed) {
  const phys = new PhysicsWorld();
  const level = buildLevel(seed);
  buildLevelColliders(phys, level);
  return { phys, level };
}

async function startVoice(room, useMic) {
  if (!room) return null;
  const voice = new VoiceChat(room, { useMic, fakeMic: params.get('fakemic') === '1', ctx: sfx.ctx });
  await voice.init();
  return voice;
}

function launch(session, world, voice) {
  const controller = new GameController({ renderer, input, hud, session, ...world, voice, sfx, touch });
  const clock = new FixedClock(CFG.TICK_HZ, (dt) => controller.simTick(dt));
  app = { session, controller, voice, clock };
  controller.onLeave = () => { session.close?.(); location.href = location.pathname; };   // back to the start screen
  window.DT = app;   // debug hook

  const refreshRoster = () => {
    const roster = session.roster();
    voice?.connectTo(roster.filter((p) => !p.bot).map((p) => p.id));
    for (const p of roster) session.names.set(p.id, p.name);
  };
  session.on('roster', refreshRoster);
  refreshRoster();
  setInterval(refreshRoster, 3000);   // retries voice calls that failed
  session.on('started', () => enterGame());
  session.on('lobby', () => backToLobby());
  session.on('error', (e) => { lobby.status(String(e), true); hud.message(String(e), 5); });
  session.on('lost', (text) => { controller.deathPanel.lost(`${text} Tap Leave to go back to the start.`); squad.hide(); document.exitPointerLock?.(); });

  let last = performance.now();
  const frame = (now) => {
    // Phones: draw at most fpsCap frames a second, not the screen's 60-120 (keeps them cool).
    if (QUALITY.fpsCap && now - last < 1000 / QUALITY.fpsCap - 3) { requestAnimationFrame(frame); return; }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    clock.pump();
    controller.frame(dt, clock.alpha);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Squad lobby: name tags, Ready ticks and speaking lights.
  setInterval(() => {
    if (squad.visible) squad.setMic(voice?.micState, voice?.muted);
    if (squad.visible) squad.render(session.roster() || [], controller.stage.anchors(), voice?.speaking(), session.localId, session.allReady, session.maxPlayers);
  }, 120);
}

/** The squad lobby: everyone stands on the 3D stage until the host starts. */
function showSquad(code, isHost) {
  lobby.hide();
  keepAwake();
  app.code = code;
  squad.show(code, isHost, !!touch);
  squad.setMic(app.voice?.micState, app.voice?.muted);
}

function backToLobby() {
  app.controller.enterLobby();
  input.enabled = false;
  touch?.setVisible(false);
  document.documentElement.classList.remove('ingame');
  squad.show(app.code, app.session.isHost, !!touch);
  squad.setMic(app.voice?.micState, app.voice?.muted);
}

function enterGame() {
  lobby.hide();
  squad.hide();
  app.controller.enterGame();
  input.enabled = true;
  input.lock();
  document.documentElement.classList.add('ingame');
  if (touch) {
    touch.setVisible(true);
    // Phones: go full screen and sideways when the platform allows it (Android does, iOS ignores).
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  }
}

hud.onClickPlay = () => { input.lock(); sfx.unlock(); };
canvas.addEventListener('click', () => { if (app?.controller.mode === 'game' && !input.locked) input.lock(); });

async function guarded(label, fn) {
  lobby.busy(true);
  lobby.status(label);
  try { await fn(); lobby.status(''); }
  catch (e) { console.error(e); lobby.status(e?.message || String(e), true); lobby.busy(false); }
}

lobby.on('create', (o) => guarded('Creating room…', async () => {
  const room = await Room.host();
  const seed = Math.floor(Math.random() * 1e9);
  const world = buildWorld(seed);
  const session = new HostSession({ ...world, seed, room, name: o.name, bots: Number(params.get('bots') || 0), maxZombies: QUALITY.maxZombies, maxPlayers: o.size || 4 });
  const voice = await startVoice(room, o.useMic);
  launch(session, world, voice);
  showSquad(room.code, true);
}));

lobby.on('join', (o) => guarded('Joining…', async () => {
  const room = await Room.join(o.code, (text) => lobby.status(text));
  // A failed handshake (wrong version, room full, no answer) must not leave us connected as a ghost.
  const session = await ClientSession.connect(room, o.name).catch((err) => { room.close(); throw err; });
  const world = buildWorld(session.seed);
  session.attachWorld(world.phys, world.level);
  const voice = await startVoice(room, o.useMic);
  launch(session, world, voice);
  if (session.spawn) app.controller.player.teleport(session.spawn.x, session.spawn.z);
  showSquad(room.code, false);
  if (session.phase !== 'lobby') enterGame();
}));

lobby.on('solo', (o) => guarded('Building the town…', async () => {
  const seed = Math.floor(Math.random() * 1e9);
  const world = buildWorld(seed);
  const session = new HostSession({ ...world, seed, room: null, name: o.name, bots: o.bots ?? 0, maxZombies: QUALITY.maxZombies, maxPlayers: 1 + (o.bots ?? 0) });
  launch(session, world, null);
  showSquad(null, true);
}));

squad.on('start', () => { if (app?.session.allReady) app.session.start(); });
squad.on('ready', (on) => app?.session.setReady(on));
squad.on('controls', () => editor?.show());
squad.on('mute', () => { app?.voice?.toggleMute(); squad.setMic(app?.voice?.micState, app?.voice?.muted); });
squad.on('leave', () => { app?.session.close?.(); location.href = location.pathname; });
