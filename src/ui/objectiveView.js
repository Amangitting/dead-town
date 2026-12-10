/**
 * Mission tracker (top centre) and on-screen markers that point to objectives, clamped to the
 * screen edge when off-screen. UI only: gets the mission snapshot and a projector.
 */
const $ = (id) => document.getElementById(id);
const MARK_STATE = ['', 'done', 'need'];

export class ObjectiveView {
  constructor() {
    this.box = $('objective');
    this.layer = $('markers');
    this.key = '';
    this.marks = [];
  }

  clear() { this.box.innerHTML = ''; this.layer.innerHTML = ''; this.marks = []; this.key = ''; }

  /** ms: mission snapshot; project(x, y, z) -> {x, y, behind}; me: {x, z} */
  update(ms, project, me) {
    if (!ms) return this.clear();
    const routes = ms.r || [];
    const key = `${ms.m}|${ms.text}|${ms.warn}|${ms.hint}|${(ms.cl || []).length}|${routes.map((r) => `${r[0]}${r[1]}${Math.round(r[2] * 20)}`).join()}`;
    if (key !== this.key) {
      this.key = key;
      const head = ms.mi ? `ACT ${ms.mi}/${ms.mn || 3} · ${ms.m}` : ms.m;
      // One goal, then every way to reach it ("choose your way"), each with its own progress.
      const ways = routes.map((r) => `<div class="rt"><b>${esc(r[0])}</b> <span>${esc(r[1])}</span><em>${r[3]}/${r[4]}</em>`
        + `<div class="pb"><i style="width:${Math.round(r[2] * 100)}%"></i></div></div>`).join('');
      const last = (ms.cl || []).slice(-1)[0];
      this.box.innerHTML = `<div class="mt">${esc(head)}</div><div class="st">${esc(ms.text)}</div>`
        + (routes.length > 1 ? '<div class="or">Choose your way:</div>' : '') + ways
        + (ms.warn ? `<div class="warn">⚠ ${esc(ms.warn)}</div>` : ms.hint ? `<div class="warn" style="color:#bbb">${esc(ms.hint)}</div>` : '')
        + (last ? `<div class="clue">📜 ${esc(last)}</div>` : '');
    }
    this.#markers(ms.tg || [], project, me);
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
