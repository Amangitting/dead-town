/**
 * Cosmetic ragdolls: when a zombie dies, every peer builds its own jointed body
 * (torso, head, arms, legs) and lets physics drop it. Not networked, so it costs no bandwidth.
 */
import { CFG } from '../config.js';
import { GROUPS } from './physics.js';

// Part sizes (half extents) for a scale-1 zombie, and where each attaches to the torso.
export const PARTS = {
  torso: { h: [0.22, 0.3, 0.13], at: [0, 1.15, 0] },
  head: { h: [0.14, 0.15, 0.14], at: [0, 1.62, 0], joint: [0, 0.32, 0], own: [0, -0.15, 0] },
  armL: { h: [0.07, 0.3, 0.07], at: [-0.3, 1.12, 0], joint: [-0.27, 0.27, 0], own: [0, 0.28, 0] },
  armR: { h: [0.07, 0.3, 0.07], at: [0.3, 1.12, 0], joint: [0.27, 0.27, 0], own: [0, 0.28, 0] },
  legL: { h: [0.09, 0.4, 0.09], at: [-0.12, 0.42, 0], joint: [-0.12, -0.3, 0], own: [0, 0.4, 0] },
  legR: { h: [0.09, 0.4, 0.09], at: [0.12, 0.42, 0], joint: [0.12, -0.3, 0], own: [0, 0.4, 0] },
};

export class RagdollSet {
  constructor(phys) {
    this.phys = phys;
    this.list = [];
    this.nextId = 1;
  }

  /** ev: the host's 'died' event. Returns the new ragdoll. */
  spawn(ev, scale = 1) {
    const R = this.phys.R, w = this.phys.world;
    const feetY = ev.y - (CFG.ZOMBIE.halfHeight + CFG.ZOMBIE.radius) * scale;
    const s = Math.sin(ev.yaw), c = Math.cos(ev.yaw);
    const rot = { x: 0, y: Math.sin(ev.yaw / 2), z: 0, w: Math.cos(ev.yaw / 2) };
    const bodies = {};
    for (const [name, p] of Object.entries(PARTS)) {
      const lx = p.at[0] * scale, lz = p.at[2] * scale;
      const body = w.createRigidBody(R.RigidBodyDesc.dynamic()
        .setTranslation(ev.x + lx * c + lz * s, feetY + p.at[1] * scale, ev.z - lx * s + lz * c)
        .setRotation(rot).setLinearDamping(0.4).setAngularDamping(1.2).setCcdEnabled(name === 'torso'));
      w.createCollider(R.ColliderDesc.cuboid(p.h[0] * scale, p.h[1] * scale, p.h[2] * scale)
        .setDensity(name === 'torso' ? 900 : 500).setFriction(0.9).setCollisionGroups(GROUPS.corpse), body);
      bodies[name] = body;
    }
    for (const [name, p] of Object.entries(PARTS)) {
      if (!p.joint) continue;
      const j = R.JointData.spherical(
        { x: p.joint[0] * scale, y: p.joint[1] * scale, z: p.joint[2] * scale },
        { x: p.own[0] * scale, y: p.own[1] * scale, z: p.own[2] * scale });
      const joint = w.createImpulseJoint(j, bodies.torso, bodies[name], true);
      joint.setContactsEnabled?.(false);
    }
    // Knock it back in the direction of the killing shot.
    const f = (ev.f || 4) * 6 * scale;
    bodies.torso.applyImpulse({ x: ev.dx * f, y: f * 0.25, z: ev.dz * f }, true);
    bodies.head.applyImpulse({ x: ev.dx * f * 0.3, y: 0.4, z: ev.dz * f * 0.3 }, true);

    const rd = { id: this.nextId++, bodies, scale, type: ev.type, age: 0 };
    this.list.push(rd);
    while (this.list.length > CFG.CORPSE.max) this.#remove(this.list[0]);
    return rd;
  }

  /** Explosion push on all corpses nearby. */
  blast(x, y, z, radius, impulse) {
    for (const rd of this.list) for (const b of Object.values(rd.bodies)) {
      const t = b.translation();
      const dx = t.x - x, dy = t.y - y, dz = t.z - z, d = Math.hypot(dx, dy, dz);
      if (d > radius || d < 1e-3) continue;
      const k = (1 - d / radius) * impulse * 0.6;
      b.applyImpulse({ x: (dx / d) * k, y: k * 0.8, z: (dz / d) * k }, true);
    }
  }

  update(dt) {
    for (const rd of [...this.list]) {
      rd.age += dt;
      if (rd.age > CFG.CORPSE.life) this.#remove(rd);
    }
  }

  #remove(rd) {
    for (const b of Object.values(rd.bodies)) this.phys.world.removeRigidBody(b);
    rd.removed = true;
    this.list.splice(this.list.indexOf(rd), 1);
  }
}
