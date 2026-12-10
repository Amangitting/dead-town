/**
 * Map markers (like a battle-royale ping): each player can drop one marker on the map; everyone
 * sees everyone's. For your own marker it works out a walking path over the town's waypoint graph
 * (round buildings, up stairs) so the ground arrows can lead you there.
 * State and path logic only: drawing is RouteView (3D), MapRenderer (map) and ObjectiveView (screen).
 */
import { NavGraph } from '../sim/nav.js';

const REPLAN_SECS = 0.6;
const ARRIVED = 3;                 // metres: close enough, the marker clears itself

export class MarkerController {
  /** getNav(): the host's waypoint graph if we have one (else we build our own once, lazily). */
  constructor({ phys, level, getNav, send }) {
    Object.assign(this, { phys, level, getNav, send });
    this.marks = new Map();        // player id -> { x, z }
    this.route = [];               // [{ x, y, z }] from me to my marker
    this.replanT = 0;
    this.ownNav = null;
  }

  set(pid, x, z) {
    if (x == null || z == null) this.marks.delete(pid);
    else this.marks.set(pid, { x, z });
    this.replanT = 0;
  }

  mine(localId) { return this.marks.get(localId) || null; }

  /** Tap on the map: drop my marker there, or remove it if tapped close to it. near: metres. */
  toggle(localId, x, z, near = 4) {
    const m = this.mine(localId);
    if (m && Math.hypot(m.x - x, m.z - z) < near) this.send(null, null);
    else this.send(x, z);
  }

  clear() { this.marks.clear(); this.route = []; }

  /** Every frame. me: { x, z, feetY }. Re-plans the path a couple of times a second. */
  update(dt, me, localId) {
    const m = this.mine(localId);
    if (!m || !me) { this.route = []; return; }
    if (Math.hypot(m.x - me.x, m.z - me.z) < ARRIVED) { this.send(null, null); this.marks.delete(localId); this.route = []; return; }
    this.replanT -= dt;
    if (this.replanT > 0) return;
    this.replanT = REPLAN_SECS;
    this.route = this.#path(me, m);
  }

  #nav() {
    const shared = this.getNav?.();
    if (shared) return shared;
    this.ownNav ??= new NavGraph(this.phys, this.level);   // clients: about 0.2 s, once
    return this.ownNav;
  }

  #path(me, goal) {
    const nav = this.#nav();
    const fy = Math.max(0, me.feetY ?? 0);
    const out = [{ x: me.x, y: fy, z: me.z }];
    let a = nav.nearestVisible(me.x, fy, me.z);
    const b = nav.nearestVisible(goal.x, 0, goal.z);
    for (let i = 0; i < 80 && a >= 0; i++) {
      const n = nav.nodes[a];
      out.push({ x: n.x, y: n.y, z: n.z });
      if (a === b) break;
      const h = nav.hop(a, b);
      if (h < 0 || h === a) break;
      a = h;
    }
    out.push({ x: goal.x, y: 0, z: goal.z });
    // Skip the first node if it is behind us (it's just where the graph starts).
    if (out.length > 3) {
      const [p0, p1, p2] = out;
      if (Math.hypot(p2.x - p0.x, p2.z - p0.z) < Math.hypot(p2.x - p1.x, p2.z - p1.z)) out.splice(1, 1);
    }
    return out;
  }
}

