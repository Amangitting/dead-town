/**
 * Host-side survival rules: everyone's backpack, the loot lying around town, and timed actions
 * (bandaging, eating, boarding up a door, sawing furniture into planks). Kept out of HostGame so each
 * part has one job; HostGame calls request() for player actions and update() every tick.
 *
 * Who owns what: backpacks, loot, healing and world changes live here on the host. Ammo goes
 * straight to the owner's own gun (an 'ammo' event), because each player's browser tracks its ammo.
 */
import { CFG } from '../config.js';
import { ITEMS, TOOLBOX } from './items.js';
import { Inventory } from './inventory.js';
import { LootSet } from './loot.js';
import { feetOf } from './nav.js';

const P = CFG.PLAYER;
const REACH = 2.0;             // how close loot, doors and furniture must be
const MOVE_CANCEL = 0.8;       // walking this far away cancels what you are doing
const BOOST = CFG.BOOST;
const MELEE = { range: 2.2, cone: 0.5, cooldown: 0.55 };
const SAWABLE = new Set(['chair', 'table', 'shelf', 'sofa', 'bed', 'wardrobe', 'crate', 'smallcrate']);

/** What each tool action needs and how long it takes. */
export const TOOL_ACTIONS = {
  board: { needs: [['hammer', 1, true], ['planks', 1], ['nails', 2]], time: 4, label: 'Boarding up the door' },
  unboard: { needs: [['crowbar', 1, true]], time: 2.5, label: 'Prying the planks off' },
  repair: { needs: [['screwdriver', 1, true], ['tape', 1]], time: 5, label: 'Re-hanging the door' },
  saw: { needs: [['saw', 1, true]], time: 4, label: 'Sawing it into planks' },
};

export class SurvivalSystem {
  /** game: the HostGame (players, doors, props, zombies, events). */
  constructor(game, levelLoot) {
    this.game = game;
    this.loot = new LootSet(levelLoot);
    this.inv = new Map();       // pid -> Inventory
    this.acts = new Map();      // pid -> { kind, t, total, x, z, label, data }
    this.versions = new Map();  // pid -> number, bumped when that backpack changes
    this.meleeT = new Map();
    this.sentLoot = -1;
  }

