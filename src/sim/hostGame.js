/**
 * The host's authoritative game: players' health and down/revive/dead states, missions and the horde,
 * shots, carried and thrown objects, explosive barrels, bots, and the snapshot every peer renders from.
 */
import { CFG } from '../config.js';
import { GROUPS } from './physics.js';
import { makeRng } from './rng.js';
import { NavGraph } from './nav.js';
import { ZombieHorde } from './zombies.js';
import { PropSet } from './props.js';
import { RemoteBodies } from './remoteBodies.js';
import { Bot } from './bots.js';
import { MissionDirector } from './missions.js';
import { DoorSet } from './doors.js';
import { SurvivalSystem } from './survival.js';
import { CAPSULE_CENTER } from './localPlayer.js';
import { Throwables } from './throwables.js';

const P = CFG.PLAYER;
export const STATES = ['alive', 'down', 'dead'];

export class HostGame {
  constructor(phys, level, seed, { maxZombies = CFG.ZOMBIE.maxAlive, maxPlayers = CFG.MAX_PLAYERS } = {}) {
    this.phys = phys;
    this.maxPlayers = Math.min(CFG.MAX_PLAYERS, maxPlayers);   // solo 1, duo 2, squad 4
    this.level = level;
    this.maxZombies = maxZombies;
    this.rng = makeRng(seed ^ 0x5eed);
    phys.step();                                   // make static colliders queryable
    this.nav = new NavGraph(phys, level);
    this.zombies = new ZombieHorde(phys, this.nav, this.rng);
    this.props = new PropSet(phys, level.props, true);
    this.doors = new DoorSet(phys, level.interiors);
    this.zombies.doors = this.doors;
    this.remoteBodies = new RemoteBodies(phys, 'player', GROUPS.player, false);
    this.missions = new MissionDirector(this);
    this.survival = new SurvivalSystem(this, level.loot || []);
    this.throwables = new Throwables(phys, {
      explodeAt: (x, y, z, by) => this.explodeAt(x, y, z, by, CFG.THROW.grenade),
      burn: (x, y, z, r, dt, by) => this.#burn(x, y, z, r, dt, by),
    });
    this.players = new Map();
    this.bots = new Map();
    this.events = [];
    this.pendingBooms = [];
    this.localId = null;
    this.phase = 'lobby';                          // lobby | playing | over | won
    this.kills = 0;
    this.time = 0;
  }

  // ---- players -------------------------------------------------------------
  addPlayer(id, name, { local = false, bot = false } = {}) {
    const slot = this.#freeSlot();
    const sp = this.level.playerSpawns[slot];
    const p = { id, name, slot, x: sp.x, y: CAPSULE_CENTER, z: sp.z, yaw: 0, pitch: 0, spd: 0, e: 0, st: 0, em: 0, w: 1, rl: 0, hp: P.maxHp, state: 'alive', bleed: 0, revive: 0, kills: 0, bot, cb: null, lives: P.lives, respawnT: 0 };
    this.players.set(id, p);
    if (local) this.localId = id;
    if (bot) this.bots.set(id, new Bot(this.phys, this.rng, p));
    this.survival.addPlayer(id);
    return p;
  }

  /** A player's map marker (x, z), or null to remove it. Everyone sees everyone's marker. */
  setMark(pid, x, z) {
    if (!this.players.has(pid)) return;
    const ok = Number.isFinite(x) && Number.isFinite(z) && Math.abs(x) < 200 && Math.abs(z) < 200;
    this.events.push(ok ? { t: 'mark', pid, x: r2(x), z: r2(z) } : { t: 'mark', pid, x: null, z: null });
  }

  removePlayer(id) {
    this.events.push({ t: 'mark', pid: id, x: null, z: null });
    this.props.dropAllFor(id);
    this.players.delete(id);
    this.remoteBodies.remove(id);
    this.bots.get(id)?.dispose();
    this.bots.delete(id);
    this.survival.removePlayer(id);
  }

