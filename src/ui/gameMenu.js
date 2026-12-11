/**
 * In-game menu: a ☰ button that opens Resume / Leave game, with a second tap to confirm leaving.
 * UI only: it reports what was chosen through the callbacks it is given.
 */
const $ = (id) => document.getElementById(id);

export class GameMenu {
  /** onLeave(): leave the match. isHost(): true when leaving ends the game for everyone. onOpen(open) */
  constructor({ onLeave, isHost, onOpen }) {
    Object.assign(this, { onLeave, isHost, onOpen });
    this.root = $('game-menu');
    document.body.append(this.root);          // above every HUD layer and message
    $('menu-btn').onclick = () => this.show(true);
    $('menu-resume').onclick = () => this.show(false);
    $('menu-leave').onclick = () => this.#leave();
  }

  get open() { return !this.root.hidden; }

  show(on) {
    this.root.hidden = !on;
    this.confirming = false;
    $('menu-leave').textContent = '🚪 Leave game';
    $('menu-note').textContent = '';
    if (on) document.exitPointerLock?.();
    this.onOpen?.(on);
  }

  #leave() {
    if (this.confirming) { this.onLeave?.(); return; }
    this.confirming = true;
    $('menu-leave').textContent = '🚪 Yes, leave';
    $('menu-note').textContent = this.isHost?.()
      ? 'You are the host: leaving ends the game for everyone in your room.'
      : 'Your team keeps playing without you.';
  }
}
