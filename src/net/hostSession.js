/**
 * Host side: runs the authoritative HostGame, admits players from the Room,
 * applies their poses and shots, and broadcasts snapshots + events at NET_HZ.
 * Also works with no Room at all (solo practice with bots).
 */
import { CFG } from '../config.js';
import { Emitter } from '../core/emitter.js';
import { HostGame } from '../sim/hostGame.js';
import { playerView, zombieView } from './rows.js';

const SILENT_MS = 25000;           // no message for this long = gone (phones pause in the background)

export class HostSession extends Emitter {
  constructor({ phys, level, seed, room, name, bots = 0, maxZombies, maxPlayers = CFG.MAX_PLAYERS }) {
    super();
    this.isHost = true;
    this.phys = phys;
    this.seed = seed;
    this.room = room;
    this.game = new HostGame(phys, level, seed, { maxZombies, maxPlayers });
    this.props = this.game.props;
    this.doors = this.game.doors;
    this.localId = room ? room.myId : 'me';
    this.names = new Map();
    this.#admit(this.localId, name, { local: true });
    for (let i = 0; i < bots; i++) this.#admit(`bot${i + 1}`, `Bot ${i + 1}`, { bot: true });
    this.localEvents = [];
    this.netEvents = [];
    this.netT = 0;
    this.fullPropsT = 0;
    if (room) this.#wireRoom(room);
  }

