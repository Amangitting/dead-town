/**
 * Loose physics objects. On the host they are real dynamic bodies that players can carry and throw,
 * drag (push/pull) along the ground, shove by walking into them, or (heavy ones) lift together.
 * On clients they are kinematic mirrors that follow snapshots.
 */
import { G, GROUPS, groups } from './physics.js';
import { PROP_TYPES, propRadius, dragStrength } from './propTypes.js';

/** A carried object must not push its own carrier around. */
const CARRIED = groups(G.PROP, G.WORLD | G.ZOMBIE | G.PROP | G.DOOR);
const HEAVY_RANGE = 2.7;
const DRAG_LETGO = 3.2;        // drop the grip if the object gets stuck this far away
const PUSH_MAX_MASS = 70;      // walking into anything lighter shoves it

export class PropSet {
  constructor(phys, levelProps, authoritative) {
    this.liftNeed = 2;                // people needed to lift a heavy item (1 when playing alone)
    this.phys = phys;
    this.auth = authoritative;
    this.levelProps = levelProps;
    this.items = levelProps.map((p, i) => this.#create(p, i));
  }

  /** Put every object back where the level placed it (new match). */
  reset() {
    for (const it of this.items) if (it.alive) this.phys.removeBody(it.body);
    this.items = this.levelProps.map((p, i) => this.#create(p, i));
  }

  #create(p, i) {
    const R = this.phys.R;
    const def = PROP_TYPES[p.type];
    const desc = this.auth ? R.RigidBodyDesc.dynamic().setLinearDamping(0.3).setAngularDamping(0.6) : R.RigidBodyDesc.kinematicPositionBased();
    desc.setTranslation(p.x, p.y, p.z).setRotation({ x: 0, y: Math.sin(p.rot / 2), z: 0, w: Math.cos(p.rot / 2) });
    const body = this.phys.world.createRigidBody(desc);
    const shape = def.shape === 'box' ? R.ColliderDesc.cuboid(...def.size) : R.ColliderDesc.cylinder(def.size[1], def.size[0]);
    const col = this.phys.world.createCollider(shape.setMass(def.mass).setFriction(0.7).setCollisionGroups(GROUPS.prop), body);
    this.phys.tag(col, { kind: 'prop', id: i });
    return { id: i, type: p.type, def, body, collider: col, alive: true, carrier: null, draggers: new Map(), lifted: false, locked: false, thrownT: 0, thrower: null };
  }

  pos(id) { const t = this.items[id].body.translation(); return { x: t.x, y: t.y, z: t.z }; }

  // ---- host: carrying -----------------------------------------------------------
  grab(id, pid) {
    const it = this.items[id];
    if (!it?.alive || !it.def.pick || it.carrier || it.locked || !this.auth) return false;
    it.carrier = pid;
    it.body.setBodyType(this.phys.R.RigidBodyType.KinematicPositionBased, true);
    it.collider.setCollisionGroups(CARRIED);
    return true;
  }

  /** Drop or throw. vel: {x,y,z} launch velocity. */
  release(id, vel, pid) {
    const it = this.items[id];
    if (!it || it.carrier == null) return;
    it.carrier = null;
    it.body.setBodyType(this.phys.R.RigidBodyType.Dynamic, true);
    it.collider.setCollisionGroups(GROUPS.prop);
    if (vel) {
      it.body.setLinvel(vel, true);
      it.body.setAngvel({ x: Math.random() * 6 - 3, y: Math.random() * 6 - 3, z: Math.random() * 6 - 3 }, true);
      it.thrownT = 1.6;
      it.thrower = pid;
    }
  }

  carriedBy(pid) { return this.items.find((it) => it.carrier === pid); }
  draggedBy(pid) { return this.items.find((it) => it.draggers.has(pid)); }

  /** Start pushing/pulling: remembers how far in front of the player the grip is. */
  drag(id, pid, player) {
    const it = this.items[id];
    if (!it?.alive || !it.def.drag || it.locked || !this.auth) return false;
    const t = it.body.translation();
    const reach = Math.min(1.9, Math.max(0.6, Math.hypot(t.x - player.x, t.z - player.z)));
    it.draggers.set(pid, reach);
    it.collider.setCollisionGroups(CARRIED);   // a dragged crate must not shove the people dragging it
    it.body.wakeUp();
    return true;
  }

  letGo(pid) {
    for (const it of this.items) {
      if (it.draggers.delete(pid) && !it.draggers.size && it.carrier == null && !it.lifted && !it.locked) it.collider.setCollisionGroups(GROUPS.prop);
    }
  }

  dropAllFor(pid) {
    for (const it of this.items) if (it.carrier === pid) this.release(it.id, null);
    this.letGo(pid);
  }

  /** Delivered mission items freeze in place. */
  lock(id) {
    const it = this.items[id];
    if (!it) return;
    if (it.carrier) this.release(id, null);
    const t = it.body.translation();
    it.locked = true;
    it.lifted = false;
    it.draggers.clear();
    it.body.setBodyType(this.phys.R.RigidBodyType.Fixed, true);
    it.collider.setCollisionGroups(GROUPS.prop);
    it.body.setTranslation({ x: t.x, y: it.def.size[1] + 0.01, z: t.z }, true);
  }

  /**
   * Host, every tick: carried objects follow their carrier's hands; heavy objects rise and follow
   * when two or more players hold E next to them. players: Map id -> { x, y, z, yaw, st, state, e }.
   * Returns thrown-object hits [{ prop, x, z, speed, thrower }] for the game to apply to zombies.
   */
  update(dt, players, zombies) {
    const hits = [];
    for (const it of this.items) {
      if (!it.alive || it.locked) continue;
      if (it.carrier) {
        const p = players.get(it.carrier);
        if (!p || p.state !== 'alive') { this.release(it.id, null); continue; }
        const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
        const hand = p.st === 2 ? 0.3 : p.st === 1 ? 0.8 : 1.15;
        const feet = p.y - (p.st === 2 ? 0.37 : p.st === 1 ? 0.6 : 0.9);
        it.body.setNextKinematicTranslation({ x: p.x + fx * 0.75, y: feet + hand, z: p.z + fz * 0.75 });
        it.body.setNextKinematicRotation({ x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) });
        continue;
      }
      if (it.def.heavy) this.#heavy(it, players, dt);
      if (it.draggers.size) this.#drag(it, players);
      else this.#shove(it, players);
      if (it.thrownT > 0) {
        it.thrownT -= dt;
        const v = it.body.linvel(), speed = Math.hypot(v.x, v.y, v.z);
        if (speed > 4) {
          const t = it.body.translation();
          for (const zb of zombies.near(t.x, t.z, 1.0)) hits.push({ prop: it.id, zid: zb.id, x: t.x, z: t.z, vx: v.x, vz: v.z, speed, thrower: it.thrower });
        }
      }
    }
    return hits;
  }