  #freeSlot() {
    const used = new Set([...this.players.values()].map((p) => p.slot));
    for (let i = 0; i < CFG.MAX_PLAYERS; i++) if (!used.has(i)) return i;   // slot = colour/spawn, any of 4
    return 0;
  }

  get full() { return this.players.size >= this.maxPlayers; }

  spawnOf(id) {
    const sp = this.level.playerSpawns[this.players.get(id)?.slot ?? 0];
    return { x: sp.x, z: sp.z };
  }

  /** Pose reported by a player's own browser. */
  setPose(id, pose) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.cb) { p.e = 0; return; }   // being carried: the carrier decides where you are
    Object.assign(p, { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, pitch: pose.pitch, spd: pose.spd, e: pose.e, st: pose.st || 0, em: pose.em || 0, w: pose.w ?? 1, rl: pose.rl || 0 });
    if (id !== this.localId && !p.bot) this.remoteBodies.set(id, p.x, p.y, p.z);
  }

  roster() {
    return [...this.players.values()].map((p) => ({ id: p.id, name: p.name, slot: p.slot, bot: p.bot, ready: !!(p.ready || p.bot) }));
  }

  // ---- carrying ---------------------------------------------------------------
  grab(pid, propId) {
    const p = this.players.get(pid);
    if (!p || p.state !== 'alive' || this.props.carriedBy(pid) || this.props.draggedBy(pid) || this.carriedMate(pid)) return;
    const it = this.props.items[propId];
    if (!it) return;
    const t = it.body.translation();
    if (Math.hypot(t.x - p.x, t.z - p.z) > 3.2) return;           // must be close
    if (it.def.drag ? this.props.drag(propId, pid, p) : this.props.grab(propId, pid)) this.events.push({ t: 'grab', pid, prop: propId });
  }

  toggleDoor(pid, id) {
    const p = this.players.get(pid), d = this.doors.list[id];
    if (!p || !d || p.state !== 'alive') return;
    const c = this.doors.centre(d);
    if (Math.hypot(c.x - p.x, c.z - p.z) > 2.6) return;
    if (this.doors.toggle(id)) this.events.push({ t: 'door', id, pid, open: d.state === 1 });
  }

  // ---- carrying knocked-out teammates ------------------------------------------
  /** Who pid is carrying on their shoulders, if anyone. */
  carriedMate(pid) { return [...this.players.values()].find((o) => o.cb === pid) || null; }

  /** Pick up a knocked-out teammate (fireman's carry). */
  pickUpMate(pid, targetId) {
    const p = this.players.get(pid), t = this.players.get(targetId);
    if (!p || !t || p === t || p.state !== 'alive' || t.state !== 'down' || t.cb) return;
    if (this.carriedMate(pid) || this.props.carriedBy(pid) || this.props.draggedBy(pid)) return;
    if (Math.hypot(t.x - p.x, t.z - p.z) > P.carryRange + 0.4) return;
    t.cb = pid;
    t.revive = 0;
    this.events.push({ t: 'pickup', pid, target: targetId });
  }

  /** Put the teammate down in front of you. */
  putDownMate(pid) {
    const t = this.carriedMate(pid), p = this.players.get(pid);
    if (!t) return false;
    t.cb = null;
    const x = p ? p.x - Math.sin(p.yaw) * 0.9 : t.x, z = p ? p.z - Math.cos(p.yaw) * 0.9 : t.z;
    t.x = x; t.z = z;
    const bot = this.bots.get(t.id);
    if (bot) { bot.teleport(x, z); bot.setSolid(true); }
    t.y = p ? p.y : t.y;
    this.events.push({ t: 'putdown', pid, target: t.id, x: r2(x), y: r2(t.y), z: r2(z) });
    return true;
  }

  /** Carried teammates ride on their carrier; the carry ends if either side can't continue. */
  #carries() {
    for (const t of this.players.values()) {
      if (!t.cb) continue;
      const c = this.players.get(t.cb);
      if (!c || c.state !== 'alive' || t.state !== 'down') { this.putDownMate(t.cb); t.cb = null; continue; }
      const bot = this.bots.get(t.id);
      if (bot) { bot.setSolid(false); bot.teleport(c.x, c.z); }
      t.x = c.x; t.z = c.z; t.y = c.y + 0.6; t.yaw = c.yaw;
      if (t.id !== this.localId && !t.bot) this.remoteBodies.remove(t.id);
    }
  }

  /** dir: aim direction; power 0 = just drop. */
  throwHeld(pid, dir, power = 1) {
    if (this.putDownMate(pid)) return;
    if (this.props.draggedBy(pid)) { this.props.letGo(pid); return; }
    const it = this.props.carriedBy(pid);
    if (!it) return;
    const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const sp = power ? 13 : 0;
    this.props.release(it.id, power ? { x: (dir[0] / l) * sp, y: (dir[1] / l) * sp + 3.5, z: (dir[2] / l) * sp } : { x: 0, y: 0, z: 0 }, pid);
    this.events.push({ t: 'throw', pid, prop: it.id });
  }

  // ---- match flow ----------------------------------------------------------
  /** Squad lobby: a player says they're ready (or not) for the next match. */
  setReady(pid, on) {
    const p = this.players.get(pid);
    if (!p || this.phase === 'playing') return false;
    p.ready = !!on;
    return true;
  }

  /** Everyone who isn't the host (or a bot) has pressed Ready. */
  allReady(hostId) { return [...this.players.values()].every((p) => p.bot || p.id === hostId || p.ready); }

  /** After a match: back to the squad lobby; the world is reset when the next match starts. */
  toLobby() {
    this.phase = 'lobby';
    this.zombies.clear();
    for (const p of this.players.values()) p.ready = false;
  }

  /** Scoreboard for the results screen. */
  #team() {
    return [...this.players.values()].map((p) => ({ id: p.id, name: p.name, slot: p.slot, kills: p.kills, revives: p.revives || 0, alive: p.state !== 'dead' }));
  }

  start() {
    if (this.phase !== 'lobby') { this.props.reset(); this.doors.reset(); this.pendingBooms = []; this.events.push({ t: 'reset' }); }
    this.throwables.reset();
    // Fresh loot every match (clients re-roll from the same seed).
    this.lootSeed = Math.floor(Math.random() * 1e9);
    this.survival.reset(this.lootSeed);
    this.events.push({ t: 'loot', seed: this.lootSeed });
    this.phase = 'playing';
    this.kills = 0;
    this.time = 0;
    this.zombies.clear();
    for (const p of this.players.values()) {
      Object.assign(p, { hp: P.maxHp, state: 'alive', bleed: 0, revive: 0, kills: 0, revives: 0, cb: null, reviver: null, ready: false, boost: 0, lives: P.lives, respawnT: 0 });
      this.#respawn(p);
    }
    this.events.push({ t: 'start' });
    this.missions.start();
  }

  #respawn(p) {
    const sp = this.level.playerSpawns[p.slot];
    p.x = sp.x; p.z = sp.z;
    this.bots.get(p.id)?.teleport(sp.x, sp.z);
    this.events.push({ t: 'respawn', pid: p.id, x: sp.x, z: sp.z });
  }

  /** Back in the game after a death: next to a teammate on the street if there is one, else at your start point. */
  #respawnNear(p) {
    const mate = [...this.players.values()].find((o) => o !== p && o.state === 'alive' && o.y < 2);
    if (!mate) { this.#respawn(p); return; }
    p.x = mate.x + 1.5; p.z = mate.z + 1.5;
    this.bots.get(p.id)?.teleport(p.x, p.z);
    this.events.push({ t: 'respawn', pid: p.id, x: r2(p.x), z: r2(p.z) });
  }

  /** Dead players with lives left come back after a few seconds. */
  #lives(dt) {
    for (const p of this.players.values()) {
      if (p.state !== 'dead' || p.respawnT <= 0) continue;
      p.respawnT -= dt;
      if (p.respawnT <= 0) {
        p.respawnT = 0;
        Object.assign(p, { state: 'alive', hp: P.maxHp, bleed: 0, revive: 0, cb: null, reviver: null });
        this.#respawnNear(p);
      }
    }
  }

  /** Dead teammates (out of lives) come back when a mission stage is completed. */
  respawnDead() {
    for (const p of this.players.values()) {
      if (p.state === 'dead') { Object.assign(p, { state: 'alive', hp: P.reviveHp, bleed: 0, revive: 0 }); this.#respawn(p); }
    }
  }

  win(ending) {
    this.phase = 'won';
    this.events.push({ t: 'won', kills: this.kills, time: Math.round(this.time), ending, mission: this.missions.ai + 1, team: this.#team() });
  }

  spawnZombie(type, near) {
    const sp = this.#spawnPoint(near);
    const pack = type === 'dog' ? 3 : 1;                     // dogs hunt in packs
    for (let i = 0; i < pack && (i === 0 || this.zombies.count < CFG.ZOMBIE.maxAlive); i++) {
      this.zombies.spawn(type, sp.x + this.rng.range(-2, 2), sp.z + this.rng.range(-2, 2));
    }
  }

  tick(dt) {
    if (this.phase !== 'playing') return;
    this.time += dt;
    this.missions.update(dt);
    this.#bots(dt);
    const zEvents = [];
    this.zombies.update(dt, [...this.players.values()], zEvents);
    for (const ev of zEvents) {
      if (ev.t === 'hurt') {
        const p = this.players.get(ev.pid);
        const since = this.time - (p?.zHitAt ?? -9);   // (negative after a restart: ignore)
        if (p && since >= 0 && since < CFG.ZOMBIE.hitGrace) continue;   // one bite at a time
        if (p) p.zHitAt = this.time;
        this.#hurt(ev.pid, ev.dmg, ev.dx, ev.dz, CFG.ZOMBIE.hitPush);
      }
      else this.events.push(ev);
    }
    this.doors.update(dt);
    this.props.liftNeed = this.players.size > 1 ? 2 : 1;
    for (const h of this.props.update(dt, this.players, this.zombies)) {
      const it = this.props.items[h.prop];
      if (it.def.explosive && h.speed > 6) { this.explode(h.prop, h.thrower); continue; }
      this.#damageZombie(h.zid, 30 + h.speed * 6, h.vx, h.vz, this.players.get(h.thrower), 14, `throw:${it.type}`);
    }
    this.#carries();
    this.survival.update(dt);
    this.#downedAndRevive(dt);
    this.#lives(dt);
    this.#booms(dt);
    for (const ev of this.throwables.update(dt)) this.events.push(ev);

    // Over only when nobody is standing and nobody has a life left to come back with.
    const hope = [...this.players.values()].some((p) => p.state === 'alive' || p.lives > 0 || p.respawnT > 0);
    if (!hope && this.players.size > 0) {
      this.phase = 'over';
      this.events.push({ t: 'over', mission: this.missions.ai + 1, kills: this.kills, time: Math.round(this.time), team: this.#team() });
    }
  }

  #spawnPoint(near) {
    const ps = [...this.players.values()].filter((p) => p.state !== 'dead');
    const minDist = (s) => Math.min(...ps.map((p) => Math.hypot(p.x - s.x, p.z - s.z)), 999);
    let pool = this.level.zombieSpawns.map((s) => ({ s, d: minDist(s), n: near ? Math.hypot(s.x - near.x, s.z - near.z) : 0 })).filter((o) => o.d > 26);
    if (!pool.length) pool = this.level.zombieSpawns.map((s) => ({ s, n: 0 }));
    pool.sort((a, b) => a.n - b.n);
    return this.rng.pick(pool.slice(0, near ? 4 : pool.length)).s;
  }

  #bots(dt) {
    for (const bot of this.bots.values()) {
      for (const shot of bot.update(dt, this)) {
        const p = bot.p, zb = shot.zombie;
        const o = [p.x, p.y + 0.55, p.z];
        let to = [zb.x, zb.y + (shot.head ? 0.85 : 0.35), zb.z];
        if (shot.hit) this.#damageZombie(zb.id, CFG.WEAPONS.rifle.dmg * (shot.head ? CFG.HEADSHOT : 1), zb.x - p.x, zb.z - p.z, p, 3, shot.head ? 'head' : 'shot');
        else to = [to[0] + this.rng.range(-1.5, 1.5), to[1] + this.rng.range(-0.5, 1), to[2] + this.rng.range(-1.5, 1.5)];
        this.events.push({ t: 'shot', pid: p.id, o: o.map(r2), p: to.map(r2), w: 'rifle' });
      }
    }
  }

  #hurt(pid, dmg, dx, dz, push) {
    const p = this.players.get(pid);
    if (!p) return;
    if (p.state === 'alive') {
      this.survival.onHurt(pid);
      p.hp -= dmg;
      if (p.hp <= 0) {
        p.hp = 0; p.state = 'down'; p.bleed = P.bleedout; p.revive = 0;
        this.props.dropAllFor(pid);
        this.events.push({ t: 'downed', pid });
      }
    } else if (p.state === 'down') {
      // Hits while down cost a little time (about a second each), not a big chunk of it.
      p.bleed -= Math.min(P.downHitCost * 1.5, P.downHitCost * dmg / 12);
    }
    this.events.push({ t: 'hurt', pid, dmg, dx: r2(dx), dz: r2(dz), push });
  }

  #downedAndRevive(dt) {
    for (const p of this.players.values()) {
      if (p.state !== 'down') continue;
      p.bleed -= dt;
      // Nobody left standing to help (or playing alone): don't make them wait the full minute.
      const helpers = [...this.players.values()].some((o) => o !== p && o.state === 'alive');
      if (!helpers) p.bleed = Math.min(p.bleed, P.aloneBleed);
      // Like a battlefield revive: a teammate kneels next to you holding E. Not while you're being carried.
      const helper = p.cb ? null : [...this.players.values()].find((o) => o !== p && o.state === 'alive' && o.e && !this.carriedMate(o.id) && Math.hypot(o.x - p.x, o.z - p.z) < P.reviveRange);
      p.reviver = helper?.id || null;
      p.revive = helper ? p.revive + dt : Math.max(0, p.revive - dt);
      if (p.revive >= P.reviveTime) {
        Object.assign(p, { state: 'alive', hp: P.reviveHp, bleed: 0, revive: 0 });
        helper.revives = (helper.revives || 0) + 1;
        this.events.push({ t: 'revived', pid: p.id, by: helper.id });
      } else if (p.bleed <= 0) {
        p.state = 'dead';
        p.revive = 0;
        if (p.lives > 0) { p.lives -= 1; p.respawnT = P.respawnDelay; }
        this.events.push({ t: 'died_player', pid: p.id, lives: p.lives });
      }
    }
  }

  // ---- shooting and damage --------------------------------------------------
  /** A shot reported by a player's browser: { o:[x,y,z], p:[x,y,z], w, hit:{kind,id,part}|null } */
  applyShot(pid, shot) {
    const shooter = this.players.get(pid);
    if (!shooter || shooter.state !== 'alive' || this.phase !== 'playing' || this.props.carriedBy(pid) || this.props.draggedBy(pid) || this.carriedMate(pid)) return;
    const def = CFG.WEAPONS[shot.w] || CFG.WEAPONS.pistol;
    const dx = shot.p[0] - shot.o[0], dy = shot.p[1] - shot.o[1], dz = shot.p[2] - shot.o[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    if (shot.hit?.kind === 'zombie') {
      const head = shot.hit.part === 'head';
      this.#damageZombie(shot.hit.id, def.dmg * (head ? CFG.HEADSHOT : 1), dx, dz, shooter, head ? 5 : 3, head ? 'head' : 'shot');
    } else if (shot.hit?.kind === 'prop') {
      const it = this.props.items[shot.hit.id];
      if (it?.alive && it.def.explosive && !it.carrier) this.explode(shot.hit.id, pid);
      else this.props.impulse(shot.hit.id, (dx / len) * 6, (dy / len) * 6 + 1, (dz / len) * 6, { x: shot.p[0], y: shot.p[1], z: shot.p[2] });
    }
    this.events.push({ t: 'shot', pid, o: shot.o, p: shot.p, w: shot.w });
  }

  #damageZombie(id, dmg, dx, dz, shooter, force, how) {
    const l = Math.hypot(dx, dz) || 1;
    const died = this.zombies.damage(id, dmg, dx / l, dz / l, force);
    if (died) {
      died.by = shooter?.id || null;
      died.how = how;
      this.events.push(died);
      this.kills += 1;
      if (shooter) shooter.kills += 1;
    } else {
      this.events.push({ t: 'zhit', id });
    }
  }

  /** A melee hit from the survival system (bat, crowbar, fists…). */
  meleeHit(pid, zid, dmg) {
    const p = this.players.get(pid), z = this.zombies.list.get(zid);
    if (!p || !z) return;
    this.#damageZombie(zid, dmg, z.x - p.x, z.z - p.z, p, 6, 'melee');
  }

  /** A thrown grenade (or anything) goes off at a point. */
  throwItem(pid, kind, from, vel) {
    const p = this.players.get(pid);
    if (!p || p.state !== 'alive' || Math.hypot(from.x - p.x, from.z - p.z) > 2) return false;
    const s = Math.hypot(vel.x, vel.y, vel.z);
    const k = s > CFG.THROW.speed * 1.05 ? (CFG.THROW.speed / s) : 1;       // no super-throws
    this.throwables.launch(kind, pid, from, { x: vel.x * k, y: vel.y * k, z: vel.z * k });
    this.events.push({ t: 'thrown', pid, kind });
    return true;
  }

  explode(propId, byPid) {
    const it = this.props.items[propId];
    if (!it?.alive) return;
    const t = it.body.translation();
    this.props.remove(propId);
    this.explodeAt(t.x, t.y, t.z, byPid, CFG.BARREL, propId);
  }

  /** Blast at a point: zombies, props (chain reactions) and players nearby. B: radius / damage / impulse. */
  explodeAt(x, y, z, byPid, B = CFG.BARREL, propId = null) {
    const t = { x, y, z };
    this.missions.onBlast(x, z);                 // e.g. blowing the south barricade
    for (const zb of this.zombies.near(t.x, t.z, B.radius)) {
      const d = Math.hypot(zb.x - t.x, zb.z - t.z);
      this.#damageZombie(zb.id, B.damage * (1 - d / B.radius) + 20, zb.x - t.x, zb.z - t.z, this.players.get(byPid), 14, 'boom');
    }
    for (const other of this.props.near(t.x, t.y, t.z, B.radius)) {
      if (other.locked || other.carrier) continue;
      const o = other.body.translation();
      const dx = o.x - t.x, dy = o.y - t.y, dz = o.z - t.z, d = Math.hypot(dx, dy, dz) || 1;
      const k = B.impulse * 25 * (1 - d / B.radius) * (other.def.mass / 25);
      if (other.def.explosive) this.pendingBooms.push({ id: other.id, t: 0.18, by: byPid });
      else other.body.applyImpulse({ x: (dx / d) * k, y: k * 0.9, z: (dz / d) * k }, true);
    }
    for (const p of this.players.values()) {
      const d = Math.hypot(p.x - t.x, p.z - t.z);
      if (d < B.radius) this.#hurt(p.id, B.playerDamage * (1 - d / B.radius) * (p.st === 2 ? 0.5 : 1), p.x - t.x, p.z - t.z, 14);
    }
    this.events.push({ t: 'boom', x: r2(t.x), y: r2(t.y), z: r2(t.z), prop: propId, r: B.radius });
  }

  /** Molotov fire: burns zombies hard, players a little (standing in it hurts). */
  #burn(x, y, z, r, dt, byPid) {
    const F = CFG.THROW;
    for (const zb of this.zombies.near(x, z, r)) {
      if (Math.abs(zb.y - y) > 2.2) continue;
      this.#damageZombie(zb.id, F.fireDps * dt, 0, 0, this.players.get(byPid), 0, 'fire');
    }
    for (const p of this.players.values()) {
      if (p.state !== 'alive' || Math.hypot(p.x - x, p.z - z) > r || Math.abs(p.y - y) > 2.2) continue;
      this.#hurt(p.id, F.firePlayerDps * dt, 0, 0, 0);
    }
  }

  #booms(dt) {
    for (const b of [...this.pendingBooms]) {
      b.t -= dt;
      if (b.t <= 0) { this.pendingBooms.splice(this.pendingBooms.indexOf(b), 1); this.explode(b.id, b.by); }
    }
  }

  // ---- output ---------------------------------------------------------------
  takeEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  gameInfo() {
    return { ph: this.phase, k: this.kills, left: this.zombies.count, ms: this.missions.snapshot(), dr: this.doors.snapshot() };
  }

  snapshot(fullProps) {
    return {
      g: this.gameInfo(),
      pl: [...this.players.values()].map((p) => [p.id, p.slot, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), r2(p.spd), Math.round(p.hp), STATES.indexOf(p.state), r2(p.revive / P.reviveTime), Math.ceil(p.bleed), p.kills, p.st, p.em, p.e, p.cb || '', p.reviver || '', r2(this.survival.actPct(p.id)), p.w ?? 1, r2(p.rl || 0), Math.round(p.boost || 0), p.lives ?? 0, Math.ceil(p.respawnT || 0)]),
      z: this.zombies.snapshot(),
      pr: this.props.snapshot(fullProps),
      lt: this.survival.lootSnapshot(fullProps),
      th: this.throwables.snapshot(),
    };
  }
}

const r2 = (v) => Math.round(v * 100) / 100;
