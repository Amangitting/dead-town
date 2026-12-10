/**
 * The path to your map marker, drawn on the ground as a trail of glowing arrows, plus a tall
 * light beam where the marker is, visible from far away. Rendering only.
 */
import * as THREE from 'three';

const MAX_DOTS = 90;
const GAP = 1.6;                   // metres between arrows
const AHEAD = 70;                  // only draw this much of the path in front of you

export class RouteView {
  constructor(scene) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.35); shape.lineTo(0.28, -0.2); shape.lineTo(0, -0.05); shape.lineTo(-0.28, -0.2); shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    geo.scale(1.7, 1, 1.7);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffd84a', transparent: true, opacity: 0.85, depthWrite: false });
    this.dots = new THREE.InstancedMesh(geo, mat, MAX_DOTS);
    this.dots.frustumCulled = false;
    this.dots.count = 0;
    this.dots.renderOrder = 2;
    scene.add(this.dots);

    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.35, 60, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: '#ffd84a', transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.beam.visible = false;
    scene.add(this.beam);
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.up = new THREE.Vector3(0, 1, 0);
    this.t = 0;
  }

  /** route: [{x,y,z}] from me to the marker (empty hides). mark: {x,z} or null. */
  update(route, mark, dt) {
    this.t += dt;
    this.beam.visible = !!mark;
    if (mark) this.beam.position.set(mark.x, 30, mark.z);
    let n = 0, walked = 0;
    const shift = (this.t * 1.5) % GAP;           // arrows creep forward along the path
    for (let i = 1; i < route.length && n < MAX_DOTS && walked < AHEAD; i++) {
      const a = route[i - 1], b = route[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.01) continue;
      const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
      this.q.setFromAxisAngle(this.up, yaw);              // the arrow's tip points along -z before turning
      for (let d = (i === 1 ? 1.2 : 0) + shift; d < len && n < MAX_DOTS; d += GAP) {
        const k = d / len;
        this.m.compose(new THREE.Vector3(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k + 0.06, a.z + (b.z - a.z) * k), this.q, ONE);
        this.dots.setMatrixAt(n++, this.m);
      }
      walked += len;
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
  }
}

const ONE = new THREE.Vector3(1, 1, 1);
