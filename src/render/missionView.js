/**
 * 3D mission props: a machine at every mission site (generator, switches, radio tower, consoles,
 * valves, escape bus pump) plus light beams over the current objectives and a ring for defend zones.
 */
import * as THREE from 'three';
import { mat } from './humanoid.js';

const BEAM_COLORS = ['#ffd34a', '#5ee36b', '#ff7a4a'];

export class MissionView {
  constructor(scene, sites) {
    this.scene = scene;
    this.beams = [];
    for (const [name, s] of Object.entries(sites)) scene.add(this.#machine(name, s));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 48), new THREE.MeshBasicMaterial({ color: '#ffd34a', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.06;
    this.ring.visible = false;
    scene.add(this.ring);
  }

  #machine(name, s) {
    const g = new THREE.Group();
    g.position.set(s.x, s.fy || 0, s.z);
    const box = (w, h, d, color, x = 0, y = h / 2, z = 0, extra) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, extra));
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    if (name === 'generator') {
      box(2.2, 1.3, 1.3, '#4c6a3a'); box(2.3, 0.15, 1.4, '#2a2a2a', 0, 1.35);
      box(0.25, 0.9, 0.25, '#333', 0.8, 1.8);   // exhaust
      box(0.5, 0.35, 0.05, '#f2c230', -0.5, 0.8, 0.66);
    } else if (name === 'consoleA' && s.fy > 0) {     // rooftop antenna
      box(0.1, 4, 0.1, '#9aa0a6', 0, 2);
      box(1.2, 0.06, 0.06, '#9aa0a6', 0, 3.6); box(0.8, 0.06, 0.06, '#9aa0a6', 0, 3.1);
      box(0.9, 1.0, 0.5, '#3a4250', 0.9);
    } else if (name.startsWith('switch') || name.startsWith('console')) {
      box(0.9, 1.5, 0.5, name.startsWith('switch') ? '#5a5f66' : '#3a4250');
      box(0.6, 0.4, 0.05, name.startsWith('switch') ? '#f2c230' : '#3ad1ff', 0, 1.1, 0.26, { emissive: name.startsWith('switch') ? '#3a2a00' : '#06303a' });
    } else if (name === 'tower') {
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.15, 14, 0.15, '#8a8f96', x, 7, z);
      for (let y = 2; y < 14; y += 3) box(2.2, 0.1, 2.2, '#8a8f96', 0, y);
      box(0.3, 0.3, 0.3, '#ff3a22', 0, 14.3, 0, { emissive: '#ff2200' });
      box(1.6, 1.1, 1.1, '#3a4250', 0, 0.55, 2.2);
    } else if (name.startsWith('valve')) {
      box(0.3, 1.0, 0.3, '#7a5a2a');
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.05, 6, 16), mat('#c22'));
      wheel.position.set(0, 1.05, 0); wheel.rotation.x = Math.PI / 2;
      g.add(wheel);
      box(1.6, 0.25, 0.25, '#7a5a2a', 0, 0.4);
    } else if (name.startsWith('radio')) {             // police radio dials A / B / C
      box(0.8, 1.1, 0.5, '#2e3440');
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 16), mat('#d9d2b0'));
      dial.position.set(0, 0.8, 0.28); dial.rotation.x = Math.PI / 2;
      g.add(dial);
      box(0.12, 0.12, 0.02, '#3ad1ff', 0, 1.0, 0.26, { emissive: '#06303a' });
    } else if (name === 'barricade') {                // army barricade across the south road
      for (let x = -5.5; x <= 5.5; x += 1.6) box(1.5, 1.1, 0.8, '#8d8a80', x, 0.55);
      for (let x = -4.8; x <= 4.8; x += 1.6) box(1.3, 0.5, 0.6, '#6b6142', x, 1.35);
      box(12, 0.08, 0.08, '#b8b8b8', 0, 1.9);
      this.barricade = g;
    } else if (name === 'bus') {
      box(0.6, 1.2, 0.6, '#c99a2e'); box(0.15, 0.6, 0.15, '#222', 0.2, 1.4);
    }
    return g;
  }

  /** ms: mission snapshot from the host. */
  update(ms, t) {
    const tg = ms?.tg || [];
    while (this.beams.length < tg.length) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 40, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd34a', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
      b.position.y = 20;
      this.scene.add(b);
      this.beams.push(b);
    }
    this.beams.forEach((b, i) => {
      const g = tg[i];
      b.visible = !!g;
      if (!g) return;
      b.position.set(g[0], (g[4] || 0) + 20, g[1]);
      b.material.color.set(BEAM_COLORS[g[3]] || BEAM_COLORS[0]);
      b.material.opacity = 0.14 + Math.sin(t * 3 + i) * 0.05;
    });
    if (this.barricade) this.barricade.visible = !tg.some((g) => String(g[2]).endsWith('GAP'));   // blown open
    const z = ms?.zone;
    const defend = ms?.text && tg.some((g) => String(g[2]).endsWith('DEFEND'));
    this.ring.visible = !!(z && defend);
    if (this.ring.visible) {
      this.ring.position.x = z.x;
      this.ring.position.z = z.z;
      this.ring.scale.setScalar(z.r);
    }
  }
}
