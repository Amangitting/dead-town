/**
 * Bone posing helpers shared by the rifle hold and the stance poses. World space, so they work on
 * any skeleton whatever its bone axes.
 */
import * as THREE from 'three';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();

/** Turn `bone` (world space) so the direction to `child` points at `target`. */
export function aimBone(bone, child, target) {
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
export function reach(upper, lower, hand, target, pole) {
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

