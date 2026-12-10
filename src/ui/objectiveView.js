/**
 * Mission tracker (top centre) and on-screen markers that point to objectives, clamped to the
 * screen edge when off-screen. UI only: gets the mission snapshot and a projector.
 */
const $ = (id) => document.getElementById(id);
const MARK_STATE = ['', 'done', 'need'];
const MAX_MARKS = 3;

export class ObjectiveView {
  /** onOpen(): the player tapped the tracker (opens the journal) */
  constructor({ onOpen } = {}) {
    this.box = $('objective');
    this.layer = $('markers');
    this.key = '';
    this.marks = [];
    this.track = null;          // route name whose markers show on screen (null: the nearest few)
    this.clueCount = 0;
    this.newClue = 0;           // seconds the "new clue" line stays up
    this.box.addEventListener('click', () => onOpen?.());
  }

  clear() { this.box.innerHTML = ''; this.layer.innerHTML = ''; this.marks = []; this.key = ''; }

  /** Show only this route's markers (null: nearest ones from every route). */
  setTrack(name) { this.track = name; this.key = ''; }

  /**
   * Small tracker: the act and one line (a warning, the tracked way, or how many ways there are).
   * The detail lives in the journal. ms: mission snapshot; project(x,y,z) -> {x,y,behind}; me: {x,z,fy}
   */
  update(ms, project, me, dt = 0, extra = []) {
    if (!ms) return this.clear();
    const routes = ms.r || [], clues = (ms.cl || []).length;
    if (clues > this.clueCount) this.newClue = 6;
    this.clueCount = clues;
    this.newClue = Math.max(0, this.newClue - dt);
    const tracked = routes.find((r) => r[0] === this.track);
    // Not following a way yet: show the one you've done most of, or else the closest one, as a
    // plain instruction, so there is always something clear to do.
    const best = tracked || this.#suggest(routes, ms.tg || [], me);
    const other = !tracked && routes.length > 1 ? ' · tap for help and other ways' : ' · tap for help';
    const line = ms.warn ? `⚠ ${ms.warn}`
      : this.newClue > 0 ? '📜 New clue found. Tap to read'
      : best ? `▶ ${best[1]}${other}` : ms.text;
    const pct = best ? best[2] : 0;
    const key = `${ms.m}|${line}|${Math.round(pct * 20)}`;
    if (key !== this.key) {
      this.key = key;
      const head = ms.mi ? `ACT ${ms.mi}/${ms.mn || 3} · ${ms.m}` : ms.m;
      this.box.innerHTML = `<div class="mt">${esc(head)} <span class="more">▾</span></div>`
        + `<div class="st${ms.warn ? ' warn' : ''}">${esc(line)}</div>`
        + (best ? `<div class="pb"><i style="width:${Math.round(pct * 100)}%"></i></div>` : '');
    }
    this.#markers([...extra, ...this.#pick(ms.tg || [], me, best?.[0])], project, me);
  }

  #suggest(routes, targets, me) {
    const ahead = routes.reduce((a, r) => (r[2] > (a?.[2] ?? 0) ? r : a), null);
    if (ahead) return ahead;
    const far = (name) => Math.min(Infinity, ...targets.filter((t) => String(t[2]).startsWith(`${name}:`)).map((t) => Math.hypot(t[0] - me.x, t[1] - me.z)));
    return routes.reduce((a, r) => (!a || far(r[0]) < far(a[0]) ? r : a), null);
  }

  /** Markers on screen: the tracked way's, or the closest few still to do (all of them are on the map). */
  #pick(targets, me, shown) {
    if (this.track) {
      const mine = targets.filter((t) => String(t[2]).startsWith(`${this.track}:`));
      if (mine.length) return mine;
    }
    const far = (t) => Math.hypot(t[0] - me.x, t[1] - me.z);
    const todo = targets.filter((t) => t[3] !== 1).sort((a, b) => far(a) - far(b));
    // The way the mission line is telling you to do: all its markers (up to 4), then the closest others.
    const way = (t) => String(t[2]).split(':')[0];
    const mine = shown ? todo.filter((t) => way(t) === shown).slice(0, 3) : [];
    // ...plus the closest marker of every other way, so each way always has something to walk to.
    const others = [];
    for (const t of todo) if (way(t) !== shown && !others.some((o) => way(o) === way(t))) others.push(t);
    return [...mine, ...others];
  }

  #markers(targets, project, me) {
    while (this.marks.length < targets.length) {
      const el = document.createElement('div');
      el.className = 'marker';
      el.innerHTML = '<b>!</b><span></span>';
      this.layer.append(el);
      this.marks.push(el);
    }
    this.marks.forEach((el, i) => {
      const tg = targets[i];
      el.hidden = !tg;
      if (!tg) return;
      const [x, z, label, state, fy = 0] = tg;
      const s = project(x, fy + 1.6, z);
      const W = innerWidth, H = innerHeight, m = 40;
      let sx = s.x, sy = s.y;
      if (s.behind) { sx = W - sx; sy = H - m; }
      sx = Math.max(m, Math.min(W - m, sx));
      sy = Math.max(m + 60, Math.min(H - m, sy));
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.className = `marker ${MARK_STATE[state] || ''}`;
      const d = Math.round(Math.hypot(x - me.x, z - me.z));
      const updown = fy - (me.fy ?? 0) > 1.5 ? ' ↑' : (me.fy ?? 0) - fy > 1.5 ? ' ↓' : '';
      el.lastChild.textContent = `${label} · ${d}m${updown}`;
    });
  }
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
