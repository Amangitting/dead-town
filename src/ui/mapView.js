/**
 * Full-screen town map (like a battle-royale map): open/close, zoom with wheel / pinch / buttons,
 * drag to pan, "centre on me". Owns only the map overlay DOM and its view state; the town and
 * markers are drawn by MapRenderer from the live data the controller passes to draw().
 */
import { MapRenderer } from '../render/mapRenderer.js';

const $ = (id) => document.getElementById(id);
const MIN_MPP = 0.08, ZOOM_STEP = 1.35;

export class MapView {
  /** onMark(x, z): the player tapped a spot on the map (drop / remove a marker). */
  constructor(level, { onClose, onMark } = {}) {
    this.onMark = onMark;
    this.root = $('map');
    this.canvas = $('map-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.maps = new MapRenderer(level);
    this.view = { cx: 0, cz: 0, mpp: 1 };
    this.follow = true;                       // keep me in the middle until the user pans
    this.pointers = new Map();
    $('map-close').onclick = () => onClose?.();
    $('map-in').onclick = () => this.#zoom(1 / ZOOM_STEP);
    $('map-out').onclick = () => this.#zoom(ZOOM_STEP);
    $('map-me').onclick = () => { this.follow = true; };
    this.#bindGestures();
  }

  get open() { return !this.root.hidden; }

  show(on) {
    this.root.hidden = !on;
    document.documentElement.classList.toggle('map-open', on);   // hides the mission line above the map
    this.pointers.clear();
    if (on) { this.#resize(); this.view.mpp = this.#fitMpp(); this.follow = true; }
  }

  /** live: { me: { x, z, yaw }, mates: [...], targets: [[x, z, label]] } (see MapRenderer.draw). */
  draw(live) {
    if (!this.open) return;
    this.#resize();
    if (this.follow && live.me) { this.view.cx = live.me.x; this.view.cz = live.me.z; }
    this.#clampView();
    this.maps.draw(this.ctx, this.canvas.width, this.canvas.height, this.view, live);
  }

  // ---- view maths ---------------------------------------------------------------------------
  #resize() {
    const dpr = Math.min(2, devicePixelRatio || 1), c = this.canvas;
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (w && h && (c.width !== w || c.height !== h)) { c.width = w; c.height = h; }
  }

  /** Metres per pixel that fits the whole town on screen. */
  #fitMpp() { return this.maps.size / Math.min(this.canvas.width, this.canvas.height); }

  #zoom(f, ax, ay) {
    const v = this.view, old = v.mpp;
    v.mpp = Math.max(MIN_MPP, Math.min(this.#fitMpp(), v.mpp * f));
    if (ax != null && !this.follow) {           // keep the point under the finger / cursor still
      const w = this.canvas.width, h = this.canvas.height;
      v.cx += (ax - w / 2) * (old - v.mpp);
      v.cz += (ay - h / 2) * (old - v.mpp);
    }
  }

  /** Don't let the map slide away from the town. */
  #clampView() {
    const v = this.view, half = this.maps.size / 2;
    const hw = (this.canvas.width / 2) * v.mpp, hh = (this.canvas.height / 2) * v.mpp;
    const lim = (c, hs) => (hs >= half ? 0 : Math.max(-half + hs, Math.min(half - hs, c)));
    v.cx = lim(v.cx, hw); v.cz = lim(v.cz, hh);
  }

  // ---- input --------------------------------------------------------------------------------
  #bindGestures() {
    const c = this.canvas, dpr = () => c.width / (c.clientWidth || 1);
    const at = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * dpr(), (e.clientY - r.top) * dpr()]; };
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.follow = false; const [x, y] = at(e); this.#zoom(e.deltaY > 0 ? ZOOM_STEP : 1 / ZOOM_STEP, x, y); }, { passive: false });
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, at(e));
      this.tap = this.pointers.size === 1 ? { start: at(e), t: performance.now(), moved: 0 } : null;   // a tap drops a marker
    });
    c.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const cur = at(e), pts = [...this.pointers.values()];
      if (this.pointers.size === 1) {                       // drag to pan
        const dx = cur[0] - prev[0], dy = cur[1] - prev[1];
        if (this.tap) this.tap.moved += Math.abs(dx) + Math.abs(dy);
        if (Math.abs(dx) + Math.abs(dy) > 1) this.follow = false;
        this.view.cx -= dx * this.view.mpp; this.view.cz -= dy * this.view.mpp;
      } else if (this.pointers.size === 2) {                // pinch to zoom
        const other = pts.find((p) => p !== prev);
        const d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]), d1 = Math.hypot(cur[0] - other[0], cur[1] - other[1]);
        if (d0 > 4 && d1 > 4) { this.follow = false; this.#zoom(d0 / d1, (cur[0] + other[0]) / 2, (cur[1] + other[1]) / 2); }
      }
      this.pointers.set(e.pointerId, cur);
    });
    const up = (e) => {
      const tap = this.tap;
      this.tap = null;
      if (tap && this.pointers.size === 1 && e.type === 'pointerup' && tap.moved < 10 * dpr() && performance.now() - tap.t < 500) {
        const [px, py] = at(e), v = this.view;
        this.onMark?.(v.cx + (px - this.canvas.width / 2) * v.mpp, v.cz + (py - this.canvas.height / 2) * v.mpp, 12 * dpr() * v.mpp);
      }
      this.pointers.delete(e.pointerId);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }
}
