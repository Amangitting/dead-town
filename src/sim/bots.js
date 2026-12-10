/**
 * AI teammates for solo practice: they shoot zombies they can see, revive downed teammates,
 * and work the current mission objective (hold a point, fetch fuel, help lift the battery, defend).
 */
import { CFG } from '../config.js';
import { GROUPS } from './physics.js';
import { CAPSULE_CENTER } from './localPlayer.js';
import { angleDiff } from './zombies.js';
import { feetOf } from './nav.js';

const P = CFG.PLAYER;

export class Bot {
  constructor(phys, rng, player) {
    this.phys = phys;
    this.rng = rng;
    this.p = player;                 // the HostGame player record this bot drives
    const { body, collider } = phys.addKinematicCapsule(player.x, CAPSULE_CENTER, player.z, P.halfHeight, P.radius, GROUPS.player, { kind: 'player', id: player.id });
    this.body = body;
    this.collider = collider;
    this.fireT = rng.range(0, 0.5);
    this.navT = 0;
    this.way = null;
  }

  /** Returns shot requests { zombie, hit, head } for the host to resolve. */
  update(dt, game) {
    const p = this.p;
    p.e = 0;
    p.st = 0;
    if (p.state !== 'alive') { p.spd = 0; this.#move(0, 0, dt); return []; }

    const threat = this.#threat(game);
    const td = threat ? Math.hypot(threat.x - p.x, threat.z - p.z) : Infinity;
    const carrying = game.props.carriedBy(p.id);
    let goal = null, speed = P.walk * 0.75, hold = false;

    const downed = [...game.players.values()].find((o) => o.state === 'down' && Math.hypot(o.x - p.x, o.z - p.z) < 30);
    if (downed && td > 7 && !carrying) {
      goal = downed;
      if (Math.hypot(downed.x - p.x, downed.z - p.z) < P.reviveRange * 0.7) { goal = null; p.e = 1; }
    } else {
      ({ goal, speed, hold } = this.#objective(game, carrying, speed));
      if (hold) p.e = 1;
    }
    if (!goal && !hold && threat && td < 4.5) goal = { x: p.x - (threat.x - p.x), z: p.z - (threat.z - p.z) };   // back off
    if (!goal && !hold) goal = this.#escort(game);

    let gx = 0, gz = 0;
    if (this.unstickT > 0) {                       // walking sideways out of a corner
      this.unstickT -= dt;
      goal = { x: p.x + this.unstick.x * 3, z: p.z + this.unstick.z * 3 };
    }
    if (goal) {
      const d = Math.hypot(goal.x - p.x, goal.z - p.z);
      if (d > 0.6) {
        const wp = this.#waypoint(goal, dt, game.nav);
        const wx = wp.x - p.x, wz = wp.z - p.z, wl = Math.hypot(wx, wz) || 1;
        gx = wx / wl; gz = wz / wl;
      }
    }
    p.spd = this.#move(gx * speed * dt, gz * speed * dt, dt) / dt;
    if ((gx || gz) && p.spd < 1) this.#openDoorAhead(game);
    this.#checkStuck(dt, !!(gx || gz));

    const shots = [];
    if (threat && !carrying && td < 32) {
      const want = Math.atan2(-(threat.x - p.x), -(threat.z - p.z));       // camera-style yaw (-z forward)
      p.yaw += angleDiff(p.yaw, want) * Math.min(1, dt * 10);
      this.fireT -= dt;
      if (this.fireT <= 0 && Math.abs(angleDiff(p.yaw, want)) < 0.25) {
        this.fireT = 0.3 + this.rng.next() * 0.3;
        const hit = this.rng.chance(0.55);
        shots.push({ zombie: threat, hit, head: hit && this.rng.chance(0.15) });
      }
    } else if (gx || gz) {
      p.yaw += angleDiff(p.yaw, Math.atan2(-gx, -gz)) * Math.min(1, dt * 5);
    }
    return shots;
  }

  /** Nothing to do: stay a few metres from a teammate who is working (carrier first, else a human). */
  #escort(game) {
    const p = this.p;
    const mates = [...game.players.values()].filter((o) => o !== p && o.state === 'alive');
    const target = mates.find((o) => game.props.carriedBy(o.id)) || mates.find((o) => !o.bot) || mates[0];
    if (!target || Math.hypot(target.x - p.x, target.z - p.z) < 5) return null;
    return target;
  }

  /** Bots open closed doors in their way (and leave them open; closing is the humans' job). */
  #openDoorAhead(game) {
    const d = game.doors.nearest(this.p.x, this.p.y, this.p.z, 1.7);
    if (d && d.state === 0) game.toggleDoor(this.p.id, d.id);
  }

