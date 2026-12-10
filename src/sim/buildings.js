/**
 * Turns a few of the town's solid buildings into ones you can walk into: outer walls with doorways,
 * floors, stairs between floors (and up to the roof for the apartment block), rooms with doors,
 * furniture, and waypoints so zombies and bots can follow you inside and upstairs.
 *
 * Everything is plain data (axis-aligned boxes, doors, props, nav nodes): physics and rendering
 * both build from it. Each building has a local frame: u runs along the street, v points out the
 * front door toward the street.
 */
export const FLOOR_H = 3.2;
const T = 0.25;                  // wall thickness
const STEP_RISE = 0.2, STEP_RUN = 0.3, STEPS = FLOOR_H / STEP_RISE;
const STAIR_W = 1.3;
const DOOR_H = 2.3;

/** Which buildings open up, found near these spots. Roles drive the layout and furniture. */
const OPENINGS = [
  { role: 'house', name: 'Corner house', near: [-14, -30], floors: 2 },
  { role: 'shop', name: 'General store', near: [16, -40], floors: 1 },
  { role: 'apartment', name: 'Marigold Apartments', near: [-15, 46], floors: 3, roof: true },
  { role: 'house', name: 'Blue house', near: [15, 60], floors: 2 },
  { role: 'garage', name: 'Garage', near: [-46, -15], floors: 1 },
  // Added later: keep these at the end so mission building ids don't move.
  { role: 'pharmacy', name: 'Pharmacy', near: [17, 18], floors: 1, sign: true },
  { role: 'police', name: 'Police station', near: [57, 17], floors: 2, sign: true },
  { role: 'gunstore', name: 'Gun store', near: [-55, 18], floors: 1, sign: true },
];

const FURNITURE = {
  house: [['sofa', 'table', 'chair', 'tv'], ['bed', 'wardrobe', 'chair'], ['fridge', 'table', 'chair', 'shelf']],
  apartment: [['sofa', 'tv', 'table'], ['bed', 'wardrobe'], ['fridge', 'shelf', 'chair']],
  shop: [['shelf', 'shelf', 'smallcrate', 'crate'], ['fridge', 'fridge', 'shelf', 'smallcrate']],
  garage: [['crate', 'tire', 'tire', 'barrel'], ['crate', 'shelf', 'redbarrel', 'tire']],
  pharmacy: [['shelf', 'shelf', 'shelf', 'table'], ['fridge', 'shelf', 'smallcrate']],
  gunstore: [['shelf', 'shelf', 'crate', 'table'], ['crate', 'smallcrate', 'shelf', 'table']],
  police: [['table', 'chair', 'chair', 'shelf'], ['wardrobe', 'wardrobe', 'crate'], ['bed', 'table', 'chair']],
};

/** Picks buildings, marks them open, and returns the interior data for each. */
export function openBuildings(L, rng, addProp) {
  const out = [];
  for (const spec of OPENINGS) {
    const b = pickBuilding(L.buildings, spec.near);
    if (!b) continue;
    b.open = true;
    out.push(buildInterior(b, spec, out.length, rng, addProp));
  }
  return out;
}

