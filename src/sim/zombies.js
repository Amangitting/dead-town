/**
 * Host-only zombie horde: spawning, chasing (direct or along the nav graph), crowd separation,
 * getting unstuck, melee attacks and taking damage.
 */
import { CFG } from '../config.js';
import { GROUPS } from './physics.js';
import { CAPSULE_CENTER } from './localPlayer.js';
import { feetOf } from './nav.js';

const Z = CFG.ZOMBIE;
const r1 = (v) => Math.round(v * 10) / 10;
export const ZOMBIE_TYPES = Object.keys(CFG.ZOMBIE_TYPES);   // index is sent over the network

export class ZombieHorde {
  constructor(phys, nav, rng) {
    this.phys = phys;
    this.nav = nav;
    this.rng = rng;
    this.list = new Map();
    this.nextId = 1;
  }

  get count() { return this.list.size; }

  spawn(type, x, z) {
    const def = CFG.ZOMBIE_TYPES[type];
    const s = def.scale;
    const id = this.nextId++;
    const { body } = this.phys.addKinematicCapsule(x, CAPSULE_CENTER * s, z, Z.halfHeight * s, Z.radius * s, GROUPS.zombie, { kind: 'zombie', id });
    this.phys.addBall(body, 0, (Z.halfHeight + Z.radius + 0.2) * s, 0, 0.2 * s, GROUPS.zombie, { kind: 'zombie', id, part: 'head' });
    this.list.set(id, {
      id, type, def, body, collider: body.collider(0),
      x, y: CAPSULE_CENTER * s, z, yaw: this.rng.range(0, Math.PI * 2),
      hp: def.hp, attackT: 0, swing: 0, think: this.rng.range(0, 0.6),
      goal: null, stuckT: 0, sideT: 0, sideDir: 1, speedJitter: this.rng.range(0.85, 1.15), moving: 0,
    });
    return id;
  }

