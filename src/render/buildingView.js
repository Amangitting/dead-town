/**
 * Draws the open buildings: painted outside walls, plaster inside walls, wooden floors, concrete
 * stairs, railings, and doors that swing. When you are inside, every floor above you (and the roof)
 * is hidden so the camera can see you and the room you are in.
 */
import * as THREE from 'three';
import { facadeTexture, worldUVBox, FACADE_TILE } from './textures.js';
import { mat } from './humanoid.js';
import { mergeStatic } from './mergeStatic.js';
import { Assets } from './assets.js';
import { facadeMaterial } from './levelView.js';

const FACADES = [['#8a6f55', '#2c2520', 0.25], ['#6a7782', '#22272c', 0.2], ['#9a8462', '#3a3026', 0.3], ['#7a5d58', '#241c1a', 0.2]];

export class BuildingView {
  constructor(scene, interiors, notes = []) {
    this.scene = scene;
    this.facades = FACADES.map((f, i) => facadeMaterial(f, i));
    const A = (name, o, fallback) => Assets.material(name, o) || fallback;
    this.mats = {
      inner: A('plaster', { tile: 2, color: '#e8dcc8' }, mat('#c9bfae')),
      floor: A('laminate', { tile: 2, roughness: 0.6 }, mat('#6e4f35', { roughness: 0.7 })),
      stair: A('concrete', { tile: 1.5, color: '#b0aaa0' }, mat('#8d8780')),
      rail: mat('#2c2f33', { metalness: 0.5 }),
      roof: A('concrete', { tile: 3, color: '#6a6862' }, mat('#2a2b2e')),
      parapet: A('concrete', { tile: 2, color: '#5a5852' }, mat('#2a2b2e')),
    };
    this.doorMat = A('deck', { tile: 1.2, color: '#9a6a44', roughness: 0.7 }, mat('#5a3a22'));
    this.buildings = interiors.map((b) => this.#build(b));
    // Notes: glowing sheets of paper on the floor.
    const paper = new THREE.MeshBasicMaterial({ color: '#fff3c8' });
    for (const n of notes) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.02, 0.42), paper);
      m.position.set(n.x, n.fy + 0.03, n.z);
      m.rotation.y = n.id;
      this.attach(m, n.x, n.fy, n.z);
    }
    this.plankMat = Assets.material('deck', { tile: 1.5, color: '#b08a5a', roughness: 0.8 }) || mat('#8a6a42');
    this.doorMeshes = [];
    this.cut = null;
  }

  #build(b) {
    const levels = [];
    for (let k = 0; k <= b.floors; k++) { const g = new THREE.Group(); this.scene.add(g); levels.push(g); }
    for (const x of b.boxes) {
      const outer = x.kind === 'outer';
      const geo = outer ? worldUVBox(x.hx * 2, x.hy * 2, x.hz * 2, FACADE_TILE.w, FACADE_TILE.h) : worldUVBox(x.hx * 2, x.hy * 2, x.hz * 2, 1, 1);
      const m = new THREE.Mesh(geo, outer ? this.facades[b.style % 4] : this.mats[x.kind] || this.mats.inner);
      m.position.set(x.x, x.y, x.z);
      m.castShadow = x.kind === 'outer' || x.kind === 'roof';
      m.receiveShadow = true;
      levels[Math.min(x.floor, b.floors)].add(m);
    }
    for (const g of levels) mergeStatic(g);
    return { data: b, levels };
  }

  /** Add something at floor height fy to the right building floor (so it hides with that floor), or the street. */
  attach(obj, x, fy, z) {
    const bv = this.buildings.find((b) => x >= b.data.bounds.x0 && x <= b.data.bounds.x1 && z >= b.data.bounds.z0 && z <= b.data.bounds.z1);
    (bv ? bv.levels[Math.min(bv.levels.length - 1, Math.round(fy / 3.2))] : this.scene).add(obj);
  }

  /** Make door meshes on first use (the door set exists once the session is attached). */
  #ensureDoors(doors) {
    if (this.doorMeshes.length || !doors) return;
    for (const d of doors.list) {
      const pivot = new THREE.Group();
      pivot.position.set(d.x, d.y, d.z);
      const leaf = new THREE.Mesh(worldUVBox(Math.abs(d.dir[0]) > 0.5 ? d.w : 0.08, 2.24, Math.abs(d.dir[0]) > 0.5 ? 0.08 : d.w, 1, 1), this.doorMat);
      leaf.position.set(d.dir[0] * d.w / 2, 1.14, d.dir[1] * d.w / 2);
      leaf.castShadow = true;
      const knob = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), mat('#d9b44a', { metalness: 0.8 }));
      knob.position.set(d.dir[0] * (d.w - 0.12), 1.05, d.dir[1] * (d.w - 0.12));
      pivot.add(leaf, knob);
      // Planks nailed across, shown when the door is boarded up.
      const planks = new THREE.Group();
      const along = Math.abs(d.dir[0]) > 0.5;
      for (const [y, tilt] of [[0.45, 0.25], [1.15, -0.2], [1.85, 0.15]]) {
        const pl = new THREE.Mesh(new THREE.BoxGeometry(along ? d.w + 0.3 : 0.05, 0.18, along ? 0.05 : d.w + 0.3), this.plankMat);
        pl.position.set(d.dir[0] * d.w / 2 + (along ? 0 : 0.08), y, d.dir[1] * d.w / 2 + (along ? 0.08 : 0));
        pl.rotation[along ? 'z' : 'x'] = tilt;
        pl.castShadow = true;
        planks.add(pl);
      }
      planks.visible = false;
      pivot.add(planks);
      pivot.userData.planks = planks;
      this.scene.add(pivot);
      this.doorMeshes.push(pivot);
    }
  }

  /** doors: DoorSet; where: { b, floor } from locate() for the local player, or null. */
  update(doors, where) {
    this.#ensureDoors(doors);
    doors?.list.forEach((d, i) => {
      const m = this.doorMeshes[i];
      if (!m) return;
      const above = where && where.b.id === d.building && d.floor > where.floor;
      m.visible = d.state !== 2 && !above;
      m.rotation.y = d.angle;
      m.userData.planks.visible = d.state === 3;
    });
    const key = where ? `${where.b.id}:${where.floor}` : '';
    if (key === this.cut) return;
    this.cut = key;
    for (const bv of this.buildings) {
      const inside = where && where.b.id === bv.data.id;
      bv.levels.forEach((g, k) => { g.visible = !inside || k <= where.floor || (where.floor === bv.data.floors && k === bv.data.floors); });
    }
  }
}
