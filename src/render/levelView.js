/** Builds the town's meshes from the level data (roads, buildings, cars, lamps, walls, ammo crates). */
import * as THREE from 'three';
import { asphaltTexture, sidewalkTexture, groundTexture, facadeTexture, worldUVBox, FACADE_TILE } from './textures.js';
import { mat } from './humanoid.js';
import { mergeStatic } from './mergeStatic.js';
import { Assets } from './assets.js';

const FACADES = [['#6b5b4b', '#2c2520', 0.18], ['#55606a', '#22272c', 0.12], ['#7a6a55', '#3a3026', 0.22], ['#5a4a48', '#241c1a', 0.1]];

export function buildLevelView(scene, L) {
  const root = new THREE.Group();
  scene.add(root);

  // Ground, roads and sidewalks (flat planes, slightly stacked to avoid flicker).
  const size = L.half * 2 + 20;
  const groundTex = groundTexture(); groundTex.repeat.set(size / 8, size / 8);
  root.add(plane(size, size, photo('concrete', size, size, 4, { color: '#8d8a80' }) || new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }), 0, 0, 0));
  const asphalt = asphaltTexture();
  const roadLen = L.half * 2;
  const roadNS = asphalt.clone(); roadNS.repeat.set((L.road * 2) / 8, roadLen / 8); roadNS.needsUpdate = true;
  const roadEW = asphalt.clone(); roadEW.repeat.set(roadLen / 8, (L.road * 2) / 8); roadEW.needsUpdate = true;
  root.add(plane(L.road * 2, roadLen, photo('asphalt', L.road * 2, roadLen, 4) || new THREE.MeshStandardMaterial({ map: roadNS, roughness: 0.95 }), 0, 0.02, 0));
  root.add(plane(roadLen, L.road * 2, photo('asphalt', roadLen, L.road * 2, 4) || new THREE.MeshStandardMaterial({ map: roadEW, roughness: 0.95 }), 0, 0.025, 0));
  const walkTex = sidewalkTexture();
  for (const s of [-1, 1]) {
    const w = L.walk - L.road;
    const tNS = walkTex.clone(); tNS.repeat.set(w / 2, roadLen / 2); tNS.needsUpdate = true;
    const tEW = walkTex.clone(); tEW.repeat.set(roadLen / 2, w / 2); tEW.needsUpdate = true;
    root.add(plane(w, roadLen, photo('concrete', w, roadLen, 2) || new THREE.MeshStandardMaterial({ map: tNS, roughness: 0.95 }), s * (L.road + w / 2), 0.015, 0));
    root.add(plane(roadLen, w, photo('concrete', roadLen, w, 2) || new THREE.MeshStandardMaterial({ map: tEW, roughness: 0.95 }), 0, 0.012, s * (L.road + w / 2)));
  }
  root.add(laneMarkings(L));

  // Buildings: facade texture tiled by world-space UVs, dark flat roofs.
  const facadeMats = FACADES.map((f, i) => facadeMaterial(f, i));
  const roofMat = mat('#1e1f22');
  for (const b of L.buildings) {
    if (b.open) continue;
    const geo = worldUVBox(b.w, b.h, b.d, FACADE_TILE.w, FACADE_TILE.h);
    const fm = facadeMats[b.style];
    const m = new THREE.Mesh(geo, [fm, fm, roofMat, roofMat, fm, fm]);
    m.position.set(b.x, b.h / 2, b.z);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.5, b.d + 0.3), mat('#2a2b2e'));
    parapet.position.set(b.x, b.h + 0.25, b.z);
    root.add(parapet);
  }

  let rustMat = null, wallMat = null;
  for (const w of L.walls) {
    const m = new THREE.Mesh(worldUVBox(w.w, w.h, w.d, 1, 1), w.container ? (rustMat ||= Assets.material('rust', { tile: 3, color: w.color, metalness: 0.3, roughness: 0.7 }) || mat(w.color, { roughness: 0.6, metalness: 0.3 })) : (wallMat ||= Assets.material('brick', { tile: 2, color: '#b8a89a' }) || mat('#5d5a55')));
    m.position.set(w.x, w.h / 2, w.z);
    m.rotation.y = w.rot || 0;
    m.castShadow = m.receiveShadow = true;
    root.add(m);
  }
  for (const c of L.cars) root.add(c.bus ? bus(c) : car(c));
  for (const b of L.barriers) root.add(solid(new THREE.BoxGeometry(3, 0.9, 0.6), mat('#9a9690'), b.x, 0.45, b.z, b.rot));
  for (const d of L.dumpsters) root.add(solid(new THREE.BoxGeometry(2, 1.4, 1.4), mat('#2f5a3a', { metalness: 0.4, roughness: 0.6 }), d.x, 0.7, d.z, d.rot));
  for (const l of L.lamps) root.add(lamp(l, L));
  for (const a of L.ammo) root.add(ammoCrate(a));
  mergeStatic(root);
  return root;
}

/** Photo-textured material for a w x d plane, one texture repeat every `tile` metres. */
function photo(name, w, d, tile, opts = {}) {
  const m = Assets.material(name, { tile: 1, ...opts });
  if (!m) return null;
  for (const t of [m.map, m.normalMap]) t.repeat.set(w / tile, d / tile);
  return m;
}

