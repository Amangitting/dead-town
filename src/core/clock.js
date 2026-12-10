/**
 * Fixed-step simulation clock driven by a Web Worker timer, so the host keeps simulating
 * even when its tab is in the background (requestAnimationFrame pauses there).
 */
export class FixedClock {
  constructor(hz, step) {
    this.dt = 1 / hz;
    this.step = step;
    this.acc = 0;
    this.last = performance.now();
    const src = `setInterval(() => postMessage(0), ${Math.floor(1000 / hz)});`;
    this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    this.worker.onmessage = () => this.#pump();
  }

  #pump() {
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

  stop() { this.worker.terminate(); }
}
