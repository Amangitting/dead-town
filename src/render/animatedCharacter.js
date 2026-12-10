/**
 * A rigged, animated person or zombie: picks the right clip (idle, walk, run, attack, death…)
 * from game state and blends between them. Same update() inputs as the block humanoid.
 */
import * as THREE from 'three';
import { StancePose } from './stancePose.js';
import { Assets } from './assets.js';
import { RifleRig } from './rifleRig.js';

// Clip names differ per model; match by keyword (first match wins).
const CLIP_KEYS = {
  idle: [/\|idle$/i, /^idle$/i, /idle/i],
  walk: [/(^|[|_])walk(ing)?$/i, /^(?!.*jump).*walk/i],
  // Exact names first: "RunningJump" must never be picked as the run cycle.
  run: [/(^|[|_])run$/i, /(^|[|_])running$/i, /(^|[|_])gallop$/i, /^(?!.*jump).*run/i],
  attack: [/attack/i, /punch/i, /headbutt/i],
  death: [/death/i],
  hit: [/hit/i],
  jump: [/\|jump$/i, /^jump$/i, /jump/i],
  crawl: [/crawl/i],
  cheer: [/clap/i, /wave/i, /yes/i, /working/i, /jump/i],
  pickup: [/pickup/i, /working/i, /punch/i],
};
const FADE = 0.2;
const tmpBox = new THREE.Box3(), tmpSize = new THREE.Vector3();

export class AnimatedCharacter {
  /** name: model key; height: metres; tint: optional colour mixed into the materials. */
  static create(name, { height = 1.8, tint = null, tintAmount = 0.35, weapon = false, eyes = null } = {}) {
    const c = Assets.character(name);
    if (!c) return null;
    const ch = new AnimatedCharacter(c, height, tint, tintAmount);
    if (eyes) ch.#glowEyes(eyes);
    if (weapon) { ch.#holdRifle(); if (ch.gun) ch.rifle = new RifleRig(ch.root, ch.model, ch.gun); }
    return ch;
  }

  /** Zombie animals: eye materials glow (only models that name their eye materials). */
  #glowEyes(color) {
    this.model.traverse((o) => {
      if (!o.isMesh || !/eye/i.test(o.material.name || '')) return;
      if (!this.owned.includes(o.material)) { o.material = o.material.clone(); this.owned.push(o.material); }
      o.material.color.set(color);
      if (o.material.emissive) { o.material.emissive.set(color); o.material.emissiveIntensity = 2; }
    });
  }

