/** Keeps 3D models in step with game state: players, zombies, ragdolls and physics props. */
import * as THREE from 'three';
import { CFG } from '../config.js';
import { buildHumanoid, animateHumanoid, humanoidColors, mat, coloredMesh } from './humanoid.js';
import { crateTexture } from './textures.js';
import { PARTS } from '../sim/ragdoll.js';
import { CAPSULE_CENTER, STANCES, STANCE_IDS } from '../sim/localPlayer.js';
import { PROP_TYPES } from '../sim/propTypes.js';
import { createCreature } from './creatureModel.js';
import { AnimatedCharacter } from './animatedCharacter.js';
import { Assets } from './assets.js';

// Which rigged model each player slot and zombie type uses (falls back to block people if missing).
// [realistic, simple] per slot / zombie; the realistic ones only when the graphics setting allows them.
const PLAYER_MODELS = [['player_m', 'man'], ['player_f', 'woman'], ['player_m', 'man'], ['player_f', 'woman']];
const ZOMBIE_MODELS = [['zombie_cop', 'zombie'], ['zombie_girl', 'zombie']];
// Animal zombies: how tall each model is drawn (metres), darkened and rotten-looking, red eyes.
const ANIMAL_LOOK = { dog: { height: 0.8, tint: '#3b302a' }, cat: { height: 0.5, tint: '#2e2a2c' }, spider: { height: 0.6, tint: '#2a1f26' } };
const FURNITURE_MODELS = { sofa: 'sofa', chair: 'chair', table: 'table', shelf: 'shelf', wardrobe: 'cabinet' };
const ZOMBIE_TINTS = [null, '#9aa86a', '#7a8a9a', '#a07a6a', '#6a7a5a', '#b0a080'];

const STANCE_CENTER = STANCE_IDS.map((k) => STANCES[k].halfHeight + CFG.PLAYER.radius);

