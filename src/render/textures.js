/** Procedural canvas textures (building facades, asphalt, sidewalk) so no image downloads are needed. */
import * as THREE from 'three';

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function noise(ctx, w, h, n, alpha, light) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgba(${light ? '255,255,255' : '0,0,0'},${Math.random() * alpha})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
}

/** Facade tile: 4 window bays (4 m each) x 2 floors (3 m each) = 16 m x 6 m, tiled by world-space UVs. */
export const FACADE_TILE = { w: 16, h: 6 };
export function facadeTexture(wall, frame, lit, photo = null) {
  // With a photo (brick or plaster), the wall is real texture tinted by `wall`; windows are painted on top.
  const W = photo ? 1024 : 512, H = photo ? 384 : 192, k = W / 512;
  return canvasTex(W, H, (ctx, w, h) => {
    ctx.fillStyle = wall; ctx.fillRect(0, 0, w, h);
    if (photo) {
      const tile = w / 8;   // the photo covers 2 m; the facade tile is 16 m wide
      for (let x = 0; x < w; x += tile) for (let y = 0; y < h; y += tile) ctx.drawImage(photo, x, y, tile, tile);
      ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.45; ctx.fillStyle = wall; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    } else {
      noise(ctx, w, h, 2500, 0.12, false);
      noise(ctx, w, h, 800, 0.05, true);
    }
    ctx.scale(k, k);
    for (let fy = 0; fy < 2; fy++) {
      const oy = fy * 96;
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(0, oy + 90, w, 6);   // floor ledge
      for (let bx = 0; bx < 4; bx++) {
        const ox = bx * 128;
        const on = Math.random() < lit;
        ctx.fillStyle = frame; ctx.fillRect(ox + 34, oy + 22, 60, 50);
        const g = ctx.createLinearGradient(0, oy + 26, 0, oy + 68);
        if (on) { g.addColorStop(0, '#ffd88a'); g.addColorStop(1, '#c98a3c'); }
        else { g.addColorStop(0, '#2a3440'); g.addColorStop(1, '#0d1116'); }
        ctx.fillStyle = g; ctx.fillRect(ox + 38, oy + 26, 52, 42);
        ctx.fillStyle = frame; ctx.fillRect(ox + 62, oy + 26, 4, 42);
        if (Math.random() < 0.3) {                                          // broken glass
          ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.beginPath();
          ctx.moveTo(ox + 40, oy + 30); ctx.lineTo(ox + 70, oy + 60); ctx.lineTo(ox + 50, oy + 64); ctx.fill();
        }
        if (Math.random() < 0.15) { ctx.fillStyle = 'rgba(20,15,10,.85)'; ctx.fillRect(ox + 38, oy + 26, 52, 42); }  // boarded up
        ctx.fillStyle = 'rgba(30,20,10,.35)'; ctx.fillRect(ox + 40, oy + 72, 3, 18);   // grime streak
      }
    }
  });
}

export function asphaltTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#2c2d30'; ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, 4000, 0.25, false);
    noise(ctx, w, h, 1500, 0.08, true);
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); let x = Math.random() * w, y = Math.random() * h; ctx.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; ctx.lineTo(x, y); } ctx.stroke(); }
  });
}

export function sidewalkTexture() {
  return canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#6d6a64'; ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, 1200, 0.18, false);
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
  });
}

export function groundTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#3b3a2e'; ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, 5000, 0.25, false);
    for (let i = 0; i < 300; i++) { ctx.fillStyle = `rgba(80,90,50,${Math.random() * 0.4})`; ctx.fillRect(Math.random() * w, Math.random() * h, 2, 6); }
  });
}

export function crateTexture() {
  return canvasTex(64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#8a6a3e'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#5a4224'; ctx.lineWidth = 5; ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.beginPath(); ctx.moveTo(3, 3); ctx.lineTo(w - 3, h - 3); ctx.stroke();
    noise(ctx, w, h, 300, 0.2, false);
  }, false);
}

/** Box geometry whose UVs are in metres / tile size, so one texture tiles evenly on any size box. */
export function worldUVBox(w, h, d, tileW, tileH) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z ; 4 vertices each.
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [fw, fh] = dims[f];
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * fw / tileW, uv.getY(i) * fh / tileH);
    }
  }
  return g;
}
