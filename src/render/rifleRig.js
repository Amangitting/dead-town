/**
 * Holds a rifle properly on top of any body animation: the gun sits at the right shoulder pointing
 * where the player aims (pitch), both hands are placed on it with two-bone IK, shots kick it back,
 * sprinting lowers it to a "low ready" carry, reloading tilts it while the left hand swaps the
 * magazine, and when holstered it is slung across the back (arms move freely). Works in world space,
 * so it doesn't care how the model's bones are oriented. Rendering only.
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
      chest: find(/^chest$|^torso$|spine.?2$|upper.?chest|^spine1?$/i),
    };
    const { chest, ...needed } = this.bones;
    this.ok = Object.values(needed).every(Boolean);
    this.root = root;
    this.gun = gun;
    this.kick = 0;
    this.low = 0;                                       // 0 aiming … 1 sprint carry
    this.mag = gun.getObjectByName('mag') || null;      // the magazine part (pulled out while reloading)
    if (this.ok) { gun.removeFromParent(); gun.scale.set(1, 1, 1); gun.rotation.set(0, 0, 0); root.add(gun); }
  }

  fire() { this.kick = 1; }

  /**
   * After the body animation: pitch in radians (+ = up), mode 'aim' | 'run' | 'reload' | 'back' | 'off',
   * reload: progress 0…1 (mode 'reload').
   */
  update(dt, pitch, mode, reload = 0) {
    if (!this.ok) return;
    this.gun.visible = mode !== 'off';
    if (this.mag) this.mag.visible = true;
    if (mode === 'off') return;
    if (mode === 'back') { this.#sling(); return; }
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

    // Reloading: tip the rifle over and down, left hand goes mag well → belt pouch → back.
    let leftLocal = null;
    if (mode === 'reload') {
      const tip = Math.sin(Math.min(1, reload / 0.15, (1 - reload) / 0.15) * Math.PI / 2);
      this.gun.rotation.set(THREE.MathUtils.lerp(aimPitch, -0.35, tip), Math.PI, 0.7 * tip);
      this.gun.position.y -= 0.08 * tip;
      const fwdR = new THREE.Vector3(0, 0, 1).applyEuler(this.gun.rotation);
      const well = this.gun.position.clone().addScaledVector(fwdR, 0.12).add(new THREE.Vector3(0, -0.1, 0));
      const pouch = new THREE.Vector3(-Math.sign(sh.x || 1) * 0.12, sh.y - 0.55, sh.z - 0.12);
      const away = reload > 0.2 && reload < 0.7;            // hand off the gun
      const k = away ? Math.sin(((reload - 0.2) / 0.5) * Math.PI) : 0;
      leftLocal = well.clone().lerp(pouch, k);
      if (this.mag) this.mag.visible = !(reload > 0.25 && reload < 0.6);   // old mag out, new mag in
    }

    // Hands: right on the grip, left under the barrel.
    const fwd = new THREE.Vector3(0, 0, 1).applyEuler(this.gun.rotation);
    const gp = this.gun.position;
    const right = root.localToWorld(gp.clone().addScaledVector(fwd, -0.02).add(new THREE.Vector3(0, -0.04, 0)));
    const left = root.localToWorld(leftLocal || gp.clone().addScaledVector(fwd, 0.26).add(new THREE.Vector3(0, -0.04, 0)));
    const out = (side) => root.localToWorld(new THREE.Vector3(side * 0.55, sh.y - 0.55, sh.z + 0.25));
    reach(upR, loR, handR, right, out(Math.sign(sh.x) || 1));
    reach(upL, loL, handL, left, out(-(Math.sign(sh.x) || 1)));
  }

  /** Holstered: the rifle hangs diagonally across the back, muzzle up over the left shoulder. */
  #sling() {
    const { shoulder, chest } = this.bones;
    this.root.updateMatrixWorld(true);
    (chest || shoulder).getWorldPosition(v1);
    const c = this.root.worldToLocal(v1.clone());
    shoulder.getWorldPosition(v2);
    const sh = this.root.worldToLocal(v2.clone());
    this.gun.position.set(0, (chest ? c.y + 0.02 : sh.y - 0.25), (chest ? c.z : sh.z) + 0.2);
    this.gun.rotation.set(-Math.PI / 2 + 0.12, 0, -Math.sign(sh.x || 1) * 0.95);
  }
}
