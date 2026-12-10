/** Thin wrapper around Rapier: world setup, collision groups, body helpers and ray queries. */
import * as RAPIER from 'rapier';

export const G = { WORLD: 1, PLAYER: 2, ZOMBIE: 4, PROP: 8, CORPSE: 16, DOOR: 32 };
const ALL = 0xffff;
export const groups = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);

export const GROUPS = {
  world: groups(G.WORLD, ALL),
  player: groups(G.PLAYER, G.WORLD | G.PLAYER | G.ZOMBIE | G.PROP | G.DOOR),
  zombie: groups(G.ZOMBIE, G.WORLD | G.PLAYER | G.ZOMBIE | G.PROP | G.DOOR),
  /** Doors block bodies and bullets but not line of sight, so paths still run through doorways. */
  door: groups(G.DOOR, G.PLAYER | G.ZOMBIE | G.PROP | G.CORPSE),
  prop: groups(G.PROP, ALL),
  corpse: groups(G.CORPSE, G.WORLD | G.PROP | G.CORPSE | G.DOOR),
  /** Bullets hit world, zombies and props, never players or corpses. */
  bullet: groups(G.PLAYER, G.WORLD | G.ZOMBIE | G.PROP | G.DOOR),
  /** Line-of-sight checks only care about walls and buildings. */
  sight: groups(G.PLAYER, G.WORLD),
};

let ready = null;
export function initPhysics() {
  ready ??= RAPIER.init().then(() => RAPIER);
  return ready;
}

export class PhysicsWorld {
  constructor() {
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -18, z: 0 });
    this.world.timestep = 1 / 60;
    this.kcc = this.world.createCharacterController(0.02);
    this.kcc.enableSnapToGround(0.35);
    this.kcc.setMaxSlopeClimbAngle(0.9);
    this.kcc.enableAutostep(0.4, 0.2, false);
    this.kcc.setSlideEnabled(true);
    /** collider handle -> { kind, id, part } so ray hits can be mapped back to game entities */
    this.tags = new Map();
  }

  step() { this.world.step(); }

  tag(collider, info) { this.tags.set(collider.handle, info); return collider; }
  tagOf(collider) { return this.tags.get(collider.handle); }

  addStaticBox(x, y, z, hx, hy, hz, rotY = 0) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z).setRotation(yawQuat(rotY)));
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setCollisionGroups(GROUPS.world).setFriction(0.8), body);
    this.tag(col, { kind: 'world' });
    return body;
  }

  /** A capsule body moved by code (players, zombies, mirrored remote entities). */
  addKinematicCapsule(x, y, z, halfHeight, radius, grp, tag) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius).setCollisionGroups(grp), body);
    this.tag(col, { ...tag, part: 'body' });
    return { body, collider: col };
  }

  addBall(body, x, y, z, r, grp, tag) {
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.ball(r).setTranslation(x, y, z).setCollisionGroups(grp), body);
    this.tag(col, tag);
    return col;
  }

  removeBody(body) {
    if (!body) return;
    for (let i = 0; i < body.numColliders(); i++) this.tags.delete(body.collider(i).handle);
    this.world.removeRigidBody(body);
  }

  /** Moves a character collider with collision sliding. Returns { x, y, z, grounded } (the new position). */
  moveCharacter(body, collider, dx, dy, dz, grp, exclude) {
    this.kcc.computeColliderMovement(collider, { x: dx, y: dy, z: dz }, undefined, grp,
      exclude ? (c) => !exclude(c) : undefined);
    const m = this.kcc.computedMovement();
    const p = body.translation();
    const next = { x: p.x + m.x, y: p.y + m.y, z: p.z + m.z };
    body.setNextKinematicTranslation(next);
    return { ...next, grounded: this.kcc.computedGrounded(), moved: m };
  }

  /** True when nothing static blocks the straight line between two points. */
  clearLine(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) return true;
    const hit = this.world.castRay(new this.R.Ray({ x: ax, y: ay, z: az }, { x: dx / len, y: dy / len, z: dz / len }), len, true, undefined, GROUPS.sight);
    return !hit;
  }

  insideWorld(x, y, z) {
    let inside = false;
    this.world.intersectionsWithPoint({ x, y, z }, () => { inside = true; return false; }, undefined, GROUPS.sight);
    return inside;
  }

  /** First hit along a ray: { collider, tag, toi, point } or null. */
  raycast(origin, dir, maxDist, grp, excludeBody) {
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRay(ray, maxDist, true, undefined, grp, undefined, excludeBody);
    if (!hit) return null;
    const p = ray.pointAt(hit.timeOfImpact ?? hit.toi);
    return { collider: hit.collider, tag: this.tagOf(hit.collider), toi: hit.timeOfImpact ?? hit.toi, point: { x: p.x, y: p.y, z: p.z } };
  }
}

export function yawQuat(yaw) {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}
