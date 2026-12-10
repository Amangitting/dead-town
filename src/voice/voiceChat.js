/**
 * Live voice between all players (each pair has its own WebRTC audio call, so 4 players = 6 calls).
 * Voices get quieter with distance and pan left/right by direction (proximity chat).
 * Works without a microphone: you still hear everyone.
 *
 * Call speaking() each frame for the talking indicators.
 */
import { CFG } from '../config.js';

const V = CFG.VOICE;

export class VoiceChat {
  /** room: a Room (for its peer and its buffered incoming calls). */
  constructor(room, { useMic = true, fakeMic = false, ctx = null } = {}) {
    this.sharedCtx = ctx;
    this.room = room;
    this.peer = room.peer;
    this.useMic = useMic;
    this.fakeMic = fakeMic;
    this.ctx = null;
    this.calls = new Map();       // peerId -> { call, gain, pan, analyser, el }
    this.muted = false;
    this.mode = 'open';           // open | ptt
    this.pttHeld = false;
    this.micState = 'off';        // off | live | denied | none
    this.buf = new Float32Array(512);
  }

  /** Must be called from a click (browsers only start audio after a user gesture). */
  async init() {
    this.ctx = this.sharedCtx || new AudioContext();
    await this.ctx.resume().catch(() => {});
    this.outStream = await this.#localStream();
    this.localAnalyser = this.ctx.createAnalyser();
    this.localAnalyser.fftSize = 512;
    this.ctx.createMediaStreamSource(this.outStream).connect(this.localAnalyser);
    this.room.onCall((call) => {
      this.drop(call.peer);              // replace any half-open call with the same player
      call.answer(this.outStream);
      this.#wire(call);
    });
    this.#applyTransmit();
  }

  async #localStream() {
    if (this.fakeMic) {
      // Test tone instead of a microphone, so voice can be checked without hardware.
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      g.gain.value = 0.15;
      osc.frequency.value = 330 + Math.random() * 200;
      const dest = this.ctx.createMediaStreamDestination();
      osc.connect(g).connect(dest);
      osc.start();
      this.micState = 'live';
      return dest.stream;
    }
    if (this.useMic && navigator.mediaDevices?.getUserMedia) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        this.micState = 'live';
        return s;
      } catch {
        this.micState = 'denied';
      }
    } else {
      this.micState = 'none';
    }
    return this.ctx.createMediaStreamDestination().stream;   // silent: lets us still receive audio
  }

  /** Call every listed player we are not yet talking to (the lower id places the call). */
  connectTo(ids) {
    if (!this.ctx) return;
    // Calls that never delivered audio within 8 s are dropped so they can be placed again.
    for (const [id, e] of this.calls) if (!e.el && performance.now() - e.since > 8000) this.drop(id);
    for (const id of ids) {
      if (id === this.peer.id || this.calls.has(id)) continue;
      if (this.peer.id < id) this.#wire(this.peer.call(id, this.outStream));
    }
    for (const id of [...this.calls.keys()]) if (!ids.includes(id)) this.drop(id);
  }

  #wire(call) {
    const entry = { call, gain: null, pan: null, analyser: null, el: null, since: performance.now() };
    this.calls.set(call.peer, entry);
    call.on('stream', (remote) => {
      if (entry.el) return;
      // Chrome only plays a remote WebRTC stream through Web Audio if it is also attached to a media element.
      const el = new Audio();
      el.muted = true;
      el.srcObject = remote;
      el.play().catch(() => {});
      const src = this.ctx.createMediaStreamSource(remote);
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 512;
      const gain = this.ctx.createGain();
      const pan = this.ctx.createStereoPanner();
      src.connect(analyser);
      src.connect(gain).connect(pan).connect(this.ctx.destination);
      Object.assign(entry, { el, src, gain, pan, analyser });
    });
    const gone = () => { if (this.calls.get(call.peer) === entry) this.drop(call.peer); };
    call.on('close', gone);
    call.on('error', gone);
  }

  drop(id) {
    const e = this.calls.get(id);
    if (!e) return;
    this.calls.delete(id);
    try { e.call.close(); } catch { /* ignore */ }
    for (const node of [e.src, e.analyser, e.gain, e.pan]) node?.disconnect();
    if (e.el) { e.el.pause(); e.el.srcObject = null; }
  }

  // ---- talking controls ---------------------------------------------------------
  toggleMute() { this.muted = !this.muted; this.#applyTransmit(); }
  setMode(mode) { this.mode = mode; this.#applyTransmit(); }
  setPtt(held) { if (this.pttHeld !== held) { this.pttHeld = held; this.#applyTransmit(); } }
  get transmitting() { return !this.muted && (this.mode === 'open' || this.pttHeld); }

  #applyTransmit() {
    for (const t of this.outStream?.getAudioTracks() || []) t.enabled = this.transmitting;
  }

  // ---- per frame ----------------------------------------------------------------
  /** listener: { x, z, yaw } ; positions: Map peerId -> { x, z } */
  updateSpatial(listener, positions) {
    if (!this.ctx) return;
    const rx = Math.cos(listener.yaw), rz = -Math.sin(listener.yaw);        // right
    for (const [id, e] of this.calls) {
      if (!e.gain) continue;
      const p = positions.get(id);
      if (!p) { e.gain.gain.value = 0.6; e.pan.pan.value = 0; continue; }
      const dx = p.x - listener.x, dz = p.z - listener.z, d = Math.hypot(dx, dz);
      const k = d <= V.fullDist ? 1 : Math.max(V.minGain, 1 - (d - V.fullDist) / (V.fadeDist - V.fullDist));
      e.gain.gain.setTargetAtTime(k, this.ctx.currentTime, 0.1);
      const side = d > 0.5 ? (dx * rx + dz * rz) / d : 0;
      e.pan.pan.setTargetAtTime(side * 0.7, this.ctx.currentTime, 0.1);
    }
  }

  /** Map peerId -> true when that player is talking right now ('self' for this player). */
  speaking() {
    const out = new Map();
    if (this.localAnalyser) out.set('self', this.transmitting && this.#level(this.localAnalyser) > V.speakThreshold);
    for (const [id, e] of this.calls) if (e.analyser) out.set(id, this.#level(e.analyser) > V.speakThreshold);
    return out;
  }

  #level(an) {
    an.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    return Math.sqrt(s / this.buf.length);
  }

  close() {
    for (const id of [...this.calls.keys()]) this.drop(id);
    for (const t of this.outStream?.getTracks() || []) t.stop();
    this.ctx?.close();
  }
}
