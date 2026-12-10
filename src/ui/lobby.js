/** Start screen: name, mic choice, create / join / solo. UI only (the squad lobby is ui/squadLobby.js). */
import { Emitter } from '../core/emitter.js';

const $ = (id) => document.getElementById(id);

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
    $('btn-create').onclick = () => this.emit('create', opts());
    $('btn-join').onclick = () => { const code = $('join-code').value.trim(); if (code.length === 5) this.emit('join', { ...opts(), code }); else this.status('Enter the 5-letter room code.', true); };
    $('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
    $('btn-solo').onclick = () => this.emit('solo', opts());
  }

  busy(on) { for (const id of ['btn-create', 'btn-join', 'btn-solo']) $(id).disabled = on; }

  status(text, error = false) {
    const el = $('lobby-status');
    el.textContent = text || this.invite || '';
    el.classList.toggle('error', error);
  }

  hide() { $('lobby').hidden = true; }
  show() { $('lobby').hidden = false; }
}
