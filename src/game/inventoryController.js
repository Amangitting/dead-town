/**
 * The local player's backpack logic: what's in it, which loot is in reach, which tool job is possible
 * right here, and sending those requests to the host. No drawing: the views render what this decides.
 */
import { ITEMS } from '../sim/items.js';
import { TOOL_ACTIONS } from '../sim/survival.js';

const LOOT_REACH = 1.7;
const SAWABLE = new Set(['chair', 'table', 'shelf', 'sofa', 'bed', 'wardrobe', 'crate', 'smallcrate']);
// Best healing item for how hurt you are (first one you have that still helps).
const HEAL_ORDER = [['medkit', 40], ['painkillers', 75], ['bandage', 75], ['beans', 95], ['energy', 95], ['water', 95]];

export class InventoryController {
  constructor(session) {
    this.session = session;
    this.cache = { key: null, list: [], slots: 8, used: 0, map: new Map() };
  }

  /** { list: [{ type, def, count }], slots, used, map: type -> count } (rebuilt only when it changes). */
  state() {
    const raw = this.session.inventory?.() || { s: 8, i: [] };
    const key = JSON.stringify(raw);
    if (key === this.cache.key) return this.cache;
    const map = new Map(raw.i);
    const list = raw.i.map(([type, count]) => ({ type, count: Math.max(0, Number(count) || 0), def: ITEMS[type] })).filter((x) => x.def)
      .sort((a, b) => kindRank(a.def) - kindRank(b.def));
    const used = list.reduce((n, x) => n + Math.ceil(x.count / x.def.stack), 0);
    this.cache = { key, list, slots: raw.s, used, map };
    return this.cache;
  }

  has(type, n = 1) { return (this.state().map.get(type) || 0) >= n; }

  /** Loot within reach of my feet, or null. */
  lootNear(pos, feetY) { return this.session.loot?.nearest(pos.x, feetY, pos.z, LOOT_REACH) || null; }

  take(loot) { this.session.sendAct({ a: 'take', id: loot.id }); }
  use(type) { this.session.sendAct({ a: 'use', type }); }
  drop(type, n = 1) { this.session.sendAct({ a: 'drop', type, n }); }
  melee() { this.session.sendAct({ a: 'melee' }); }
  cancel() { this.session.sendAct({ a: 'cancel' }); }

  /** The best thing to heal with right now, or null (with why, for a message). */
  bestHeal(hp) {
    for (const [type, below] of HEAL_ORDER) if (hp < below && this.has(type)) return { type };
    if (hp >= 95) return { why: 'You are already healthy' };
    return { why: 'Nothing to heal with. Look for bandages and med kits in houses.' };
  }

  /**
   * The tool job possible here: { kind, id, label, icon } or null. Also returns { need } hints when
   * something could be done but a tool or material is missing.
   */
  toolJob(pos, feetY, yaw) {
    const doors = this.session.doorSet, props = this.session.propSet;
    const d = doors?.nearest(pos.x, feetY + 0.9, pos.z, 2.2, true);
    if (d) {
      if (d.state === 0) return this.#job('board', d.id, '🔨', 'board up this door');
      if (d.state === 3) return this.#job('unboard', d.id, '⛏️', 'pry the planks off');
      if (d.state === 2) return this.#job('repair', d.id, '🪛', 're-hang this door');
    }
    if (props && this.has('saw')) {
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      let best = null, bd = 2.4;
      for (const it of props.items) {
        if (!it.alive || !SAWABLE.has(it.type) || it.carrier || it.draggers?.size) continue;
        const t = it.body.translation();
        const dx = t.x - pos.x, dz = t.z - pos.z, dist = Math.hypot(dx, dz);
        if (dist < bd && Math.abs(t.y - feetY) < 1.6 && (dx * fx + dz * fz) / (dist || 1) > 0.2) { bd = dist; best = it; }
      }
      if (best) return { kind: 'saw', id: best.id, icon: '🪚', label: `saw the ${best.type} into planks` };
    }
    return null;
  }

  /** A job you can do, or a { need } hint listing what's missing. */
  #job(kind, id, icon, label) {
    const missing = TOOL_ACTIONS[kind].needs.filter(([t, n]) => !this.has(t, n)).map(([t, n]) => (n > 1 ? `${n} ${ITEMS[t].name}` : ITEMS[t].name));
    return missing.length ? { need: `To ${label} you need: ${missing.join(', ')}` } : { kind, id, icon, label };
  }

  doTool(job) { if (job?.kind) this.session.sendAct({ a: 'tool', kind: job.kind, id: job.id }); }
}

function kindRank(def) { return ['med', 'food', 'tool', 'attach', 'melee', 'box', 'material', 'ammo', 'bag'].indexOf(def.kind); }
