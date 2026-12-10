/**
 * Kinematic stand-ins for entities another peer controls (other players everywhere;
 * zombies on clients) so local physics, bullets and zombies can touch them.
 */
import { CFG } from '../config.js';
import { CAPSULE_CENTER } from './localPlayer.js';

export class RemoteBodies {
  /** kind: 'player' | 'zombie'. withHead adds a head ball for headshots. */
  constructor(phys, kind, grp, withHead) {
    this.phys = phys;
    this.kind = kind;
    this.grp = grp;
    this.withHead = withHead;
    this.map = new Map();
  }

  set(id, x, y, z, scale = 1) {
    let e = this.map.get(id);
    if (!e) {
      const r = CFG.PLAYER.radius * scale, hh = CFG.PLAYER.halfHeight * scale;
      const { body } = this.phys.addKinematicCapsule(x, y, z, hh, r, this.grp, { kind: this.kind, id });
      if (this.withHead) this.phys.addBall(body, 0, (hh + r + 0.2 * scale), 0, 0.2 * scale, this.grp, { kind: this.kind, id, part: 'head' });
      e = { body };
      this.map.set(id, e);
      body.setTranslation({ x, y, z }, true);
    }
    e.seen = true;
    e.body.setNextKinematicTranslation({ x, y, z });
  }

  /** Remove everything not set() since the last sweep. */
  sweep() {
    for (const [id, e] of this.map) {
      if (!e.seen) this.remove(id);
      else e.seen = false;
    }
  }

  remove(id) {
    const e = this.map.get(id);
    if (!e) return;
    this.phys.removeBody(e.body);
    this.map.delete(id);
  }
}

export const CAPSULE_Y = CAPSULE_CENTER;
