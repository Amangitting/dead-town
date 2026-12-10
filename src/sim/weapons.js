/** Ammo, fire rate, reloading and weapon switching for the local player. No rendering here. */
import { CFG } from '../config.js';

export class Loadout {
  constructor() {
    this.guns = {};
    for (const [key, def] of Object.entries(CFG.WEAPONS)) this.guns[key] = { key, def, mag: def.mag, reserve: def.reserve };
    this.currentKey = 'rifle';
    this.cooldown = 0;
    this.reloading = 0;
    this.holstered = false;          // gun slung on the back: faster, can't shoot
  }

  /** 0 on back, 1 rifle, 2 pistol (matches pose.w). */
  get inHand() { return this.holstered ? 0 : this.currentKey === 'rifle' ? 1 : 2; }

  /** Reload progress 0…1 while reloading, else 0. */
  get reloadPct() { return this.reloading > 0 ? 1 - this.reloading / this.current.def.reload : 0; }

  /** Put the gun on your back, or take it out again. */
  toggleHolster() {
    this.holstered = !this.holstered;
    this.reloading = 0;
    this.cooldown = 0.35;
  }

  get current() { return this.guns[this.currentKey]; }

  switchTo(key) {
    if (this.holstered && this.guns[key]) { this.holstered = false; this.cooldown = 0.35; }
    if (!this.guns[key] || key === this.currentKey) return;
    this.currentKey = key;
    this.reloading = 0;
    this.cooldown = 0.25;
  }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) this.#finishReload();
    }
  }

  /** Returns true when a bullet leaves the barrel this tick. */
  tryFire(held, pressed) {
    const g = this.current;
    if (!(g.def.auto ? held : pressed)) return false;
    if (this.holstered) { if (pressed) this.toggleHolster(); return false; }   // fire draws the gun
    if (this.cooldown > 0 || this.reloading > 0) return false;
    if (g.mag <= 0) { this.reload(); return false; }
    g.mag -= 1;
    this.cooldown = 60 / g.def.rpm;
    if (g.mag === 0) this.reload();
    return true;
  }

  reload() {
    const g = this.current;
    if (this.holstered) return;
    if (this.reloading > 0 || g.mag >= g.def.mag || g.reserve <= 0) return;
    this.reloading = g.def.reload;
  }

  #finishReload() {
    const g = this.current;
    const take = Math.min(g.def.mag - g.mag, g.reserve);
    g.mag += take;
    if (g.reserve !== Infinity) g.reserve -= take;
    this.reloading = 0;
  }

  /** Looted ammo: extra rounds for the rifle, up to double its normal reserve. */
  addRounds(n) {
    const g = this.guns.rifle;
    if (!g || g.reserve === Infinity) return 0;
    const room = g.def.reserve * 2 - g.reserve, add = Math.max(0, Math.min(n, room));
    g.reserve += add;
    return add;
  }

  refill() {
    for (const g of Object.values(this.guns)) g.reserve = g.def.reserve;
  }
}
