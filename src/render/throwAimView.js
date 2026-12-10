/** The dotted throwing arc and the landing ring shown while holding a grenade or molotov. Rendering only. */
import * as THREE from 'three';

const MAX_PTS = 200;

export class ThrowAimView {
  constructor(scene) {
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PTS * 3), 3));
    this.line = new THREE.Line(this.geo, new THREE.LineDashedMaterial({ color: '#ffe08a', dashSize: 0.25, gapSize: 0.15, transparent: true, opacity: 0.9, depthTest: false }));
    this.line.frustumCulled = false;
    this.line.renderOrder = 10;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 28), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.8, depthTest: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 10;
    this.line.visible = this.ring.visible = false;
    scene.add(this.line, this.ring);
  }

  /** arc: { pts, land } from predictArc, or null to hide. dangerRadius: show the blast size on the ring. */
  update(arc, dangerRadius = 1) {
    if (!arc) { this.line.visible = this.ring.visible = false; return; }
    const pos = this.geo.attributes.position;
    const n = Math.min(MAX_PTS, arc.pts.length);
    for (let i = 0; i < n; i++) pos.setXYZ(i, arc.pts[i].x, arc.pts[i].y, arc.pts[i].z);
    pos.needsUpdate = true;
    this.geo.setDrawRange(0, n);
    this.line.computeLineDistances();
    this.line.visible = true;
    this.ring.visible = !!arc.land;
    if (arc.land) {
      this.ring.position.set(arc.land.x, arc.land.y + 0.05, arc.land.z);
      this.ring.scale.setScalar(dangerRadius / 0.5);
    }
  }
}
