/**
 * Client side: sends this player's pose and shots to the host, receives snapshots and events,
 * and keeps kinematic mirrors of zombies, props and other players in the local physics world.
 */
import { CFG } from '../config.js';
import { Emitter } from '../core/emitter.js';
import { GROUPS } from '../sim/physics.js';
import { PropSet } from '../sim/props.js';
import { DoorSet } from '../sim/doors.js';
import { LootSet } from '../sim/loot.js';
import { RemoteBodies } from '../sim/remoteBodies.js';
import { SnapshotBuffer } from './snapshotBuffer.js';

const HOST_SILENT_MS = 20000;      // no message from the host for this long = connection lost

export class ClientSession extends Emitter {
  /** Call ClientSession.connect() rather than the constructor. */
  constructor(room) {
    super();
    this.isHost = false;
    this.room = room;
    this.localId = room.myId;
    this.buffer = new SnapshotBuffer();
    this.events = [];
    this.rosterList = [];
    this.names = new Map();
    this.poseT = 0;
    this.pendingPose = null;
    this.phys = null;
  }

  /** Says hello and resolves with { seed, phase } once the host welcomes us. */
  static connect(room, name) {
    const s = new ClientSession(room);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The host did not answer.')), 10000);
      room.on('message', (_from, msg) => {
        if (msg?.t === 'welcome') {
          clearTimeout(timer);
          if ((msg.build ?? 0) !== CFG.BUILD) { reject(new Error((msg.build ?? 0) > CFG.BUILD ? 'Your game is out of date. Refresh this page (pull down or press F5), then join again.' : 'The host has an older version of the game. Ask them to refresh their page and create the room again.')); return; }
          s.seed = msg.seed; s.lootSeed = msg.lootSeed; s.phase = msg.phase; s.spawn = msg.spawn; resolve(s);
        }
        else if (msg?.t === 'full') { clearTimeout(timer); reject(new Error(`That room is full (${msg.max || 4} players).`)); }
        s.heardAt = performance.now();
        s.#onMessage(msg);
      });
      room.on('closed', () => s.#lose('The host left the game.'));
      room.on('error', (e) => s.emit('error', e));
      room.sendToHost({ t: 'hello', name });
    });
  }

  /** Called once the town has been built from the host's seed. */
  attachWorld(phys, level) {
    this.phys = phys;
    this.props = new PropSet(phys, level.props, false);
    this.doors = new DoorSet(phys, level.interiors);
    this.loot = new LootSet(level.loot || []);
    if (this.lootSeed != null) this.loot.reset(this.lootSeed);   // joined mid-match: same loot as everyone
    this.inv = null;
    this.zombieMirrors = new RemoteBodies(phys, 'zombie', GROUPS.zombie, true);
    this.playerMirrors = new RemoteBodies(phys, 'player', GROUPS.player, false);
  }

  #onMessage(msg) {
    switch (msg?.t) {
      case 'roster':
        this.rosterList = msg.r;
        this.maxPlayers = msg.max || CFG.MAX_PLAYERS;
        for (const p of msg.r) this.names.set(p.id, p.name);
        this.emit('roster', msg.r);
        break;
      case 'begin': this.phase = 'playing'; this.emit('started'); break;
      case 'lobby': this.phase = 'lobby'; this.emit('lobby'); break;
      case 'inv': this.inv = msg.i; break;
      case 'pong': if (Number.isFinite(msg.c)) { const rtt = performance.now() - msg.c; this.ping = this.ping ? this.ping * 0.7 + rtt * 0.3 : rtt; } break;
      case 'snap':
        if (!this.phys) return;
        this.buffer.push(msg.s);
        this.props.apply(msg.s.pr, this.localId);
        this.doors.apply(msg.s.g?.dr);
        if (msg.s.lt) this.loot.apply(msg.s.lt);
        this.thrown = msg.s.th || [];
        if (msg.ev?.length) this.events.push(...msg.ev);
        break;
      default: break;
    }
  }

  roster() { return this.rosterList; }

  sendPose(pose) { this.pendingPose = pose; }
  sendShot(shot) { this.room.sendToHost({ t: 'shot', s: shot }); }
  sendGrab(propId) { this.room.sendToHost({ t: 'grab', id: propId }); }
  sendThrow(dir, power) { this.room.sendToHost({ t: 'throw', d: dir, pw: power }); }
  sendDoor(id) { this.room.sendToHost({ t: 'door', id }); }
  sendMark(x, z) { this.room.sendToHost({ t: 'mark', x, z }); }
  sendPickUp(id) { this.room.sendToHost({ t: 'pickup', id }); }
  sendAct(msg) { this.room.sendToHost({ t: 'act', ...msg }); }
  inventory() { return this.inv; }
  get doorSet() { return this.doors; }
  get propSet() { return this.props; }

  tick(dt) {
    // The host's phone can die without closing the connection: give up after 20 s of silence.
    if (!this.isLost && performance.now() - (this.heardAt ?? performance.now()) > HOST_SILENT_MS) this.#lose('Lost connection to the host.');
    this.pingT = (this.pingT || 0) + dt;
    if (this.pingT >= 2) { this.pingT = 0; this.room.sendToHost({ t: 'ping', c: performance.now() }); }   // round trip, for the HUD
    this.poseT += dt;
    if (this.poseT >= 1 / CFG.NET_HZ && this.pendingPose) {
      this.poseT = 0;
      this.room.sendToHost({ t: 'pose', p: this.pendingPose });
    }
  }

  takeEvents() {
    const e = this.events;
    this.events = [];
    for (const ev of e) {
      if (ev.t === 'boom' && ev.prop != null) this.props.remove(ev.prop);
      if (ev.t === 'reset') { this.props.reset(); this.doors.reset(); this.loot.reset(); }
      if (ev.t === 'loot') this.loot.reset(ev.seed);
      if (ev.t === 'cut' && ev.prop != null) this.props.remove(ev.prop);
    }
    return e;
  }

  view() { return { ...this.buffer.sample(), thrown: this.thrown || [] }; }

  /** Move the kinematic mirrors to where this player currently sees everything. */
  syncMirrors(view, dt) {
    this.doors.update(dt);
    for (const zb of view.zombies) this.zombieMirrors.set(zb.id, zb.x, zb.y, zb.z, CFG.ZOMBIE_TYPES[zb.type]?.scale ?? 1);
    this.zombieMirrors.sweep();
    for (const p of view.players) if (p.id !== this.localId && p.state !== 'dead' && !p.cb) this.playerMirrors.set(p.id, p.x, p.y, p.z);
    this.playerMirrors.sweep();
  }

  start() {}
  restart() {}
  toLobby() {}
  setReady(on) { this.room.sendToHost({ t: 'ready', on: !!on }); }
  get allReady() { return false; }
  close() { this.room.close(); }

  #lose(text) {
    if (this.isLost) return;
    this.isLost = true;
    this.emit('lost', text);
    this.room.close();
  }
}
