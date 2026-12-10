/** Decoding of the compact snapshot rows the host sends (see HostGame.snapshot / ZombieHorde.snapshot). */
import { CFG } from '../config.js';
import { STATES } from '../sim/hostGame.js';
import { ZOMBIE_TYPES } from '../sim/zombies.js';

export function playerFromRow(r) {
  return { id: r[0], slot: r[1], x: r[2], y: r[3], z: r[4], yaw: r[5], pitch: r[6], spd: r[7], hp: r[8], state: STATES[r[9]], revive: r[10], bleed: r[11], kills: r[12], st: r[13] || 0, em: r[14] || 0, e: r[15] || 0, cb: r[16] || null, reviver: r[17] || null, act: r[18] || 0, w: r[19] ?? 1, rl: r[20] || 0, boost: r[21] || 0, lives: r[22] ?? 0, respawn: r[23] || 0 };
}

export function zombieFromRow(r) {
  return { id: r[0], type: ZOMBIE_TYPES[r[1]], x: r[2], y: r[3], z: r[4], yaw: r[5], spd: r[6], swing: r[7], hpPct: r[8] };
}

/** Live host records -> the same shape. */
export function playerView(p) {
  return { id: p.id, slot: p.slot, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, spd: p.spd, hp: p.hp, state: p.state, revive: p.revive / CFG.PLAYER.reviveTime, bleed: Math.ceil(p.bleed), kills: p.kills, st: p.st || 0, em: p.em || 0, e: p.e || 0, cb: p.cb || null, reviver: p.reviver || null, act: p.act || 0, w: p.w ?? 1, rl: p.rl || 0, boost: Math.round(p.boost || 0), lives: p.lives ?? 0, respawn: Math.ceil(p.respawnT || 0) };
}

export function zombieView(zb) {
  return { id: zb.id, type: zb.type, x: zb.x, y: zb.y, z: zb.z, yaw: zb.yaw, spd: zb.moving, swing: zb.swing > 0 ? 1 : 0, hpPct: Math.round((zb.hp / zb.def.hp) * 100) };
}