  /** A rifle in the right hand (sized in metres, whatever the model's own units). */
  #holdRifle() {
    let hand = null;
    this.root.traverse((o) => { if (!hand && o.isBone && /(hand.?r$|^r.?hand|right.?hand|hand_r|handr)/i.test(o.name)) hand = o; });
    if (!hand) return;
    const gun = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: '#1d1f22', roughness: 0.5, metalness: 0.6 });
    const wood = new THREE.MeshStandardMaterial({ color: '#5a3a22', roughness: 0.8 });
    this.owned.push(dark, wood);
    const part = (w, h, d, m, x, y, z) => { const geo = new THREE.BoxGeometry(w, h, d); this.owned.push(geo); const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; gun.add(o); return o; };
    part(0.06, 0.09, 0.5, dark, 0, 0, 0.1);          // body
    part(0.025, 0.025, 0.3, dark, 0, 0.02, 0.48);    // barrel
    part(0.05, 0.1, 0.2, wood, 0, -0.02, -0.25);     // stock
    part(0.04, 0.14, 0.05, dark, 0, -0.1, 0.12).name = 'mag';   // magazine
    part(0.035, 0.03, 0.12, dark, 0, 0.065, 0.08);   // sight
    // Undo the bone's world scale so the gun keeps real size.
    this.root.updateMatrixWorld(true);
    const s = new THREE.Vector3(); hand.getWorldScale(s);
    const rs = new THREE.Vector3(); this.root.getWorldScale(rs);
    gun.scale.set(rs.x / s.x, rs.y / s.y, rs.z / s.z);
    gun.rotation.set(Math.PI / 2, 0, 0);
    hand.add(gun);
    this.gun = gun;
  }

  constructor({ root: model, clips }, height, tint, tintAmount) {
    this.root = new THREE.Group();          // placed by the caller (feet position, yaw)
    this.owned = [];                        // GPU resources made just for this character (freed in dispose)
    this.pose = new THREE.Group();          // crouch / prone / lying adjustments
    this.root.add(this.pose);
    this.pose.add(model);
    this.model = model;
    model.rotation.y = Math.PI;             // models face +z; the game's "forward" is -z
    if (tint) {
      const col = new THREE.Color(tint);
      model.traverse((o) => {
        if (!o.isMesh) return;
        o.material = o.material.clone();
        o.material.color.lerp(col, tintAmount);
        this.owned.push(o.material);
      });
    }
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const [key, patterns] of Object.entries(CLIP_KEYS)) {
      const clip = patterns.map((re) => clips.find((c) => re.test(c.name))).find(Boolean);
      if (clip) this.actions[key] = this.mixer.clipAction(clip);
    }
    for (const k of ['death', 'pickup']) {
      const a = this.actions[k];
      if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    }
    this.current = null;
    this.play('idle');
    this.mixer.update(0);
    // Measure the posed body (skinned bounds follow the bones), then scale to the wanted height, feet on y=0.
    const measure = () => {
      model.updateMatrixWorld(true);
      tmpBox.makeEmpty();
      model.traverse((o) => { if (o.isSkinnedMesh) { o.computeBoundingBox(); tmpBox.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld)); } });
      return tmpBox;
    };
    const parentInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    measure().applyMatrix4(parentInv).getSize(tmpSize);
    model.scale.multiplyScalar(height / Math.max(1e-4, tmpSize.y));
    model.position.y -= measure().applyMatrix4(parentInv).min.y;
    // Generous culling spheres (animations move limbs outside the bind pose), so off-screen people aren't drawn.
    model.traverse((o) => { if (o.isSkinnedMesh) { o.computeBoundingSphere(); o.boundingSphere.radius *= 1.6; } });
    this.mixer.update(Math.random());       // so a crowd doesn't move in lockstep
    this.stances = new StancePose(model, this.pose);
  }

  play(key, timeScale = 1) {
    const next = this.actions[key] || (key === 'run' && this.actions.walk) || this.actions.idle;   // no run clip: walk faster
    if (!next) return;
    // Ease playback speed instead of jumping (jumps read as stutter).
    next.timeScale = next === this.current ? next.timeScale + (timeScale - next.timeScale) * 0.15 : timeScale;
    if (next === this.current) return;
    next.reset().fadeIn(FADE).play();
    this.current?.fadeOut(FADE);
    this.current = next;
  }

  /**
   * opts like animateHumanoid: { speed, dt, swing, state, stance (0 stand | 1 crouch | 2 prone), emote, carry, zombie }
   * Runs the mixer at a lower rate when far from the camera (far: true).
   */
  update({ speed = 0, dt = 0.016, swing = 0, state = 'alive', stance = 0, emote = false, carry = false, carried = false, far = false, pitch = 0, hands = 1, reload = 0 }) {
    // Which body pose goes on top of the clip (see StancePose). Knocked down = kneeling, not the death fall.
    const body = state === 'dead' ? 'stand' : carried ? 'carried' : state === 'down' ? 'down'
      : swing || emote ? 'stand' : stance === 2 ? 'prone' : stance === 1 ? 'crouch' : 'stand';
    if (state === 'dead' || (state === 'down' && !this.stances.ok)) this.play('death');
    else if (state === 'down' || carried) this.play('idle');
    else if (swing) this.play('attack', 1.2);
    else if (emote) this.play('cheer');
    else if (stance === 2) this.play('idle');
    else {
      const gait = this.#gait(speed * (stance === 1 ? 1.6 : 1), dt);   // crouch-walk still steps
      if (carry && gait === 'idle') this.play('pickup');
      else if (gait === 'idle') this.play('idle');
      else if (gait === 'walk') this.play('walk', clamp(this.spd / 1.8, 0.75, 1.35));
      else this.play('run', clamp(this.spd / 5.5, 0.85, 1.25));
    }
    this.skip = far ? (this.skip || 0) + 1 : 0;
    if (far && this.skip % 3) { this.acc = (this.acc || 0) + dt; return; }
    this.mixer.update(dt + (this.acc || 0));
    this.pose.rotation.set(0, 0, 0);
    this.pose.position.set(0, 0, 0);
    this.stances.apply(body, speed, dt + (this.acc || 0));
    this.acc = 0;
    if (this.rifle) {
      this.rifle.update(dt, pitch, rifleMode({ state, stance, emote, carry, swing, hands, reload, run: this.gaitNow === 'run' }), reload);
    }
  }

  /** Recoil kick on the held rifle. */
  fire() { this.rifle?.fire(); }

  /**
   * Idle / walk / run from a smoothed speed, with a gap between the thresholds so network jitter
   * can't flip the animation back and forth every frame.
   */
  #gait(speed, dt) {
    this.spd = (this.spd ?? speed) + (speed - (this.spd ?? speed)) * Math.min(1, dt * 6);
    const g = this.gaitNow || 'idle', v = this.spd;
    if (g === 'idle' && v > 0.5) this.gaitNow = 'walk';
    else if (g === 'walk' && v < 0.25) this.gaitNow = 'idle';
    else if (g === 'walk' && v > 4.2) this.gaitNow = 'run';
    else if (g === 'run' && v < 3.4) this.gaitNow = v < 0.25 ? 'idle' : 'walk';
    return this.gaitNow || 'idle';
  }

  /** Remove from the scene and free everything this copy put on the GPU (shared model data stays). */
  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.dispose(); });   // per-copy bone texture
    for (const r of this.owned) r.dispose();
    this.owned.length = 0;
    this.root.removeFromParent();
  }
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** How the rifle is carried right now (see RifleRig.update). */
function rifleMode({ state, stance, emote, carry, swing, hands, reload, run }) {
  if (state !== 'alive' || stance === 2) return 'off';          // lying down: no gun drawn
  if (hands === 0 || hands === 3 || emote || carry || swing) return 'back';
  if (reload > 0) return 'reload';
  return run ? 'run' : 'aim';
}
