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

  /** watching: teammate name or null. Pass null to hide. */
  update(watching) {
    const on = watching !== null;
    this.root.hidden = !on;
    if (!on) return;
    const key = watching || '-';
    if (key === this.key) return;
    this.key = key;
    this.text.textContent = watching
      ? `Watching ${watching}. You come back when your team finishes the next objective.`
      : 'Your whole team is down.';
  }
}
