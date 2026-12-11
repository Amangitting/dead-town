/**
 * Player controls as one action state, filled by keyboard+mouse on desktop and by on-screen
 * touch controls on phones. The game reads consume() once per tick and never sees devices.
 */
const PRESS_KEYS = {
  // 3 = gun on your back, 4 = grenade / molotov, N = map (G/X/M are already grab/melee/mute).
  KeyR: 'reload', Digit3: 'holster', Digit4: 'throwable', KeyN: 'map', KeyJ: 'journal', KeyP: 'menu', Digit1: 'weapon1', Digit2: 'weapon2', KeyQ: 'swap', KeyC: 'crouch', KeyZ: 'prone',
  KeyG: 'interact', KeyF: 'interact', Tab: 'bag', KeyI: 'bag', KeyH: 'heal', KeyX: 'melee', KeyT: 'tool', KeyB: 'emote', KeyM: 'mute', Enter: 'restart', Space: 'jump',
};

export class Input {
  constructor(canvas, { touch = false } = {}) {
    this.canvas = canvas;
    this.touch = touch;             // true on phones/tablets: on-screen controls
    this.keys = new Set();
    this.pressed = new Set();       // one-shot actions since the last consume()
    this.held = new Set();          // hold actions from touch buttons: fire, use, ptt
    this.stick = { x: 0, y: 0 };    // touch joystick, -1..1
    this.yaw = 0;
    this.pitch = 0;
    this.sens = 0.0022;
    this.enabled = false;
    this.mouseDown = false;
    this.aimDown = false;           // right mouse held (aim down sights)
    this.sensMul = 1;               // set by aiming: less turn per pixel when zoomed in

    addEventListener('keydown', (e) => {
      if (!this.enabled || e.target?.tagName === 'INPUT') return;
      if (!this.keys.has(e.code) && PRESS_KEYS[e.code]) this.pressed.add(PRESS_KEYS[e.code]);
      this.keys.add(e.code);
      if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouseDown = false; this.aimDown = false; this.held.clear(); });
    addEventListener('contextmenu', (e) => { if (this.locked || e.target === this.canvas) e.preventDefault(); });
    addEventListener('mousedown', (e) => {
      if (this.locked && e.button === 2) { this.aimDown = true; return; }
      if (!this.locked || e.button !== 0) return;
      this.mouseDown = true;
      this.pressed.add('fire');
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; if (e.button === 2) this.aimDown = false; });
    addEventListener('mousemove', (e) => { if (this.locked) this.look(e.movementX, e.movementY); });
  }

  get locked() { return document.pointerLockElement === this.canvas; }
  /** Controls are live: mouse captured on desktop, or always on touch devices. */
  get active() { return this.enabled && (this.touch || this.locked); }

  look(dx, dy, sens = this.sens) {
    this.yaw -= dx * sens * this.sensMul;
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - dy * sens * this.sensMul));
  }

  press(action) { this.pressed.add(action); }
  hold(action, on) { if (on) { if (!this.held.has(action)) this.pressed.add(action); this.held.add(action); } else this.held.delete(action); }

  lock() { if (!this.touch) this.canvas.requestPointerLock?.()?.catch?.(() => {}); }

  consume() {
    const k = this.keys, p = this.pressed, h = this.held;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + this.stick.x;
    let my = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) + this.stick.y;
    const stickMag = Math.hypot(this.stick.x, this.stick.y);
    const live = this.active;
    const s = {
      right: live ? Math.max(-1, Math.min(1, mx)) : 0,
      forward: live ? Math.max(-1, Math.min(1, my)) : 0,
      sprint: live && (k.has('ShiftLeft') || k.has('ShiftRight') || (stickMag > 0.95 && this.stick.y > 0.7)),
      jump: live && p.has('jump'),
      fireHeld: live && (this.mouseDown || h.has('fire')),
      firePressed: live && p.has('fire'),
      aimHeld: live && this.aimDown,
      use: live && (k.has('KeyE') || h.has('use')),
      ptt: k.has('KeyV') || h.has('ptt'),
      yaw: this.yaw,
      pitch: this.pitch,
    };
    for (const a of ['reload', 'holster', 'throwable', 'map', 'journal', 'menu', 'aim', 'weapon1', 'weapon2', 'swap', 'crouch', 'prone', 'interact', 'emote', 'mute', 'restart', 'bag', 'heal', 'melee', 'tool']) s[a] = p.has(a);
    p.clear();
    return s;
  }
}
