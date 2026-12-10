/**
 * Zombie animals built from simple shapes: dogs, cats (four legs) and spiders (eight legs).
 * Same interface as AnimatedCharacter: { root, update({ speed, dt, swing, state }), dispose() }.
 * Geometry and materials are shared by every animal of a kind, so a pack of dogs costs almost
 * nothing; dispose() only takes the animal out of the scene. The head points along -z.
 */
import * as THREE from 'three';

const shared = new Map();          // key -> geometry / material, made once
const once = (key, make) => { if (!shared.has(key)) shared.set(key, make()); return shared.get(key); };
const box = (w, h, d) => once(`b${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d));
const ball = (r) => once(`s${r}`, () => new THREE.SphereGeometry(r, 10, 8));
const mat = (color, glow = false) => once(`m${color}${glow}`, () => (glow
  ? new THREE.MeshBasicMaterial({ color })
  : new THREE.MeshStandardMaterial({ color, roughness: 0.9 })));

function part(geo, material, x, y, z, parent) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** A leg that swings from its hip: a group at the hip with the leg hanging below it. */
function leg(parent, x, y, z, len, thick, material) {
  const hip = new THREE.Group();
  hip.position.set(x, y, z);
  parent.add(hip);
  part(box(thick, len, thick), material, 0, -len / 2, 0, hip);
  return hip;
}

// Sizes in metres. fur: body colour, sore: wounds, eye: glowing eyes.
const QUADS = {
  dog: { len: 0.78, w: 0.3, h: 0.32, legLen: 0.42, head: 0.26, fur: '#5b5048', sore: '#7a2b25', eye: '#ff3b2a', ears: 'flop', tail: 0.3 },
  cat: { len: 0.6, w: 0.24, h: 0.26, legLen: 0.3, head: 0.22, fur: '#3c3a3f', sore: '#6e2a2a', eye: '#b8ff3a', ears: 'point', tail: 0.38 },
};

function buildQuad(kind) {
  const d = QUADS[kind];
  const root = new THREE.Group();
  const body = new THREE.Group();          // everything above the legs: leans and lunges
  body.position.y = d.legLen;
  root.add(body);
  const fur = mat(d.fur), sore = mat(d.sore), eye = mat(d.eye, true);
  part(box(d.w, d.h, d.len), fur, 0, d.h / 2, 0, body);
  part(box(d.w * 0.55, d.h * 0.3, d.len * 0.35), sore, d.w * 0.25, d.h * 0.85, d.len * 0.1, body);   // torn patch
  part(box(d.w * 0.2, d.h * 0.5, d.len * 0.5), mat('#c9c1b0'), -d.w * 0.42, d.h * 0.45, 0, body);       // ribs showing
  const head = new THREE.Group();
  head.position.set(0, d.h * 0.95, -d.len / 2 - d.head * 0.3);
  body.add(head);
  part(box(d.head, d.head, d.head), fur, 0, 0, 0, head);
  part(box(d.head * 0.55, d.head * 0.45, d.head * 0.6), fur, 0, -d.head * 0.18, -d.head * 0.7, head);   // snout
  const jaw = part(box(d.head * 0.5, d.head * 0.15, d.head * 0.55), sore, 0, -d.head * 0.45, -d.head * 0.65, head);
  for (const s of [-1, 1]) {
    part(box(d.head * 0.16, d.head * 0.12, 0.02), eye, s * d.head * 0.25, d.head * 0.15, -d.head * 0.51, head);
    if (d.ears === 'point') {
      const e = part(box(d.head * 0.22, d.head * 0.4, d.head * 0.08), fur, s * d.head * 0.3, d.head * 0.65, 0, head);
      e.rotation.z = s * -0.25;
    } else {
      const e = part(box(d.head * 0.12, d.head * 0.45, d.head * 0.3), fur, s * d.head * 0.55, d.head * 0.05, 0.02, head);
      e.rotation.z = s * 0.3;
    }
  }
  const tail = new THREE.Group();
  tail.position.set(0, d.h * 0.8, d.len / 2);
  body.add(tail);
  part(box(d.w * 0.18, d.w * 0.18, d.tail), fur, 0, 0, d.tail / 2, tail);
  tail.rotation.x = kind === 'cat' ? 0.9 : 0.4;
  const t = d.w * 0.3, lx = d.w / 2 - t / 2, lz = d.len / 2 - t;
  const legs = [[-lx, -lz], [lx, lz], [lx, -lz], [-lx, lz]].map(([x, z]) => leg(root, x, d.legLen, z, d.legLen, t, fur));
  return { root, body, head, jaw, tail, legs, d };
}

class Quadruped {
  constructor(kind) {
    Object.assign(this, buildQuad(kind));
    this.kind = kind;
    this.phase = Math.random() * 6;
    this.deadT = 0;
  }

  update({ speed = 0, dt = 0, swing = 0, state, far = false }) {
    if (state === 'dead') return this.#die(dt);
    const run = Math.min(1, speed / 4);
    this.phase += dt * (4 + speed * 2.2);
    const s = Math.sin(this.phase) * 0.75 * run;
    // Diagonal pairs move together (trot): legs 0+1 and 2+3.
    this.legs[0].rotation.x = this.legs[1].rotation.x = s;
    this.legs[2].rotation.x = this.legs[3].rotation.x = -s;
    this.body.position.y = this.d.legLen + Math.abs(Math.cos(this.phase)) * 0.04 * run;
    this.tail.rotation.y = Math.sin(this.phase * (this.kind === 'cat' ? 0.5 : 1.5)) * 0.4;
    if (far) return;
    // Bite: lunge forward, head down, jaw open.
    const bite = swing ? 1 : 0;
    this.bite = (this.bite || 0) + (bite - (this.bite || 0)) * Math.min(1, dt * 12);
    this.body.position.z = -this.bite * 0.15;
    this.head.rotation.x = -this.bite * 0.35 + Math.sin(this.phase * 0.5) * 0.05;
    this.jaw.rotation.x = this.bite * 0.6;
    this.body.rotation.x = this.bite * 0.12;
  }

  #die(dt) {
    this.deadT += dt;
    const k = Math.min(1, this.deadT * 3);
    this.root.rotation.z = k * Math.PI / 2;       // falls on its side
    for (const l of this.legs) l.rotation.x *= 0.9;
  }

  dispose() { this.root.removeFromParent(); }
}

class Spider {
  constructor() {
    const root = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = 0.32;
    root.add(body);
    const skin = mat('#2a2230'), stripe = mat('#7a1d2a'), eye = mat('#ff2a2a', true);
    const abd = part(ball(0.3), skin, 0, 0.08, 0.32, body);
    abd.scale.set(1, 0.8, 1.2);
    part(box(0.08, 0.05, 0.4), stripe, 0, 0.32, 0.32, body);
    const head = part(ball(0.18), skin, 0, 0, -0.1, body);
    head.scale.set(1.1, 0.8, 1);
    for (const [x, y] of [[-0.06, 0.08], [0.06, 0.08], [-0.11, 0.03], [0.11, 0.03]]) part(ball(0.03), eye, x, y, -0.27, body);
    this.fangs = [-1, 1].map((s) => {
      const f = part(box(0.03, 0.12, 0.03), stripe, s * 0.05, -0.1, -0.26, body);
      return f;
    });
    // 8 legs, all built pointing along +x and then turned into place: a thigh rising out from the
    // body, a shin coming down to the ground. Front legs point forward, back legs backward.
    this.legs = [];
    for (let i = 0; i < 4; i++) {
      for (const s of [-1, 1]) {
        const hip = new THREE.Group();
        hip.position.set(s * 0.1, 0, -0.18 + i * 0.12);
        const spread = (1.5 - i) * 0.42;
        hip.rotation.y = s > 0 ? spread : Math.PI - spread;
        body.add(hip);
        const thigh = new THREE.Group();
        hip.add(thigh);
        const upper = part(box(0.36, 0.045, 0.045), skin, 0.16, 0.1, 0, thigh);
        upper.rotation.z = 0.6;
        const lower = part(box(0.04, 0.55, 0.04), skin, 0.4, -0.06, 0, thigh);
        lower.rotation.z = 0.3;
        this.legs.push({ hip, thigh, base: hip.rotation.y, i, s });
      }
    }
    Object.assign(this, { root, body, phase: Math.random() * 6, deadT: 0 });
  }

  update({ speed = 0, dt = 0, swing = 0, state, far = false }) {
    if (state === 'dead') return this.#die(dt);
    const run = Math.min(1, speed / 3);
    this.phase += dt * (5 + speed * 3);
    for (const l of this.legs) {
      const off = (l.i % 2 === 0) === (l.s > 0) ? 0 : Math.PI;   // alternating sets of four
      l.hip.rotation.y = l.base + Math.sin(this.phase + off) * 0.3 * run;
      l.thigh.rotation.z = Math.max(0, Math.cos(this.phase + off)) * 0.3 * run;   // lift while swinging forward
    }
    this.body.position.y = 0.32 + Math.sin(this.phase * 2) * 0.015 * run;
    if (far) return;
    this.bite = (this.bite || 0) + ((swing ? 1 : 0) - (this.bite || 0)) * Math.min(1, dt * 12);
    this.body.rotation.x = -this.bite * 0.3;     // rears up to bite
    this.body.position.z = -this.bite * 0.12;
    for (const [k, f] of this.fangs.entries()) f.rotation.z = (k ? -1 : 1) * this.bite * 0.5;
  }

  #die(dt) {
    this.deadT += dt;
    const k = Math.min(1, this.deadT * 2.5);
    this.body.rotation.z = k * Math.PI;           // flips on its back, legs curl in
    this.body.position.y = 0.32 + k * 0.05;
    for (const l of this.legs) l.thigh.rotation.z = k * 0.9;          // legs curl up
  }

  dispose() { this.root.removeFromParent(); }
}

/** kind: 'dog' | 'cat' | 'spider'. scale: extra size. Returns null for unknown kinds. */
export function createCreature(kind, scale = 1) {
  const c = kind === 'spider' ? new Spider() : QUADS[kind] ? new Quadruped(kind) : null;
  if (c && scale !== 1) c.root.scale.setScalar(scale);
  return c;
}