  #checkStuck(dt, wantsToMove) {
    this.stuckT = wantsToMove && this.p.spd < 0.4 ? (this.stuckT || 0) + dt : 0;
    if (this.stuckT > 1.2) {
      this.stuckT = 0;
      const a = this.rng.range(0, Math.PI * 2);
      this.unstick = { x: Math.cos(a), z: Math.sin(a) };
      this.unstickT = 0.8;
      this.navT = 0;
    }
  }

  #threat(game) {
    const p = this.p;
    let best = null, bd = Infinity;
    for (const zb of game.zombies.list.values()) {
      const d = Math.hypot(zb.x - p.x, zb.z - p.z);
      if (d < 32 && d < bd && this.phys.clearLine(p.x, 1.4, p.z, zb.x, 1.2, zb.z)) { bd = d; best = zb; }
    }
    return best;
  }

  /** What the current mission stage wants this bot to do. */
  #objective(game, carrying, speed) {
    const p = this.p, md = game.missions;
    const st = md.stage;
    const out = { goal: null, speed, hold: false };
    if (!st || md.done) return out;
    const bots = [...game.bots.keys()];
    const myIdx = bots.indexOf(p.id);

    if (st.type === 'reach') {
      const b = game.level.interiors[st.building];
      if (b) {
        const roof = st.roof && b.rooms.find((r) => r.roof);
        const inRoom = b.rooms.find((r) => r.floor === 0 && !r.hall) || b.rooms[0];
        const spot = roof ? { x: roof.x + myIdx, z: roof.z, fy: roof.y } : { x: inRoom.x + myIdx * 0.8, z: inRoom.z, fy: 0 };
        if (Math.hypot(spot.x - p.x, spot.z - p.z) > 1 || Math.abs(feetOf(p.y) - spot.fy) > 1) out.goal = spot;
      }
    } else if (st.type === 'hold') {
      const pts = md.activePoints(st).map((n) => md.site(n));
      const humansAt = pts.map((pt) => [...game.players.values()].some((o) => !o.bot && o.state === 'alive' && Math.hypot(o.x - pt.x, o.z - pt.z) < 6 && Math.abs(feetOf(o.y) - (pt.fy || 0)) < 1.5));
      const free = pts.filter((_, i) => !humansAt[i]);
      const mine = free[myIdx];
      if (mine) {
        out.goal = mine;
        if (Math.hypot(mine.x - p.x, mine.z - p.z) < 1.6 && Math.abs(feetOf(p.y) - (mine.fy || 0)) < 1) { out.goal = null; out.hold = true; }
      }
    } else if (st.type === 'deliver') {
      const zone = md.site(st.zone);
      if (carrying) {
        out.goal = zone;
        out.speed = P.walk * 0.7;
        if (Math.hypot(zone.x - p.x, zone.z - p.z) < st.radius - 1.5) game.throwHeld(p.id, [0, 0, 0], 0);
      } else {
        const free = st.items.map((n) => game.props.items[md.itemId(n)]).filter((it) => !it.locked && !it.carrier);
        const it = free[myIdx % Math.max(1, free.length)];
        if (it) {
          const t = it.body.translation();
          out.goal = { x: t.x, z: t.z };
          if (Math.hypot(t.x - p.x, t.z - p.z) < 1.8) game.grab(p.id, it.id);
        }
      }
    } else if (st.type === 'heavy') {
      const it = game.props.items[md.itemId(st.item)];
      const t = it.body.translation();
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d > 1.9) out.goal = { x: t.x, z: t.z };
      else { out.hold = true; out.goal = md.site(st.zone); out.speed = 1.9; }
    } else if (st.type === 'goto') {
      // Search spots / a place to go: each bot takes a different one; holds E there if asked.
      const spot = st.at[myIdx % st.at.length];
      if (spot) {
        const close = Math.hypot(spot.x - p.x, spot.z - p.z) < 1.4 && Math.abs(feetOf(p.y) - (spot.fy || 0)) < 1;
        if (!close) out.goal = spot;
        else if (st.hold) out.hold = true;
      }
    } else if (st.type === 'defend') {
      const z = md.site(st.zone);
      const a = (myIdx / Math.max(1, bots.length)) * Math.PI * 2;
      out.goal = { x: z.x + Math.cos(a) * 3, z: z.z + Math.sin(a) * 3 };
    }
    return out;
  }

  /** Steer around buildings with the zombies' waypoint graph (re-planned twice a second). */
  #waypoint(goal, dt, nav) {
    this.navT -= dt;
    const moved = !this.wayGoal || Math.hypot(this.wayGoal.x - goal.x, this.wayGoal.z - goal.z) > 2;
    // Stick with a waypoint until it's reached (re-planning every half second made bots flip
    // between two nodes and stand still); give up on it after 3 s in case it's blocked.
    if (this.navT <= 0 || !this.way || moved) {
      this.navT = 3;
      this.wayGoal = { x: goal.x, z: goal.z };
      this.way = nav.next(this.p.x, feetOf(this.p.y), this.p.z, goal.x, goal.fy ?? (goal.y != null ? feetOf(goal.y) : 0), goal.z) || goal;
    }
    if (Math.hypot(this.way.x - this.p.x, this.way.z - this.p.z) < 1.2) this.#advance(goal, nav);
    return this.way;
  }

  /**
   * Reached a waypoint: carry on along the path from that node. (Re-planning from the nearest
   * node instead could restart the same path and walk the bot back and forth between two nodes.)
   */
  #advance(goal, nav) {
    const i = nav.nodes.indexOf(this.way);
    const end = i >= 0 ? nav.nearestVisible(goal.x, goal.fy ?? (goal.y != null ? feetOf(goal.y) : 0), goal.z) : -1;
    const h = end >= 0 ? nav.hop(i, end) : -1;
    if (h >= 0 && h !== i) { this.way = nav.nodes[h]; this.navT = 3; } else this.navT = 0;
  }

  #move(dx, dz, dt) {
    const p = this.p;
    const res = this.phys.moveCharacter(this.body, this.collider, dx, -4 * dt, dz, GROUPS.player);
    const moved = Math.hypot(res.x - p.x, res.z - p.z);
    p.x = res.x; p.y = res.y; p.z = res.z;
    return moved;
  }

  teleport(x, z) {
    this.p.x = x; this.p.z = z; this.p.y = CAPSULE_CENTER;
    this.body.setTranslation({ x, y: CAPSULE_CENTER, z }, true);
    this.body.setNextKinematicTranslation({ x, y: CAPSULE_CENTER, z });
  }

  /** Solid or not (a carried bot must not block the person carrying it). */
  setSolid(on) { this.collider.setEnabled(on); }

  dispose() { this.phys.removeBody(this.body); }
}
