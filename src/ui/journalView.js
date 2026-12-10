/**
 * Mission journal: the full detail behind the small tracker, opened by tapping it (or J).
 * Sections fold open on tap: the goal, each way to finish the act, and every clue found.
 * UI only: renders the mission snapshot it is given and reports which route to track.
 */
const $ = (id) => document.getElementById(id);

export class JournalView {
  /** onClose(): user closed it; onTrack(routeName|null): show only this route's markers on screen */
  constructor({ onClose, onTrack }) {
    this.root = $('journal');
    this.body = $('journal-body');
    this.open = false;
    this.tracked = null;
    this.key = '';
    this.unfolded = new Set(['goal']);     // remembered across re-renders
    $('journal-close').addEventListener('click', () => onClose());
    this.body.addEventListener('click', (e) => {
      const t = e.target.closest('[data-track]');
      if (!t) return;
      e.preventDefault();
      const name = t.dataset.track || null;
      this.tracked = this.tracked === name ? null : name;
      onTrack(this.tracked);
      this.key = '';
    });
    this.body.addEventListener('toggle', (e) => {
      const id = e.target.dataset?.sec;
      if (!id) return;
      if (e.target.open) this.unfolded.add(id); else this.unfolded.delete(id);
    }, true);
  }

  show(on) { this.open = on; this.root.hidden = !on; if (on) this.key = ''; }

  /** Re-render only when something changed (keeps folds and scroll steady). */
  update(ms) {
    if (!this.open || !ms) return;
    const routes = ms.r || [], clues = ms.cl || [];
    const key = JSON.stringify([ms.m, ms.text, ms.warn, ms.hint, routes, clues.length, this.tracked]);
    if (key === this.key) return;
    this.key = key;
    const sec = (id, title, inner) =>
      `<details data-sec="${id}"${this.unfolded.has(id) ? ' open' : ''}><summary>${title}</summary><div class="sec">${inner}</div></details>`;
    const head = ms.mi ? `ACT ${ms.mi}/${ms.mn || 3} · ${esc(ms.m)}` : esc(ms.m);
    let html = `<div class="j-act">${head}</div>`;
    html += sec('goal', '🎯 Goal', `<p>${esc(ms.text)}</p>`
      + (ms.warn ? `<p class="warn">⚠ ${esc(ms.warn)}</p>` : '') + (ms.hint ? `<p class="hint">${esc(ms.hint)}</p>` : ''));
    if (routes.length) {
      const ways = routes.map((r) => {
        const [name, step, pct, n, total, how] = r;
        const on = this.tracked === name;
        return sec(`r:${name}`, `<b>${esc(name)}</b> <span class="j-pct">${n}/${total} · ${Math.round(pct * 100)}%</span>`,
          `<p>Now: ${esc(step)}</p>${how ? `<p class="hint">💡 How: ${esc(how)}</p>` : ''}<div class="pb"><i style="width:${Math.round(pct * 100)}%"></i></div>`
          + `<button class="j-track${on ? ' on' : ''}" data-track="${on ? '' : esc(name)}">${on ? '✓ Showing on screen (tap to show all)' : '📍 Show only this way on screen'}</button>`);
      }).join('');
      html += `<div class="j-sub">${routes.length > 1 ? 'Ways to do it (any one finishes the act)' : 'Your way'}</div>${ways}`;
    }
    html += sec('clues', `📜 Clues (${clues.length})`, clues.length
      ? clues.map((c) => `<p class="j-clue">${esc(c)}</p>`).join('')
      : '<p class="hint">Nothing found yet. Search the marked places.</p>');
    this.body.innerHTML = html;
  }
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
