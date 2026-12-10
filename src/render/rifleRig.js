/**
 * Holds a rifle properly on top of any body animation: the gun sits at the right shoulder pointing
 * where the player aims (pitch), both hands are placed on it with two-bone IK, shots kick it back,
 * and sprinting lowers it to a "low ready" carry. Works in world space, so it doesn't care how the
 * model's bones are oriented. Rendering only.
 */
import * as THREE from 'three';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();

/** Turn `bone` (world space) so the direction to `child` points at `target`. */
function aimBone(bone, child, target) {
  bone.getWorldPosition(v1);
  child.getWorldPosition(v2);
  const cur = v2.sub(v1).normalize();
  const want = v3.copy(target).sub(v1).normalize();
  if (cur.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) return;
  q1.setFromUnitVectors(cur, want);
  bone.getWorldQuaternion(q2);
  q2.premultiply(q1);                                  // new world rotation
  bone.parent.getWorldQuaternion(q1).invert();
  bone.quaternion.copy(q1.multiply(q2));               // back to the parent's space
  bone.updateMatrixWorld(true);
}

/** Two-bone IK: upper → lower → hand reaches `target`, elbow bending towards `pole`. */
function reach(upper, lower, hand, target, pole) {
  const s = upper.getWorldPosition(new THREE.Vector3());
  const e = lower.getWorldPosition(new THREE.Vector3());
  const w = hand.getWorldPosition(new THREE.Vector3());
  const a = s.distanceTo(e), b = e.distanceTo(w);
  const toT = v4.copy(target).sub(s);
  const d = THREE.MathUtils.clamp(toT.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  const n = toT.normalize();
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const p = pole.clone().sub(s);
  p.addScaledVector(n, -p.dot(n)).normalize();
  const elbow = s.clone().addScaledVector(n, x).addScaledVector(p, h);
  aimBone(upper, lower, elbow);
  aimBone(lower, hand, s.clone().addScaledVector(n, d));
}

export class RifleRig {
  /** root: the character's placed group; model: the skinned model; gun: the rifle mesh group (built pointing +z). */
  constructor(root, model, gun) {
    const find = (re) => { let b = null; model.traverse((o) => { if (!b && o.isBone && re.test(o.name)) b = o; }); return b; };
    this.bones = {
      upR: find(/^upperarmr$|upper.?arm.?r$|r.?upper.?arm/i), loR: find(/^lowerarmr$|lower.?arm.?r$|fore.?arm.?r$/i), handR: find(/^palmr$|hand.?r$/i),
      upL: find(/^upperarml$|upper.?arm.?l$|l.?upper.?arm/i), loL: find(/^lowerarml$|lower.?arm.?l$|fore.?arm.?l$/i), handL: find(/^palml$|hand.?l$/i),
      shoulder: find(/^shoulderr$|shoulder.?r$|clavicle.?r/i),
    };
    this.ok = Object.values(this.bones).every(Boolean);
    this.root = root;
    this.gun = gun;
    this.kick = 0;
    this.low = 0;                                       // 0 aiming … 1 sprint carry
    if (this.ok) { gun.removeFromParent(); gun.scale.set(1, 1, 1); gun.rotation.set(0, 0, 0); root.add(gun); }
  }

  fire() { this.kick = 1; }

  /** After the body animation: pitch in radians (+ = up), mode 'aim' | 'run' | 'off'. */
  update(dt, pitch, mode) {
    if (!this.ok) return;
    this.gun.visible = mode !== 'off';
    if (mode === 'off') return;
    this.kick = Math.max(0, this.kick - dt * 9);
    this.low += ((mode === 'run' ? 1 : 0) - this.low) * Math.min(1, dt * 8);
    const { upR, loR, handR, upL, loL, handL, shoulder } = this.bones;
    const root = this.root;
    root.updateMatrixWorld(true);

    // Gun placement in the character's own space (forward = -z, right = +x).
    shoulder.getWorldPosition(v1);
    const sh = root.worldToLocal(v1.clone());
    const aimPitch = THREE.MathUtils.lerp(THREE.MathUtils.clamp(pitch, -1.1, 1.1), -0.75, this.low) + this.kick * 0.12;
    const grip = new THREE.Vector3(sh.x * 1.3, sh.y - 0.07 - this.low * 0.2, sh.z - 0.2 + this.kick * 0.06);
    this.gun.position.copy(grip);
    this.gun.rotation.set(aimPitch, Math.PI + this.low * 0.5, this.low * 0.35);

    // Hands: right on the grip, left under the barrel.
    const fwd = new THREE.Vector3(0, 0, 1).applyEuler(this.gun.rotation);
    const right = root.localToWorld(grip.clone().addScaledVector(fwd, -0.02).add(new THREE.Vector3(0, -0.04, 0)));
    const left = root.localToWorld(grip.clone().addScaledVector(fwd, 0.26).add(new THREE.Vector3(0, -0.04, 0)));
    const out = (side) => root.localToWorld(new THREE.Vector3(side * 0.55, sh.y - 0.55, sh.z + 0.25));
    reach(upR, loR, handR, right, out(Math.sign(sh.x) || 1));
    reach(upL, loL, handL, left, out(-(Math.sign(sh.x) || 1)));
  }
}

