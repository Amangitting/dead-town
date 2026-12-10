/**
 * Grenades and molotovs. One flight model (gravity, bounces off walls and floors) shared by the
 * host, which flies the real thing, and the thrower's aim preview, so the arc you see is where it
 * lands. The host owns fuses, explosions and fire zones; clients only draw what the snapshot says.
 */
import { CFG } from '../config.js';
import { G, groups } from './physics.js';

const T = CFG.THROW;
/** Thrown things hit walls, floors, doors and furniture (not people: they'd just stop dead on a teammate). */
const HIT = groups(G.PLAYER, G.WORLD | G.PROP | G.DOOR);
const STEP = 1 / 60;
const BURN_TICK = 0.25;          // fire damage lands 4 times a second (not one hit event per tick)

/** Launch velocity from where you look: yaw, pitch (+ up). power 0..1. */
export function launchVelocity(yaw, pitch, power = 1) {
  const p = Math.min(1.35, pitch + T.lift);
  const s = T.speed * (0.45 + 0.55 * power);
  return { x: -Math.sin(yaw) * Math.cos(p) * s, y: Math.sin(p) * s, z: -Math.cos(yaw) * Math.cos(p) * s };
}

/** Where a throw starts: in front of the eyes, a little to the right (throwing hand). */
export function launchPoint(x, eyeY, z, yaw) {
  return { x: x - Math.sin(yaw) * 0.45 + Math.cos(yaw) * 0.25, y: eyeY - 0.1, z: z - Math.cos(yaw) * 0.45 - Math.sin(yaw) * 0.25 };
}

/**
 * Move one flying object by dt. s: { x, y, z, vx, vy, vz }. Returns null, or { x, y, z, ny } on impact
 * (after bouncing s, unless `stick`). ny: the hit surface's up component (1 = floor).
 */
export function flyStep(phys, s, dt, stick = false) {
  s.vy -= T.gravity * dt;
  const dx = s.vx * dt, dy = s.vy * dt, dz = s.vz * dt;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return null;
  const ray = new phys.R.Ray({ x: s.x, y: s.y, z: s.z }, { x: dx / len, y: dy / len, z: dz / len });
  const hit = phys.world.castRayAndGetNormal(ray, len + T.radius, true, undefined, HIT);
  if (!hit) { s.x += dx; s.y += dy; s.z += dz; return null; }
  const toi = Math.max(0, (hit.timeOfImpact ?? hit.toi) - T.radius);
  const n = hit.normal;
  s.x += (dx / len) * toi; s.y += (dy / len) * toi; s.z += (dz / len) * toi;
  if (!stick) {                                   // bounce: reflect, lose energy, roll to a stop on floors
    const vn = s.vx * n.x + s.vy * n.y + s.vz * n.z;
    s.vx = (s.vx - (1 + T.bounce) * vn * n.x) * T.friction;
    s.vy = (s.vy - (1 + T.bounce) * vn * n.y) * T.friction;
    s.vz = (s.vz - (1 + T.bounce) * vn * n.z) * T.friction;
    if (n.y > 0.7 && Math.abs(s.vy) < 1.2) s.vy = 0;
  }
  return { x: s.x, y: s.y, z: s.z, ny: n.y };
}

/** The aim preview: points along the flight and where it first lands. */
export function predictArc(phys, from, vel, maxT = 3) {
  const s = { ...from, vx: vel.x, vy: vel.y, vz: vel.z };
  const pts = [{ x: s.x, y: s.y, z: s.z }];
  for (let t = 0; t < maxT; t += STEP) {
    const hit = flyStep(phys, s, STEP, true);
    if (hit) { pts.push(hit); return { pts, land: hit }; }
    if ((Math.round(t / STEP) & 1) === 0) pts.push({ x: s.x, y: s.y, z: s.z });
  }
  return { pts, land: null };
}

/** Host side: flying things, fuses, fire zones. */
export class Throwables {
  /** hooks: { explodeAt(x, y, z, byPid), burn(x, z, r, dt, byPid) } */
  constructor(phys, hooks) {
    this.phys = phys;
    this.hooks = hooks;
    this.reset();
  }

  reset() {
    this.flying = [];
    this.fires = [];
    this.nextId = 1;
  }

  launch(kind, by, from, vel) {
    this.flying.push({ id: this.nextId++, kind, by, x: from.x, y: from.y, z: from.z, vx: vel.x, vy: vel.y, vz: vel.z, fuse: T.fuse });
  }

  /** Returns events ({ t: 'fire', … }) for the session. */
  update(dt) {
    const events = [];
    for (const f of [...this.flying]) {
      if (f.kind === 'grenade') {
        f.fuse -= dt;
        flyStep(this.phys, f, dt);
        if (f.fuse <= 0 || f.y < -5) { this.#remove(f); this.hooks.explodeAt(f.x, f.y, f.z, f.by); }
      } else {
        const hit = flyStep(this.phys, f, dt, true);
        if (hit || f.y < -5) {                       // molotov smashes on anything it touches
          this.#remove(f);
          const fire = { x: f.x, y: f.y, z: f.z, r: T.fireRadius, t: T.fireTime, by: f.by };
          this.fires.push(fire);
          events.push({ t: 'fire', x: r2(fire.x), y: r2(fire.y), z: r2(fire.z), r: fire.r, life: fire.t });
        }
      }
    }
    for (const fire of [...this.fires]) {
      fire.t -= dt;
      fire.acc = (fire.acc || 0) + dt;
      if (fire.acc >= BURN_TICK) { this.hooks.burn(fire.x, fire.y, fire.z, fire.r, fire.acc, fire.by); fire.acc = 0; }
      if (fire.t <= 0) this.fires.splice(this.fires.indexOf(fire), 1);
    }
    return events;
  }

  #remove(f) { this.flying.splice(this.flying.indexOf(f), 1); }

  /** Snapshot rows: [id, kind 0 grenade | 1 molotov, x, y, z] */
  snapshot() {
    return this.flying.map((f) => [f.id, f.kind === 'grenade' ? 0 : 1, r2(f.x), r2(f.y), r2(f.z)]);
  }
}

const r2 = (v) => Math.round(v * 100) / 100;
