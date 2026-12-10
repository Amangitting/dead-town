/**
 * Where each on-screen button sits, how big and how see-through it is: loaded from and saved to this
 * phone (localStorage). Positions are stored as fractions of the screen so they survive rotation and
 * different phone sizes. Data and applying only; the editor screen is ui/layoutEditor.js.
 */
const KEY = 'deadtown.controls.v1';

export class ControlLayout {
  constructor() { this.data = this.#read(); }

  /** { x, y (0..1 of screen, button centre), size (1 = normal), op (0..1) } or defaults. */
  get(cls) { return this.data.buttons[cls] || null; }
  set(cls, v) { this.data.buttons[cls] = { ...(this.data.buttons[cls] || {}), ...v }; }
  get opacity() { return this.data.opacity; }
  set opacity(v) { this.data.opacity = v; }

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* private mode: keep for this visit */ } }
  reset() { this.data = { buttons: {}, opacity: 1 }; }
  reload() { this.data = this.#read(); }

  /** Put every button where the layout says (buttons: { cls: element }). */
  apply(buttons, stick) {
    for (const [cls, b] of Object.entries(buttons)) {
      if (!b.dataset.w) { b.dataset.w = b.offsetWidth || 54; b.dataset.h = b.offsetHeight || 54; }
      const v = this.get(cls);
      const size = v?.size ?? 1, w = b.dataset.w * size, h = b.dataset.h * size;
      b.style.width = `${w}px`;
      b.style.height = `${h}px`;
      b.style.fontSize = `${Math.round(Math.min(w, h) * 0.42)}px`;
      b.style.opacity = String((v?.op ?? 1) * this.opacity);
      if (v?.x != null) {
        b.style.left = `${v.x * innerWidth - w / 2}px`;
        b.style.top = `${v.y * innerHeight - h / 2}px`;
        b.style.right = b.style.bottom = 'auto';
      } else {
        b.style.left = b.style.top = b.style.right = b.style.bottom = '';
      }
    }
    stick?.style.setProperty('--layout-op', String(this.opacity));
  }

  #read() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && typeof d === 'object' && d.buttons) return { buttons: d.buttons, opacity: d.opacity ?? 1 };
    } catch { /* corrupt: start fresh */ }
    return { buttons: {}, opacity: 1 };
  }
}
