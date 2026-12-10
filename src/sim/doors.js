/**
 * Doors in the open buildings. Players open and close them; zombies stuck at a closed door bash it
 * until it breaks. Doors are kinematic (no wobbly hinges), so host and clients agree exactly.
 * State per door: 0 closed, 1 open, 2 broken, 3 boarded up (closed, much tougher).
 * The host sends the states as one short string.
 */
import { GROUPS } from './physics.js';

const DOOR_HP = 100;
const BOARDED_HP = 260;
const SWING_SPEED = 5;     // radians per second

export class DoorSet {
  constructor(phys, interiors) {
    this.phys = phys;
    this.list = interiors.flatMap((b) => b.doors).map((d, id) => this.#create(d, id));
  }

  #create(d, id) {
    const R = this.phys.R;
    const body = this.phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(d.x, d.y, d.z));
    const alongX = Math.abs(d.dir[0]) > 0.5;
    const half = d.w / 2;
    const desc = (alongX ? R.ColliderDesc.cuboid(half, 1.12, 0.05) : R.ColliderDesc.cuboid(0.05, 1.12, half))
      .setTranslation(d.dir[0] * half, 1.14, d.dir[1] * half)
      .setCollisionGroups(GROUPS.door);
    const collider = this.phys.world.createCollider(desc, body);
    this.phys.tag(collider, { kind: 'door', id });
    return { id, ...d, body, collider, state: 0, angle: 0, hp: DOOR_HP };
  }

  /** Middle of the doorway (for reach checks). */
  centre(door) { return { x: door.x + door.dir[0] * door.w / 2, y: door.y, z: door.z + door.dir[1] * door.w / 2 }; }

  /** Nearest door to a capsule centre (x, y, z). Broken doors only when includeBroken. */
  nearest(x, y, z, maxDist, includeBroken = false) {
    let best = null, bd = maxDist;
    for (const d of this.list) {
      if ((d.state === 2 && !includeBroken) || Math.abs(d.y - (y - 0.9)) > 1.4) continue;
      const c = this.centre(d), dist = Math.hypot(c.x - x, c.z - z);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }

  toggle(id) {
    const d = this.list[id];
    if (!d || d.state === 2 || d.state === 3) return false;   // broken or nailed shut
    d.state = d.state === 1 ? 0 : 1;
    return true;
  }

  /** Zombie damage. Returns true when the door breaks. */
  bash(id, dmg) {
    const d = this.list[id];
    if (!d || (d.state !== 0 && d.state !== 3)) return false;
    d.hp -= dmg;
    if (d.hp > 0) return false;
    if (d.state === 3) { d.state = 0; d.hp = DOOR_HP * 0.5; return false; }   // the boards give way first
    d.state = 2;
    this.phys.removeBody(d.body);
    return true;
  }

  /** Hammer planks across a closed door. */
  board(id) {
    const d = this.list[id];
    if (!d || d.state !== 0) return false;
    d.state = 3; d.hp = BOARDED_HP;
    return true;
  }

  /** Crowbar the planks off again. */
  unboard(id) {
    const d = this.list[id];
    if (!d || d.state !== 3) return false;
    d.state = 0; d.hp = DOOR_HP;
    return true;
  }

  /** Hang a broken door back on its hinges (closed). */
  repair(id) {
    const d = this.list[id];
    if (!d || d.state !== 2) return false;
    this.#rebuild(d);
    d.state = 0; d.hp = DOOR_HP; d.angle = 0;
    return true;
  }

  /** A broken door lost its physics body; make a fresh one. */
  #rebuild(d) {
    const fresh = this.#create(d, d.id);
    Object.assign(d, { body: fresh.body, collider: fresh.collider });
  }

  /** Swing doors toward their state every tick. */
  update(dt) {
    for (const d of this.list) {
      if (d.state === 2) continue;
      const target = d.state === 1 ? d.turn : 0;   // closed and boarded both sit shut
      const diff = target - d.angle;
      if (Math.abs(diff) < 1e-3) continue;
      d.angle += Math.sign(diff) * Math.min(Math.abs(diff), SWING_SPEED * dt);
      d.body.setNextKinematicRotation({ x: 0, y: Math.sin(d.angle / 2), z: 0, w: Math.cos(d.angle / 2) });
    }
  }

  /** Reset for a new match: all closed and whole again. */
  reset() {
    for (const d of this.list) {
      if (d.state === 2) this.#rebuild(d);
      d.state = 0; d.hp = DOOR_HP; d.angle = 0;
      d.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    }
  }

  snapshot() { return this.list.map((d) => d.state).join(''); }

  apply(str) {
    if (!str) return;
    for (let i = 0; i < str.length; i++) {
      const d = this.list[i], s = Number(str[i]);
      if (!d || d.state === s) continue;
      if (s === 2) this.phys.removeBody(d.body);
      else if (d.state === 2) { this.#rebuild(d); d.angle = 0; }   // repaired on the host
      d.state = s;
    }
  }
}
