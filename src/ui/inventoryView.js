/**
 * The backpack screen: a grid of slots, tap one for Use / Drop. Pure UI: it shows the state it's
 * given and reports taps through callbacks; the InventoryController decides what happens.
 */
const $ = (id) => document.getElementById(id);

export class InventoryView {
  /** handlers: { onUse(type), onDrop(type, n), onClose() } */
  constructor(handlers) {
    this.h = handlers;
    this.root = $('bag');
    this.grid = $('bag-grid');
    this.detail = $('bag-detail');
    this.selected = null;
    this.lastKey = null;
    $('bag-close').addEventListener('click', () => this.h.onClose());
    this.grid.addEventListener('click', (e) => {
      const cell = e.target.closest('[data-type]');
      if (!cell) return;
      this.selected = cell.dataset.type;
      this.lastKey = null;
    });
    this.detail.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-do]');
      if (!b || !this.selected) return;
      if (b.dataset.do === 'use') this.h.onUse(this.selected);
      else this.h.onDrop(this.selected, b.dataset.do === 'dropall' ? 999 : 1);
    });
    // Taps on the backpack must not reach the game's touch controls underneath.
    for (const t of ['pointerdown', 'pointerup', 'pointermove']) this.root.addEventListener(t, (e) => e.stopPropagation());
  }

  get open() { return !this.root.hidden; }
  show(on) { this.root.hidden = !on; this.lastKey = null; }

  /** state: { list, slots, used } from InventoryController; hp for the heal hint. */
  render(state) {
    if (!this.open) return;
    if (this.selected && !state.list.some((x) => x.type === this.selected)) this.selected = null;
    const key = `${state.key}|${this.selected}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    $('bag-slots').textContent = `${state.used} / ${state.slots} slots`;
    const cells = state.list.map((x) => `<button class="bag-cell${x.type === this.selected ? ' sel' : ''}" data-type="${x.type}">
        <span class="bag-icon">${x.def.icon}</span><span class="bag-name">${x.def.name}</span>${x.count > 1 ? `<span class="bag-count">×${x.count}</span>` : ''}</button>`);
    for (let i = state.used; i < state.slots; i++) cells.push('<div class="bag-cell empty"></div>');
    this.grid.innerHTML = cells.join('') || '<p class="bag-empty">Empty. Pick things up with ✋.</p>';
    const x = state.list.find((it) => it.type === this.selected);
    if (!x) { this.detail.innerHTML = '<p>Tap an item.</p>'; return; }
    const usable = x.def.heal || x.def.boost || x.def.kind === 'box' || x.def.kind === 'throw';
    const verb = x.def.kind === 'box' ? 'Open' : x.def.kind === 'throw' ? 'Hold' : 'Use';
    const what = x.def.heal ? `Heals ${x.def.heal} HP (up to ${x.def.cap}) · ${x.def.time}s` : x.def.hint || (x.def.melee ? `Melee: ${x.def.melee} damage` : '');
    this.detail.innerHTML = `<b>${x.def.icon} ${x.def.name}${x.count > 1 ? ` ×${x.count}` : ''}</b><p>${what}${x.def.melee && x.def.hint ? ` · Melee ${x.def.melee}` : ''}</p>
      <div class="bag-btns">${usable ? `<button data-do="use">${verb}</button>` : ''}<button data-do="drop">Drop 1</button>${x.count > 1 ? '<button data-do="dropall">Drop all</button>' : ''}</div>`;
  }
}
