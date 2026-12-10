/**
 * Draws the top-down town map on a 2D canvas: a static town layer (ground, streets, buildings,
 * shop names, grid) baked once, plus live markers (you, teammates, objectives) every frame.
 * North (world -z) is up. Rendering only: no input, no DOM beyond the canvases it is given.
 */
import { CFG } from '../config.js';

const PX = 4;                       // pixels per metre in the baked town layer
const ROLE = {
  shop: { fill: '#b8742f', icon: '🛒' }, pharmacy: { fill: '#2f8f55', icon: '✚' }, police: { fill: '#2f5a9a', icon: '★' }, gunstore: { fill: '#8a3a2a', icon: '🎯' },
  house: { fill: '#8a7a68', icon: '⌂' }, apartment: { fill: '#7a6f8a', icon: '▦' }, garage: { fill: '#7a6a3a', icon: '🔧' },
};

export class MapRenderer {
  constructor(level) {
    this.L = level;
    this.half = level.half + 6;                     // a little margin past the town walls
    this.town = this.#bake();
  }

  /** World metres covered by the map edge to edge. */
  get size() { return this.half * 2; }

  /**
   * ctx: target 2D context of size w x h (css px * dpr). view: { cx, cz, mpp } map centre and metres
   * per pixel. live: { me: { x, z, yaw }, mates: [{ x, z, yaw, color, name, down }], targets: [[x, z, label]] }
   */
  draw(ctx, w, h, view, live) {
    const { cx, cz, mpp } = view;
    const toX = (x) => (x - cx) / mpp + w / 2, toY = (z) => (z - cz) / mpp + h / 2;
    ctx.fillStyle = '#1a1e22';
    ctx.fillRect(0, 0, w, h);
    const s = 1 / (mpp * PX);                         // baked px -> screen px
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.town, toX(-this.half), toY(-this.half), this.town.width * s, this.town.height * s);
    this.#labels(ctx, toX, toY, mpp);
    for (const [x, z, label] of live.targets || []) this.#objective(ctx, toX(x), toY(z), label);
    if (live.route?.length > 1) this.#route(ctx, live.route, toX, toY);
    for (const m of live.marks || []) this.#pin(ctx, toX(m.x), toY(m.z), m.color, m.name);
    for (const m of live.mates || []) this.#player(ctx, toX(m.x), toY(m.z), m.yaw, m.color, m.name, false, m.down);
    if (live.me) this.#player(ctx, toX(live.me.x), toY(live.me.z), live.me.yaw, '#ffffff', null, true, false);
  }

  // ---- the static town --------------------------------------------------------------------
  #bake() {
    const L = this.L, H = this.half, n = Math.ceil(H * 2 * PX);
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    const X = (x) => (x + H) * PX, Y = (z) => (z + H) * PX, M = (m) => m * PX;
    const rect = (x, z, w, d, rot = 0) => {
      g.save(); g.translate(X(x), Y(z)); g.rotate(-rot); g.fillRect(-M(w) / 2, -M(d) / 2, M(w), M(d)); g.restore();
    };
    // Ground, sidewalks, roads with a dashed centre line.
    g.fillStyle = '#3e4a38'; g.fillRect(0, 0, n, n);
    g.fillStyle = '#6f716c';
    g.fillRect(X(-L.walk), 0, M(L.walk * 2), n); g.fillRect(0, Y(-L.walk), n, M(L.walk * 2));
    g.fillStyle = '#3c3f44';
    g.fillRect(X(-L.road), 0, M(L.road * 2), n); g.fillRect(0, Y(-L.road), n, M(L.road * 2));
    g.strokeStyle = '#c9a03a'; g.lineWidth = 2; g.setLineDash([M(3), M(3)]);
    g.beginPath(); g.moveTo(X(0), 0); g.lineTo(X(0), Y(-L.road)); g.moveTo(X(0), Y(L.road)); g.lineTo(X(0), n);
    g.moveTo(0, Y(0)); g.lineTo(X(-L.road), Y(0)); g.moveTo(X(L.road), Y(0)); g.lineTo(n, Y(0)); g.stroke();
    g.setLineDash([]);
    // Grid every 25 m (like map squares), drawn under the buildings.
    g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
    for (let t = -100; t <= 100; t += 25) { g.beginPath(); g.moveTo(X(t), 0); g.lineTo(X(t), n); g.moveTo(0, Y(t)); g.lineTo(n, Y(t)); g.stroke(); }
    // Walls, containers, cars.
    for (const w of L.walls) { g.fillStyle = w.container ? (w.color || '#6a4a3a') : '#55575a'; rect(w.x, w.z, w.w, w.d, w.rot || 0); }
    for (const car of L.cars) { g.fillStyle = car.burnt ? '#2a2420' : car.color; rect(car.x, car.z, car.bus ? 2.6 : 1.9, car.bus ? 10 : 4.3, car.rot || 0); }
    // Buildings: closed ones dark, ones you can enter coloured by what they are.
    for (const b of L.buildings) {
      if (b.open) continue;
      g.fillStyle = '#4a4440'; rect(b.x, b.z, b.w, b.d);
      g.strokeStyle = '#1c1a18'; g.lineWidth = 2;
      g.strokeRect(X(b.x - b.w / 2), Y(b.z - b.d / 2), M(b.w), M(b.d));
    }
    for (const b of L.interiors || []) {
      const r = b.bounds, st = ROLE[b.role] || ROLE.house;
      g.fillStyle = st.fill; g.fillRect(X(r.x0), Y(r.z0), M(r.x1 - r.x0), M(r.z1 - r.z0));
      g.strokeStyle = '#f2e6c8'; g.lineWidth = 3; g.strokeRect(X(r.x0), Y(r.z0), M(r.x1 - r.x0), M(r.z1 - r.z0));
      // Door: a bright notch at the entrance side.
      g.fillStyle = '#f5d27a'; g.beginPath(); g.arc(X(b.entrance.x), Y(b.entrance.z), M(0.9), 0, Math.PI * 2); g.fill();
    }
    return c;
  }

  /** Building names and grid letters, drawn crisp at screen scale (not baked, so they stay readable). */
  #labels(ctx, toX, toY, mpp) {
    const dpr = ctx.canvas.width / ctx.canvas.clientWidth || 1;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // Grid letters along the top and numbers down the left.
    ctx.font = `${Math.round(11 * dpr)}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    for (let i = 0; i < 8; i++) {
      const t = -100 + 12.5 + i * 25;
      ctx.fillText('ABCDEFGH'[i], toX(t), Math.max(10 * dpr, toY(-100) + 10 * dpr));
      ctx.fillText(String(i + 1), Math.max(10 * dpr, toX(-100) + 10 * dpr), toY(t));
    }
    const fs = Math.max(10, Math.min(15, 4.2 / mpp)) * dpr;
    for (const b of this.L.interiors || []) {
      const r = b.bounds, st = ROLE[b.role] || ROLE.house;
      const x = toX((r.x0 + r.x1) / 2), y = toY((r.z0 + r.z1) / 2);
      ctx.font = `bold ${Math.round(fs)}px system-ui, sans-serif`;
      const text = `${st.icon} ${b.name}`;
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      ctx.fillRect(x - tw / 2 - 4 * dpr, y - fs * 0.7, tw + 8 * dpr, fs * 1.4);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, x, y);
    }
  }

  /** Dashed line along the walking path to my marker. */
  #route(ctx, route, toX, toY) {
    const dpr = ctx.canvas.width / ctx.canvas.clientWidth || 1;
    ctx.save();
    ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 3 * dpr; ctx.setLineDash([8 * dpr, 6 * dpr]); ctx.lineJoin = 'round';
    ctx.beginPath();
    route.forEach((p, i) => (i ? ctx.lineTo(toX(p.x), toY(p.z)) : ctx.moveTo(toX(p.x), toY(p.z))));
    ctx.stroke();
    ctx.restore();
  }

  /** A player's marker: a map pin in their colour. */
  #pin(ctx, x, y, color, name) {
    const dpr = ctx.canvas.width / ctx.canvas.clientWidth || 1, r = 8 * dpr;
    ctx.fillStyle = color; ctx.strokeStyle = '#000'; ctx.lineWidth = 2 * dpr;
    ctx.beginPath(); ctx.arc(x, y - 2.2 * r, r, Math.PI * 0.85, Math.PI * 2.15); ctx.lineTo(x, y); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(x, y - 2.2 * r, r * 0.35, 0, Math.PI * 2); ctx.fill();
    if (name) { ctx.font = `bold ${Math.round(11 * dpr)}px system-ui`; ctx.textAlign = 'center'; ctx.fillStyle = color; ctx.fillText(name, x, y - 3.6 * r); }
  }

  #objective(ctx, x, y, label) {
    const dpr = ctx.canvas.width / ctx.canvas.clientWidth || 1;
    ctx.fillStyle = '#ffcc33';
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2 * dpr;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 9 * dpr, y - 18 * dpr); ctx.lineTo(x + 9 * dpr, y - 18 * dpr); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#000'; ctx.font = `bold ${Math.round(11 * dpr)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('!', x, y - 12 * dpr);
    if (label) { ctx.fillStyle = '#ffcc33'; ctx.font = `bold ${Math.round(11 * dpr)}px system-ui`; ctx.fillText(label, x, y - 26 * dpr); }
  }

  /** An arrow pointing where the player faces (and a view cone for you). */
  #player(ctx, x, y, yaw, color, name, me, down) {
    const dpr = ctx.canvas.width / ctx.canvas.clientWidth || 1;
    const fx = -Math.sin(yaw), fy = -Math.cos(yaw);              // world forward -> map (north up)
    const a = Math.atan2(fy, fx), r = (me ? 9 : 7) * dpr;
    if (me) {
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, 60 * dpr, a - 0.5, a + 0.5); ctx.closePath(); ctx.fill();
    }
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = down ? '#ff4a3a' : color; ctx.strokeStyle = me ? '#000' : '#111'; ctx.lineWidth = 2 * dpr;
    ctx.beginPath(); ctx.moveTo(r * 1.3, 0); ctx.lineTo(-r, r * 0.85); ctx.lineTo(-r * 0.45, 0); ctx.lineTo(-r, -r * 0.85); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    if (name) {
      ctx.font = `bold ${Math.round(11 * dpr)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillStyle = '#000'; ctx.fillText(down ? `${name} ✚` : name, x + 1, y + r + 3 * dpr);
      ctx.fillStyle = down ? '#ff7a6a' : color; ctx.fillText(down ? `${name} ✚` : name, x, y + r + 2 * dpr);
    }
  }
}

/** Colour of a player's slot on the map. */
export const slotColor = (slot) => CFG.PLAYER.colors[slot % 4];
