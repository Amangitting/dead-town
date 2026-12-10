/**
 * Decides what the grab button does for the local player: pick up a light object, grab a big one
 * to push/pull it, throw what you hold, or let go. Also says what can be done nearby (for prompts).
 */
import { propRadius } from '../sim/propTypes.js';

const REACH = 1.6;     // metres beyond the object's edge

export class CarryController {
  constructor(session, localId) {
    this.session = session;
    this.localId = localId;
  }

  /** The object I am holding, if any. */
  held() { return this.session.props.items.find((it) => it.alive && it.carrier === this.localId) || null; }

  /** The object I am pushing/pulling, if any. */
  dragging() { return this.session.props.items.find((it) => it.alive && it.draggers.has(this.localId)) || null; }

  /** Best light object to pick up: close, and roughly where I am facing. */
  candidate(pos, yaw) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let best = null, bestScore = Infinity;
    for (const it of this.session.props.items) {
      if (!it.alive || !(it.def.pick || it.def.drag) || it.carrier || it.locked) continue;
      const t = it.body.translation();
      const dx = t.x - pos.x, dz = t.z - pos.z, d = Math.hypot(dx, dz);
      if (d - propRadius(it.type) > REACH || Math.abs(t.y - pos.y) > 1.6) continue;
      const facing = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
      const score = d - propRadius(it.type) - facing * 0.8 - (it.def.mission ? 0.6 : 0);
      if (score < bestScore) { bestScore = score; best = it; }
    }
    return best;
  }

  /** A door within reach that I am roughly facing: { d, c } or null. */
  door(pos, yaw) {
    const doors = this.session.doors;
    const d = doors?.nearest(pos.x, pos.y, pos.z, 1.9);
    if (!d) return null;
    const c = doors.centre(d);
    const dx = c.x - pos.x, dz = c.z - pos.z, l = Math.hypot(dx, dz) || 1;
    if ((dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / l < -0.2) return null;
    return { d, c };
  }

  #dist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

  /** A heavy object close enough to help lift. */
  heavyNear(pos) {
    return this.session.props.items.find((it) => {
      if (!it.alive || !it.def.heavy || it.locked) return false;
      const t = it.body.translation();
      return Math.hypot(t.x - pos.x, t.z - pos.z) < 2.6;
    }) || null;
  }

  /** A knocked-out teammate close enough to pick up (nobody else carrying them). */
  downedMate(players, pos, range) {
    return players.find((o) => o.id !== this.localId && o.state === 'down' && !o.cb && Math.hypot(o.x - pos.x, o.z - pos.z) < range && Math.abs(o.y - pos.y) < 1.5) || null;
  }

  /** The teammate on my shoulders, if any. */
  carryingMate(players) { return players.find((o) => o.cb === this.localId) || null; }

  /** Grab button pressed. Returns 'grab' | 'throw' | 'letgo' | 'pickup' | 'putdown' | null for feedback. */
  press(pos, yaw, aimDir, players = []) {
    if (this.carryingMate(players)) {
      this.session.sendThrow([0, 0, 0], 0);
      return 'putdown';
    }
    const mate = !this.held() && !this.dragging() ? this.downedMate(players, pos, 2.2) : null;
    if (mate) {
      this.session.sendPickUp(mate.id);
      return 'pickup';
    }
    if (this.dragging()) {
      this.session.sendThrow([0, 0, 0], 0);
      return 'letgo';
    }
    if (this.held()) {
      if (this.held().def.mission) { this.session.sendThrow([0, 0, 0], 0); return 'putdown'; }   // mission items: set down, never thrown
      this.session.sendThrow([aimDir.x, aimDir.y, aimDir.z], 1);
      return 'throw';
    }
    const it = this.candidate(pos, yaw);
    const door = this.door(pos, yaw);
    if (door && (!it || this.#dist(door.c, pos) < this.#dist(it.body.translation(), pos) - propRadius(it.type))) {
      this.session.sendDoor(door.d.id);
      return 'door';
    }
    if (!it) return null;
    this.session.sendGrab(it.id);
    return 'grab';
  }
}
