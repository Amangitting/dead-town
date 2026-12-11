/** Start screen: name, mic choice, create / join / solo. UI only (the squad lobby is ui/squadLobby.js). */
import { Emitter } from '../core/emitter.js';
import { IS_TOUCH, GFX, savedGfx } from '../core/device.js';

const $ = (id) => document.getElementById(id);

const MODES = {
  solo: { button: 'Play solo', hint: 'Just you. Every mission can be done alone.' },
  duo: { button: 'Create a room for 2', hint: 'You and one friend. Share the room code.' },
  squad: { button: 'Create a room for 4', hint: 'Up to 4 friends with voice chat. Share the room code.' },
};

export class LobbyUI extends Emitter {
  constructor() {
    super();
    $('name').value = localStorage.getItem('deadtown-name') || '';
    const fromLink = new URLSearchParams(location.hash.slice(1)).get('room');
    if (fromLink) {
      $('join-code').value = fromLink.toUpperCase();
      $('btn-join').textContent = `Join room ${fromLink.toUpperCase()}`;
      $('btn-join').classList.add('primary');
      this.invite = 'You were invited! Enter your name and tap Join.';
    }
    const name = () => { const n = $('name').value.trim() || 'Survivor'; localStorage.setItem('deadtown-name', n); return n; };
    const opts = () => ({ name: name(), useMic: $('use-mic').checked });
    // Graphics (phones only): heat and battery vs sharpness.
    if (IS_TOUCH) {
      $('gfx-row').hidden = false;
      $('gfx').innerHTML = Object.entries(GFX).map(([k, p]) => `<button type="button" data-gfx="${k}">${p.label}</button>`).join('');
      for (const b of document.querySelectorAll('#gfx button')) b.onclick = () => this.#setGfx(b.dataset.gfx);
      this.#setGfx(savedGfx(), true);
    }
    // Mode: solo (just you, bots optional), duo (room for 2) or squad (room for 4).
    this.mode = localStorage.getItem('deadtown-mode') || 'solo';
    for (const b of document.querySelectorAll('#mode button')) b.onclick = () => this.#setMode(b.dataset.mode);
    this.#setMode(this.mode);
    $('btn-create').onclick = () => {
      if (this.mode === 'solo') this.emit('solo', { ...opts(), bots: $('use-bots').checked ? 3 : 0 });
      else this.emit('create', { ...opts(), size: this.mode === 'duo' ? 2 : 4 });
    };
    $('btn-join').onclick = () => { const code = $('join-code').value.trim(); if (code.length === 5) this.emit('join', { ...opts(), code }); else this.status('Enter the 5-letter room code.', true); };
    $('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
  }

  #setGfx(name, quiet = false) {
    for (const b of document.querySelectorAll('#gfx button')) b.classList.toggle('on', b.dataset.gfx === name);
    $('gfx-hint').textContent = GFX[name]?.hint || '';
    if (!quiet) this.emit('gfx', name);
  }

  #setMode(mode) {
    this.mode = MODES[mode] ? mode : 'solo';
    localStorage.setItem('deadtown-mode', this.mode);
    for (const b of document.querySelectorAll('#mode button')) b.classList.toggle('on', b.dataset.mode === this.mode);
    $('btn-create').textContent = MODES[this.mode].button;
    $('mode-hint').textContent = MODES[this.mode].hint;
    $('bots-row').hidden = this.mode !== 'solo';
  }

  busy(on) { for (const id of ['btn-create', 'btn-join']) $(id).disabled = on; }

  status(text, error = false) {
    const el = $('lobby-status');
    el.textContent = text || this.invite || '';
    el.classList.toggle('error', error);
  }

  hide() { $('lobby').hidden = true; }
  show() { $('lobby').hidden = false; }
}
