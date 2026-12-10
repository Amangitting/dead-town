/**
 * The squad lobby's 3D scene (like a battle-royale lobby): the squad stands side by side on a lit
 * platform in a dark warehouse, idling, you in the middle. Its own small scene and camera, drawn
 * instead of the town while you're in the lobby. Rendering only: who stands there comes from the roster.
 */
import * as THREE from 'three';
import { CFG } from '../config.js';
import { Assets } from './assets.js';
import { AnimatedCharacter } from './animatedCharacter.js';
import { buildHumanoid } from './humanoid.js';

const MODELS = ['man', 'woman', 'man', 'woman'];
const SPOTS = [0, -1.25, 1.25, -2.4];                   // x of the 1st, 2nd… person (me first, centre)
const SPOT_Z = [0, 0.45, 0.45, 1.0];

export class LobbyStage {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#14171d');
    this.scene.fog = new THREE.Fog('#14171d', 9, 22);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
    this.people = new Map();                           // id -> { ch, view, slot }
    this.t = 0;
    this.#build();
  }

  #build() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight('#9fb0d0', '#2a2018', 1.1));
    const key = new THREE.SpotLight('#ffe2b8', 60, 18, 0.55, 0.6, 1.4);
    key.position.set(1.5, 6, 4); key.target.position.set(0, 0.8, 0);
    const rim = new THREE.SpotLight('#ff5a3c', 30, 14, 0.7, 0.8, 1.4);
    rim.position.set(-3, 4, -4); rim.target.position.set(0, 1, 0);
    s.add(key, key.target, rim, rim.target);

    const floorMat = Assets.material('concrete', { tile: 6 }) || new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.9 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 40), floorMat);
    floor.rotation.x = -Math.PI / 2;
    s.add(floor);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.12, 40), new THREE.MeshStandardMaterial({ color: '#2b2f37', roughness: 0.6, metalness: 0.3 }));
    pad.position.y = 0.06;
    s.add(pad);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.03, 6, 60), new THREE.MeshBasicMaterial({ color: '#d9412b' }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.13;
    s.add(ring);

    // Backdrop: brick wall, crates, a barrel, a broken light: a safehouse, not a menu.
    const wallMat = Assets.material('brick', { tile: 5 }) || new THREE.MeshStandardMaterial({ color: '#4a3028' });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(22, 8, 0.4), wallMat);
    wall.position.set(0, 4, -5);
    s.add(wall);
    const crateMat = Assets.material('deck', { tile: 1 }) || new THREE.MeshStandardMaterial({ color: '#6b4a2a' });
    for (const [x, z, k, r] of [[-4.6, -3.6, 1.1, 0.2], [-4.4, -3.7, 0.8, -0.3], [4.8, -3.4, 1.2, 0.5], [3.7, -3.9, 0.9, 0.1]]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(k, k, k), crateMat);
      c.position.set(x, k / 2 + (x === -4.4 ? 1.1 : 0), z); c.rotation.y = r;
      s.add(c);
    }
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1, 16), Assets.material('rust', { tile: 1 }) || new THREE.MeshStandardMaterial({ color: '#7a3a20' }));
    barrel.position.set(5.6, 0.5, -1.8);
    s.add(barrel);
    this.bulb = new THREE.PointLight('#ffcf8a', 6, 9, 1.5);
    this.bulb.position.set(-3, 3.4, -3);
    s.add(this.bulb);
  }

  /** roster: [{ id, slot, … }], me first. Adds / removes the people standing on the platform. */
  #sync(roster, localId) {
    const order = [...roster].sort((a, b) => (a.id === localId ? -1 : b.id === localId ? 1 : a.slot - b.slot));
    const ids = new Set(order.map((p) => p.id));
    for (const [id, v] of this.people) if (!ids.has(id)) { this.scene.remove(v.view); v.ch?.dispose(); this.people.delete(id); }
    order.forEach((p, i) => {
      let v = this.people.get(p.id);
      if (!v) {
        const ch = AnimatedCharacter.create(MODELS[p.slot % 4], { height: 1.8, tint: p.slot >= 2 ? CFG.PLAYER.colors[p.slot % 4] : null, tintAmount: 0.3, weapon: true });
        const view = ch ? ch.root : buildHumanoid({ kind: 'player', color: CFG.PLAYER.colors[p.slot % 4] }).root;
        this.scene.add(view);
        v = { ch, view, slot: p.slot };
        this.people.set(p.id, v);
      }
      v.view.position.set(SPOTS[i], 0.12, SPOT_Z[i]);
      v.view.rotation.y = Math.PI + SPOTS[i] * 0.12;  // face the camera, turned slightly inwards
      v.index = i;
    });
  }

  /** Where each name tag goes (CSS pixels): [{ id, x, y }]. */
  anchors() {
    const out = [];
    const v3 = new THREE.Vector3();
    for (const [id, v] of this.people) {
      v3.set(v.view.position.x, 2.15, v.view.position.z).project(this.camera);
      out.push({ id, x: (v3.x * 0.5 + 0.5) * innerWidth, y: (-v3.y * 0.5 + 0.5) * innerHeight });
    }
    return out;
  }

  update(dt, roster, localId) {
    this.t += dt;
    this.#sync(roster || [], localId);
    for (const v of this.people.values()) v.ch?.update({ speed: 0, dt, stance: 0, state: 'alive' });
    // Slow drift of the camera so the scene feels alive.
    const a = Math.sin(this.t * 0.15) * 0.18;
    const wide = innerWidth / innerHeight;
    const dist = wide < 1.2 ? 9.5 : 7;
    this.camera.aspect = wide;
    this.camera.position.set(Math.sin(a) * dist + 0.6, 1.9, Math.cos(a) * dist);
    this.camera.lookAt(0.6, 1.05, 0);
    this.camera.updateProjectionMatrix();
    this.bulb.intensity = 5 + Math.sin(this.t * 9) * 0.6 + (Math.sin(this.t * 1.3) > 0.97 ? -4 : 0);   // flickering bulb
  }

  render(gl) { gl.render(this.scene, this.camera); }
}
