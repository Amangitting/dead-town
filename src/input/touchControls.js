/**
 * On-screen phone controls: floating joystick (left half), drag-to-look (right half),
 * a fire button you can also drag to aim, and action buttons. Uses Pointer Events so
 * every finger is tracked separately. Writes only into Input.
 */
import { ControlLayout } from './controlLayout.js';

const BUTTONS = [
  // id, label, kind (press | hold), css position class
  ['fire', '🔫', 'hold', 'b-fire'],
  ['fire', '🔫', 'hold', 'b-fire-left'],
  ['jump', '⤒', 'press', 'b-jump'],
  ['crouch', '🧎', 'press', 'b-crouch'],
  ['prone', '🛌', 'press', 'b-prone'],
  ['reload', '⟳', 'press', 'b-reload'],
  ['swap', '⇄', 'press', 'b-swap'],
  ['holster', '🎽', 'press', 'b-holster'],
  ['throwable', '💣', 'press', 'b-throw'],
  ['interact', '✋', 'press', 'b-grab'],
  ['use', 'E', 'hold', 'b-use'],
  ['emote', '💃', 'press', 'b-emote'],
  ['mute', '🎙', 'press', 'b-mic'],
  ['bag', '🎒', 'press', 'b-bag'],
  ['map', '🗺', 'press', 'b-map'],
  ['heal', '💊', 'press', 'b-heal'],
  ['melee', '🔪', 'press', 'b-melee'],
  ['tool', '🔨', 'press', 'b-tool'],
  ['aim', '🔭', 'press', 'b-aim'],
  ['layout', '⚙', 'press', 'b-layout'],
];
const STICK_R = 60;
const LOOK_SENS = 0.0055;

export class TouchControls {
  constructor(input, root) {
    this.input = input;
    this.root = root;
    this.fingers = new Map();      // pointerId -> { role, x, y, ox, oy }
    this.buttons = {};
    this.editing = false;          // true while the layout editor is open
    this.onLayout = null;          // called when ⚙ is tapped
    this.#build();
    this.layout = new ControlLayout();
    addEventListener('resize', () => this.applyLayout());
  }

  #build() {
    this.stickBase = el('div', 'stick-base');
    this.stickKnob = el('div', 'stick-knob');
    this.stickBase.append(this.stickKnob);
    this.root.append(this.stickBase);
    for (const [action, label, kind, cls] of BUTTONS) {
      const b = el('button', `tbtn ${cls}`);
      b.textContent = label;
      b.dataset.action = action;
      b.dataset.kind = kind;
      b.dataset.cls = cls;
      this.root.append(b);
      this.buttons[cls] = b;
    }
    const opts = { passive: false };
    this.root.addEventListener('pointerdown', (e) => this.#down(e), opts);
    this.root.addEventListener('pointermove', (e) => this.#move(e), opts);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) this.root.addEventListener(t, (e) => this.#up(e), opts);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Show context-sensitive labels, e.g. "Revive" on the E button. */
  setLabels({ use, interact, mic, tool = null, melee = '🔪' }) {
    if (this.editing) return;
    this.buttons['b-tool'].hidden = !tool;
    if (tool) this.buttons['b-tool'].textContent = tool;
    this.buttons['b-melee'].textContent = melee;
    this.buttons['b-use'].textContent = use || 'E';
    this.buttons['b-grab'].textContent = interact || '✋';
    this.buttons['b-mic'].textContent = mic || '🎙';
    this.buttons['b-mic'].classList.toggle('off', mic === '🔇');
  }

  /** Throw button: shows what's in hand (or what you could take out), hidden with none. */
  setThrowable(icon, held) {
    const b = this.buttons['b-throw'];
    if (!b) return;
    if (this.editing) { b.hidden = false; return; }   // always placeable in the layout editor
    b.hidden = !icon;
    if (icon && b.textContent !== icon) b.textContent = icon;
    if (b.classList.contains('held') !== held) b.classList.toggle('held', held);
  }

  /** 🔭 button: only with a scope for the gun in hand; lit while aiming. */
  setAim(show, on) {
    const b = this.buttons['b-aim'];
    if (!b) return;
    if (this.editing) { b.hidden = false; return; }
    b.hidden = !show;
    if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
  }

  /** Highlight the holster button while the gun is on your back. */
  setSlung(on) {
    const b = this.buttons['b-holster'];
    if (b && b.classList.contains('slung') !== on) b.classList.toggle('slung', on);
  }

  setVisible(on) {
    this.root.hidden = !on;
    if (on) requestAnimationFrame(() => this.applyLayout());   // sizes are measurable once shown
  }

  /** Re-apply the saved button positions, sizes and opacity. */
  applyLayout() { if (!this.root.hidden) this.layout.apply(this.buttons, this.stickBase); }

  #down(e) {
    if (this.editing) return;
    e.preventDefault();
    try { this.root.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const btn = e.target.closest?.('.tbtn');
    if (btn?.dataset.action === 'layout') { this.onLayout?.(); return; }
    if (btn) {
      const { action, kind } = btn.dataset;
      btn.classList.add('on');
      if (kind === 'hold') this.input.hold(action, true);
      else this.input.press(action);
      // The fire buttons also steer the aim while held.
      this.fingers.set(e.pointerId, { role: kind === 'hold' ? `hold:${action}` : 'tap', btn, x: e.clientX, y: e.clientY, look: action === 'fire' });
      return;
    }
    if (e.clientX < innerWidth * 0.45) {
      this.fingers.set(e.pointerId, { role: 'stick', ox: e.clientX, oy: e.clientY });
      this.stickBase.style.left = `${e.clientX - STICK_R}px`;
      this.stickBase.style.top = `${e.clientY - STICK_R}px`;
      this.stickBase.classList.add('on');
      this.#stick(0, 0);
    } else {
      this.fingers.set(e.pointerId, { role: 'look', x: e.clientX, y: e.clientY, look: true });
    }
  }

  #move(e) {
    if (this.editing) return;
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    e.preventDefault();
    if (f.role === 'stick') {
      let dx = e.clientX - f.ox, dy = e.clientY - f.oy;
      const d = Math.hypot(dx, dy);
      if (d > STICK_R) { dx *= STICK_R / d; dy *= STICK_R / d; }
      this.#stick(dx, dy);
    } else if (f.look) {
      this.input.look(e.clientX - f.x, e.clientY - f.y, LOOK_SENS);
      f.x = e.clientX; f.y = e.clientY;
    }
  }

  #up(e) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    if (f.role === 'stick') { this.#stick(0, 0); this.stickBase.classList.remove('on'); }
    if (f.role.startsWith('hold:')) this.input.hold(f.role.slice(5), false);
    f.btn?.classList.remove('on');
  }

  #stick(dx, dy) {
    this.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.input.stick.x = dx / STICK_R;
    this.input.stick.y = -dy / STICK_R;
  }
}

function el(tag, cls) {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}
