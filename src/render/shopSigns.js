/**
 * Glowing name boards over the front door of shops (General store, Pharmacy, Police station), so
 * players can tell where to look for which kind of loot. Rendering only.
 */
import * as THREE from 'three';

const STYLE = {
  shop: { bg: '#d9822b', fg: '#fff', icon: '🛒' },
  pharmacy: { bg: '#1f9d55', fg: '#fff', icon: '✚' },
  police: { bg: '#1d4f9c', fg: '#fff', icon: '★' },
  gunstore: { bg: '#2b2b2b', fg: '#ffcf4a', icon: '🎯' },
};
const W = 3.2, H = 0.7;

/** Adds a sign to `scene` for every interior with `sign: true`. */
export function addShopSigns(scene, interiors) {
  for (const b of interiors) {
    if (!b.sign) continue;
    const sign = makeSign(b.name, STYLE[b.role] || STYLE.shop);
    // The entrance point is 2 m out from the front wall, level with the door: step back to the wall.
    const cx = (b.bounds.x0 + b.bounds.x1) / 2, cz = (b.bounds.z0 + b.bounds.z1) / 2;
    const dx = b.entrance.x - cx, dz = b.entrance.z - cz;
    const out = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
    const wall = out[0] ? (out[0] > 0 ? b.bounds.x1 : b.bounds.x0) : (out[1] > 0 ? b.bounds.z1 : b.bounds.z0);
    sign.position.set(out[0] ? wall + out[0] * 0.25 : b.entrance.x, 2.85, out[1] ? wall + out[1] * 0.25 : b.entrance.z);
    sign.rotation.y = Math.atan2(out[0], out[1]);
    scene.add(sign);
  }
}

function makeSign(text, { bg, fg, icon }) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 112;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 6; g.strokeRect(6, 6, c.width - 12, c.height - 12);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 54px system-ui, sans-serif';
  g.fillText(`${icon} ${text.toUpperCase()}`, c.width / 2, c.height / 2 + 2, c.width - 40);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Basic material: the board glows at night like a lit shop sign.
  return new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
}
