/**
 * Body poses the model files don't have, built on top of whatever clip is playing:
 *  - crouch: knees bent, hips low, back leaning a little (legs keep stepping when moving)
 *  - prone: lying on the belly, rifle-crawl with arms and legs
 *  - knocked down: kneeling and slumped, one hand on the wound, shuffling on the knees
 *  - carried: limp over a teammate's shoulder
 * Limbs are aimed in the body's own frame (forward -z, up +y, right +x), so it works on any skeleton.
 * Poses fade in and out, and the body is lowered so whatever touches the ground (feet, knees, belly)
 * rests on it. Rendering only.
 */
import * as THREE from 'three';
import { aimBone } from './boneIk.js';

const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
const q = new THREE.Quaternion();
const FADE_RATE = 7;                 // pose weight change per second
const v = (x, y, z) => new THREE.Vector3(x, y, z).normalize();

/** Target directions per bone in the body frame; s = -1 for the left side, +1 for the right. */
const POSES = {
  crouch: (ph, mv) => ({
    spine: v(0, 0.93, -0.36),
    thigh: (s) => swing(v(0, -0.6, -0.8), s * Math.sin(ph) * 0.5 * mv),
    shin: (s) => swing(v(0, -0.96, 0.28), s * Math.sin(ph) * 0.3 * mv),
  }),
  prone: (ph, mv) => ({
    spine: v(0, 1, 0.12),
    head: v(0, 0.75, 0.66),                        // chin up: looks ahead along the ground
    thigh: (s) => v(s * (0.12 + 0.3 * Math.max(0, s * Math.sin(ph)) * mv), -1, 0.02),
    shin: (s) => v(s * 0.08, -1, 0.15 + 0.6 * Math.max(0, s * Math.sin(ph)) * mv),
    upArm: (s) => v(s * 0.45, 0.55 + 0.35 * s * Math.sin(ph) * mv, -0.72),
    loArm: (s) => v(-s * 0.35, 0.75, -0.5),
  }),
  down: (ph, mv) => ({
    spine: v(0, 0.82, -0.57),
    head: v(0, 0.85, -0.53),
    thigh: (s) => swing(v(0, -0.94, -0.33), s * Math.sin(ph) * 0.3 * mv),
    shin: (s) => v(0, -0.12, 1),
    // right hand pressed on the belly, left arm propping the body up
    upArm: (s) => (s > 0 ? v(0.15, -0.75, -0.65) : swing(v(-0.2, -0.85, -0.5), Math.sin(ph) * 0.35 * mv)),
    loArm: (s) => (s > 0 ? v(-0.85, 0.25, -0.45) : v(-0.1, -0.9, -0.4)),
  }),
  carried: () => ({
    spine: v(0, 1, 0),
    upArm: (s) => v(s * 0.1, 0.2, -1),            // arms hang towards the ground
    loArm: (s) => v(0, 0.1, -1),
    thigh: (s) => v(s * 0.05, -1, 0.1),
    shin: (s) => v(0, -0.9, 0.45),
  }),
};

/** Swing a direction forwards/backwards (about the body's sideways axis). */
function swing(dir, ang) { return dir.applyAxisAngle(SIDE, ang); }
const SIDE = new THREE.Vector3(1, 0, 0);

export class StancePose {
  /** model: the skinned model; body: the group that carries yaw/lean (the "pose" group). */
  constructor(model, body) {
    this.body = body;
    const find = (re) => { let o = null; model.traverse((x) => { if (!o && re.test(x.name)) o = x; }); return o; };
    const side = (s) => {
      const L = s < 0;
      const thigh = find(L ? /^(upperlegl|leftupleg)$/i : /^(upperlegr|rightupleg)$/i);
      const shin = find(L ? /^(lowerlegl|leftleg)$/i : /^(lowerlegr|rightleg)$/i);
      const foot = find(L ? /^(footl|leftfoot)$/i : /^(footr|rightfoot)$/i);
      const shinEnd = find(L ? /^lowerlegl_end$/i : /^lowerlegr_end$/i) || foot;
      const upArm = find(L ? /^(upperarml|leftarm)$/i : /^(upperarmr|rightarm)$/i);
      const loArm = find(L ? /^(lowerarml|leftforearm)$/i : /^(lowerarmr|rightforearm)$/i);
      const hand = find(L ? /^(palml|lefthand)$/i : /^(palmr|righthand)$/i);
      return { s, thigh, shin, foot, shinEnd, upArm, loArm, hand, footLoose: !!(foot && shin && foot.parent !== shin) };
    };
    this.sides = [side(-1), side(1)];
    this.spine = find(/^(abdomen|spine)$/i);
    this.spineChild = this.spine?.children.find((c) => c.isBone) || null;
    this.head = find(/^head$/i);
    this.headEnd = find(/^(head_end|headtop_end)$/i);
    this.hips = find(/^hips$/i);
    this.ok = this.sides.every((x) => x.thigh && x.shin && x.shinEnd) && !!this.spine;
    this.w = { crouch: 0, prone: 0, down: 0, carried: 0 };
    this.phase = 0;
    this.restFoot = null;
  }

