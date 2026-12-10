/** Keeps recent host snapshots and gives smoothly interpolated players and zombies slightly in the past. */
import { CFG } from '../config.js';
import { playerFromRow, zombieFromRow } from './rows.js';

export class SnapshotBuffer {
  constructor() { this.snaps = []; this.latest = null; }

  push(s) {
    const entry = { at: performance.now(), s, players: new Map(s.pl.map((r) => [r[0], playerFromRow(r)])), zombies: new Map(s.z.map((r) => [r[0], zombieFromRow(r)])) };
    this.snaps.push(entry);
    this.latest = entry;
    while (this.snaps.length > 30) this.snaps.shift();
  }

  /** { players: [], zombies: [], game } at render time (now minus the interpolation delay). */
  sample(now = performance.now()) {
    if (!this.latest) return { players: [], zombies: [], game: null };
    const t = now - CFG.INTERP_DELAY_MS;
    let a = this.snaps[0], b = this.latest;
    for (let i = this.snaps.length - 1; i > 0; i--) {
      if (this.snaps[i - 1].at <= t) { a = this.snaps[i - 1]; b = this.snaps[i]; break; }
    }
    const span = b.at - a.at;
    const k = span > 0 ? Math.min(1, Math.max(0, (t - a.at) / span)) : 1;
    return {
      players: blend(a.players, b.players, k),
      zombies: blend(a.zombies, b.zombies, k),
      game: this.latest.s.g,
      latestPlayers: this.latest.players,
    };
  }
}

function blend(ma, mb, k) {
  const out = [];
  for (const [id, eb] of mb) {
    const ea = ma.get(id);
    if (!ea) { out.push(eb); continue; }
    out.push({ ...eb, x: lerp(ea.x, eb.x, k), y: lerp(ea.y, eb.y, k), z: lerp(ea.z, eb.z, k), yaw: lerpAngle(ea.yaw, eb.yaw, k), spd: lerp(ea.spd, eb.spd, k) });
  }
  return out;
}

const lerp = (a, b, k) => a + (b - a) * k;
function lerpAngle(a, b, k) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}
