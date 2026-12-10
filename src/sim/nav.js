/**
 * Waypoint graph so zombies and bots can find their way around buildings, through doorways and
 * up stairs: nodes along the streets and back lots plus nodes inside the open buildings (each with
 * its floor height y), edges where there is clear line of sight on the same floor, explicit edges
 * for stairs and doorways, and a precomputed next-hop table (Floyd-Warshall).
 * Positions passed in are feet heights (0 on the street, 3.2 on the first floor, ...).
 */
const SAME_FLOOR = 0.8;
const EYE = 0.6;

export class NavGraph {
  constructor(phys, level) {
    this.phys = phys;
    const outdoor = this.#candidateNodes(level).filter((n) => !phys.insideWorld(n.x, 1, n.z) && !phys.insideWorld(n.x, 0.4, n.z));
    const links = [];
    const indoor = [];
    for (const b of level.interiors || []) {
      const base = outdoor.length + indoor.length;
      indoor.push(...b.nav);
      for (const [i, j] of b.links) links.push([base + i, base + j]);
    }
    this.nodes = [...outdoor, ...indoor];
    const t0 = performance.now();
    this.#connect(links);
    this.buildMs = performance.now() - t0;
  }

  #candidateNodes(L) {
    const out = [];
    for (let t = -92; t <= 92; t += 8) {
      out.push({ x: 0, y: 0, z: t }, { x: t, y: 0, z: 0 });                  // street centre lines
      out.push({ x: 7.5, y: 0, z: t }, { x: -7.5, y: 0, z: t }, { x: t, y: 0, z: 7.5 }, { x: t, y: 0, z: -7.5 });   // sidewalks
    }
    for (let x = -92; x <= 92; x += 10) for (let z = -92; z <= 92; z += 10) {
      if (Math.abs(x) > 26 || Math.abs(z) > 26) out.push({ x, y: 0, z });  // back lots grid
    }
    for (const s of [-1, 1]) for (const t of [-97, 97]) out.push({ x: s * 18, y: 0, z: t }, { x: t, y: 0, z: s * 18 });
    return out;
  }

  #connect(links) {
    const n = this.nodes.length;
    const INF = 1e9;
    const dist = Array.from({ length: n }, () => new Float32Array(n).fill(INF));
    this.hopTable = Array.from({ length: n }, () => new Int16Array(n).fill(-1));
    const join = (i, j, d) => { dist[i][j] = dist[j][i] = d; this.hopTable[i][j] = j; this.hopTable[j][i] = i; };
    for (let i = 0; i < n; i++) {
      dist[i][i] = 0;
      this.hopTable[i][i] = i;
      for (let j = i + 1; j < n; j++) {
        const a = this.nodes[i], b = this.nodes[j];
        if (Math.abs(a.y - b.y) > SAME_FLOOR) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d > 22) continue;
        if (!this.#walkable(a, b)) continue;
        join(i, j, d);
      }
    }
    for (const [i, j] of links) {
      const a = this.nodes[i], b = this.nodes[j];
      join(i, j, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) + 0.5);
    }
    for (let k = 0; k < n; k++) {
      const dk = dist[k];
      for (let i = 0; i < n; i++) {
        const di = dist[i], dik = di[k];
        if (dik >= INF) continue;
        const ni = this.hopTable[i], nik = ni[k];
        for (let j = 0; j < n; j++) {
          const v = dik + dk[j];
          if (v < di[j]) { di[j] = v; ni[j] = nik; }
        }
      }
    }
  }

  /** Two parallel rays roughly a zombie's width apart, at knee height. */
  #walkable(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz);
    const ox = (-dz / l) * 0.4, oz = (dx / l) * 0.4;
    return this.phys.clearLine(a.x + ox, a.y + EYE, a.z + oz, b.x + ox, b.y + EYE, b.z + oz) &&
      this.phys.clearLine(a.x - ox, a.y + EYE, a.z - oz, b.x - ox, b.y + EYE, b.z - oz);
  }

  /** Index of the nearest node on the same floor with clear sight from (x, y, z), checking the closest few. */
  nearestVisible(x, y, z) {
    const order = [];
    for (let i = 0; i < this.nodes.length; i++) {
      const nd = this.nodes[i];
      if (Math.abs(nd.y - y) > 1.6) continue;
      order.push([i, (nd.x - x) ** 2 + (nd.z - z) ** 2 + (nd.y - y) ** 2 * 4]);
    }
    order.sort((a, b) => a[1] - b[1]);
    for (let k = 0; k < Math.min(8, order.length); k++) {
      const nd = this.nodes[order[k][0]];
      if (this.phys.clearLine(x, y + EYE, z, nd.x, nd.y + EYE, nd.z)) return order[k][0];
    }
    return order[0]?.[0] ?? -1;
  }

  /**
   * Where to walk next to get from feet position f to target t: null if the target is in plain
   * sight on the same floor, otherwise the next waypoint (through doors, up or down stairs).
   */
  next(fx, fy, fz, tx, ty, tz) {
    if (Math.abs(fy - ty) < 1.2 && this.phys.clearLine(fx, fy + EYE, fz, tx, ty + EYE, tz)) return null;
    const a = this.nearestVisible(fx, fy, fz);
    const b = this.nearestVisible(tx, ty, tz);
    let h = this.hop(a, b);
    if (h < 0) return null;
    const n = this.nodes[h];
    if (Math.hypot(n.x - fx, n.z - fz) < 1.2 && Math.abs(n.y - fy) < 1 && h !== b) h = this.hop(h, b);
    return h >= 0 ? this.nodes[h] : null;
  }

  /** Next node to walk to when heading from node a to node b. */
  hop(a, b) {
    if (a < 0 || b < 0) return -1;
    return this.hopTable[a][b];
  }
}

/** Feet height of a character from its capsule centre (close enough for picking a floor). */
export const feetOf = (y) => Math.max(0, y - 0.9);
