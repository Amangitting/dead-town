/**
 * Procedural low-poly people: survivors (colored jacket, rifle) and zombies (pale skin, torn clothes,
 * glowing eyes, arms reaching forward). Each moving body part is ONE mesh with vertex colours,
 * so a character costs about 7 draw calls. The model faces -Z; feet are at y = 0.
 */
import * as THREE from 'three';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';

const matCache = new Map();
export function mat(color, extra = {}) {
  const k = color + JSON.stringify(extra);
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra }));
  return matCache.get(k);
}
const BODY_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
const GLOW_MAT = new THREE.MeshBasicMaterial({ color: '#ff3a22' });
const tmpColor = new THREE.Color();

/** Merge coloured boxes [w,h,d, x,y,z, color] into one mesh. */
export function coloredMesh(boxes, material = BODY_MAT) {
  const geos = boxes.map(([w, h, d, x, y, z, color]) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.translate(x, y, z);
    tmpColor.set(color);
    const n = g.attributes.position.count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { cols[i * 3] = tmpColor.r; cols[i * 3 + 1] = tmpColor.g; cols[i * 3 + 2] = tmpColor.b; }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return g;
  });
  const m = new THREE.Mesh(mergeGeometries(geos), material);
  m.castShadow = true;
  return m;
}

function limb(x, y, boxes) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  pivot.add(coloredMesh(boxes));
  return pivot;
}

const ZOMBIE_SHIRTS = ['#4a5a6a', '#6a4a3a', '#5a5a3a', '#3a4a3a', '#6a6a6a', '#7a3a3a'];
const ZOMBIE_SKIN = ['#7d9a6a', '#8a9a7a', '#6f8a66', '#9aa58a'];

export function humanoidColors(kind, color, seed) {
  const zombie = kind === 'zombie';
  const pick = (arr) => arr[Math.abs(seed) % arr.length];
  return {
    skin: zombie ? pick(ZOMBIE_SKIN) : '#d6a47c',
    shirt: zombie ? pick(ZOMBIE_SHIRTS) : color,
    pants: zombie ? '#2e2a26' : '#2b3038',
  };
}

export function buildHumanoid({ kind, color = '#3d8bfd', seed = 0 }) {
  const zombie = kind === 'zombie';
  const c = humanoidColors(kind, color, seed);
  const root = new THREE.Group();
  const body = new THREE.Group();        // everything below root, so it can be laid down
  root.add(body);

  const torsoBoxes = [[0.44, 0.6, 0.26, 0, 1.15, 0, c.shirt]];
  if (zombie) torsoBoxes.push([0.2, 0.25, 0.27, 0.1, 1.0, 0, c.skin], [0.14, 0.12, 0.27, -0.12, 1.32, 0, '#5a1a14']);
  else torsoBoxes.push([0.46, 0.16, 0.28, 0, 0.9, 0, '#3a3125'], [0.3, 0.36, 0.06, 0, 1.2, 0.15, '#2e3324']);   // belt, backpack
  const torso = coloredMesh(torsoBoxes);
  body.add(torso);

  const head = new THREE.Group();
  head.position.set(0, 1.47, 0);
  const headBoxes = [[0.28, 0.3, 0.28, 0, 0.15, 0, c.skin]];
  if (zombie) headBoxes.push([0.12, 0.03, 0.02, 0, 0.07, -0.145, '#3a1010'], [0.1, 0.08, 0.02, 0.06, 0.26, -0.142, '#5a2a1a']);
  else headBoxes.push([0.3, 0.1, 0.3, 0, 0.32, 0.01, '#2a1f18'], [0.05, 0.04, 0.02, -0.07, 0.18, -0.145, '#111'], [0.05, 0.04, 0.02, 0.07, 0.18, -0.145, '#111']);
  head.add(coloredMesh(headBoxes));
  if (zombie) {
    const eyes = coloredMesh([[0.06, 0.04, 0.02, -0.07, 0.19, -0.146, '#ff3a22'], [0.06, 0.04, 0.02, 0.07, 0.19, -0.146, '#ff3a22']], GLOW_MAT);
    eyes.castShadow = false;
    head.add(eyes);
    const hat = zombieHat(seed);
    if (hat) head.add(hat);
  }
  body.add(head);

  const hand = (x) => [0.11, 0.1, 0.11, x, -0.6, 0, c.skin];
  const armL = limb(-0.3, 1.42, [[0.13, 0.58, 0.13, 0, -0.29, 0, c.shirt], hand(0)]);
  const rightArm = [[0.13, 0.58, 0.13, 0, -0.29, 0, c.shirt], hand(0)];
  if (!zombie) rightArm.push([0.08, 0.7, 0.12, 0, -0.63, -0.06, '#1d1f22'], [0.06, 0.08, 0.16, 0, -0.68, 0.02, '#1d1f22']);  // rifle along the forearm
  const armR = limb(0.3, 1.42, rightArm);
  const foot = [0.18, 0.08, 0.28, 0, -0.82, -0.04, '#1a1816'];
  const legL = limb(-0.12, 0.85, [[0.17, 0.84, 0.17, 0, -0.42, 0, c.pants], foot]);
  const legR = limb(0.12, 0.85, [[0.17, 0.84, 0.17, 0, -0.42, 0, c.pants], foot]);
  body.add(armL, armR, legL, legR);

  return { root, body, torso, head, armL, armR, legL, legR, zombie, colors: c, phase: Math.random() * 6 };
}

