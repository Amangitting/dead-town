/**
 * The town as plain data (no physics, no rendering): a crossroads with two streets,
 * building rows with alleys, back lots, wrecked cars and loose physics props.
 * Both the physics builder and the renderer read this, so every peer gets the same town.
 */
import { makeRng } from './rng.js';
import { LOOT_TABLES, PILE } from './items.js';
import { restY } from './propTypes.js';
import { openBuildings } from './buildings.js';
import { NOTES } from './story.js';

const xz = (p) => [p.x, p.z];

const HALF = 100;          // town is 200 m x 200 m
const ROAD = 6;            // half width of the road
const WALK = 9;            // sidewalk outer edge
const CAR_COLORS = ['#7a2b22', '#2b4f7a', '#55595e', '#8a7a52', '#2f5a3c', '#3b3b40', '#9a9a95'];

export function buildLevel(seed = 1337) {
  const rng = makeRng(seed);
  const L = { half: HALF, road: ROAD, walk: WALK, buildings: [], cars: [], barriers: [], lamps: [], walls: [], dumpsters: [], props: [], ammo: [], playerSpawns: [], zombieSpawns: [] };

  // Building rows along the north-south street (both sides, both halves).
  for (const side of [-1, 1]) {
    for (const half of [-1, 1]) rowAlong(L, rng, 'z', side, half, WALK, 94, 18);
  }
  // Building rows along the east-west street, starting past the corner blocks.
  for (const side of [-1, 1]) {
    for (const half of [-1, 1]) rowAlong(L, rng, 'x', side, half, 28, 94, 18);
  }

  // Outer boundary walls (blocked roads at the town edge).
  const T = 1;
  L.walls.push({ x: 0, z: HALF + T, w: HALF * 2 + 4, d: T * 2, h: 4 });
  L.walls.push({ x: 0, z: -HALF - T, w: HALF * 2 + 4, d: T * 2, h: 4 });
  L.walls.push({ x: HALF + T, z: 0, w: T * 2, d: HALF * 2 + 4, h: 4 });
  L.walls.push({ x: -HALF - T, z: 0, w: T * 2, d: HALF * 2 + 4, h: 4 });

  // Street lamps on both sidewalks of both streets.
  for (let t = -90; t <= 90; t += 18) {
    if (Math.abs(t) < 12) continue;
    L.lamps.push({ x: -WALK + 0.6, z: t }, { x: WALK - 0.6, z: t + 9 });
    L.lamps.push({ x: t, z: -WALK + 0.6 }, { x: t + 9, z: WALK - 0.6 });
  }

  // Mission sites (kept clear of wrecks). Hold points of one task are far apart on purpose,
  // so a single player can never do them alone.
  L.sites = {
    generator: { x: 0, z: -30 }, switchA: { x: -36, z: -2.5 }, switchB: { x: 36, z: 2.5 },
    tower: { x: 0, z: 44 }, consoleA: { x: -7.5, z: 72 }, consoleB: { x: 7.5, z: 22 },
    valveA: { x: -64, z: -7.5 }, valveB: { x: 64, z: 7.5 }, valveC: { x: -2.5, z: -74 },
    bus: { x: 0, z: 84 },
    switchC: { x: -60, z: 30 }, radio1: { x: 57, z: 17 }, radio2: { x: 57, z: 17 }, radio3: { x: 57, z: 17 },
    barricade: { x: 0, z: -90 },
  };
  const nearSite = (x, z, r = 7) => Object.values(L.sites).some((st) => Math.hypot(st.x - x, st.z - z) < r);

  // Wrecked cars and concrete barriers on the streets (leave the crossroads and sites open).
  for (let i = 0; i < 18; i++) {
    const alongZ = i % 2 === 0;
    const t = rng.range(16, 92) * (rng.chance(0.5) ? 1 : -1);
    const lateral = rng.range(-ROAD + 1.4, ROAD - 1.4);
    const rot = (alongZ ? 0 : Math.PI / 2) + rng.range(-0.6, 0.6);
    const x = alongZ ? lateral : t, z = alongZ ? t : lateral;
    if (!nearSite(x, z)) L.cars.push({ x, z, rot, color: rng.pick(CAR_COLORS), burnt: rng.chance(0.35) });
  }
  // The edge of town is a jam of crashed buses (the north one is the escape bus).
  for (const s of [-1, 1]) {
    L.cars.push({ x: s * 1.5, z: s * 96, rot: Math.PI / 2 + 0.2 * s, color: '#c99a2e', bus: true, burnt: false });
    L.cars.push({ x: s * 96, z: -s * 1.5, rot: 0.15 * s, color: '#c99a2e', bus: true, burnt: false });
  }
  for (let i = 0; i < 10; i++) {
    const alongZ = rng.chance(0.5);
    const t = rng.range(20, 85) * (rng.chance(0.5) ? 1 : -1);
    const lateral = rng.range(-ROAD + 1, ROAD - 1);
    const x = alongZ ? lateral : t, z = alongZ ? t : lateral;
    if (!nearSite(x, z)) L.barriers.push({ x, z, rot: rng.range(0, Math.PI) });
  }

  // Back lots: dumpsters, containers (as walls).
  for (const qx of [-1, 1]) for (const qz of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      L.walls.push({ x: qx * rng.range(40, 88), z: qz * rng.range(40, 88), w: 2.4, d: 6, h: 2.6, rot: rng.range(0, Math.PI), container: true, color: rng.pick(['#8a3a2a', '#2a5a8a', '#4a6a3a']) });
    }
    for (let i = 0; i < 3; i++) L.dumpsters.push({ x: qx * rng.range(30, 90), z: qz * rng.range(30, 90), rot: rng.range(0, Math.PI) });
    L.zombieSpawns.push({ x: qx * 85, z: qz * 85 }, { x: qx * 60, z: qz * 45 }, { x: qx * 45, z: qz * 62 });
  }
  L.zombieSpawns.push({ x: 0, z: 90 }, { x: 0, z: -90 }, { x: 90, z: 0 }, { x: -90, z: 0 });

  // A free spot in the back lots (away from containers and dumpsters) for mission items.
  const clearOf = (x, z) => L.walls.every((w) => Math.hypot(w.x - x, w.z - z) > 4.5) && L.dumpsters.every((d) => Math.hypot(d.x - x, d.z - z) > 2.5);
  const backLot = (qx, qz) => {
    for (let k = 0; k < 50; k++) {
      const x = qx * rng.range(34, 86), z = qz * rng.range(34, 86);
      if (clearOf(x, z)) return { x, z };
    }
    return { x: qx * 60, z: qz * 60 };
  };

  // Loose physics props: junk you can pick up and throw, along the streets.
  const add = (type, x, z, extra = {}) => { L.props.push({ type, x, y: restY(type) + 0.02, z, rot: rng.range(0, Math.PI), ...extra }); return L.props.length - 1; };
  const JUNK = ['smallcrate', 'smallcrate', 'barrel', 'redbarrel', 'redbarrel', 'cone', 'cone', 'tire', 'bin', 'crate'];
  for (let i = 0; i < 34; i++) {
    const alongZ = rng.chance(0.5);
    const t = rng.range(8, 80) * (rng.chance(0.5) ? 1 : -1);
    const lateral = rng.range(-WALK + 0.8, WALK - 0.8);
    const x = alongZ ? lateral : t, z = alongZ ? t : lateral;
    if (!nearSite(x, z, 3)) add(rng.pick(JUNK), x, z);
  }
  // A few buildings you can walk into, with furniture inside.
  L.interiors = openBuildings(L, rng, (type, x, z, o) => {
    L.props.push({ type, x, y: o.y0 + restY(type) + 0.03, z, rot: o.rot });
    return L.props.length - 1;
  });

  // A small crate fort in the middle: a natural place to make a stand.
  for (const [x, z] of [[3, 3], [-3, 3], [3, -3], [-3, -3]]) {
    add('crate', x, z);
    L.props.push({ type: 'crate', x, y: 1.52, z, rot: 0 });
  }
  add('redbarrel', 12, 2); add('redbarrel', -12, -2);

  // Story places inside the open buildings (falls back to the street spots if a building is missing).
  const spot = (bi, floor, kind = 'room', k = 0) => {
    const b = L.interiors[bi];
    const rs = b?.rooms.filter((r) => r.floor === floor && (kind === 'roof' ? r.roof : kind === 'hall' ? r.hall : !r.hall && !r.roof)) || [];
    const r = rs[k % Math.max(1, rs.length)];
    return r ? { x: r.x, z: r.z, fy: r.y } : null;
  };
  const S = L.sites;
  S.switchA = spot(0, 1) || S.switchA;
  S.switchB = spot(1, 0, 'room', 1) || S.switchB;
  S.consoleA = spot(2, L.interiors[2]?.floors ?? 0, 'roof') || S.consoleA;
  S.valveA = spot(4, 0, 'room', 1) || S.valveA;
  S.valveB = spot(3, 1) || S.valveB;
  S.switchC = spot(4, 0) || S.switchC;                     // third breaker box: the garage
  // Police radio room (upstairs): three dials, turned in the order the frequency card says.
  const pol = L.interiors.findIndex((b) => b.role === 'police');
  ['radio1', 'radio2', 'radio3'].forEach((n, k) => { const at = spot(pol, 1, 'room', k) || spot(pol, 0, 'room', k); if (at) S[n] = { x: at.x + (k - 1) * 1.2, z: at.z, fy: at.fy }; });
  for (const s of Object.values(S)) s.fy ??= 0;
  const inRoom = (p, dx = 0.8) => (p ? [p.x + dx, p.z + 0.5, p.fy] : null);
  const addAt = (type, at, fallback) => (at ? add(type, at[0], at[1], { y: at[2] + restY(type) + 0.03 }) : add(type, ...xz(fallback)));

  // Mission items: some indoors (go and search), some out in the back lots.
  L.items = {
    fuel1: addAt('fuel', inRoom(spot(0, 1, 'room', 1), -0.8), backLot(1, -1)),
    fuel2: addAt('fuel', inRoom(spot(1, 0)), backLot(-1, -1)),
    battery: add('battery', ...xz(backLot(rng.chance(0.5) ? 1 : -1, 1))),
    fuel3: addAt('fuel', inRoom(spot(4, 0)), backLot(-1, 1)),
    fuel4: addAt('fuel', inRoom(spot(3, 0)), backLot(1, 1)),
    fuel5: add('fuel', ...xz(backLot(1, -1))),
  };

  // Notes from the townspeople, lying in rooms.
  L.notes = NOTES.map((n, i) => {
    const at = spot(n.building, n.floor, 'room', i) || spot(n.building, n.floor, 'hall');
    return at ? { id: i, x: at.x - 0.6, z: at.z - 0.4, fy: at.fy, text: n.text } : null;
  }).filter(Boolean);

  // Hiding places the mission director picks from each match (so items and clues move around):
  // every room of every building we can enter, plus a few back lots.
  L.stash = [];
  L.interiors.forEach((b, bi) => b.rooms.forEach((r) => { if (!r.hall && !r.roof) L.stash.push({ x: r.x + 0.6, z: r.z + 0.4, fy: r.y, bi, role: b.role, name: b.name }); }));
  for (const [qx, qz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const p = backLot(qx, qz); L.stash.push({ x: p.x, z: p.z, fy: 0, bi: -1, role: 'lot', name: 'the back lots' }); }

  L.loot = placeLoot(L, makeRng(seed + 1), backLot);

  L.ammo.push({ x: 0, z: 0 }, { x: 0, z: 56 }, { x: 0, z: -48 }, { x: 46, z: 0 }, { x: -46, z: 0 });
  L.playerSpawns.push({ x: 1.5, z: 6 }, { x: -1.5, z: 6 }, { x: 1.5, z: -6 }, { x: -1.5, z: -6 });
  return L;
}