  #admit(id, name, opts) {
    this.game.addPlayer(id, name, opts);
    this.names.set(id, name);
  }

  #wireRoom(room) {
    this.heard = new Map();          // peer id -> last time we got anything from them
    room.on('join', (id) => this.heard.set(id, performance.now()));
    room.on('message', (from, msg) => { this.heard.set(from, performance.now()); this.#onMessage(from, msg); });
    room.on('leave', (id) => {
      this.game.removePlayer(id);
      this.names.delete(id);
      this.sentInv?.delete(id);
      this.heard?.delete(id);
      this.#broadcastRoster();
    });
    room.on('error', (e) => this.emit('error', e));
  }

  #onMessage(from, msg) {
    switch (msg?.t) {
      case 'hello':
        if (this.game.players.has(from)) return;
        if (this.game.full) { this.room.send(from, { t: 'full', max: this.game.maxPlayers }); setTimeout(() => this.room.kick(from), 300); return; }
        this.#admit(from, String(msg.name || 'Survivor').slice(0, 14), {});
        this.room.send(from, { t: 'welcome', id: from, seed: this.seed, lootSeed: this.game.lootSeed ?? null, build: CFG.BUILD, phase: this.game.phase, spawn: this.game.spawnOf(from) });
        this.#broadcastRoster();
        this.room.send(from, { t: 'snap', s: this.game.snapshot(true), ev: [] });
        break;
      case 'pose': this.game.setPose(from, msg.p); break;
      case 'shot': this.game.applyShot(from, msg.s); break;
      case 'grab': this.game.grab(from, msg.id); break;
      case 'pickup': this.game.pickUpMate(from, msg.id); break;
      case 'act': this.game.survival.request(from, msg); break;
      case 'ready': if (this.game.setReady(from, msg.on)) this.#broadcastRoster(); break;
      case 'door': this.game.toggleDoor(from, msg.id); break;
      case 'mark': this.game.setMark(from, msg.x, msg.z); break;
      case 'ping': this.room.send(from, { t: 'pong', c: msg.c }); break;
      case 'throw': this.game.throwHeld(from, msg.d, msg.pw); break;
      default: break;
    }
  }

  #broadcastRoster() {
    const roster = this.roster();
    this.room?.broadcast({ t: 'roster', r: roster, max: this.game.maxPlayers });
    this.emit('roster', roster);
  }

  roster() { return this.game.roster(); }
  get maxPlayers() { return this.game.maxPlayers; }

  start() {
    this.game.start();
    this.room?.broadcast({ t: 'begin' });
    this.emit('started');
  }

  restart() { this.start(); }

  /** Lobby: my own Ready (the host doesn't need one, but it is harmless). */
  setReady(on) { if (this.game.setReady(this.localId, on)) this.#broadcastRoster(); }
  get allReady() { return this.game.allReady(this.localId); }
  get phase() { return this.game.phase; }

  /** Results screen → everyone back to the squad lobby. */
  toLobby() {
    this.game.toLobby();
    this.room?.broadcast({ t: 'lobby' });
    this.#broadcastRoster();
    this.emit('lobby');
  }

  // ---- called by the game loop ----------------------------------------------
  sendPose(pose) { this.game.setPose(this.localId, pose); }
  sendShot(shot) { this.game.applyShot(this.localId, shot); }
  sendGrab(propId) { this.game.grab(this.localId, propId); }
  sendDoor(id) { this.game.toggleDoor(this.localId, id); }
  sendMark(x, z) { this.game.setMark(this.localId, x, z); }
  sendPickUp(id) { this.game.pickUpMate(this.localId, id); }
  sendAct(msg) { this.game.survival.request(this.localId, msg); }
  /** My backpack: { s: slots, i: [[type, count]…] }. */
  inventory() { return this.game.survival.inventoryOf(this.localId)?.toJSON() || null; }
  get loot() { return this.game.survival.loot; }
  get doorSet() { return this.game.doors; }
  get propSet() { return this.game.props; }
  sendThrow(dir, power) { this.game.throwHeld(this.localId, dir, power); }

  tick(dt) {
    this.#dropSilent(dt);
    this.game.tick(dt);
    const ev = this.game.takeEvents();
    this.localEvents.push(...ev);
    this.netEvents.push(...ev);
    this.netT += dt;
    if (this.netT >= 1 / CFG.NET_HZ) {
      this.netT = 0;
      this.fullPropsT += 1 / CFG.NET_HZ;
      const full = this.fullPropsT > 2;
      if (full) this.fullPropsT = 0;
      if (this.room?.conns.size) this.room.broadcast({ t: 'snap', s: this.game.snapshot(full), ev: this.netEvents });
      this.netEvents = [];
      this.#sendBackpacks();
    }
  }

  /** Each friend gets only their own backpack, and only when it changed. */
  #sendBackpacks() {
    if (!this.room?.conns.size) return;
    this.sentInv ??= new Map();
    for (const id of this.room.conns.keys()) {
      const v = this.game.survival.version(id);
      if (this.sentInv.get(id) === v) continue;
      const inv = this.game.survival.inventoryOf(id);
      if (!inv) continue;
      this.sentInv.set(id, v);
      this.room.send(id, { t: 'inv', i: inv.toJSON() });
    }
  }

  takeEvents() {
    const e = this.localEvents;
    this.localEvents = [];
    return e;
  }

  /** Current world for rendering: { players, zombies, game } in the shared view shape. */
  view() {
    const g = this.game;
    return {
      players: [...g.players.values()].map((p) => ({ ...playerView(p), act: g.survival.actPct(p.id) })),
      zombies: [...g.zombies.list.values()].map(zombieView),
      game: g.gameInfo(),
      thrown: g.throwables.snapshot(),
    };
  }

  /** Every tick on clients mirrors are updated; on the host the real bodies already exist. */
  syncMirrors() {}

  close() { this.room?.close(); }

  /** Players whose phone died or lost signal never say goodbye: drop anyone silent for 25 s. */
  #dropSilent(dt) {
    this.silentT = (this.silentT || 0) + dt;
    if (!this.room || this.silentT < 1) return;
    this.silentT = 0;
    const now = performance.now();
    for (const id of [...this.room.conns.keys()]) {
      if (now - (this.heard.get(id) ?? now) > SILENT_MS) this.room.drop(id);
    }
  }
}
