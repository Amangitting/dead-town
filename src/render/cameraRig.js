/**
 * Over-the-shoulder third-person camera that pulls in when a wall is behind the player,
 * plus the aim ray (from the camera through the crosshair).
 */
import * as THREE from 'three';

const OUTDOOR = { right: 1.0, up: 0.35, back: 3.4 };
const INDOOR = { right: 0.55, up: 0.2, back: 2.1 };   // tighter over-the-shoulder view in rooms
const ADS = { right: 0.6, up: 0.12, back: 1.4 };       // aiming down sights: close over the shoulder
const SCOPE = { right: 0.0, up: 0.0, back: 0.0 };      // looking through a scope: at the eye

export class CameraRig {
  /** blockedDistance(from, dir, max) -> distance to the first wall, or max */
  constructor(camera, blockedDistance) {
    this.camera = camera;
    this.blocked = blockedDistance;
    this.dist = OUTDOOR.back;
    this.off = { ...OUTDOOR };
    this.indoor = false;
    this.shakeOff = new THREE.Vector3();
  }

  /** target: eye position {x,y,z}; yaw/pitch in radians; shake 0..1 */
  /** Switch between the street and room camera distances (eased). */
  setIndoor(on) { this.indoor = on; }
  /** 0: normal, 1: aiming, 2: through a scope. */
  setAim(mode) { this.aim = mode; }

  update(target, yaw, pitch, dt, shake = 0, down = false) {
    const goal = this.aim === 2 ? SCOPE : this.aim === 1 ? ADS : this.indoor ? INDOOR : OUTDOOR;
    const ease = this.aim ? 16 : 4;
    for (const k of ['right', 'up', 'back']) this.off[k] += (goal[k] - this.off[k]) * Math.min(1, dt * ease);
    const OFFSET = this.off;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fwd = new THREE.Vector3(-sy * cp, sp, -cy * cp);
    const right = new THREE.Vector3(cy, 0, -sy);
    const pivot = new THREE.Vector3(target.x, target.y - (down ? 1.0 : 0), target.z).addScaledVector(right, OFFSET.right).add(new THREE.Vector3(0, OFFSET.up, 0));
    const back = fwd.clone().negate();
    const want = this.blocked(pivot, back, OFFSET.back + 0.3) - 0.3;
    this.dist += (Math.max(this.aim === 2 ? 0 : 0.4, Math.min(OFFSET.back, want)) - this.dist) * Math.min(1, dt * (want < this.dist ? 30 : 6));
    const pos = pivot.clone().addScaledVector(back, this.dist);
    if (shake > 0) pos.add(this.shakeOff.set((Math.random() - 0.5) * shake * 0.4, (Math.random() - 0.5) * shake * 0.4, 0));
    this.camera.position.copy(pos);
    this.camera.lookAt(pos.clone().add(fwd));
    return { origin: pos, dir: fwd };
  }

  /** Slow orbit for the lobby background. */
  orbit(t) {
    this.camera.position.set(Math.sin(t * 0.05) * 40, 22, Math.cos(t * 0.05) * 40);
    this.camera.lookAt(0, 2, 0);
  }

  /** Watch a teammate while dead. */
  spectate(p, t) {
    this.camera.position.set(p.x + Math.sin(t * 0.3) * 7, p.y + 5, p.z + Math.cos(t * 0.3) * 7);
    this.camera.lookAt(p.x, p.y + 0.5, p.z);
  }
}
