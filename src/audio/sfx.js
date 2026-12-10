/**
 * Sound effects made in code (no audio files to download): gunshots, explosions, zombie groans,
 * pickup blips, mission chimes. One shared AudioContext, also used by voice chat (iOS allows few).
 * Sounds from far away are quieter.
 */
export class Sfx {
  constructor() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this.noise = this.#noiseBuffer();
    this.listener = { x: 0, z: 0 };
    this.lastGroan = 0;
  }

  unlock() { this.ctx.resume?.().catch(() => {}); }
  setListener(x, z) { this.listener.x = x; this.listener.z = z; }

  /** Volume from distance: full within 4 m, silent past 60 m. */
  #vol(at) {
    if (!at) return 1;
    const d = Math.hypot(at[0] - this.listener.x, at[at.length - 1] - this.listener.z);
    return Math.max(0, 1 - Math.max(0, d - 4) / 56);
  }

  #noiseBuffer() {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  #env(gain, t, peak, decay) {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  }

  #burst(freq, q, peak, decay, at, type = 'lowpass') {
    const v = this.#vol(at) * peak;
    if (v < 0.01 || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    this.#env(g, t, v, decay);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + decay + 0.05);
  }

  #tone(freqs, type, peak, dur, at, slide = 0) {
    const v = this.#vol(at) * peak;
    if (v < 0.01 || this.ctx.state !== 'running') return;
    let t = this.ctx.currentTime;
    for (const fq of freqs) {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(fq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, fq * slide), t + dur);
      const g = this.ctx.createGain();
      this.#env(g, t, v, dur);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.05);
      t += dur * 0.6;
    }
  }

  shot(at, weapon) { this.#burst(weapon === 'pistol' ? 2600 : 1800, 0.7, 0.7, weapon === 'pistol' ? 0.12 : 0.18, at); this.#tone([140], 'square', 0.25, 0.06, at, 0.4); }
  boom(at) { this.#burst(380, 0.5, 1.4, 1.3, at); this.#tone([70], 'sine', 0.9, 0.9, at, 0.3); }
  hit() { this.#tone([1300], 'square', 0.12, 0.04); }
  headshot() { this.#tone([1700, 2300], 'square', 0.15, 0.05); }
  hurt() { this.#burst(600, 1, 0.5, 0.15); }
  pickup() { this.#tone([520, 780], 'triangle', 0.35, 0.08); }
  throwIt() { this.#burst(900, 2, 0.35, 0.2, null, 'bandpass'); }
  chime() { this.#tone([523, 659, 784, 1046], 'triangle', 0.35, 0.22); }
  fail() { this.#tone([392, 330, 262], 'sawtooth', 0.2, 0.25); }
  door() { this.#tone([180, 140], 'square', 0.18, 0.08); this.#burst(500, 1, 0.25, 0.12); }
  bash(at) { this.#burst(250, 0.8, 0.8, 0.25, at); this.#tone([90], 'sine', 0.4, 0.15, at, 0.6); }
  radio() { this.#burst(2200, 3, 0.25, 0.35, null, 'bandpass'); this.#tone([880, 660], 'sine', 0.12, 0.06); }
  boing() { this.#tone([220], 'sine', 0.5, 0.35, null, 3); }

  /** A wobbly zombie moan; rate-limited so the horde doesn't drown out voice chat. */
  groan(at) {
    const now = performance.now();
    if (now - this.lastGroan < 700) return;
    this.lastGroan = now;
    const v = this.#vol(at) * 0.35;
    if (v < 0.02 || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, dur = 0.9 + Math.random() * 0.6;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    const base = 70 + Math.random() * 50;
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * 1.4, t + dur * 0.4);
    o.frequency.linearRampToValueAtTime(base * 0.8, t + dur);
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 5 + Math.random() * 4;
    const lfoG = this.ctx.createGain();
    lfoG.gain.value = 10;
    lfo.connect(lfoG).connect(o.frequency);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.15);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.master);
    o.start(t); lfo.start(t);
    o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  }
}
