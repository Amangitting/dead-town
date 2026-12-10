/** Minimal event emitter. */
export class Emitter {
  #h = new Map();
  on(type, fn) {
    if (!this.#h.has(type)) this.#h.set(type, new Set());
    this.#h.get(type).add(fn);
    return () => this.#h.get(type)?.delete(fn);
  }
  emit(type, ...args) {
    for (const fn of this.#h.get(type) || []) {
      try { fn(...args); } catch (e) { console.error(`[${type}]`, e); }
    }
  }
}
