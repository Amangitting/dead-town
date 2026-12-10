/** Turns the level data into static colliders. */
export function buildLevelColliders(phys, L) {
  // Ground: one big slab.
  phys.addStaticBox(0, -0.5, 0, L.half + 6, 0.5, L.half + 6);
  for (const b of L.buildings) if (!b.open) phys.addStaticBox(b.x, b.h / 2, b.z, b.w / 2, b.h / 2, b.d / 2);
  for (const ib of L.interiors) for (const x of ib.boxes) phys.addStaticBox(x.x, x.y, x.z, x.hx, x.hy, x.hz);
  for (const w of L.walls) phys.addStaticBox(w.x, w.h / 2, w.z, w.w / 2, w.h / 2, w.d / 2, w.rot || 0);
  for (const c of L.cars) {
    if (c.bus) phys.addStaticBox(c.x, 1.5, c.z, 5.5, 1.5, 1.3, c.rot);
    else phys.addStaticBox(c.x, 0.75, c.z, 2.2, 0.75, 0.95, c.rot);
  }
  for (const b of L.barriers) phys.addStaticBox(b.x, 0.45, b.z, 1.5, 0.45, 0.3, b.rot);
  for (const d of L.dumpsters) phys.addStaticBox(d.x, 0.7, d.z, 1.0, 0.7, 0.7, d.rot);
  for (const l of L.lamps) phys.addStaticBox(l.x, 3, l.z, 0.1, 3, 0.1);
}
