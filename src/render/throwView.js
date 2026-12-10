/**
 * Draws thrown grenades / molotovs (from the host's snapshot rows, eased between updates) and the
 * fire left by a molotov. Rendering only.
 */
import * as THREE from 'three';

const FLAMES = 22;

export class ThrowView {
  constructor(scene) {
    this.scene = scene;
    this.meshes = new Map();       // id -> mesh
    this.fires = [];
    this.geo = {
      grenade: new THREE.SphereGeometry(0.07, 10, 8),
      bottle: new THREE.CylinderGeometry(0.035, 0.045, 0.24, 8),
      flame: new THREE.ConeGeometry(0.22, 0.8, 6, 1, true),
    };
    this.mat = {
      grenade: new THREE.MeshStandardMaterial({ color: '#3f4a2a', roughness: 0.6, metalness: 0.3 }),
      bottle: new THREE.MeshStandardMaterial({ color: '#6a8a3a', roughness: 0.2, transparent: true, opacity: 0.85 }),
      flame: new THREE.MeshBasicMaterial({ color: '#ff8a2a', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      glow: new THREE.MeshBasicMaterial({ color: '#ff5a10', transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }),
    };
  }

  /** rows: [[id, kind 0 grenade | 1 molotov, x, y, z], …] */
  update(rows = [], dt = 0.016) {
    const seen = new Set();
    const k = 1 - Math.exp(-dt * 25);
    for (const [id, kind, x, y, z] of rows) {
      seen.add(id);
      let m = this.meshes.get(id);
      if (!m) {
        m = new THREE.Mesh(kind === 0 ? this.geo.grenade : this.geo.bottle, kind === 0 ? this.mat.grenade : this.mat.bottle);
        m.position.set(x, y, z);
        this.scene.add(m);
        this.meshes.set(id, m);
      }
      m.position.lerp(new THREE.Vector3(x, y, z), k);
      m.rotation.x += dt * 9;
      m.rotation.z += dt * 5;
    }
    for (const [id, m] of this.meshes) if (!seen.has(id)) { this.scene.remove(m); this.meshes.delete(id); }
    this.#updateFires(dt);
  }

  /** A molotov burst into a fire zone of radius r for `life` seconds. */
  fire(x, y, z, r, life) {
    const g = new THREE.Group();
    g.position.set(x, y + 0.02, z);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 24), this.mat.glow);
    disc.rotation.x = -Math.PI / 2;
    g.add(disc);
    const flames = [];
    for (let i = 0; i < FLAMES; i++) {
      const f = new THREE.Mesh(this.geo.flame, this.mat.flame);
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r * 0.9;
      f.position.set(Math.cos(a) * d, 0.35, Math.sin(a) * d);
      f.userData.phase = Math.random() * 10;
      g.add(f);
      flames.push(f);
    }
    this.scene.add(g);
    this.fires.push({ g, flames, life, max: life, t: 0 });
  }

  #updateFires(dt) {
    for (const f of [...this.fires]) {
      f.life -= dt;
      f.t += dt;
      const fade = Math.min(1, f.life / 1.5, f.t / 0.3);
      for (const fl of f.flames) {
        const s = (0.6 + 0.5 * Math.abs(Math.sin(f.t * 9 + fl.userData.phase))) * fade;
        fl.scale.set(s, s * (0.8 + 0.6 * Math.abs(Math.sin(f.t * 13 + fl.userData.phase))), s);
        fl.position.y = 0.4 * fl.scale.y;
      }
      if (f.life <= 0) { this.scene.remove(f.g); f.g.children[0].geometry.dispose(); this.fires.splice(this.fires.indexOf(f), 1); }
    }
  }
}
