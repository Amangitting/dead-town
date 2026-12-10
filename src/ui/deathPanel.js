/**
 * Shown while you are dead: who you are watching, when you come back, and a Leave match button.
 * UI only; leaving is done by the onLeave callback.
 */
const $ = (id) => document.getElementById(id);

export class DeathPanel {
  constructor(onLeave) {
    this.root = $('dead-panel');
    this.text = $('dead-text');
    this.key = '';
    $('dead-leave').onclick = () => onLeave?.();
  }

  /** The connection to the host is gone: keep this up with the Leave button. */
  lost(text) {
    this.isLost = true;
    this.root.hidden = false;
    this.text.textContent = text;
    this.key = 'lost';
  }

  /** watching: teammate name or null (null hides). info: { respawn: seconds, lives } */
  update(watching, info = {}) {
    if (this.isLost) return;
    const on = watching !== null;
    this.root.hidden = !on;
    if (!on) return;
    const key = `${watching || '-'}|${info.respawn || 0}|${info.lives ?? ''}`;
    if (key === this.key) return;
    this.key = key;
    const back = info.respawn > 0
      ? `Back in ${info.respawn}s (${info.lives} ${info.lives === 1 ? 'life' : 'lives'} left).`
      : 'Out of lives: you come back when your team finishes the next objective.';
    this.text.textContent = watching ? `${back} Watching ${watching}.` : back;
  }
}
