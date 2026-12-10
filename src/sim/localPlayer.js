/**
 * The player this browser controls: walking, sprinting, jumping, gravity, knockback and stances
 * (stand / crouch / prone), using Rapier's character controller so walls, cars and crates block you.
 * Health and down/dead state come from the host.
 */
import { CFG } from '../config.js';
import { GROUPS } from './physics.js';

const P = CFG.PLAYER;
export const CAPSULE_CENTER = P.halfHeight + P.radius;   // feet to capsule centre, standing

/** Capsule size, eye height, speed and aim steadiness per stance. */
export const STANCES = {
  stand: { halfHeight: P.halfHeight, eye: P.eye, speed: 1, spread: 1 },
  crouch: { halfHeight: 0.25, eye: 1.05, speed: 0.55, spread: 0.6 },
  prone: { halfHeight: 0.02, eye: 0.45, speed: 0.25, spread: 0.35 },
};
export const STANCE_IDS = ['stand', 'crouch', 'prone'];

export class LocalPlayer {
  constructor(phys, spawn) {
    this.phys = phys;
    const { body, collider } = phys.addKinematicCapsule(spawn.x, CAPSULE_CENTER + 0.05, spawn.z, P.halfHeight, P.radius, GROUPS.player, { kind: 'player', id: 'local' });
    this.body = body;
    this.collider = collider;
    this.pos = { x: spawn.x, y: CAPSULE_CENTER, z: spawn.z };
    this.prev = { ...this.pos };      // position one tick ago, for smooth drawing
    this.vy = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.knock = { x: 0, z: 0 };
    this.speed = 0;          // horizontal speed, for animation
    this.grounded = true;
    this.state = 'alive';    // alive | down | dead (from host)
    this.hp = P.maxHp;
    this.stance = 'stand';
    this.carrying = false;   // set by the game when holding an object
    this.dragging = false;
    this.hands = 1;          // what's in hand (pose.w), set by the game: changes run speed
    this.speedMul = 1;       // boost / using an item while walking, set by the game   // set by the game when pushing/pulling something big
    this.emoteT = 0;
  }

  get feetY() { return this.pos.y - this.#center(this.stance); }
  get eyeY() { return this.feetY + STANCES[this.stance].eye; }
  get spreadMul() { return STANCES[this.stance].spread; }

  #center(st) { return STANCES[st].halfHeight + P.radius; }

  /** Toggle a stance (pressing crouch again stands up). Returns false if there is no headroom. */
  toggleStance(target) {
    const next = this.stance === target ? 'stand' : target;
    return this.setStance(next);
  }

  setStance(next) {
    if (next === this.stance) return true;
    const feet = this.feetY;
    const newCenter = feet + this.#center(next);
    if (STANCES[next].halfHeight > STANCES[this.stance].halfHeight && !this.#roomFor(next, newCenter)) return false;
    this.collider.setHalfHeight(STANCES[next].halfHeight);
    this.stance = next;
    this.pos.y = newCenter;
    this.body.setTranslation(this.pos, true);
    this.body.setNextKinematicTranslation(this.pos);
    return true;
  }

  /** Headroom check: would the bigger capsule overlap anything solid? */
  #roomFor(st, centerY) {
    const shape = new this.phys.R.Capsule(STANCES[st].halfHeight, P.radius - 0.02);
    let blocked = false;
    this.phys.world.intersectionsWithShape({ x: this.pos.x, y: centerY + 0.02, z: this.pos.z }, { x: 0, y: 0, z: 0, w: 1 }, shape,
      () => { blocked = true; return false; }, undefined, GROUPS.player, this.collider);
    return !blocked;
  }

  update(dt, input) {
    this.prev = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    this.yaw = input.yaw;
    this.pitch = input.pitch;
    this.emoteT = Math.max(0, this.emoteT - dt);
    if (this.state === 'dead') { this.speed = 0; return; }

    const down = this.state === 'down';
    if (down && this.stance !== 'stand') this.setStance('stand');
    const st = STANCES[this.stance];
    let maxSpeed = down ? 0.9 : (input.sprint && this.stance === 'stand' && !this.carrying && !this.dragging ? P.sprint : P.walk) * st.speed;
    if (this.carrying) maxSpeed *= 0.75;
    if (this.dragging) maxSpeed *= 0.55;
    maxSpeed *= (P.handSpeed[this.hands] ?? 1) * this.speedMul;
    let mx = input.right, mz = -input.forward;            // local move: -z is forward
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    if (len > 0.1) this.emoteT = 0;                         // moving cancels a dance
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const wx = (mx * c + mz * s) * maxSpeed;
    const wz = (-mx * s + mz * c) * maxSpeed;

    this.vy -= P.gravity * dt;
    if (this.grounded && input.jump && !down) {
      if (this.stance !== 'stand') this.setStance('stand');   // jump also stands you up
      else this.vy = P.jump;
    }
    this.knock.x *= Math.exp(-6 * dt);
    this.knock.z *= Math.exp(-6 * dt);

    const res = this.phys.moveCharacter(this.body, this.collider,
      (wx + this.knock.x) * dt, this.vy * dt, (wz + this.knock.z) * dt, GROUPS.player);
    this.grounded = res.grounded;
    if (this.grounded && this.vy < 0) this.vy = -1;
    if (this.vy > 0 && res.moved.y < this.vy * dt * 0.5) this.vy = 0;   // bumped head
    this.speed = Math.hypot(res.moved.x, res.moved.z) / dt;
    this.pos = { x: res.x, y: res.y, z: res.z };
    if (this.pos.y < -10) this.teleport(0, 0);
  }

  push(dx, dz, force) {
    const l = Math.hypot(dx, dz) || 1;
    const k = this.stance === 'prone' ? 0.3 : 1;
    this.knock.x += (dx / l) * force * k;
    this.knock.z += (dz / l) * force * k;
  }

  /** Where to draw me: between the last two physics ticks (alpha 0..1), so movement looks smooth. */
  drawPos(alpha) {
    const a = this.prev, b = this.pos;
    if (Math.hypot(b.x - a.x, b.z - a.z) > 2) return { ...b };   // a jump (teleport): don't smear it
    return { x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha, z: a.z + (b.z - a.z) * alpha };
  }

  teleport(x, z) {
    this.setStance('stand');
    this.pos = { x, y: CAPSULE_CENTER + 0.05, z };
    this.prev = { ...this.pos };
    this.vy = 0;
    this.body.setTranslation(this.pos, true);
    this.body.setNextKinematicTranslation(this.pos);
  }

  emote() { this.emoteT = 4; }

  /** Put the capsule somewhere without walking there (being carried, being put down). */
  placeAt(x, y, z) {
    if (this.stance !== 'stand') this.setStance('stand');
    this.pos = { x, y, z };
    this.prev = { ...this.pos };
    this.vy = 0;
    this.speed = 0;
    this.body.setTranslation(this.pos, true);
    this.body.setNextKinematicTranslation(this.pos);
  }

  /** Pose sent to the host. */
  /** extra: { w: what's in hand, rl: reload progress } from the game. */
  pose(holdE, extra = {}) {
    return {
      w: extra.w ?? 1, rl: extra.rl ?? 0,
      x: r2(this.pos.x), y: r2(this.pos.y), z: r2(this.pos.z), yaw: r3(this.yaw), pitch: r3(this.pitch), spd: r2(this.speed),
      e: holdE ? 1 : 0, st: STANCE_IDS.indexOf(this.stance), em: this.emoteT > 0 ? 1 : 0,
    };
  }
}

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
