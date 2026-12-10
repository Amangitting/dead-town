/**
 * "Customize controls" screen, like the HUD layout editor in battle-royale games: drag any button,
 * tap one to select it, change its size and opacity, change the opacity of all buttons, then Save,
 * Reset or Cancel. Pure UI over a ControlLayout; the touch controls are told to stand still meanwhile.
 */
const $ = (id) => document.getElementById(id);

export class LayoutEditor {
  /** touch: TouchControls; layout: ControlLayout; onClose(): back to the game. */
  constructor(touch, layout, onClose) {
    this.touch = touch;
    this.layout = layout;
    this.onClose = onClose;
    this.bar = $('layout-bar');
    this.sel = null;
    this.drag = null;
    this.size = $('layout-size');
    this.op = $('layout-op');
    this.allOp = $('layout-allop');
    this.size.addEventListener('input', () => this.#edit({ size: Number(this.size.value) / 100 }));
    this.op.addEventListener('input', () => this.#edit({ op: Number(this.op.value) / 100 }));
    this.allOp.addEventListener('input', () => { this.layout.opacity = Number(this.allOp.value) / 100; this.#apply(); });
    $('layout-save').addEventListener('click', () => { this.layout.save(); this.close(); });
    $('layout-cancel').addEventListener('click', () => { this.layout.reload(); this.close(); });
    $('layout-reset').addEventListener('click', () => { this.layout.reset(); this.#select(null); this.#apply(); });
    for (const t of ['pointerdown', 'pointerup', 'pointermove']) this.bar.addEventListener(t, (e) => e.stopPropagation());
    const root = touch.root;
    root.addEventListener('pointerdown', (e) => this.#down(e), true);
    root.addEventListener('pointermove', (e) => this.#move(e), true);
    for (const t of ['pointerup', 'pointercancel']) root.addEventListener(t, (e) => this.#up(e), true);
  }

  get open() { return !this.bar.hidden; }

  show() {
    this.touch.editing = true;
    this.touch.setVisible(true);
    this.touch.root.classList.add('editing');
    for (const b of Object.values(this.touch.buttons)) b.hidden = false;   // show context buttons too, to place them
    this.bar.hidden = false;
    this.allOp.value = Math.round(this.layout.opacity * 100);
    this.#select(null);
    this.#apply();
  }

  close() {
    this.touch.editing = false;
    this.touch.root.classList.remove('editing');
    this.bar.hidden = true;
    this.#select(null);
    this.#apply();
    this.onClose();
  }

  #apply() { this.layout.apply(this.touch.buttons, this.touch.stickBase); }

  #select(b) {
    this.sel?.classList.remove('picked');
    this.sel = b;
    b?.classList.add('picked');
    const v = b ? this.layout.get(b.dataset.cls) : null;
    this.size.disabled = this.op.disabled = !b;
    this.size.value = Math.round((v?.size ?? 1) * 100);
    this.op.value = Math.round((v?.op ?? 1) * 100);
    $('layout-name').textContent = b ? `${b.textContent} selected` : 'Drag a button · tap one to resize';
  }

  #edit(v) {
    if (!this.sel) return;
    this.layout.set(this.sel.dataset.cls, v);
    this.#apply();
  }

  #down(e) {
    if (!this.open) return;
    e.stopPropagation();
    e.preventDefault();
    const b = e.target.closest?.('.tbtn');
    this.#select(b || null);
    if (!b) return;
    const r = b.getBoundingClientRect();
    this.drag = { id: e.pointerId, b, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2) };
  }

  #move(e) {
    if (!this.open) return;
    e.stopPropagation();
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const x = Math.max(0.03, Math.min(0.97, (e.clientX - this.drag.dx) / innerWidth));
    const y = Math.max(0.05, Math.min(0.95, (e.clientY - this.drag.dy) / innerHeight));
    this.layout.set(this.drag.b.dataset.cls, { x, y });
    this.#apply();
  }

  #up(e) {
    if (!this.open) return;
    e.stopPropagation();
    if (this.drag?.id === e.pointerId) this.drag = null;
  }
}