/** Silly hats, so the horde is not all the same. About half the zombies get one. */
const HATS = [
  null, null, null,
  [[0.34, 0.04, 0.34, 0, 0.31, 0, '#e8752a'], [0.2, 0.16, 0.2, 0, 0.4, 0, '#e8752a'], [0.1, 0.14, 0.1, 0, 0.53, 0, '#e8752a'], [0.21, 0.04, 0.21, 0, 0.43, 0, '#f4f4f4']],   // traffic cone
  [[0.32, 0.22, 0.32, 0, 0.38, 0, '#8d939a'], [0.34, 0.03, 0.34, 0, 0.27, 0, '#6d7379']],                                 // bucket
  [[0.3, 0.06, 0.3, 0, 0.31, 0, '#f4f4f4'], [0.34, 0.2, 0.34, 0, 0.44, 0, '#ffffff']],                                     // chef
  [[0.16, 0.16, 0.16, 0.04, 0.38, 0, '#e94fb1'], [0.1, 0.12, 0.1, 0.06, 0.5, 0, '#4fc3e9'], [0.05, 0.08, 0.05, 0.07, 0.6, 0, '#f2d64b']],   // party hat
  [[0.32, 0.08, 0.32, 0, 0.32, 0, '#2a63c9'], [0.2, 0.03, 0.16, 0, 0.29, -0.2, '#2a63c9']],                               // backwards cap
];

function zombieHat(seed) {
  const boxes = HATS[Math.abs(seed * 7 + 3) % HATS.length];
  return boxes ? coloredMesh(boxes) : null;
}

/**
 * Pose the model. opts: { speed, dt, pitch, swing (attacking), state: 'alive'|'down'|'dead',
 * stance: 0 stand | 1 crouch | 2 prone, emote: dancing, carry: holding an object }
 */
export function animateHumanoid(h, { speed = 0, dt = 0.016, pitch = 0, swing = 0, state = 'alive', stance = 0, emote = false, carry = false }) {
  const stride = h.zombie ? 2.6 : 3.2;
  h.phase += dt * (1.5 + speed * stride);
  const amp = Math.min(0.9, speed * (h.zombie ? 0.28 : 0.2));
  const s = Math.sin(h.phase);
  h.legL.rotation.set(s * amp, 0, 0);
  h.legR.rotation.set(-s * amp, 0, 0);
  h.armL.rotation.set(0, 0, 0);
  h.armR.rotation.set(0, 0, 0);
  h.body.rotation.set(0, 0, 0);
  h.body.position.set(0, Math.abs(Math.cos(h.phase)) * amp * 0.06, 0);

  if (state === 'down') {             // on your back, waving for help
    h.body.rotation.x = 1.4;
    h.body.position.set(0, 0.22, -0.75);
    h.armL.rotation.x = 2.9 + Math.sin(performance.now() / 180) * 0.5;
    h.armR.rotation.x = 0.4;
    return;
  }

  if (h.zombie) {
    h.body.rotation.x = -0.18;
    const reach = 1.35 + Math.sin(h.phase * 0.5) * 0.12;
    const attack = swing ? Math.sin(performance.now() / 60) * 0.9 : 0;
    h.armL.rotation.set(reach + attack, 0, 0.12);
    h.armR.rotation.set(reach - attack, 0, -0.12);
    h.head.rotation.z = Math.sin(h.phase * 0.7) * 0.2;
    return;
  }

  if (emote) {                        // victory dance
    const t = performance.now() / 1000;
    h.body.rotation.y = Math.sin(t * 5) * 0.5;
    h.body.position.y = Math.abs(Math.sin(t * 10)) * 0.12;
    h.armL.rotation.set(Math.PI + Math.sin(t * 10) * 0.5, 0, -0.4);
    h.armR.rotation.set(Math.PI - Math.sin(t * 10) * 0.5, 0, 0.4);
    h.legL.rotation.z = Math.max(0, Math.sin(t * 10)) * 0.5;
    h.legR.rotation.z = -Math.max(0, -Math.sin(t * 10)) * 0.5;
    h.head.rotation.set(0, 0, Math.sin(t * 10) * 0.25);
    return;
  }

  if (stance === 2) {                 // prone: face down, rifle forward
    h.body.rotation.x = -1.48;
    h.body.position.set(0, 0.16, 0.85);
    h.armL.rotation.set(Math.PI - 0.15 + pitch * 0.3, -0.25, -0.2);
    h.armR.rotation.set(Math.PI - 0.1 + pitch * 0.3, 0, 0);
    h.legL.rotation.set(s * amp * 0.3, 0, 0.12);
    h.legR.rotation.set(-s * amp * 0.3, 0, -0.12);
    h.head.rotation.x = 1.3;
    return;
  }

  if (stance === 1) {                 // crouch: kneel on one knee
    h.body.position.y = -0.42 + Math.abs(s) * amp * 0.04;
    h.legL.rotation.x = -1.15 + s * amp * 0.4;
    h.legR.rotation.x = 1.0 - s * amp * 0.4;
    h.body.rotation.x = -0.12;
  }

  if (carry) {                        // both hands out front holding something
    h.armL.rotation.set(1.2, 0, 0.25);
    h.armR.rotation.set(1.2, 0, -0.25);
  } else {                            // rifle held forward, following the aim
    h.armR.rotation.x = Math.PI / 2 + pitch;
    h.armL.rotation.set(Math.PI / 2 + pitch, -0.3, -0.55);
  }
  h.head.rotation.set(pitch * 0.6, 0, 0);
}
