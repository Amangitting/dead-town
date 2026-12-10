/** In-game HUD: health, ammo, wave, teammates (with speaking glow), prompts, hit marker, damage flash. UI only. */
import { CFG } from '../config.js';

const $ = (id) => document.getElementById(id);

export class HUD {
  constructor() {
    this.root = $('hud');
    this.scopeOn = false;
    this.onMic = null;                 // set by the game: tap the mic status to mute / unmute
    $('mic-state').addEventListener('click', () => this.onMic?.());
    this.msgT = 0;
    this.hitT = 0;
    this.dmgT = 0;
    this.teamKey = '';
    $('click-to-play').onclick = () => this.onClickPlay?.();
  }

  show(on) { this.root.hidden = !on; }
  setLocked(locked) { $('click-to-play').hidden = locked; }

  message(text, secs = 2.5) {
    const el = $('center-msg');
    el.textContent = text;
    el.classList.add('show');
    this.msgT = secs;
  }

  hitMarker(head) {
    const el = $('hitmarker');
    el.classList.add('show');
    el.classList.toggle('head', head);
    this.hitT = 0.12;
  }

  damageFlash(amount) {
    $('damage').style.opacity = String(Math.min(0.9, 0.3 + amount / 40));
    this.dmgT = 0.35;
  }

  /** Progress ring round the crosshair (revive, heal, tool work). pct null hides it. */
  ring(pct, label, color = '#5ee36b') {
    const el = $('ring');
    if (pct == null) { el.hidden = true; return; }
    el.hidden = false;
    const fg = el.querySelector('.fg');
    fg.style.strokeDashoffset = String(106.8 * (1 - Math.max(0, Math.min(1, pct))));
    fg.style.stroke = color;
    el.querySelector('span').textContent = label;
  }

  /** Red ✚ markers over knocked-out teammates. list: [{ x, y, z, name, bleed }] */
  helpMarkers(list, project) {
    const box = $('help-markers');
    while (box.children.length < list.length) { const d = document.createElement('div'); d.className = 'help'; d.innerHTML = '<b>✚</b><span></span>'; box.append(d); }
    [...box.children].forEach((el, i) => {
      const h = list[i];
      el.hidden = !h;
      if (!h) return;
      const s = project(h.x, h.y + 1.2, h.z);
      const W = innerWidth, H = innerHeight;
      const sx = Math.max(30, Math.min(W - 30, s.behind ? W - s.x : s.x));
      const sy = s.behind ? H - 60 : Math.max(70, Math.min(H - 40, s.y));
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.lastChild.textContent = `${h.name} ${h.bleed}s · ${h.d}m`;
    });
  }

  /** Radio subtitle from Mara. */
  radio(text, secs = Math.max(6, text.length / 14)) {
    const el = $('radio');
    el.innerHTML = '<b>📻 MARA (RADIO)</b>';
    el.append(text);
    el.classList.add('show');
    this.radioT = secs;
  }

  /** A note found in a room; stays up a few seconds. */
  note(text, found, total) {
    const el = $('note');
    el.textContent = text;
    const small = document.createElement('small');
    small.textContent = `Note ${found} of ${total}`;
    el.append(small);
    el.hidden = false;
    this.noteT = Math.max(5, text.length / 16);
    $('notes-count').textContent = `📜 ${found}/${total}`;
  }

  /** A line in the kill feed (top right), gone after a few seconds. */
  feed(text) {
    const box = $('killfeed');
    const row = document.createElement('div');
    row.textContent = text;
    row.dataset.t = '5';
    box.prepend(row);
    while (box.children.length > 5) box.lastChild.remove();
  }

  #feedTick(dt) {
    for (const row of [...$('killfeed').children]) {
      const t = Number(row.dataset.t) - dt;
      row.dataset.t = String(t);
      row.style.opacity = String(Math.min(1, t));
      if (t <= 0) row.remove();
    }
  }

  /** Called every frame. */
  update(dt, s) {
    if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) $('center-msg').classList.remove('show'); }
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) $('hitmarker').classList.remove('show'); }
    if (this.dmgT > 0) { this.dmgT -= dt; if (this.dmgT <= 0) $('damage').style.opacity = '0'; }

    const me = s.me;
    $('hp-fill').style.width = `${Math.max(0, me?.hp ?? 0)}%`;
    const lives = me?.lives ?? 0, le = $('lives');
    if (le.dataset.n !== String(lives)) { le.dataset.n = lives; le.textContent = `❤ ×${lives}`; le.classList.toggle('low', lives <= 1); }
    // Connection to the host (clients only): green-ish under 150 ms, warns above.
    const ping = Math.round(Number(s.ping) || 0), pe = $('ping');
    pe.hidden = !ping;
    if (ping) { pe.textContent = `Ping ${ping} ms${ping > 250 ? ' · laggy connection' : ''}`; pe.classList.toggle('bad', ping > 250); }
    const boost = Math.max(0, Math.min(100, Number(me?.boost) || 0));
    $('boost-fill').style.width = `${boost}%`;
    $('boost-fill').parentElement.classList.toggle('empty', boost <= 0);
    const g = s.gun;
    $('ammo').textContent = s.reloading ? `${g.def.name} · reloading…` : `${g.def.name}  ${g.mag} / ${g.reserve === Infinity ? '∞' : g.reserve}`;

    const game = s.game;
    if (game) $('wave').innerHTML = `Zombies <b>${Number(game.left) || 0}</b><br>Team kills: ${Number(game.k) || 0}`;
    this.#feedTick(dt);
    if (this.radioT > 0) { this.radioT -= dt; if (this.radioT <= 0) $('radio').classList.remove('show'); }
    if (this.noteT > 0) { this.noteT -= dt; if (this.noteT <= 0) $('note').hidden = true; }

    $('prompt').textContent = s.prompt || '';
    const mic = $('mic-state');
    mic.textContent = s.mic.label;
    mic.classList.toggle('live', s.mic.talking);
    mic.classList.toggle('off', !!s.mic.muted);
    this.#team(s.players, s.names, s.speaking, s.localId);
  }

  #team(players, names, speaking, localId) {
    const key = players.map((p) => `${p.id}${p.state}${Math.round(p.hp / 5)}${speaking.get(p.id === localId ? 'self' : p.id) ? 1 : 0}${p.kills}`).join('|');
    if (key === this.teamKey) return;
    this.teamKey = key;
    const box = $('team');
    box.innerHTML = '';
    for (const p of [...players].sort((a, b) => a.slot - b.slot)) {
      const row = document.createElement('div');
      row.className = `mate ${p.state}`;
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = CFG.PLAYER.colors[p.slot % 4];
      if (speaking.get(p.id === localId ? 'self' : p.id)) dot.classList.add('speaking');
      const name = document.createElement('span');
      name.textContent = `${names.get(p.id) || '?'}${p.id === localId ? ' (you)' : ''}`;
      const hp = document.createElement('span');
      hp.className = 'hp';
      hp.innerHTML = `<i style="width:${Math.max(0, Number(p.hp) || 0)}%"></i>`;
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = p.state === 'down' ? 'DOWN' : p.state === 'dead' ? 'DEAD' : `☠${p.kills}`;
      row.append(dot, name, hp, tag);
      box.append(row);
    }
  }

  /** Scope view: dark ring and fine crosshair (the normal crosshair hides). */
  scope(on) {
    if (on === this.scopeOn) return;
    this.scopeOn = on;
    $('scope').hidden = !on;
    this.root.classList.toggle('scoped', on);
  }
}