function pickBuilding(buildings, [x, z]) {
  let best = null, bd = Infinity;
  for (const b of buildings) {
    if (b.open) continue;
    const z_row = b.face === 'east' || b.face === 'west';
    const len = z_row ? b.d : b.w, depth = z_row ? b.w : b.d;
    if (len < 11 || depth < 10) continue;
    const d = Math.hypot(b.x - x, b.z - z);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

/** Local (u, v) frame of a building. */
function frame(b) {
  const zRow = b.face === 'east' || b.face === 'west';
  const LA = zRow ? b.d : b.w, LB = zRow ? b.w : b.d;
  const front = zRow ? [-Math.sign(b.x), 0] : [0, -Math.sign(b.z)];
  const ua = zRow ? [0, 1] : [1, 0];
  const pt = (u, v) => ({ x: b.x + ua[0] * u + front[0] * v, z: b.z + ua[1] * u + front[1] * v });
  /** Local box (centre u, v; half sizes hu, hv) -> world centre and half extents. */
  const box = (u, v, hu, hv, y, hy, kind, floor) => {
    const p = pt(u, v);
    return { x: p.x, y, z: p.z, hx: zRow ? hv : hu, hy, hz: zRow ? hu : hv, kind, floor };
  };
  return { zRow, LA, LB, pt, box, ua, front, rot: zRow ? Math.PI / 2 : 0 };
}

function buildInterior(b, spec, id, rng, addProp) {
  const F = frame(b);
  const { LA, LB } = F;
  const floors = spec.floors;
  b.h = floors * FLOOR_H + 0.4;
  const boxes = [], doors = [], nav = [], links = [], rooms = [];
  const hu = LA / 2, hv = LB / 2;

  // Stairs run along the back of the hall. Floors alternate between two lanes so each flight
  // starts on solid floor beside the hole the previous flight came up through.
  const lane = (k) => (k % 2 === 0 ? [-hv + T, -hv + T + STAIR_W] : [-hv + T + STAIR_W + 0.2, -hv + T + 2 * STAIR_W + 0.2]);
  const uS0 = -hu + T + 1.4, uS1 = uS0 + STEPS * STEP_RUN;
  const uH = uS1 + 0.9;                                 // hall (with the stairs) ends here
  const roomsU = [];
  const R = hu - uH;
  if (R > 7.5) roomsU.push([uH, uH + R / 2], [uH + R / 2, hu]); else roomsU.push([uH, hu]);
  const doorV = hv - 2.0;                               // interior doorways sit toward the front
  const hallU = (-hu + uH) / 2;
  const levels = floors + (spec.roof ? 1 : 0);          // stairs go up to floor `levels`

  const wallU = (v, u0, u1, y0, h, gaps, kind, floor) => {   // wall running along u at fixed v
    let a = u0;
    for (const g of [...gaps].sort((p, q) => p.c - q.c)) {
      if (g.c - g.w / 2 > a) boxes.push(F.box((a + g.c - g.w / 2) / 2, v, (g.c - g.w / 2 - a) / 2, T / 2, y0 + h / 2, h / 2, kind, floor));
      boxes.push(F.box(g.c, v, g.w / 2, T / 2, y0 + (DOOR_H + h) / 2, (h - DOOR_H) / 2, kind, floor));   // lintel
      a = g.c + g.w / 2;
    }
    if (u1 > a) boxes.push(F.box((a + u1) / 2, v, (u1 - a) / 2, T / 2, y0 + h / 2, h / 2, kind, floor));
  };
  const wallV = (u, v0, v1, y0, h, gaps, kind, floor) => {   // wall running along v at fixed u
    let a = v0;
    for (const g of [...gaps].sort((p, q) => p.c - q.c)) {
      if (g.c - g.w / 2 > a) boxes.push(F.box(u, (a + g.c - g.w / 2) / 2, T / 2, (g.c - g.w / 2 - a) / 2, y0 + h / 2, h / 2, kind, floor));
      boxes.push(F.box(u, g.c, T / 2, g.w / 2, y0 + (DOOR_H + h) / 2, (h - DOOR_H) / 2, kind, floor));
      a = g.c + g.w / 2;
    }
    if (v1 > a) boxes.push(F.box(u, (a + v1) / 2, T / 2, (v1 - a) / 2, y0 + h / 2, h / 2, kind, floor));
  };
  const node = (u, v, y) => { const p = F.pt(u, v); nav.push({ x: p.x, y, z: p.z }); return nav.length - 1; };
  /** Door in a gap. along: 'u' if the wall runs along u. Swings toward `inward` (local +/- on the other axis). */
  const door = (cu, cv, w, along, inward, y0, floor, outside = false) => {
    const half = w / 2 - 0.03;
    const hinge = along === 'u' ? F.pt(cu - half, cv) : F.pt(cu, cv - half);
    const tip = along === 'u' ? F.pt(cu + half, cv) : F.pt(cu, cv + half);
    const dir = [(tip.x - hinge.x) / (2 * half), (tip.z - hinge.z) / (2 * half)];
    const inn = along === 'u' ? F.pt(cu, cv + inward) : F.pt(cu + inward, cv);
    const c = F.pt(cu, cv);
    const want = [inn.x - c.x, inn.z - c.z];
    // Pick the quarter turn that swings the door toward `want` (three.js Y rotation).
    const rotDir = (th) => [dir[0] * Math.cos(th) + dir[1] * Math.sin(th), -dir[0] * Math.sin(th) + dir[1] * Math.cos(th)];
    const turn = rotDir(Math.PI / 2)[0] * want[0] + rotDir(Math.PI / 2)[1] * want[1] > 0 ? Math.PI / 2 : -Math.PI / 2;
    doors.push({ x: hinge.x, y: y0, z: hinge.z, dir, w: 2 * half, turn, building: id, floor, outside });
  };

  let stairTop = null;
  for (let k = 0; k < floors; k++) {
    const topFromBelow = stairTop;
    stairTop = null;
    const y0 = k * FLOOR_H;
    const ground = k === 0;
    // Outer walls (front door and back door on the ground floor).
    const backRoom = roomsU[roomsU.length - 1];
    wallU(hv, -hu, hu, y0, FLOOR_H, ground ? [{ c: hallU, w: 1.4 }] : [], 'outer', k);
    wallU(-hv, -hu, hu, y0, FLOOR_H, ground ? [{ c: (backRoom[0] + backRoom[1]) / 2, w: 1.2 }] : [], 'outer', k);
    wallV(-hu, -hv + T / 2, hv - T / 2, y0, FLOOR_H, [], 'outer', k);
    wallV(hu, -hv + T / 2, hv - T / 2, y0, FLOOR_H, [], 'outer', k);
    // Partition walls between hall and rooms, each with a doorway near the front.
    const parts = [uH, ...roomsU.slice(1).map((r) => r[0])];
    for (const u of parts) {
      wallV(u, -hv + T, hv - T, y0, FLOOR_H, [{ c: doorV, w: 1.2 }], 'inner', k);
      door(u, doorV, 1.2, 'v', 1, y0, k);
      const a = node(u - 0.8, doorV, y0), c = node(u + 0.8, doorV, y0);
      links.push([a, c]);
    }
    // Floor slab (upper floors), with a railed hole over the stairs coming up from below.
    if (!ground) holeFloor(boxes, F, hu, hv, y0, uS0, uS1, lane(k - 1), k, 'floor');
    else boxes.push(F.box(0, 0, hu - T, hv - T, 0.01, 0.01, 'floor', 0));
    // Stairs up to the next level, reached from a corner waypoint at the front of the hall.
    const corner = node(uS0 - 0.7, hv - 1.6, y0);
    if (k + 1 < levels) {
      const [a, c] = lane(k), vm = (a + c) / 2;
      for (let i = 0; i < STEPS; i++) {
        const top = (i + 1) * STEP_RISE;
        boxes.push(F.box(uS0 + (i + 0.5) * STEP_RUN, vm, STEP_RUN / 2, STAIR_W / 2, y0 + top / 2, top / 2, 'stair', k));
      }
      const bottom = node(uS0 - 0.7, vm, y0), up = node(uS1 + 0.7, vm, y0 + FLOOR_H);
      links.push([corner, bottom], [bottom, up]);
      stairTop = up;
    }
    // Rooms: waypoints, furniture.
    const hall = node(hallU, hv - 1.6, y0);
    links.push([hall, corner]);
    // The top of the stairs from below: the rails round the stair hole block line of sight, so link it by hand.
    if (topFromBelow != null) links.push([topFromBelow, hall], [topFromBelow, corner]);
    const roomList = [{ u0: -hu + T, u1: uH, hall: true }, ...roomsU.map(([u0, u1]) => ({ u0, u1 }))];
    roomList.forEach((r, i) => {
      const cu = (r.u0 + r.u1) / 2;
      if (!r.hall) node(cu, 0.6, y0);
      const centre = F.pt(cu, r.hall ? hv - 1.6 : 0.6);
      rooms.push({ floor: k, y: y0, x: centre.x, z: centre.z, hall: !!r.hall });
      const kit = FURNITURE[spec.role][(i + k) % FURNITURE[spec.role].length];
      if (!r.hall) placeFurniture(kit, r, F, y0, hv, rng, addProp);
    });
    if (ground) {
      // Front and back doors, with waypoints just inside and outside.
      door(hallU, hv, 1.4, 'u', -1, 0, 0, true);
      door((backRoom[0] + backRoom[1]) / 2, -hv, 1.2, 'u', 1, 0, 0, true);
      links.push([node(hallU, hv - 0.9, 0), node(hallU, hv + 1.3, 0)]);
      const bu = (backRoom[0] + backRoom[1]) / 2;
      links.push([node(bu, -hv + 0.9, 0), node(bu, -hv - 1.3, 0)]);
    }
  }
  // Roof: slab, low parapet; a hole for the stairs if the roof is reachable.
  const roofY = floors * FLOOR_H;
  if (spec.roof) {
    holeFloor(boxes, F, hu, hv, roofY, uS0, uS1, lane(floors - 1), floors, 'roof');
    const roofNode = node(0, 1, roofY);
    if (stairTop != null) links.push([stairTop, roofNode]);
    rooms.push({ floor: floors, y: roofY, ...F.pt(2, 1), roof: true });
  } else {
    boxes.push(F.box(0, 0, hu, hv, roofY - 0.1, 0.1, 'roof', floors));
  }
  for (const [u, v, a, c] of [[0, hv, hu, T / 2], [0, -hv, hu, T / 2], [hu, 0, T / 2, hv], [-hu, 0, T / 2, hv]]) {
    boxes.push(F.box(u, v, a, c, roofY + 0.5, 0.5, 'parapet', floors));
  }

  const min = F.pt(-hu, -hv), max = F.pt(hu, hv);
  return {
    id, role: spec.role, name: spec.name, sign: !!spec.sign || spec.role === 'shop', floors, roof: !!spec.roof, roofY, style: b.style,
    bounds: { x0: Math.min(min.x, max.x), x1: Math.max(min.x, max.x), z0: Math.min(min.z, max.z), z1: Math.max(min.z, max.z) },
    boxes, doors, nav, links, rooms,
    entrance: F.pt(hallU, hv + 2),
  };
}

/** A floor slab with a hole over a stair lane, plus railings round the hole (open at the top end). */
function holeFloor(boxes, F, hu, hv, y, uS0, uS1, [h0, h1], floor, kind) {
  const t = 0.1, u0 = uS0 - 0.3, u1 = uS1;
  const slab = (ua, ub, va, vb) => { if (ub - ua > 0.01 && vb - va > 0.01) boxes.push(F.box((ua + ub) / 2, (va + vb) / 2, (ub - ua) / 2, (vb - va) / 2, y - t, t, kind, floor)); };
  slab(-hu, hu, h1, hv);          // in front of the hole
  slab(-hu, hu, -hv, h0);         // behind it
  slab(-hu, u0, h0, h1);          // left end
  slab(u1, hu, h0, h1);           // right end (where you step off the stairs)
  const rail = (u, v, a, c) => boxes.push(F.box(u, v, a, c, y + 0.5, 0.5, 'rail', floor));
  rail((u0 + u1 - 1.2) / 2, h1 + 0.05, (u1 - 1.2 - u0) / 2, 0.05);
  if (h0 > -hv + T + 0.05) rail((u0 + u1 - 1.2) / 2, h0 - 0.05, (u1 - 1.2 - u0) / 2, 0.05);
  rail(u0 - 0.05, (h0 + h1) / 2, 0.05, (h1 - h0) / 2);
}

/** Furniture against the back wall of a room, spread along it. */
function placeFurniture(kit, r, F, y0, hv, rng, addProp) {
  const span = r.u1 - r.u0 - 1.4;
  kit.forEach((type, i) => {
    const u = r.u0 + 0.7 + (span * (i + 0.5)) / kit.length + rng.range(-0.2, 0.2);
    const v = i % 2 === 0 ? -hv + 1.0 : -hv + 2.6;
    const p = F.pt(u, v);
    addProp(type, p.x, p.z, { y0, rot: F.rot + (rng.chance(0.2) ? rng.range(-0.3, 0.3) : 0) });
  });
}

/** Which open building and floor a point is in, or null. */
export function locate(interiors, x, y, z) {
  for (const b of interiors) {
    const B = b.bounds;
    if (x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1) continue;
    const f = Math.floor((y + 0.6) / FLOOR_H);
    return { b, floor: Number.isFinite(f) ? Math.max(0, Math.min(b.floors, f)) : 0 };
  }
  return null;
}
