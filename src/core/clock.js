/**
 * Fixed-step simulation clock. Pumped before every drawn frame for smoothness, and also by a Web
 * Worker timer so the host keeps simulating when its tab is in the background (frames pause there).
 */
export class FixedClock {
  constructor(hz, step) {
    this.dt = 1 / hz;
    this.step = step;
    this.acc = 0;
    this.last = performance.now();
    const src = `setInterval(() => postMessage(0), ${Math.floor(1000 / hz)});`;
    this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    this.worker.onmessage = () => this.pump();
  }

  /** Run any ticks that are due. Called by the worker timer and right before each frame is drawn
   *  (so ticks land in step with the screen and movement doesn't stutter). */
  pump() {
    const now = performance.now();
    this.acc += Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    let n = 0;
    while (this.acc >= this.dt && n < 8) {
      this.step(this.dt);
      this.acc -= this.dt;
      n++;
    }
    if (n === 8) this.acc = 0;
  }

  /** How far we are between the last tick and the next (0..1): for smooth drawing between ticks. */
  get alpha() { return Math.min(1, (this.acc + (performance.now() - this.last) / 1000) / this.dt); }

  stop() { this.worker.terminate(); }
}
