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
    const key = `${ms.m}|${ms.s}|${ms.text}|${Math.round(ms.p * 100)}|${ms.warn}`;
    if (key !== this.key) {
      this.key = key;
      const head = ms.mi ? `CHAPTER ${ms.mi}/${ms.mn || 3} · ${ms.m} · STEP ${ms.s}/${ms.n}` : ms.m;
      this.box.innerHTML = `<div class="mt">${esc(head)}</div><div class="st">${esc(ms.text)}</div>`
        + (ms.warn ? `<div class="warn">⚠ ${esc(ms.warn)}</div>` : ms.hint ? `<div class="warn" style="color:#bbb">${esc(ms.hint)}</div>` : '')
        + `<div class="pb"><i style="width:${Math.round(ms.p * 100)}%"></i></div>`;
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
