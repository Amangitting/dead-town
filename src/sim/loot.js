/**
 * Items lying around town (in rooms, lots, behind locked doors) waiting to go into a backpack.
 * The level places the same loot spots on every peer (same seed); each match re-rolls what lies
 * on them from a seed the host shares, so every match differs like PUBG. The host says which pieces
 * are taken and adds dropped ones. Taken flags travel as a compact string, drops as a short list.
 */
import { makeRng } from './rng.js';
import { LOOT_TABLES, PILE } from './items.js';

export class LootSet {
  constructor(levelLoot) {
    this.base = levelLoot;
    this.reset();
  }

  /** seed: re-roll what lies on each spot (same result on every peer for the same seed). */
  reset(seed = this.seed ?? null) {
    this.seed = seed;
    const rng = seed == null ? null : makeRng(seed);
    this.list = this.base.map((l, id) => {
      const type = rng && l.table ? rng.pick(LOOT_TABLES[l.table]) : l.type;
      return { id, ...l, type, count: rng && l.table ? PILE[type] || 1 : l.count, taken: false };
    });
    this.dropped = 0;
    this.version = 0;
  }

  get(id) { return this.list[id]; }

  /** Nearest piece of loot you could pick up from here. y = feet height. */
  nearest(x, y, z, range) {
    let best = null, bd = range;
    for (const l of this.list) {
      if (l.taken || Math.abs(l.y - y) > 1.4) continue;
      const d = Math.hypot(l.x - x, l.z - z);
      if (d < bd) { bd = d; best = l; }
    }
    return best;
  }

  take(id) {
    const l = this.list[id];
    if (!l || l.taken) return null;
    l.taken = true;
    this.version++;
    return l;
  }

  /** Host: put an item on the ground (dropped from a backpack). */
  drop(type, count, x, y, z) {
    const l = { id: this.list.length, type, count, x, y, z, taken: false, dropped: true };
    this.list.push(l);
    this.version++;
    return l;
  }

  /** { t: '0101…' taken flags, d: [[type, count, x, y, z], …] dropped pieces } */
  snapshot() {
    return {
      t: this.list.map((l) => (l.taken ? 1 : 0)).join(''),
      d: this.list.slice(this.base.length).map((l) => [l.type, l.count, r2(l.x), r2(l.y), r2(l.z)]),
    };
  }

  apply(s) {
    if (!s) return;
    let changed = false;
    for (let i = this.base.length; i < this.base.length + s.d.length; i++) {
      if (this.list[i]) continue;
      const [type, count, x, y, z] = s.d[i - this.base.length];
      this.list.push({ id: i, type, count, x, y, z, taken: false, dropped: true });
      changed = true;
    }
    for (let i = 0; i < s.t.length; i++) {
      const v = s.t[i] === '1';
      if (this.list[i] && this.list[i].taken !== v) { this.list[i].taken = v; changed = true; }
    }
    if (changed) this.version++;
  }
}

const r2 = (v) => Math.round(v * 100) / 100;
