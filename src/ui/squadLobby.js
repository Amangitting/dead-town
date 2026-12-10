/**
 * Squad lobby overlay, drawn over the 3D stage: room code + invite, name tags over each survivor
 * (with Ready ticks and speaking glow), the big START / READY button, and Controls / Leave.
 * UI only: it emits 'start', 'ready', 'controls' and 'leave', and renders what it is given.
 */
import { CFG } from '../config.js';
import { Emitter } from '../core/emitter.js';

const $ = (id) => document.getElementById(id);

export class SquadLobby extends Emitter {
  constructor() {
    super();
    this.root = $('squad');
    this.tags = $('squad-tags');
    this.ready = false;
    $('squad-go').onclick = () => {
      if (this.isHost) { this.emit('start'); return; }
      this.ready = !this.ready;
      this.emit('ready', this.ready);
    };
    $('squad-copy').onclick = () => this.#copyLink();
    $('squad-link-close').onclick = () => { $('squad-link').hidden = true; };
    $('squad-controls').onclick = () => this.emit('controls');
    $('squad-leave').onclick = () => this.emit('leave');
    $('squad-mic').onclick = () => this.emit('mute');
  }

  /** Mic button: hidden without a working mic, else shows whether others can hear you. */
  setMic(state, muted) {
    const b = $('squad-mic');
    b.hidden = state !== 'live';
    b.textContent = muted ? '🔇 Muted' : '🎙 Mic on';
    b.classList.toggle('off', !!muted);
  }

  /** code: room code (null for solo practice). */
  show(code, isHost, touch) {
    this.code = code;
    this.isHost = isHost;
    this.ready = false;
    this.root.hidden = false;
    $('squad-code').textContent = code || 'PRACTICE';
    $('squad-copy').hidden = !code;
    $('squad-controls').hidden = !touch;
    if (code) history.replaceState(null, '', `#room=${code}`);
  }

  hide() { this.root.hidden = true; }
  get visible() { return !this.root.hidden; }

  /** roster: [{ id, name, slot, bot, ready }]; anchors: [{ id, x, y }] from the stage. */
  render(roster, anchors, speaking, localId, allReady, max = CFG.MAX_PLAYERS) {
    if (this.root.hidden) return;
    const at = new Map(anchors.map((a) => [a.id, a]));
    const seen = new Set();
    for (const p of roster) {
      seen.add(p.id);
      let el = this.tags.querySelector(`[data-id="${CSS.escape(p.id)}"]`);
      if (!el) { el = document.createElement('div'); el.className = 'sq-tag'; el.dataset.id = p.id; this.tags.append(el); }
      const host = p === roster[0] && !p.bot;
      const ok = p.ready || host;
      const talk = speaking?.get(p.id === localId ? 'self' : p.id);
      el.innerHTML = '';
      const dot = document.createElement('span');
      dot.className = `dot${talk ? ' speaking' : ''}`;
      dot.style.background = CFG.PLAYER.colors[p.slot % 4];
      const name = document.createElement('b');
      name.textContent = `${p.name}${p.bot ? ' 🤖' : ''}`;
      const st = document.createElement('small');
      st.textContent = host ? '👑 Host' : ok ? '✔ Ready' : 'Not ready';
      st.className = ok ? 'ok' : '';
      el.append(dot, name, st);
      const a = at.get(p.id);
      el.hidden = !a;
      if (a) { el.style.left = `${a.x}px`; el.style.top = `${a.y}px`; }
    }
    for (const el of [...this.tags.children]) if (!seen.has(el.dataset.id)) el.remove();

    const humans = roster.filter((p) => !p.bot);
    const readyN = roster.filter((p, i) => p.ready || (i === 0 && !p.bot)).length;
    const go = $('squad-go');
    if (this.isHost) {
      go.textContent = 'START';
      go.disabled = !allReady;
      go.classList.remove('is-ready');
      $('squad-hint').textContent = allReady
        ? (humans.length < 2 && this.code ? 'Invite friends, or start now. Up to 4 players.' : 'Squad ready. Tap START!')
        : `Waiting for everyone to tap READY (${readyN}/${roster.length})`;
    } else {
      go.disabled = false;
      go.textContent = this.ready ? 'CANCEL' : 'READY';
      go.classList.toggle('is-ready', this.ready);
      $('squad-hint').textContent = this.ready ? 'Waiting for the host to start…' : 'Tap READY when you are set';
    }
    $('squad-count').textContent = `${roster.length}/${max || 4}`;
  }

  /** Phones: the share sheet (WhatsApp etc.). Else copy. Else show the link to copy by hand. */
  async #copyLink() {
    const url = `${location.origin}${location.pathname}#room=${this.code}`;
    const text = `Join my Dead Town squad! Room ${this.code}`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Dead Town', text, url }); this.#toast('Invite sent! Keep this game open until they join.'); return; }
      catch (e) { if (e?.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(`${text}: ${url}`); this.#toast('Invite link copied. Paste it to your friends!'); return; }
    catch { /* no clipboard permission: show it */ }
    this.#showLink(url);
  }

  #toast(msg) {
    const t = $('squad-toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => { t.hidden = true; }, 3500);
  }

  #showLink(url) {
    const box = $('squad-link');
    const inp = $('squad-link-url');
    inp.value = url;
    box.hidden = false;
    inp.focus();
    inp.select();
  }
}