  addPlayer(pid) { this.inv.set(pid, new Inventory()); this.#dirty(pid); }
  removePlayer(pid) { this.meleeT.delete(pid); this.inv.delete(pid); this.acts.delete(pid); this.versions.delete(pid); }

  /** New match: empty backpacks, fresh loot (re-rolled from lootSeed). */
  reset(lootSeed) {
    this.loot.reset(lootSeed);
    for (const [pid, inv] of this.inv) { inv.clear(); this.#dirty(pid); }
    this.acts.clear();
    this.sentLoot = -1;
  }

  version(pid) { return this.versions.get(pid) || 0; }
  inventoryOf(pid) { return this.inv.get(pid) || null; }
  /** 0..1 progress of what a player is doing (for their ring), or 0. */
  actPct(pid) { const a = this.acts.get(pid); return a ? Math.min(1, a.t / a.total) : 0; }
  /** Holding a wrench makes switches, valves and consoles go faster. */
  holdBonus(pid) { return this.inv.get(pid)?.has('wrench') ? 1.6 : 1; }

  /** Loot for the snapshot only when it changed (or when a full snapshot is due). */
  lootSnapshot(full) {
    if (!full && this.loot.version === this.sentLoot) return undefined;
    this.sentLoot = this.loot.version;
    return this.loot.snapshot();
  }

  /** A player was hurt: whatever they were doing stops (like being shot while bandaging). */
  onHurt(pid) { if (this.acts.delete(pid)) this.game.events.push({ t: 'actstop', pid, why: 'hurt' }); }

  /** msg: { a: 'take'|'use'|'drop'|'tool'|'melee'|'cancel', ... } from a player. */
  request(pid, msg) {
    const p = this.game.players.get(pid), inv = this.inv.get(pid);
    if (!p || !inv || p.state !== 'alive' || p.cb || this.game.phase !== 'playing') return;
    switch (msg?.a) {
      case 'take': this.#take(p, inv, msg.id); break;
      case 'use': this.#use(p, inv, msg.type); break;
      case 'drop': this.#drop(p, inv, msg.type, msg.n); break;
      case 'tool': this.#tool(p, inv, msg.kind, msg.id); break;
      case 'melee': this.#melee(p, inv); break;
      case 'throw': this.#throw(p, inv, msg); break;
      case 'cancel': this.acts.delete(pid); break;
      default: break;
    }
  }

  update(dt) {
    for (const [pid, a] of this.acts) {
      const p = this.game.players.get(pid);
      if (!p || p.state !== 'alive' || p.cb || (!a.walk && Math.hypot(p.x - a.x, p.z - a.z) > MOVE_CANCEL)) {
        this.acts.delete(pid);
        this.game.events.push({ t: 'actstop', pid, why: 'moved' });
        continue;
      }
      a.t += dt;
      if (a.t >= a.total) { this.acts.delete(pid); a.done(); }
    }
    for (const [pid, t] of this.meleeT) this.meleeT.set(pid, Math.max(0, t - dt));
    for (const p of this.game.players.values()) this.#boostTick(p, dt);
  }

  /** PUBG-style boost: drains over ~3 minutes and heals slowly meanwhile (faster when the bar is high). */
  #boostTick(p, dt) {
    if (!(p.boost > 0)) return;
    if (p.state !== 'alive') { p.boost = 0; return; }
    p.boost = Math.max(0, p.boost - dt * BOOST.drain);
    const rate = p.boost >= 60 ? BOOST.healHigh : p.boost >= 20 ? BOOST.healMid : BOOST.healLow;
    p.hp = Math.min(P.maxHp, p.hp + rate * dt);
  }

  // ---- picking things up and dropping them -----------------------------------------------
  #take(p, inv, id) {
    const l = this.loot.get(id);
    if (!l || l.taken || Math.hypot(l.x - p.x, l.z - p.z) > REACH || Math.abs(l.y - feetOf(p.y)) > 1.4) return;
    const def = ITEMS[l.type];
    if (def.kind === 'ammo') {                       // straight into the owner's gun
      this.loot.take(id);
      this.game.events.push({ t: 'ammo', pid: p.id, rounds: def.rounds * l.count });
      return;
    }
    const got = inv.add(l.type, l.count);
    if (!got) { this.game.events.push({ t: 'bagfull', pid: p.id, type: l.type }); return; }
    this.loot.take(id);
    if (got < l.count) this.loot.drop(l.type, l.count - got, l.x, l.y, l.z);   // the rest stays on the floor
    this.#dirty(p.id);
    this.game.events.push({ t: 'looted', pid: p.id, type: l.type, n: got });
  }

