// Dev tool: turns Mixamo FBX files (assets/mixamo, not shipped) into small game-ready .glb files.
// - shares one set of animation clips per group (players / zombies), renamed to the game's clip keys
// - strips the "mixamorig" bone prefix so the game's bone lookups (RightUpLeg, Spine...) match
// - keeps only the colour texture, downscaled and saved as JPEG (PNG when it has see-through parts)
import * as THREE from 'three';
import { FBXLoader } from './vendor/loaders/FBXLoader.js';
import { GLTFExporter } from './vendor/exporters/GLTFExporter.js';
import { mergeVertices, mergeGroups } from '../vendor/BufferGeometryUtils.js';

const SAVE_URL = 'http://127.0.0.1:8767/save';
const JOBS = [
  { out: 'player_m.glb', dir: 'players', mesh: 'swat', tex: 1024 },
  { out: 'player_f.glb', dir: 'players', mesh: 'kate', tex: 1024 },
  { out: 'zombie_cop.glb', dir: 'zombies', mesh: 'copzombie', tex: 512 },
  { out: 'zombie_girl.glb', dir: 'zombies', mesh: 'zombiegirl', tex: 512 },
];
const CLIPS = {
  players: ['idle', 'walk', 'run', 'death', 'hit', 'jump'],
  zombies: ['idle', 'walk', 'run', 'attack', 'death', 'hit'],
};
const PREFIX = /^mixamorig:?/i;

const logEl = document.getElementById('log');
const log = (...a) => { logEl.textContent += a.join(' ') + '\n'; console.log(...a); };
/** Resolves once the file and every texture inside it have loaded. */
const load = (p) => new Promise((resolve, reject) => {
  let obj = null;
  const manager = new THREE.LoadingManager(() => resolve(obj), undefined, (url) => reject(new Error('failed ' + url)));
  new FBXLoader(manager).load(`../assets/mixamo/${p}.fbx`, (o) => { obj = o; }, undefined, reject);
});

/** Same name rule for bones and animation tracks. */
const cleanName = (n) => n.replace(PREFIX, '');

async function loadClips(dir) {
  const clips = [];
  for (const key of CLIPS[dir]) {
    const clip = (await load(`${dir}/${key}`)).animations[0];
    clip.name = key;
    // Rotations only (plus the hips' travel): position tracks would force the source body's bone lengths on every model.
    for (const t of clip.tracks) t.name = cleanName(t.name);
    clip.tracks = clip.tracks.filter((t) => t.name.endsWith('.quaternion') || t.name === 'Hips.position');
    clip.optimize();
    clips.push(clip);
  }
  const hips = clips[0].tracks.find((t) => t.name === 'Hips.position');
  return { clips, hipsY: hips ? hips.values[1] : 0 };
}

/** The shared clips, with the hips' travel scaled to this body's hip height. */
function clipsFor(model, set) {
  const hip = model.getObjectByName('Hips');
  const k = hip && set.hipsY ? hip.position.y / set.hipsY : 1;
  return set.clips.map((c) => {
    const clip = c.clone();
    const t = clip.tracks.find((x) => x.name === 'Hips.position');
    if (t) for (let i = 0; i < t.values.length; i++) t.values[i] *= k;
    return clip;
  });
}

/** One draw call per material: FBX face groups alternate, which would export as hundreds of pieces. */
function compactGeometry(g) {
  for (const a of ['uv1', 'uv2', 'color']) if (g.attributes[a]) g.deleteAttribute(a);
  if (g.groups.length > 1) mergeGroups(g);
  const merged = mergeVertices(g);
  merged.groups = g.groups.map((x) => ({ ...x }));
  return merged;
}

function shrinkImage(image, size, keepAlpha) {
  const s = Math.min(size, image.width || size);
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  if (!keepAlpha) { g.fillStyle = '#808080'; g.fillRect(0, 0, s, s); }
  g.drawImage(image, 0, 0, s, s);
  return c;
}

/** Plain lit material with just the colour map; drops normal/specular maps (big, and phones can't afford them). */
function simplifyMaterial(m, size) {
  const see = m.transparent || !!m.alphaMap || m.opacity < 1;
  const out = new THREE.MeshStandardMaterial({ name: m.name, color: m.color ? m.color.clone() : 0xffffff, roughness: 0.85, metalness: 0 });
  if (m.map?.image) {
    const tex = new THREE.CanvasTexture(shrinkImage(m.map.image, size, see));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = m.map.flipY;
    tex.userData.mimeType = see ? 'image/png' : 'image/jpeg';
    out.map = tex;
  }
  if (see) { out.transparent = false; out.alphaTest = 0.5; out.side = THREE.DoubleSide; }
  return out;
}

async function convert(job, clipSet) {
  const model = await load(`${job.dir}/${job.mesh}`);
  let tris = 0;
  const cache = new Map();
  model.traverse((o) => {
    o.name = cleanName(o.name);
    if (!o.isMesh) return;
    o.castShadow = true;
    const swap = (m) => { if (!cache.has(m)) cache.set(m, simplifyMaterial(m, job.tex)); return cache.get(m); };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    const g = o.geometry = compactGeometry(o.geometry);
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  const maps = [...cache.values()].map((m) => m.map ? m.map.image.width : 0).join('/');
  const glb = await new GLTFExporter().parseAsync(model, { binary: true, animations: clipsFor(model, clipSet), onlyVisible: true });
  const res = await fetch(`${SAVE_URL}?name=${job.out}`, { method: 'POST', body: glb });
  log(job.out, 'tris', Math.round(tris), 'materials', cache.size, 'maps', maps, 'bytes', glb.byteLength, 'saved', res.ok);
  return { out: job.out, tris: Math.round(tris), bytes: glb.byteLength };
}

async function run() {
  const results = [];
  const clipSets = {};
  for (const job of JOBS) {
    clipSets[job.dir] ??= await loadClips(job.dir);
    results.push(await convert(job, clipSets[job.dir]));
  }
  log('done');
  window.__convertResult = results;
}

if (new URLSearchParams(location.search).has('go')) run().catch((e) => { log('ERROR', e.stack || e); window.__convertResult = { error: String(e) }; });
