/** Short-lived visual effects: bullet tracers, muzzle flashes, blood, sparks, explosions, screen shake. */
import * as THREE from 'three';

const MAX_PARTICLES = 400;

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.tracers = [];
    this.flashes = [];
    this.booms = [];
    this.shake = 0;

    // Particles: one instanced mesh, per-instance colour, simple gravity.
    this.pGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    this.pMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.pMesh = new THREE.InstancedMesh(this.pGeo, this.pMat, MAX_PARTICLES);
    this.pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pMesh.frustumCulled = false;
    this.pMesh.count = 0;
    scene.add(this.pMesh);
    this.particles = [];
    this.tmp = new THREE.Object3D();
    this.col = new THREE.Color();

    this.tracerMat = new THREE.LineBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: 0.9 });
    this.flashMat = new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    this.flashGeo = new THREE.SphereGeometry(0.12, 6, 6);
    this.boomGeo = new THREE.SphereGeometry(1, 16, 12);
    this.light = new THREE.PointLight('#ffb060', 0, 18, 2);   // one shared light for flashes/explosions
    scene.add(this.light);
  }

  tracer(from, to) {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...from), new THREE.Vector3(...to)]);
    const line = new THREE.Line(geo, this.tracerMat.clone());
    this.scene.add(line);
    this.tracers.push({ obj: line, life: 0.07 });
  }

  muzzle(pos) {
    const m = new THREE.Mesh(this.flashGeo, this.flashMat);
    m.position.set(...pos);
    m.scale.setScalar(1 + Math.random());
    this.scene.add(m);
    this.flashes.push({ obj: m, life: 0.05 });
    this.#flashLight(pos, 3, 0.05);
  }

  blood(pos, dir, n = 10) {
    for (let i = 0; i < n; i++) {
      this.#spawn(pos, [dir[0] * 2 + rnd(2), 1 + Math.random() * 2, dir[2] * 2 + rnd(2)], '#7a0c0c', 0.6 + Math.random() * 0.4, 1.4);
    }
  }

  sparks(pos, n = 6) {
    for (let i = 0; i < n; i++) this.#spawn(pos, [rnd(3), Math.random() * 3, rnd(3)], '#ffd070', 0.25, 0.6);
  }

  explosion(pos) {
    const m = new THREE.Mesh(this.boomGeo, new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.set(...pos);
    this.scene.add(m);
    this.booms.push({ obj: m, life: 0.5, max: 0.5 });
    for (let i = 0; i < 40; i++) this.#spawn(pos, [rnd(12), 3 + Math.random() * 9, rnd(12)], i % 3 ? '#ff8a2a' : '#3a3a3a', 0.8 + Math.random() * 0.8, 2.2);
    this.#flashLight(pos, 40, 0.35);
    this.shake = Math.max(this.shake, 0.6);
  }

  #flashLight(pos, intensity, life) {
    this.light.position.set(pos[0], pos[1] + 0.5, pos[2]);
    this.light.intensity = intensity;
    this.lightLife = life;
    this.lightMax = life;
    this.lightPeak = intensity;
  }

  #spawn(pos, vel, color, life, size) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({ p: [...pos], v: vel, color, life, max: life, size });
  }

  update(dt) {
    for (const list of [this.tracers, this.flashes]) {
      for (const e of [...list]) {
        e.life -= dt;
        if (e.obj.material.opacity !== undefined && list === this.tracers) e.obj.material.opacity = Math.max(0, e.life / 0.07);
        if (e.life <= 0) {
          this.scene.remove(e.obj);
          if (list === this.tracers) { e.obj.geometry.dispose(); e.obj.material.dispose(); }
          list.splice(list.indexOf(e), 1);
        }
      }
    }
    for (const b of [...this.booms]) {
      b.life -= dt;
      const k = 1 - b.life / b.max;
      b.obj.scale.setScalar(1 + k * 5);
      b.obj.material.opacity = Math.max(0, 0.9 * (1 - k));
      if (b.life <= 0) { this.scene.remove(b.obj); b.obj.material.dispose(); this.booms.splice(this.booms.indexOf(b), 1); }
    }
    if (this.lightLife > 0) {
      this.lightLife -= dt;
      this.light.intensity = Math.max(0, this.lightPeak * (this.lightLife / this.lightMax));
    }
    this.shake = Math.max(0, this.shake - dt * 1.5);

    let n = 0;
    for (const p of [...this.particles]) {
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(this.particles.indexOf(p), 1); continue; }
      p.v[1] -= 12 * dt;
      p.p[0] += p.v[0] * dt; p.p[1] += p.v[1] * dt; p.p[2] += p.v[2] * dt;
      if (p.p[1] < 0.03) { p.p[1] = 0.03; p.v[0] *= 0.5; p.v[2] *= 0.5; p.v[1] = 0; }
      this.tmp.position.set(p.p[0], p.p[1], p.p[2]);
      this.tmp.scale.setScalar(p.size * (0.4 + 0.6 * (p.life / p.max)));
      this.tmp.updateMatrix();
      this.pMesh.setMatrixAt(n, this.tmp.matrix);
      this.pMesh.setColorAt(n, this.col.set(p.color));
      n++;
    }
    this.pMesh.count = n;
    this.pMesh.instanceMatrix.needsUpdate = true;
    if (this.pMesh.instanceColor) this.pMesh.instanceColor.needsUpdate = true;
  }
}

const rnd = (s) => (Math.random() - 0.5) * s;