  #drop(p, inv, type, n = 1) {
    if (!ITEMS[type] || !inv.remove(type, Math.max(1, Math.min(n || 1, inv.count(type))))) return;
    this.loot.drop(type, n || 1, p.x - Math.sin(p.yaw) * 0.6, feetOf(p.y), p.z - Math.cos(p.yaw) * 0.6);
    this.#dirty(p.id);
  }

  // ---- using items: healing, food, opening a toolbox ---------------------------------------
  #use(p, inv, type) {
    const def = ITEMS[type];
    if (!def || !inv.has(type) || this.acts.has(p.id)) return;
    if (def.kind === 'box') {
      inv.remove(type);
      for (const [t, n] of TOOLBOX) if (!inv.add(t, n)) this.loot.drop(t, n, p.x, feetOf(p.y), p.z);
      this.#dirty(p.id);
      this.game.events.push({ t: 'opened', pid: p.id, type });
      return;
    }
    if (def.boost) {
      if ((p.boost || 0) >= 99) { this.game.events.push({ t: 'cantheal', pid: p.id, type, boost: true }); return; }
      this.#start(p, `use:${type}`, def.time, `Using ${def.name}`, () => {
        if (!inv.remove(type)) return;
        p.boost = Math.min(100, (p.boost || 0) + def.boost);
        this.#dirty(p.id);
        this.game.events.push({ t: 'boosted', pid: p.id, type, boost: Math.round(p.boost) });
      }, def.walk);
      return;
    }
    if (!def.heal) return;
    if (p.hp >= Math.min(P.maxHp, def.cap)) { this.game.events.push({ t: 'cantheal', pid: p.id, type }); return; }
    this.#start(p, `use:${type}`, def.time, `Using ${def.name}`, () => {
      if (!inv.remove(type)) return;
      p.hp = Math.max(p.hp, Math.min(def.cap, p.hp + def.heal));
      this.#dirty(p.id);
      this.game.events.push({ t: 'healed', pid: p.id, type, hp: Math.round(p.hp) });
    }, def.walk);
  }

  // ---- tools ---------------------------------------------------------------------------------
  /** Whether pid's backpack has everything a tool action needs. */
  canDo(inv, kind) { return TOOL_ACTIONS[kind]?.needs.every(([t, n]) => inv.has(t, n)); }

  #tool(p, inv, kind, id) {
    const spec = TOOL_ACTIONS[kind];
    if (!spec || !this.canDo(inv, kind) || this.acts.has(p.id)) return;
    const g = this.game;
    let ok, finish;
    if (kind === 'saw') {
      const it = g.props.items[id];
      if (!it?.alive || !SAWABLE.has(it.type) || it.carrier || it.draggers.size || it.def.mission) return;
      const t = it.body.translation();
      ok = Math.hypot(t.x - p.x, t.z - p.z) < REACH + 0.8;
      finish = () => {
        if (!it.alive) return;
        const at = it.body.translation(), planks = it.def.mass > 40 ? 3 : 2;
        g.props.remove(id);
        this.loot.drop('planks', planks, at.x, feetOf(p.y), at.z);
        g.events.push({ t: 'cut', pid: p.id, prop: id, planks });
      };
    } else {
      const d = g.doors.list[id];
      if (!d) return;
      const c = g.doors.centre(d);
      ok = Math.hypot(c.x - p.x, c.z - p.z) < REACH + 0.4 && Math.abs(d.y - feetOf(p.y)) < 1.4
        && ((kind === 'board' && d.state === 0) || (kind === 'unboard' && d.state === 3) || (kind === 'repair' && d.state === 2));
      finish = () => {
        const done = kind === 'board' ? g.doors.board(id) : kind === 'unboard' ? g.doors.unboard(id) : g.doors.repair(id);
        if (!done) return;
        for (const [t, n, keep] of spec.needs) if (!keep) inv.remove(t, n);
        if (kind === 'unboard') inv.add('planks', 1) || this.loot.drop('planks', 1, p.x, feetOf(p.y), p.z);
        this.#dirty(p.id);
        g.events.push({ t: kind === 'board' ? 'boarded' : kind === 'unboard' ? 'unboarded' : 'repaired', pid: p.id, door: id });
      };
    }
    if (ok) this.#start(p, `${kind}:${id}`, spec.time, spec.label, finish);
  }

  /** Swing your best melee item (bat, crowbar, hammer… or fists) at a zombie in front of you. */
  #melee(p, inv) {
    if (this.meleeT.get(p.id) > 0) return;
    this.meleeT.set(p.id, MELEE.cooldown);
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    let best = null, bd = MELEE.range;
    for (const z of this.game.zombies.list.values()) {
      const dx = z.x - p.x, dz = z.z - p.z, d = Math.hypot(dx, dz);
      if (d > bd || Math.abs(z.y - p.y) > 1.5 || (dx * fx + dz * fz) / (d || 1) < MELEE.cone) continue;
      bd = d; best = z;
    }
    this.game.events.push({ t: 'swing', pid: p.id, hit: !!best });
    if (best) this.game.meleeHit(p.id, best.id, inv.meleeDamage());
  }

  /** walk: you may keep walking (slowly) while it runs, like bandaging or drinking in PUBG. */
  /** Throw a grenade / molotov from the backpack: msg { type, o: [x, y, z], v: [vx, vy, vz] }. */
  #throw(p, inv, msg) {
    const def = ITEMS[msg.type];
    if (def?.kind !== 'throw' || !inv.has(msg.type) || !Array.isArray(msg.o) || !Array.isArray(msg.v)) return;
    const n = (a) => a.length === 3 && a.every((x) => Number.isFinite(x));
    if (!n(msg.o) || !n(msg.v)) return;
    const [ox, oy, oz] = msg.o, [vx, vy, vz] = msg.v;
    if (!this.game.throwItem(p.id, msg.type, { x: ox, y: oy, z: oz }, { x: vx, y: vy, z: vz })) return;
    inv.remove(msg.type);
    this.#dirty(p.id);
  }

  #start(p, kind, total, label, done, walk = false) {
    this.acts.set(p.id, { kind, t: 0, total, x: p.x, z: p.z, label, done, walk });
    this.game.events.push({ t: 'actstart', pid: p.id, kind, label, time: total });
  }

  #dirty(pid) { this.versions.set(pid, this.version(pid) + 1); }
}