/**
 * Loot to find: a couple of things in every room (picked from the building's kind), more along the
 * back lots and pavements. Uses its own random stream so mission spots don't move. y is floor height.
 */
/** Pieces of loot per room: stores are well stocked, homes less so. */
const ROOM_LOOT = { shop: 5, pharmacy: 5, police: 4, gunstore: 4 };

function placeLoot(L, rng, backLot) {
  const out = [];
  // table: which loot table the spot draws from, so each match can re-roll it (LootSet.reset(seed)).
  const put = (type, x, z, y, table = null) => out.push({ type, count: PILE[type] || 1, x, y, z, table });
  for (const b of L.interiors) {
    const tname = LOOT_TABLES[b.role] ? b.role : 'house', table = LOOT_TABLES[tname];
    for (const r of b.rooms) {
      if (r.hall) continue;
      const n = r.roof ? 1 : (ROOM_LOOT[b.role] || 2);
      for (let i = 0; i < n; i++) put(rng.pick(table), r.x + rng.range(-1.2, 1.2), r.z + rng.range(-0.9, 0.9), r.y, tname);
    }
  }
  // Always somewhere in town: one of each tool, plus med kits.
  const rooms = L.interiors.flatMap((b) => b.rooms.filter((r) => !r.hall && !r.roof));
  for (const type of ['hammer', 'crowbar', 'saw', 'screwdriver', 'wrench', 'tape', 'medkit', 'medkit', 'toolbox']) {
    const r = rng.pick(rooms);
    if (r) put(type, r.x + rng.range(-1.2, 1.2), r.z + rng.range(-0.9, 0.9), r.y);
  }
  for (let i = 0; i < 14; i++) {
    const { x, z } = backLot(rng.chance(0.5) ? 1 : -1, rng.chance(0.5) ? 1 : -1);
    put(rng.pick(LOOT_TABLES.outside), x + rng.range(-3, 3), z + rng.range(-3, 3), 0, 'outside');
  }
  for (let i = 0; i < 10; i++) {
    const t = rng.range(10, 80) * (rng.chance(0.5) ? 1 : -1), lat = (L.road + 1.2) * (rng.chance(0.5) ? 1 : -1);
    const [x, z] = rng.chance(0.5) ? [lat, t] : [t, lat];
    put(rng.pick(LOOT_TABLES.outside), x, z, 0, 'outside');
  }
  return out;
}

/** A row of buildings facing a street. axis 'z' = row runs along z (north-south street). */
function rowAlong(L, rng, axis, side, half, from, to, maxDepth) {
  let t = from;
  while (t < to) {
    const len = Math.min(rng.range(9, 20), to - t);
    if (len < 6) break;
    const depth = rng.range(10, maxDepth);
    const h = rng.pick([7, 10, 13, 16, 22]) + rng.range(-1, 1);
    const style = rng.int(0, 3);
    const mid = half * (t + len / 2);
    const across = side * (WALK + 0.5 + depth / 2);
    if (axis === 'z') L.buildings.push({ x: across, z: mid, w: depth, d: len, h, style, face: side < 0 ? 'east' : 'west' });
    else L.buildings.push({ x: mid, z: across, w: len, d: depth, h, style, face: side < 0 ? 'south' : 'north' });
    t += len + (rng.chance(0.45) ? rng.range(3.5, 5) : 0);   // alleys between some buildings
  }
}
