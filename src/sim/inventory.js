/** One player's backpack: stacks of items, limited by slots (bigger backpacks add slots). Host only. */
import { ITEMS, BASE_SLOTS, FIST_DAMAGE } from './items.js';

export class Inventory {
  constructor() { this.clear(); }

  clear() {
    this.stacks = new Map();     // type -> count
    this.slots = BASE_SLOTS;
  }

  count(type) { return this.stacks.get(type) || 0; }
  has(type, n = 1) { return this.count(type) >= n; }
  usedSlots() { let n = 0; for (const [t, c] of this.stacks) n += Math.ceil(c / ITEMS[t].stack); return n; }

  /** How many of `type` would fit. */
  room(type) {
    const def = ITEMS[type];
    const c = this.count(type);
    const freeInStack = c ? (def.stack - (c % def.stack)) % def.stack : 0;
    return freeInStack + (this.slots - this.usedSlots()) * def.stack;
  }

  /** Adds up to n; returns how many went in. Backpacks upgrade the slot count instead. */
  add(type, n = 1) {
    const def = ITEMS[type];
    if (def.kind === 'bag') {
      if (def.slots <= this.slots) return 0;
      this.slots = def.slots;
      return 1;
    }
    const k = Math.min(n, this.room(type));
    if (k > 0) this.stacks.set(type, this.count(type) + k);
    return k;
  }

  remove(type, n = 1) {
    const c = this.count(type);
    if (c < n) return false;
    if (c === n) this.stacks.delete(type); else this.stacks.set(type, c - n);
    return true;
  }

  /** Damage of the best melee item carried (fists if none). */
  meleeDamage() {
    let best = FIST_DAMAGE;
    for (const t of this.stacks.keys()) best = Math.max(best, ITEMS[t].melee || 0);
    return best;
  }

  /** Small form sent to the owner: { s: slots, i: [[type, count], ...] } */
  toJSON() { return { s: this.slots, i: [...this.stacks] }; }
}