  /** A started swing hits when the wind-up ends, only if the victim is still within reach. */
  #landSwing(zb, targets, dt, events) {
    if (!zb.windup) return;
    zb.windup = Math.max(0, zb.windup - dt);
    if (zb.windup > 0) return;
    const v = targets.find((p) => p.id === zb.victim);
    zb.victim = null;
    if (!v) return;
    const dx = v.x - zb.x, dz = v.z - zb.z, dist = Math.hypot(dx, dz);
    if (dist > Z.attackRange * zb.def.scale + Z.reachGrace || Math.abs(v.y - zb.y) > 1.3) return;   // dodged
    events.push({ t: 'hurt', pid: v.id, dmg: zb.def.dmg, dx: dx / (dist || 1), dz: dz / (dist || 1), zid: zb.id });
    zb.recover = zb.def.body ? Z.animalRecover : Z.recover;     // one hit, then a pause
  }

  /** players: [{ id, x, y, z, state }]. Pushes 'hurt' events into events. */
  update(dt, players, events) {
    // Knocked-down players are left alone: zombies go for whoever is still standing.
    const targets = players.filter((p) => p.state === 'alive');
    for (const zb of this.list.values()) {
      zb.attackT = Math.max(0, zb.attackT - dt);
      zb.swing = Math.max(0, zb.swing - dt);
      const tgt = this.#nearest(zb, targets);
      if (!tgt) { zb.moving = 0; this.#move(zb, 0, 0, dt); continue; }
      if (zb.recover > 0) { this.#recover(zb, tgt, dt); continue; }

      const dx = tgt.x - zb.x, dz = tgt.z - zb.z;
      const dist = Math.hypot(dx, dz);
      if (dist < Z.attackRange * zb.def.scale + 0.1 && Math.abs(tgt.y - zb.y) < 1.3) {
        zb.yaw = Math.atan2(dx, dz);
        zb.moving = 0;
        this.#keepSpace(zb, tgt, dt);
        if (zb.attackT <= 0 && !zb.windup) {           // start swinging (everyone sees it before it lands)
          zb.attackT = zb.def.cd ?? Z.attackCooldown;
          zb.swing = Z.windup + 0.3;
          zb.windup = Z.windup;
          zb.victim = tgt.id;
        }
        this.#landSwing(zb, targets, dt, events);
        if (!zb.windup && zb.victim === null && zb.attackT > 0 && !zb.recover) zb.recover = zb.def.body ? Z.animalRecover : Z.recover;   // missed: still hold
        continue;
      }
      this.#landSwing(zb, targets, dt, events);

      zb.think -= dt;
      if (zb.think <= 0) { zb.think = 0.5 + this.rng.next() * 0.3; zb.goal = this.#plan(zb, tgt); }
      const goal = zb.goal || tgt;
      let gx = goal.x - zb.x, gz = goal.z - zb.z;
      const gl = Math.hypot(gx, gz) || 1;
      gx /= gl; gz /= gl;
      if (zb.goal && gl < 1.5) zb.think = 0;                   // reached waypoint: re-plan now

      // Crowd separation so the horde spreads out instead of stacking.
      let sx = 0, sz = 0;
      for (const o of this.list.values()) {
        if (o === zb) continue;
        const ox = zb.x - o.x, oz = zb.z - o.z, d2 = ox * ox + oz * oz;
        if (d2 > 0.0001 && d2 < Z.separation * Z.separation * 2) { const d = Math.sqrt(d2); sx += ox / d / d; sz += oz / d / d; }
      }
      let mx = gx + sx * 0.35, mz = gz + sz * 0.35;
      if (zb.sideT > 0) { zb.sideT -= dt; mx += -gz * zb.sideDir * 1.2; mz += gx * zb.sideDir * 1.2; }
      if (zb.def.zig && dist > 2.5) { const w = Math.sin((zb.zigT = (zb.zigT || 0) + dt * 5)) * 0.9; mx += -gz * w; mz += gx * w; }   // cats weave
      const ml = Math.hypot(mx, mz) || 1;
      const lunge = zb.def.lunge && dist < 5 && !zb.goal ? zb.def.lunge : 1;   // spiders leap the last few metres
      const speed = zb.def.speed * zb.speedJitter * lunge;
      const want = speed * dt;
      const moved = this.#move(zb, (mx / ml) * want, (mz / ml) * want, dt);
      zb.moving = moved / dt;
      const targetYaw = Math.atan2(mx, mz);
      zb.yaw += angleDiff(zb.yaw, targetYaw) * Math.min(1, dt * 6);

      // Stuck at a closed door: bash it down. Stuck on a wall or car: sidestep for a moment.
      const door = moved < want * 0.5 ? this.doors?.nearest(zb.x, zb.y, zb.z, 1.5) : null;
      if (door && (door.state === 0 || door.state === 3)) {
        zb.swing = 0.3;
        zb.bashT = (zb.bashT || 0) - dt;
        if (zb.bashT <= 0) {
          zb.bashT = 0.9;
          const broke = this.doors.bash(door.id, 22 * zb.def.scale * zb.def.scale);
          events.push({ t: broke ? 'doorbroke' : 'doorbash', id: door.id, x: r1(zb.x), z: r1(zb.z) });
        }
        zb.stuckT = 0;
        continue;
      }
      if (moved < want * 0.3) { zb.stuckT += dt; if (zb.stuckT > 0.6) { zb.sideT = 1.0; zb.sideDir = this.rng.chance(0.5) ? 1 : -1; zb.stuckT = 0; zb.think = 0; } }
      else zb.stuckT = 0;
    }
  }

  /** Just attacked: stays on its spot (only turning to watch you), then comes after you again. */
  #recover(zb, tgt, dt) {
    zb.recover -= dt;
    zb.yaw += angleDiff(zb.yaw, Math.atan2(tgt.x - zb.x, tgt.z - zb.z)) * Math.min(1, dt * 4);
    this.#keepSpace(zb, tgt, dt);
    zb.moving = 0;
  }

  /** Stand still, but if pressed up against the player, step back off them (never push them). */
  #keepSpace(zb, tgt, dt) {
    const ax = zb.x - tgt.x, az = zb.z - tgt.z, d = Math.hypot(ax, az) || 1e-3;
    const gap = Z.personalSpace * Math.max(0.6, zb.def.scale);
    const back = d < gap ? Math.min(gap - d, 3 * dt) : 0;
    this.#move(zb, (ax / d) * back, (az / d) * back, dt);
  }

  #nearest(zb, targets) {
    let best = null, bd = Infinity;
    for (const p of targets) {
      const d = (p.x - zb.x) ** 2 + (p.z - zb.z) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** Direct line if visible, otherwise the next waypoint toward the target. */
  #plan(zb, tgt) {
    const g = this.nav.next(zb.x, Math.max(0, zb.y - CAPSULE_CENTER * zb.def.scale), zb.z, tgt.x, feetOf(tgt.y), tgt.z);
    // The graph handed back the spot we're already on (target's nearest waypoint is ours): head straight for them.
    return g && Math.hypot(g.x - zb.x, g.z - zb.z) < 1.5 ? null : g;
  }

  #move(zb, dx, dz, dt) {
    const res = this.phys.moveCharacter(zb.body, zb.collider, dx, -4 * dt, dz, GROUPS.zombie);
    const moved = Math.hypot(res.x - zb.x, res.z - zb.z);
    zb.x = res.x; zb.y = res.y; zb.z = res.z;
    return moved;
  }

  /** Returns a 'died' event if the zombie died. */
  damage(id, dmg, dirX, dirZ, force = 4) {
    const zb = this.list.get(id);
    if (!zb) return null;
    zb.hp -= dmg;
    if (zb.hp > 0) return null;
    this.list.delete(id);
    this.phys.removeBody(zb.body);
    return { t: 'died', id, type: ZOMBIE_TYPES.indexOf(zb.type), x: r2(zb.x), y: r2(zb.y), z: r2(zb.z), yaw: r2(zb.yaw), dx: r2(dirX), dz: r2(dirZ), f: r2(force) };
  }

  near(x, z, radius) {
    return [...this.list.values()].filter((zb) => (zb.x - x) ** 2 + (zb.z - z) ** 2 < radius * radius);
  }

  clear() {
    for (const zb of this.list.values()) this.phys.removeBody(zb.body);
    this.list.clear();
  }

  snapshot() {
    const rows = [];
    for (const zb of this.list.values()) {
      rows.push([zb.id, ZOMBIE_TYPES.indexOf(zb.type), r2(zb.x), r2(zb.y), r2(zb.z), r2(zb.yaw), r2(zb.moving), zb.swing > 0 ? 1 : 0, Math.round((zb.hp / zb.def.hp) * 100)]);
    }
    return rows;
  }
}

export function angleDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const r2 = (v) => Math.round(v * 100) / 100;
