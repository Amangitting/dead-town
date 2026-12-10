/**
 * Every loose object in town.
 *  pick:  one player can carry and throw it
 *  drag:  grab and push/pull it along the ground; heavy ones need two people to move at a useful speed
 *  heavy: lifted only while 2+ players hold E next to it (team carry)
 * `size` is half extents (box) or [radius, halfHeight] (cylinder).
 */
export const PROP_TYPES = {
  crate: { shape: 'box', size: [0.5, 0.5, 0.5], mass: 30, drag: true },
  smallcrate: { shape: 'box', size: [0.3, 0.3, 0.3], mass: 6, pick: true },
  barrel: { shape: 'cyl', size: [0.32, 0.45], mass: 18, pick: true },
  redbarrel: { shape: 'cyl', size: [0.32, 0.45], mass: 18, pick: true, explosive: true },
  cone: { shape: 'cyl', size: [0.16, 0.3], mass: 1.5, pick: true },
  tire: { shape: 'cyl', size: [0.38, 0.13], mass: 8, pick: true },
  bin: { shape: 'cyl', size: [0.28, 0.42], mass: 7, pick: true },
  fuel: { shape: 'box', size: [0.18, 0.24, 0.11], mass: 5, pick: true, mission: true },
  battery: { shape: 'box', size: [0.55, 0.38, 0.35], mass: 120, heavy: true, mission: true },
  // furniture (inside the open buildings)
  chair: { shape: 'box', size: [0.24, 0.45, 0.24], mass: 5, pick: true },
  tv: { shape: 'box', size: [0.36, 0.24, 0.08], mass: 6, pick: true },
  table: { shape: 'box', size: [0.8, 0.38, 0.5], mass: 25, drag: true },
  shelf: { shape: 'box', size: [0.5, 0.9, 0.2], mass: 35, drag: true },
  sofa: { shape: 'box', size: [1.0, 0.42, 0.45], mass: 60, drag: true },
  bed: { shape: 'box', size: [1.0, 0.3, 0.75], mass: 70, drag: true },
  fridge: { shape: 'box', size: [0.4, 0.9, 0.38], mass: 110, drag: true },
  wardrobe: { shape: 'box', size: [0.6, 1.0, 0.3], mass: 120, drag: true },
};

/** Height of the object's centre above the ground when resting. */
export function restY(type) { return PROP_TYPES[type].size[1]; }

/** Rough horizontal radius, for reach and push checks. */
export function propRadius(type) {
  const t = PROP_TYPES[type];
  return t.shape === 'box' ? Math.max(t.size[0], t.size[2]) : t.size[0];
}

/** How fast `n` people can drag it, 0..1 (one person moves a fridge slowly, two move it fine). */
export function dragStrength(type, n) { return Math.min(1, (n * 55) / PROP_TYPES[type].mass); }
