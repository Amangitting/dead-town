/**
 * Loads the downloaded art once, before the game starts: photo textures (Poly Haven, CC0),
 * furniture models (Poly Haven, CC0) and animated characters (Poly Pizza, public domain).
 * See assets/CREDITS.md. If any file fails, that piece falls back to the built-in block art.
 */
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { clone as cloneSkinned } from '../../vendor/SkeletonUtils.js';
import { QUALITY } from '../core/device.js';

const TEXTURES = {
  brick: 'red_brick_03', plaster: 'plastered_wall_04', asphalt: 'asphalt_02', laminate: 'laminate_floor_02',
  concrete: 'concrete_floor_worn_001', rust: 'rusty_metal_02', deck: 'wood_floor_deck',
};
const MODELS = {
  zombie: 'chars/zombie.glb',
  man: 'chars/man.glb', woman: 'chars/woman.glb',
  // Zombie animals (Quaternius, CC0, via Poly Pizza).
  dog: 'chars/dog.glb', cat: 'chars/cat.glb', spider: 'chars/spider.glb',
  sofa: 'furniture/Sofa_01/Sofa_01.gltf', chair: 'furniture/WoodenChair_01/WoodenChair_01.gltf',
  table: 'furniture/WoodenTable_01/WoodenTable_01.gltf', shelf: 'furniture/Shelf_01/Shelf_01.gltf',
  cabinet: 'furniture/drawer_cabinet/drawer_cabinet.gltf',
};
// Realistic people (Mixamo, converted by tools/mixamo-convert.html). Bigger downloads: only loaded when
// the graphics setting asks for them (QUALITY.realChars).
const REAL_MODELS = {
  player_m: 'chars/player_m.glb', player_f: 'chars/player_f.glb',
  zombie_cop: 'chars/zombie_cop.glb', zombie_girl: 'chars/zombie_girl.glb',
};

class AssetLibrary {
  constructor() {
    this.textures = new Map();   // name -> { map, normalMap, image }
    this.models = new Map();     // name -> gltf
    this.ready = false;
  }

  /** Loads everything; onProgress(done, total). Never throws: missing pieces just stay missing. */
  async load(onProgress = () => {}) {
    const texLoader = new THREE.TextureLoader(), gltfLoader = new GLTFLoader();
    const jobs = [
      ...Object.entries(TEXTURES).map(([k, id]) => async () => {
        const [map, normalMap] = await Promise.all([texLoader.loadAsync(`assets/tex/${id}_col.jpg`), texLoader.loadAsync(`assets/tex/${id}_nor.jpg`)]);
        for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
        map.colorSpace = THREE.SRGBColorSpace;
        this.textures.set(k, { map, normalMap, image: map.image });
      }),
      ...Object.entries(MODELS).map(([k, path]) => async () => { this.models.set(k, await gltfLoader.loadAsync(`assets/models/${path}`)); }),
    ];
    let done = 0;
    await Promise.all(jobs.map((job) => job()
      .catch((e) => console.warn('asset failed', e))
      .finally(() => onProgress(++done, jobs.length))));
    this.ready = true;
    if (QUALITY.realChars) await this.loadReal();
  }

  /** Loads the realistic people (once). Characters made before they arrive keep the simple models. */
  loadReal() {
    if (!this.realLoading) {
      const gltfLoader = new GLTFLoader();
      this.realLoading = Promise.all(Object.entries(REAL_MODELS).map(([k, path]) => gltfLoader.loadAsync(`assets/models/${path}`)
        .then((g) => this.models.set(k, g))
        .catch((e) => console.warn('asset failed', e))));
    }
    return this.realLoading;
  }

  /** The first of the named models that is loaded and allowed by the graphics setting. */
  pick(real, simple) { return QUALITY.realChars && this.models.has(real) ? real : simple; }

  /**
   * A tiling material from a photo texture. tile: metres per texture repeat (UVs must be in metres).
   * Each call returns a new material so callers can tint it; textures are shared.
   */
  material(name, { tile = 2, color = '#ffffff', roughness = 0.9, metalness = 0, normalScale = 1 } = {}) {
    const t = this.textures.get(name);
    if (!t) return null;
    const map = t.map.clone(), normalMap = t.normalMap.clone();
    for (const x of [map, normalMap]) { x.repeat.set(1 / tile, 1 / tile); x.needsUpdate = true; }
    return new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(normalScale, normalScale), color, roughness, metalness });
  }

  /** The photo image itself (for drawing windows on top of brick in a canvas). */
  image(name) { return this.textures.get(name)?.image || null; }

  /** A fresh copy of an animated character: { root, clips } or null. */
  character(name) {
    const g = this.models.get(name);
    if (!g) return null;
    const root = cloneSkinned(g.scene);
    root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return { root, clips: g.animations };
  }

  /** A copy of a static model, scaled to fit a w x h x d box sitting on y=0, centred. */
  fitted(name, w, h, d) {
    const g = this.models.get(name);
    if (!g) return null;
    const inner = g.scene.clone(true);
    let box = new THREE.Box3().setFromObject(inner);
    const sz = box.getSize(new THREE.Vector3());
    if ((sz.x > sz.z) !== (w > d)) { inner.rotation.y = Math.PI / 2; inner.updateMatrixWorld(true); box = new THREE.Box3().setFromObject(inner); }
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    inner.position.set(-c.x, -box.min.y, -c.z);
    const holder = new THREE.Group();
    holder.add(inner);
    holder.scale.set(w / size.x, h / size.y, d / size.z);
    holder.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return holder;
  }
}

export const Assets = new AssetLibrary();
