/**
 * Merges every non-moving mesh under `root` that shares a material into one mesh,
 * turning hundreds of draw calls (lamps, cars, parapets) into a handful.
 */
import * as THREE from 'three';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';

/** opts.skip: child groups to leave alone (they are merged separately and shown/hidden on their own). */
export function mergeStatic(root, { skip = [] } = {}) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const victims = [];
  const skipSet = new Set(skip);
  const walk = (o, fn) => { if (skipSet.has(o)) return; fn(o); for (const c of o.children) walk(c, fn); };
  walk(root, (o) => {
    if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material)) return;
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { material: o.material, geos: [], shadow: false, receive: false });
    const b = buckets.get(key);
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    b.geos.push(g);
    b.shadow ||= o.castShadow;
    b.receive ||= o.receiveShadow;
    victims.push(o);
  });
  for (const o of victims) o.parent.remove(o);
  for (const b of buckets.values()) {
    const indexed = b.geos.filter((g) => g.index), plain = b.geos.filter((g) => !g.index);
    for (const set of [indexed, plain]) {
      if (!set.length) continue;
      const merged = mergeGeometries(set, false);
      if (!merged) continue;
      const m = new THREE.Mesh(merged, b.material);
      m.castShadow = b.shadow;
      m.receiveShadow = b.receive;
      root.add(m);
    }
  }
}