  /** target: 'stand' | 'crouch' | 'prone' | 'down' | 'carried'; speed in m/s. Call right after the mixer update. */
  apply(target, speed, dt) {
    if (!this.ok) return;
    if (this.restFoot == null) this.restFoot = this.#lowest(['foot'], 0) ?? 0.08;   // ankle height standing
    let any = false;
    for (const k in this.w) {
      const goal = k === target ? 1 : 0;
      this.w[k] += Math.sign(goal - this.w[k]) * Math.min(Math.abs(goal - this.w[k]), dt * FADE_RATE);
      if (this.w[k] > 0.001) any = true;
    }
    if (!any) return;
    const moving = Math.min(1, speed / 1.2);
    this.phase += dt * (target === 'crouch' ? 7 : 4) * moving;

    // Lying poses tip the whole body forwards from the feet, then slide it back over the spot.
    const lie = Math.max(this.w.prone, this.w.carried);
    this.body.rotation.x = -Math.PI / 2 * lie;
    this.body.position.z = 0.8 * this.w.prone;
    this.body.updateMatrixWorld(true);

    for (const k in this.w) if (this.w[k] > 0.001) this.#pose(POSES[k](this.phase, moving), this.w[k]);

    // Rest on the ground: feet when crouching, knees when kneeling, belly when prone.
    if (this.w.carried < 0.5) {
      const [probes, contact] = target === 'prone' ? [['hips', 'spine', 'shin'], 0.14]
        : target === 'down' ? [['shin', 'shinEnd'], 0.07] : [['foot'], this.restFoot];
      const low = this.#lowest(probes, 0);
      const w = Math.max(this.w.crouch, this.w.prone, this.w.down);
      if (low != null) this.body.position.y = (contact - low) * w;
      this.body.updateMatrixWorld(true);
    }
  }

  #pose(p, w) {
    const bq = this.body.getWorldQuaternion(q);
    const aimTo = (bone, child, dir) => {
      if (!bone || !child || !dir) return;
      bone.getWorldPosition(a);
      child.getWorldPosition(b);
      const len = b.distanceTo(a);
      d.copy(dir).applyQuaternion(bq);                            // body frame -> world
      const cur = b.sub(a).normalize();
      d.lerp(cur, 1 - w).normalize();                             // fade between the clip and the pose
      aimBone(bone, child, d.multiplyScalar(len).add(a));
    };
    aimTo(this.spine, this.spineChild, p.spine);
    aimTo(this.head, this.headEnd, p.head);
    for (const sd of this.sides) {
      aimTo(sd.thigh, sd.shin, p.thigh?.(sd.s));
      aimTo(sd.shin, sd.shinEnd, p.shin?.(sd.s));
      if (sd.footLoose) {                                         // feet not parented to the legs: put them back on the shins
        sd.shinEnd.getWorldPosition(a);
        sd.foot.parent.worldToLocal(a);
        sd.foot.position.copy(a);
        sd.foot.updateMatrixWorld(true);
      }
      aimTo(sd.upArm, sd.loArm, p.upArm?.(sd.s));
      aimTo(sd.loArm, sd.hand, p.loArm?.(sd.s));
    }
  }

  /** Lowest point (height above the character's feet spot) among the named bones. */
  #lowest(names, def) {
    const rootY = this.body.parent ? this.body.parent.getWorldPosition(a).y : 0;
    let low = null;
    const check = (o) => { if (!o) return; o.getWorldPosition(b); const y = b.y - rootY; if (low == null || y < low) low = y; };
    for (const n of names) {
      if (n === 'hips') check(this.hips);
      else if (n === 'spine') check(this.spineChild);
      else for (const sd of this.sides) check(n === 'foot' ? sd.foot || sd.shinEnd : sd[n]);
    }
    return low ?? def;
  }
}
