/**
 * Aiming down sights and recoil, for the local player only (nothing here goes over the network).
 *  - ADS: hold right mouse / toggle 🔭. Without a scope it is a small zoom; with a 2× or 4× scope
 *    in the backpack the rifle looks through it (first-person, scope overlay).
 *  - Recoil: every shot kicks the view up and a little sideways, sustained fire climbs and spreads
 *    more (bloom), and when you stop shooting the view settles most of the way back.
 * Writes the look angles into Input (the source of truth for yaw/pitch) and the zoom into the renderer.
 */
import { ITEMS } from '../sim/items.js';

const IRON_ZOOM = 1.35;            // ADS with no scope
const SCOPED_AT = 1.6;             // zoom above which the view is through the scope
const PITCH_MAX = 1.2;

export class AimController {
  constructor(input) {
    this.input = input;
    this.ads = false;              // aiming down sights
    this.toggled = false;          // touch: 🔭 toggles; desktop: right mouse is held
    this.zoom = 1;                 // eased current zoom
    this.owed = 0;                 // recoil pitch still to settle back
    this.sinceShot = 9;
    this.bloom = 0;                // 0..1 extra spread from sustained fire
    this.shots = 0;                // shots in the current burst
  }

  /** The best scope in the backpack, as an item key (or null). */
  static bestScope(has) {
    return ['scope4', 'scope2'].find((k) => has(k)) || null;
  }

  toggle() { this.toggled = !this.toggled; }

  /** Stop aiming (menus opened, died, lobby...). */
  drop() { this.toggled = false; this.ads = false; }

  /**
   * once per frame. can: whether aiming is allowed right now; scope: item key or null;
   * weapon: current weapon def. Returns the zoom to show.
   */
  update(dt, { can, wants, scope, weapon }) {
    this.ads = can && (wants || this.toggled);
    if (!can) this.toggled = false;
    const scopeZoom = scope && weapon?.scope ? ITEMS[scope].zoom : 0;
    const target = this.ads ? (scopeZoom || IRON_ZOOM) : 1;
    this.zoom += (target - this.zoom) * Math.min(1, dt * 14);
    if (Math.abs(target - this.zoom) < 0.01) this.zoom = target;
    this.input.sensMul = 1 / this.zoom;       // the same hand movement turns less when zoomed in
    // If the player already pulled the view down against the kick, owe that much less.
    const pulled = this.input.pitch - (this.lastPitch ?? this.input.pitch);
    if (pulled < 0) this.owed = Math.max(0, this.owed + pulled);
    // Recoil settling and bloom recovery once the trigger is released.
    this.sinceShot += dt;
    if (this.sinceShot > 0.12) {
      const back = this.owed * Math.min(1, dt * 7);
      this.owed -= back;
      this.input.pitch = clamp(this.input.pitch - back, -PITCH_MAX, PITCH_MAX);
      this.shots = 0;
    }
    this.bloom = Math.max(0, this.bloom - dt * (this.sinceShot > 0.2 ? 2.5 : 0.6));
    this.lastPitch = this.input.pitch;
    return this.zoom;
  }

  /** Looking through a scope (first-person, overlay on). */
  get scoped() { return this.zoom > SCOPED_AT; }

  /** Spread multiplier for the next shot: steadier when aiming, wilder in long bursts. */
  get spreadMul() { return (this.ads ? 0.35 : 1) * (1 + this.bloom * 1.5); }

  /** One shot fired: kick the view. stanceMul: <1 crouched/prone; touch phones kick less. */
  kick(weapon, stanceMul = 1, touch = false) {
    const r = weapon.recoil;
    if (!r) return;
    this.shots++;
    const steady = (this.ads ? 0.65 : 1) * stanceMul * (touch ? 0.6 : 1);
    const up = r.up * (1 + Math.min(this.shots, 12) * r.climb) * steady;
    const side = (Math.random() - 0.4) * 2 * r.side * steady;     // drifts a little to the right
    this.input.pitch = clamp(this.input.pitch + up, -PITCH_MAX, PITCH_MAX);
    this.input.yaw -= side;
    this.owed += up * r.back;
    this.lastPitch = this.input.pitch;
    this.sinceShot = 0;
    this.bloom = Math.min(1, this.bloom + 0.08);
  }
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