  /** Pull the object toward where its draggers' hands are; more people = more strength. */
  #drag(it, players) {
    const t = it.body.translation();
    let hx = 0, hz = 0, n = 0;
    for (const [pid, reach] of it.draggers) {
      const p = players.get(pid);
      if (!p || p.state !== 'alive' || Math.hypot(p.x - t.x, p.z - t.z) > reach + DRAG_LETGO) { it.draggers.delete(pid); continue; }
      hx += p.x - Math.sin(p.yaw) * reach;
      hz += p.z - Math.cos(p.yaw) * reach;
      n++;
    }
    if (!n) return;
    hx /= n; hz /= n;
    const k = dragStrength(it.type, n);
    let vx = (hx - t.x) * 6, vz = (hz - t.z) * 6;
    const sp = Math.hypot(vx, vz), max = 4.2 * k;
    if (sp > max) { vx *= max / sp; vz *= max / sp; }
    const v = it.body.linvel();
    it.body.setLinvel({ x: vx, y: Math.min(v.y, 1), z: vz }, true);
    const w = it.body.angvel();
    it.body.setAngvel({ x: w.x * 0.5, y: w.y * 0.8, z: w.z * 0.5 }, true);   // don't tumble
  }

  /** Walking into a light object shoves it along. */
  #shove(it, players) {
    if (it.def.mass > PUSH_MAX_MASS || it.carrier || it.lifted) return;
    const t = it.body.translation(), r = propRadius(it.type) + 0.45;
    for (const p of players.values()) {
      if (p.state !== 'alive' || p.spd < 0.8 || Math.abs(p.y - 0.9 - (t.y - it.def.size[1])) > 1.2) continue;
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
      if (d > r || d < 0.01) continue;
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      if ((dx * fx + dz * fz) / d < 0.2) continue;
      const v = it.body.linvel();
      const want = p.spd * (1 - it.def.mass / (PUSH_MAX_MASS * 1.6));
      const along = v.x * dx / d + v.z * dz / d;
      if (along < want) it.body.setLinvel({ x: v.x + dx / d * (want - along), y: v.y, z: v.z + dz / d * (want - along) }, true);
    }
  }

  #heavy(it, players, dt) {
    const t = it.body.translation();
    const holders = [...players.values()].filter((p) => p.state === 'alive' && p.e && Math.hypot(p.x - t.x, p.z - t.z) < HEAVY_RANGE);
    it.holders = holders.length;
    const R = this.phys.R;
    // Two people lift it at walking pace; alone (solo play) you can drag it, slowly.
    if (holders.length >= this.liftNeed) {
      if (!it.lifted) { it.lifted = true; it.body.setBodyType(R.RigidBodyType.KinematicPositionBased, true); it.collider.setCollisionGroups(CARRIED); }
      const cx = holders.reduce((s, p) => s + p.x, 0) / holders.length;
      const cz = holders.reduce((s, p) => s + p.z, 0) / holders.length;
      const dx = cx - t.x, dz = cz - t.z, d = Math.hypot(dx, dz);
      const step = Math.min(d, (holders.length >= 2 ? 2.4 : 1.3) * dt);
      const k = d > 1e-3 ? step / d : 0;
      it.body.setNextKinematicTranslation({ x: t.x + dx * k, y: Math.min(0.9, t.y + dt * 1.5), z: t.z + dz * k });
    } else if (it.lifted) {
      it.lifted = false;
      it.body.setBodyType(R.RigidBodyType.Dynamic, true);
      it.collider.setCollisionGroups(GROUPS.prop);
    }
  }

  // ---- host: forces -------------------------------------------------------------------
  impulse(id, ix, iy, iz, at) {
    const it = this.items[id];
    if (!it?.alive || !this.auth || it.carrier || it.locked || it.lifted) return;
    if (at) it.body.applyImpulseAtPoint({ x: ix, y: iy, z: iz }, at, true);
    else it.body.applyImpulse({ x: ix, y: iy, z: iz }, true);
  }

  /** Removes an exploded barrel everywhere. */
  remove(id) {
    const it = this.items[id];
    if (!it?.alive) return;
    it.alive = false;
    this.phys.removeBody(it.body);
  }

  near(x, y, z, radius) {
    return this.items.filter((it) => {
      if (!it.alive) return false;
      const t = it.body.translation();
      return (t.x - x) ** 2 + (t.y - y) ** 2 + (t.z - z) ** 2 < radius * radius;
    });
  }

  // ---- network --------------------------------------------------------------------------
  /** Host: rows [id, x, y, z, qx, qy, qz, qw, who ('' | carrier id | '>id,id' draggers | '*' lifted | '#' locked)]. */
  snapshot(full) {
    const rows = [];
    for (const it of this.items) {
      if (!it.alive) continue;
      const moving = it.carrier || it.lifted || it.draggers.size || !it.body.isSleeping();
      if (!full && !moving) continue;
      const t = it.body.translation(), q = it.body.rotation();
      const who = it.carrier || (it.lifted ? '*' : it.locked ? '#' : it.draggers.size ? `>${[...it.draggers.keys()].join(',')}` : '');
      rows.push([it.id, r2(t.x), r2(t.y), r2(t.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w), who]);
    }
    return rows;
  }

  /** Client: follow host rows. localId: the carried object of this player ignores our own capsule. */
  apply(rows, localId) {
    for (const [id, x, y, z, qx, qy, qz, qw, c] of rows) {
      const it = this.items[id];
      if (!it?.alive) continue;
      const drag = typeof c === 'string' && c.startsWith('>');
      // Held, lifted or dragged things don't collide with players: their 20-per-second network
      // steps would otherwise shove whoever is moving them (the "lag while carrying").
      const soft = c === localId || c === '*' || drag;
      if (soft !== !!it.soft) { it.soft = soft; it.collider.setCollisionGroups(soft ? CARRIED : GROUPS.prop); }
      it.carrier = c && c !== '*' && c !== '#' && !drag ? c : null;
      it.draggers = new Map(drag ? c.slice(1).split(',').map((k) => [k, 1]) : []);
      it.lifted = c === '*';
      it.locked = c === '#';
      it.body.setNextKinematicTranslation({ x, y, z });
      it.body.setNextKinematicRotation({ x: qx, y: qy, z: qz, w: qw });
    }
  }
}

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
