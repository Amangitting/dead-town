/**
 * Holding and throwing grenades / molotovs for the local player: which one is in hand, the aim
 * arc to preview, and sending the throw to the host. No drawing here (ThrowAimView draws the arc).
 */
import { CFG } from '../config.js';
import { ITEMS } from '../sim/items.js';
import { launchPoint, launchVelocity, predictArc } from '../sim/throwables.js';

const KINDS = ['grenade', 'molotov'];

export class ThrowController {
  /** session: sendAct; items: InventoryController (what's in the backpack). */
  constructor(session, items) {
    this.session = session;
    this.items = items;
    this.held = null;          // 'grenade' | 'molotov' | null
    this.cooldown = 0;
  }

  /** Throwables you carry, in cycle order. */
  available() { return KINDS.filter((k) => this.items.has(k)); }

  /** Take one out (from the backpack). */
  hold(type) { if (ITEMS[type]?.kind === 'throw' && this.items.has(type)) this.held = type; }
  put() { this.held = null; }

  /** Throw button / G: none → first → next → … → back to the gun. */
  cycle() {
    const av = this.available();
    if (!av.length) return false;
    const i = this.held ? av.indexOf(this.held) : -1;
    this.held = i + 1 < av.length ? av[i + 1] : null;
    return true;
  }

  /** Where it would go from here: { pts, land } (for the preview), or null when not holding one. */
  arc(phys, pos, eyeY, yaw, pitch) {
    if (!this.held || !phys) return null;
    return predictArc(phys, launchPoint(pos.x, eyeY, pos.z, yaw), launchVelocity(yaw, pitch));
  }

  /** Danger size to show on the landing ring. */
  get radius() { return this.held === 'grenade' ? CFG.THROW.grenade.radius : CFG.THROW.fireRadius; }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.held && !this.items.has(this.held)) this.held = this.available()[0] || null;   // ran out: next kind or gun
  }

  /** Fire pressed while holding one: throw it. Returns true when thrown. */
  throw(pos, eyeY, yaw, pitch) {
    if (!this.held || this.cooldown > 0 || !this.items.has(this.held)) return false;
    const o = launchPoint(pos.x, eyeY, pos.z, yaw), v = launchVelocity(yaw, pitch);
    const r = (x) => Math.round(x * 1000) / 1000;
    this.session.sendAct({ a: 'throw', type: this.held, o: [r(o.x), r(o.y), r(o.z)], v: [r(v.x), r(v.y), r(v.z)] });
    this.cooldown = 0.8;
    return true;
  }
}