const TMP_V = new THREE.Vector3(), TMP_Q = new THREE.Quaternion();
export class EntityViews {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.players = new Map();
    this.zombies = new Map();
    this.ragdolls = new Map();
    this.props = new Map();
    this.dying = [];
    this.crateMat = new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.9 });
  }

  // ---- players ----------------------------------------------------------------
  /** Someone fired: kick their rifle. */
  shotBy(pid) { this.players.get(pid)?.fire?.(); }

  /** list: player views; names: Map id -> name; localId: whose label we hide; carriers: Set of ids holding something */
  updatePlayers(list, names, localId, dt, carriers = new Set()) {
    const seen = new Set();
    for (const p of list) {
      seen.add(p.id);
      let v = this.players.get(p.id);
      if (!v) {
        v = AnimatedCharacter.create(Assets.pick(...PLAYER_MODELS[p.slot % 4]), { height: 1.8, tint: p.slot >= 2 ? CFG.PLAYER.colors[p.slot % 4] : null, tintAmount: 0.3, weapon: true })
          || buildHumanoid({ kind: 'player', color: CFG.PLAYER.colors[p.slot % 4] });
        v.label = makeLabel();
        v.label.position.y = 2.2;
        v.root.add(v.label);
        this.scene.add(v.root);
        this.players.set(p.id, v);
      }
      v.root.visible = p.state !== 'dead' && !(this.hideLocal && p.id === localId);   // hidden when looking through a scope
      v.root.position.set(p.x, p.feet ?? p.y - STANCE_CENTER[p.st || 0], p.z);
      v.root.rotation.y = p.yaw;
      const pose = { speed: p.spd, dt, pitch: p.pitch, state: p.state, stance: p.st || 0, emote: !!p.em, carry: carriers.has(p.id), carried: !!p.cb, hands: p.w ?? 1, reload: p.rl || 0 };
      if (v.update) v.update(pose); else animateHumanoid(v, pose);
      v.label.position.y = p.st === 2 ? 0.9 : p.st === 1 ? 1.7 : 2.2;
      // Hide my own label, and labels right next to the camera (they would cover the screen).
      v.label.visible = p.id !== localId && this.camera.position.distanceTo(v.root.position) > 5;
      const text = p.state === 'down' ? `${names.get(p.id) || ''}  ✚ HELP ${p.bleed}s` : names.get(p.id) || '';
      setLabel(v.label, text, p.state === 'down' ? '#ff6b4a' : CFG.PLAYER.colors[p.slot % 4]);
    }
    for (const [id, v] of this.players) if (!seen.has(id)) { disposeView(this.scene, v); this.players.delete(id); }
  }

  // ---- zombies ----------------------------------------------------------------
  updateZombies(list, dt) {
    const seen = new Set();
    for (const z of list) {
      seen.add(z.id);
      let v = this.zombies.get(z.id);
      const scale = CFG.ZOMBIE_TYPES[z.type]?.scale ?? 1;
      if (!v) {
        const body = CFG.ZOMBIE_TYPES[z.type]?.body;
        const look = ANIMAL_LOOK[body];
        v = body ? (AnimatedCharacter.create(body, { height: look.height, tint: look.tint, tintAmount: 0.55, eyes: '#ff2a1a' }) || createCreature(body)) : AnimatedCharacter.create(Assets.pick(...ZOMBIE_MODELS[z.id % ZOMBIE_MODELS.length]), { height: 1.75 * scale, tint: ZOMBIE_TINTS[z.id % ZOMBIE_TINTS.length], tintAmount: 0.25 });
        if (!v) { v = buildHumanoid({ kind: 'zombie', seed: z.id }); v.root.scale.setScalar(scale); }
        this.scene.add(v.root);
        this.zombies.set(z.id, v);
      }
      v.root.position.set(z.x, z.y - CAPSULE_CENTER * scale, z.z);
      v.root.rotation.y = z.yaw + Math.PI;
      if (v.update) v.update({ speed: z.spd, dt, swing: z.swing, far: this.camera.position.distanceToSquared(v.root.position) > 1600 });
      else animateHumanoid(v, { speed: z.spd, dt, swing: z.swing });
    }
    // Killed zombies: rigged ones play their death animation where they fell, then sink away.
    for (const [id, v] of this.zombies) {
      if (seen.has(id)) continue;
      this.zombies.delete(id);
      if (v.update) this.dying.push({ v, t: 0 }); else disposeView(this.scene, v);
    }
    this.dying = this.dying.filter((d) => {
      d.t += dt;
      d.v.update({ state: 'dead', dt });
      if (d.t > 3) d.v.root.position.y -= dt * 0.4;
      if (d.t < 5) return true;
      d.v.dispose();
      return false;
    });
  }

  // ---- ragdolls ---------------------------------------------------------------
  updateRagdolls(list) {
    if (Assets.models.has('zombie')) return;   // rigged zombies animate their own deaths
    const seen = new Set();
    for (const rd of list) {
      seen.add(rd.id);
      let v = this.ragdolls.get(rd.id);
      if (!v) { v = this.#ragdollMeshes(rd); this.ragdolls.set(rd.id, v); }
      for (const [name, body] of Object.entries(rd.bodies)) {
        const m = v[name], t = body.translation(), q = body.rotation();
        m.position.set(t.x, t.y, t.z);
        m.quaternion.set(q.x, q.y, q.z, q.w);
      }
    }
    for (const [id, v] of this.ragdolls) if (!seen.has(id)) { for (const m of Object.values(v)) { this.scene.remove(m); m.geometry.dispose(); } this.ragdolls.delete(id); }
  }

  #ragdollMeshes(rd) {
    const c = humanoidColors('zombie', null, rd.id);
    const skin = mat(c.skin), shirt = mat(c.shirt), pants = mat(c.pants);
    const out = {};
    for (const [name, p] of Object.entries(PARTS)) {
      const material = name === 'head' ? skin : name.startsWith('leg') ? pants : shirt;
      const m = new THREE.Mesh(new THREE.BoxGeometry(p.h[0] * 2 * rd.scale, p.h[1] * 2 * rd.scale, p.h[2] * 2 * rd.scale), material);
      m.castShadow = true;
      this.scene.add(m);
      out[name] = m;
    }
    return out;
  }

  // ---- props ----------------------------------------------------------------------
  /** held: { id, x, y, z, yaw } to draw my own carried object at my hands (no network lag). */
  /** held: the thing in my hands (drawn at my hands). Everything else eases towards its physics pose,
   *  so objects moved by the host (20 updates a second on friends' phones) glide instead of jumping. */
  updateProps(propSet, held, dt = 0.016, shown = () => true) {
    const k = 1 - Math.exp(-dt * 22);
    for (const it of propSet.items) {
      let m = this.props.get(it.id);
      if (!m) { m = this.#propMesh(it.type); this.scene.add(m); this.props.set(it.id, m); }
      if (!it.alive) { m.visible = false; continue; }
      if (held && held.id === it.id) {
        m.visible = true;
        m.position.set(held.x, held.y, held.z);
        m.quaternion.setFromAxisAngle(UP, held.yaw);
        continue;
      }
      const t = it.body.translation(), q = it.body.rotation();
      TMP_Q.set(q.x, q.y, q.z, q.w);
      if (!m.userData.placed || m.position.distanceToSquared(TMP_V.set(t.x, t.y, t.z)) > 9) {
        m.position.set(t.x, t.y, t.z);
        m.quaternion.copy(TMP_Q);
        m.userData.placed = true;
      } else {
        m.position.lerp(TMP_V, k);
        m.quaternion.slerp(TMP_Q, k);
      }
      // Furniture in rooms nobody can see right now isn't drawn (big win indoors on phones).
      m.visible = !!(it.carrier || it.draggers.size || it.lifted) || shown(t.x, t.y, t.z);
    }
  }

  #propMesh(type) {
    const def = PROP_TYPES[type];
    const m = new THREE.Group();
    const add = (geo, material, y = 0, extra) => { const o = new THREE.Mesh(geo, material); o.position.y = y; if (extra) extra(o); m.add(o); return o; };
    const cyl = (r, h, color, opts) => new THREE.CylinderGeometry(r, r, h, 14, 1, false, 0, Math.PI * 2, opts);
    if (type === 'crate' || type === 'smallcrate') {
      const k = def.size[0] * 2;
      add(new THREE.BoxGeometry(k, k, k), this.crateMat);
    } else if (type === 'barrel' || type === 'redbarrel') {
      const red = type === 'redbarrel';
      add(cyl(0.32, 0.9), mat(red ? '#b3261e' : '#3a5a7a', { metalness: 0.5, roughness: 0.5 }));
      add(cyl(0.33, 0.12), mat(red ? '#f2c230' : '#2a3a4a'));
      if (red) add(new THREE.BoxGeometry(0.2, 0.2, 0.02), mat('#f2c230', { emissive: '#4a3a00' }), 0.22, (o) => { o.position.z = 0.32; });
    } else if (type === 'cone') {
      add(new THREE.CylinderGeometry(0.03, 0.16, 0.56, 12), mat('#ef6a1f'), 0.02);
      add(new THREE.CylinderGeometry(0.09, 0.12, 0.1, 12), mat('#f4f4f4'), 0.05);
      add(new THREE.BoxGeometry(0.36, 0.04, 0.36), mat('#ef6a1f'), -0.28);
    } else if (type === 'tire') {
      add(new THREE.TorusGeometry(0.27, 0.12, 8, 18), mat('#1b1b1d', { roughness: 0.95 }), 0, (o) => { o.rotation.x = Math.PI / 2; });
    } else if (type === 'bin') {
      add(new THREE.CylinderGeometry(0.28, 0.24, 0.84, 14), mat('#3f6e3a'));
      add(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 14), mat('#2f5a2c'), 0.44);
    } else if (type === 'fuel') {
      add(new THREE.BoxGeometry(0.36, 0.48, 0.22), mat('#d22b1f', { roughness: 0.4, emissive: '#3a0500' }));
      add(new THREE.BoxGeometry(0.06, 0.1, 0.06), mat('#222'), 0.29, (o) => { o.position.x = 0.12; });
      add(new THREE.BoxGeometry(0.2, 0.05, 0.05), mat('#222'), 0.27, (o) => { o.position.x = -0.05; });
      add(new THREE.BoxGeometry(0.37, 0.08, 0.23), mat('#f2c230'));
    } else if (FURNITURE_MODELS[type] && Assets.models.has(FURNITURE_MODELS[type])) {
      const [hx, hy, hz] = def.size;
      const f = Assets.fitted(FURNITURE_MODELS[type], hx * 2, hy * 2, hz * 2);
      f.position.y = -hy;
      m.add(f);
    } else if (FURNITURE_BOXES[type]) {
      m.add(coloredMesh(FURNITURE_BOXES[type]));
    } else if (type === 'battery') {
      add(new THREE.BoxGeometry(1.1, 0.76, 0.7), mat('#2b2f35', { metalness: 0.4 }));
      add(new THREE.BoxGeometry(1.12, 0.12, 0.72), mat('#f2c230'), 0.2);
      for (const x of [-0.35, 0.35]) add(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 10), mat(x < 0 ? '#c22' : '#222'), 0.43, (o) => { o.position.x = x; });
      add(new THREE.BoxGeometry(0.9, 0.04, 0.06), mat('#111'), 0.4, (o) => { o.position.z = 0.33; });
    }
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    if (def.mission) m.add(glowRing(type === 'battery' ? 1.1 : 0.55, -def.size[1] + 0.03));
    return m;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** Furniture as coloured boxes [w, h, d, x, y, z, colour], centred on the physics body. */
