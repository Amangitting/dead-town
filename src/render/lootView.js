/**
 * Draws loot lying around: a small coloured box for the object plus a floating icon above it,
 * so things are easy to spot on a phone screen. Indoors, each piece hangs off its building's floor
 * so it hides with the floors above you.
 */
import * as THREE from 'three';
import { ITEMS } from '../sim/items.js';

const BOX = new THREE.BoxGeometry(0.28, 0.16, 0.2);

export class LootView {
  /** placeAt(obj, x, y, z): adds obj to the right floor group (BuildingView.attach). */
  constructor(scene, placeAt) {
    this.scene = scene;
    this.placeAt = placeAt;
    this.meshes = new Map();     // loot id -> group
    this.icons = new Map();      // type -> SpriteMaterial
    this.mats = new Map();       // type -> MeshStandardMaterial
    this.version = -1;
    this.t = 0;
  }

  /** loot: LootSet (host's or the client's mirror). */
  update(loot, dt) {
    if (!loot) return;
    this.t += dt;
    if (loot.version !== this.version) {
      this.version = loot.version;
      for (const l of loot.list) {
        let m = this.meshes.get(l.id);
        if (m && m.userData.type !== l.type) { m.removeFromParent(); this.meshes.delete(l.id); m = null; }   // id reused after a restart
        if (!m && !l.taken) { m = this.#make(l); this.meshes.set(l.id, m); }
        if (m) m.visible = !l.taken;
      }
      for (const [id, m] of this.meshes) if (id >= loot.list.length) m.visible = false;   // dropped loot from before a restart
    }
    // Gentle bob and spin on the icons (cheap: only sprites move).
    const bob = Math.sin(this.t * 3) * 0.06;
    for (const m of this.meshes.values()) if (m.visible) m.userData.icon.position.y = 0.62 + bob;
  }

  /** Back to the start of a match. */
  reset() {
    for (const m of this.meshes.values()) m.removeFromParent();
    this.meshes.clear();
    this.version = -1;
  }

  #make(l) {
    const def = ITEMS[l.type];
    const g = new THREE.Group();
    let mat = this.mats.get(l.type);
    if (!mat) { mat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.6, emissive: def.color, emissiveIntensity: 0.15 }); this.mats.set(l.type, mat); }
    const box = new THREE.Mesh(BOX, mat);
    box.position.y = 0.08;
    box.rotation.y = l.id * 1.7;
    box.castShadow = true;
    const icon = new THREE.Sprite(this.#icon(l.type));
    icon.scale.set(0.56, 0.56, 1);
    icon.position.y = 0.62;
    g.add(box, icon);
    g.userData.icon = icon;
    g.userData.type = l.type;
    g.position.set(l.x, l.y + 0.01, l.z);
    this.placeAt(g, l.x, l.y, l.z);
    return g;
  }

  /** An emoji in a round badge, drawn once per item type. */
  #icon(type) {
    let m = this.icons.get(type);
    if (m) return m;
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(15,18,22,.75)';
    ctx.beginPath(); ctx.arc(48, 48, 44, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f5c26b'; ctx.lineWidth = 4; ctx.stroke();
    ctx.font = '52px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(ITEMS[type].icon, 48, 54);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true });
    this.icons.set(type, m);
    return m;
  }
}