/** Facade: real brick (or plaster) with painted windows, plus the brick's normal map for relief. */
export function facadeMaterial([wall, frame, lit], i) {
  const img = Assets.image(i % 2 ? 'plaster' : 'brick');
  const m = new THREE.MeshStandardMaterial({ map: facadeTexture(wall, frame, lit, img), roughness: 0.9 });
  const nm = Assets.textures.get(i % 2 ? 'plaster' : 'brick')?.normalMap;
  if (nm) { m.normalMap = nm.clone(); m.normalMap.repeat.set(8, 3); m.normalMap.needsUpdate = true; }
  return m;
}

function plane(w, d, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  m.receiveShadow = true;
  return m;
}

function solid(geo, material, x, y, z, rot = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.y = rot;
  m.castShadow = m.receiveShadow = true;
  return m;
}

function laneMarkings(L) {
  const dashes = [];
  for (let t = -L.half + 2; t < L.half; t += 6) {
    if (Math.abs(t) < L.walk) continue;
    dashes.push([0, t, 0], [t, 0, Math.PI / 2]);
  }
  const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.18, 2.6), mat('#c9b46a', { roughness: 0.8 }), dashes.length);
  const o = new THREE.Object3D();
  dashes.forEach(([x, z, r], i) => { o.position.set(x, 0.03, z); o.rotation.set(-Math.PI / 2, 0, r); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); });
  inst.receiveShadow = true;
  return inst;
}

function car(c) {
  const g = new THREE.Group();
  const paint = c.burnt ? mat('#2a1f1a', { roughness: 1 }) : mat(c.color, { roughness: 0.5, metalness: 0.4 });
  const glass = c.burnt ? mat('#111') : mat('#1a2630', { roughness: 0.2, metalness: 0.5 });
  g.add(solid(new THREE.BoxGeometry(4.4, 0.75, 1.9), paint, 0, 0.6, 0));
  g.add(solid(new THREE.BoxGeometry(2.3, 0.65, 1.7), glass, -0.2, 1.28, 0));
  const tire = mat('#121212');
  const wheel = new THREE.CylinderGeometry(0.36, 0.36, 0.25, 12);
  for (const [x, z] of [[1.4, 0.9], [-1.4, 0.9], [1.4, -0.9], [-1.4, -0.9]]) {
    const w = new THREE.Mesh(wheel, tire);
    w.rotation.x = Math.PI / 2;
    w.position.set(x, 0.36, z);
    g.add(w);
  }
  if (!c.burnt) {
    g.add(solid(new THREE.BoxGeometry(0.05, 0.15, 0.4), mat('#fff6d0', { emissive: '#3a3420' }), 2.21, 0.7, 0.6));
    g.add(solid(new THREE.BoxGeometry(0.05, 0.15, 0.4), mat('#fff6d0', { emissive: '#3a3420' }), 2.21, 0.7, -0.6));
  }
  g.position.set(c.x, 0, c.z);
  g.rotation.y = c.rot;
  return g;
}

function bus(c) {
  const g = new THREE.Group();
  g.add(solid(new THREE.BoxGeometry(11, 2.6, 2.6), mat(c.color, { roughness: 0.6 }), 0, 1.6, 0));
  g.add(solid(new THREE.BoxGeometry(10, 0.8, 2.65), mat('#1a2630', { roughness: 0.2 }), 0, 2.1, 0));
  g.position.set(c.x, 0, c.z);
  g.rotation.y = c.rot;
  return g;
}

/** Lamp post with a glowing head and a fake light pool on the ground (no real lights: cheap). */
function lamp(l, L) {
  const g = new THREE.Group();
  g.add(solid(new THREE.CylinderGeometry(0.08, 0.11, 6, 8), mat('#2a2c2e', { metalness: 0.5 }), 0, 3, 0));
  // Arm points toward the road.
  const onNorthSouth = Math.abs(l.x) < L.walk;
  const towardX = onNorthSouth ? -Math.sign(l.x) : 0;
  const towardZ = onNorthSouth ? 0 : -Math.sign(l.z);
  const arm = solid(new THREE.BoxGeometry(Math.abs(towardX) * 1.4 + 0.08, 0.08, Math.abs(towardZ) * 1.4 + 0.08), mat('#2a2c2e'), towardX * 0.7, 5.95, towardZ * 0.7);
  g.add(arm);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.3), mat('#ffdca0', { emissive: '#ffcf80', emissiveIntensity: 2.5 }));
  head.position.set(towardX * 1.3, 5.85, towardZ * 1.3);
  g.add(head);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(4.5, 24), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(towardX * 1.3, 0.05, towardZ * 1.3);
  g.add(pool);
  g.position.set(l.x, 0, l.z);
  return g;
}

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,200,120,0.9)');
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

function ammoCrate(a) {
  const g = new THREE.Group();
  g.add(solid(new THREE.BoxGeometry(0.9, 0.5, 0.6), mat('#3d4a2a'), 0, 0.25, 0));
  g.add(solid(new THREE.BoxGeometry(0.92, 0.1, 0.62), mat('#e0b030', { emissive: '#604a10' }), 0, 0.35, 0));
  g.position.set(a.x, 0, a.z);
  return g;
}