const FURNITURE_BOXES = {
  chair: [[0.46, 0.06, 0.46, 0, -0.02, 0, '#7a5232'], [0.46, 0.5, 0.06, 0, 0.24, -0.2, '#7a5232'], ...[[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].map(([x, z]) => [0.05, 0.42, 0.05, x, -0.24, z, '#5a3a22'])],
  tv: [[0.72, 0.44, 0.1, 0, 0.02, 0, '#151618'], [0.64, 0.36, 0.02, 0, 0.02, 0.05, '#2d4a6a'], [0.2, 0.04, 0.12, 0, -0.22, 0, '#151618']],
  table: [[1.6, 0.08, 1.0, 0, 0.34, 0, '#8a6038'], ...[[-0.72, -0.42], [0.72, -0.42], [-0.72, 0.42], [0.72, 0.42]].map(([x, z]) => [0.08, 0.68, 0.08, x, -0.04, z, '#5a3a22'])],
  shelf: [[1.0, 1.8, 0.4, 0, 0, 0, '#6d4c2e'], [0.9, 0.04, 0.36, 0, -0.4, 0.02, '#4e3520'], [0.9, 0.04, 0.36, 0, 0.2, 0.02, '#4e3520'], [0.3, 0.25, 0.25, -0.25, -0.25, 0.05, '#b8452a'], [0.25, 0.3, 0.25, 0.2, 0.37, 0.05, '#3a7ab8']],
  sofa: [[2.0, 0.42, 0.9, 0, -0.2, 0, '#8a2f3a'], [2.0, 0.5, 0.22, 0, 0.15, -0.34, '#7a2632'], [0.22, 0.3, 0.9, -0.89, 0.12, 0, '#7a2632'], [0.22, 0.3, 0.9, 0.89, 0.12, 0, '#7a2632']],
  bed: [[2.0, 0.34, 1.5, 0, -0.12, 0, '#5a3a22'], [1.9, 0.2, 1.4, 0, 0.14, 0, '#e8e2d4'], [0.5, 0.12, 1.2, -0.7, 0.28, 0, '#f4f4f4'], [1.1, 0.06, 1.42, 0.38, 0.26, 0, '#4a7ab8']],
  fridge: [[0.8, 1.8, 0.76, 0, 0, 0, '#e6e8ea'], [0.04, 0.5, 0.04, 0.3, 0.3, 0.4, '#888'], [0.78, 0.02, 0.02, 0, 0.35, 0.39, '#aaa']],
  wardrobe: [[1.2, 2.0, 0.6, 0, 0, 0, '#6a4a2c'], [0.02, 1.8, 0.02, 0, 0, 0.31, '#3a2a18'], [0.04, 0.2, 0.04, -0.08, 0.1, 0.32, '#d9b44a'], [0.04, 0.2, 0.04, 0.08, 0.1, 0.32, '#d9b44a']],
};

/** A soft yellow ring under mission items so they are easy to spot. */
function glowRing(r, y) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.75, r, 24), new THREE.MeshBasicMaterial({ color: '#ffd34a', transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = y;
  return ring;
}

// ---- floating name labels ------------------------------------------------------
/**
 * Take an entity's view out of the scene and free what it owns: its name label, and either the
 * rigged character (its own dispose) or the block humanoid's merged geometry (materials are shared).
 */
function disposeView(scene, v) {
  if (v.label) { v.label.material.map?.dispose(); v.label.material.dispose(); }
  if (v.dispose) v.dispose();
  else v.root.traverse((o) => { if (o.isMesh && o !== v.label) o.geometry?.dispose(); });
  scene.remove(v.root);
}

function makeLabel() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 48;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(2.2, 0.41, 1);
  s.renderOrder = 10;
  s.userData = { c, tex, text: null };
  return s;
}

function setLabel(sprite, text, color) {
  const key = text + color;
  if (sprite.userData.text === key) return;
  sprite.userData.text = key;
  const { c, tex } = sprite.userData;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  const w = Math.min(c.width, ctx.measureText(text).width + 24);
  ctx.fillRect((c.width - w) / 2, 6, w, 36);
  ctx.fillStyle = color;
  ctx.fillText(text, c.width / 2, 34);
  tex.needsUpdate = true;
}
