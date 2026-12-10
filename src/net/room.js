/**
 * Online room over WebRTC using PeerJS (its free public server only introduces peers;
 * game data then flows directly between browsers). Star topology: everyone connects to the host.
 *
 * Events: 'message' (fromId, msg), 'join' (id), 'leave' (id), 'error' (text), 'closed'.
 */
import { Emitter } from '../core/emitter.js';
import { CFG } from '../config.js';
import { iceServers, hasRelay } from './iceServers.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const JOIN_TRY_MS = 9000;          // one connection attempt
const JOIN_TOTAL_MS = 45000;       // keep trying this long (the host may be switching apps)
const JOIN_MISSING_MS = 25000;     // …but give up sooner when the room isn't registered at all

export class Room extends Emitter {
  constructor(peer, isHost, code) {
    super();
    this.peer = peer;
    this.isHost = isHost;
    this.code = code;
    this.conns = new Map();        // peerId -> DataConnection
    this.hostConn = null;
    // Voice calls can arrive before the voice system is ready: keep them until someone listens.
    this.pendingCalls = [];
    this.callHandler = null;
    peer.on('call', (call) => (this.callHandler ? this.callHandler(call) : this.pendingCalls.push(call)));
  }

  /** Receive incoming voice calls (including any that arrived earlier). */
  onCall(handler) {
    this.callHandler = handler;
    for (const c of this.pendingCalls.splice(0)) handler(c);
  }

  get myId() { return this.peer.id; }

  /** Create a room. Retries with a new code if the code is taken. */
  static async host(tries = 3) {
    for (let i = 0; i < tries; i++) {
      const code = newCode();
      try {
        const peer = await openPeer(CFG.ROOM_PREFIX + code);
        const room = new Room(peer, true, code);
        peer.on('connection', (conn) => room.#accept(conn));
        room.#watchPeer();
        return room;
      } catch (e) {
        if (e?.type !== 'unavailable-id') throw e;
      }
    }
    throw new Error('Could not create a room. Try again.');
  }

  /**
   * Join a room. Keeps retrying for a while: the host's phone may be in the background (sharing the
   * invite on WhatsApp), which pauses the game until they come back. onStatus(text) reports progress.
   */
  static async join(code, onStatus = () => {}) {
    code = code.trim().toUpperCase();
    const peer = await openPeer();
    const room = new Room(peer, false, code);
    room.#watchPeer();
    const start = performance.now();
    let missing = 0, unreachable = 0;
    // A room that exists but can't be reached never gets "peer-unavailable"; one that doesn't exist does.
    room.missingAt = -1;
    const onMissing = (err) => { if (err?.type === 'peer-unavailable') room.missingAt = performance.now(); };
    peer.on('error', onMissing);
    for (;;) {
      const r = await room.#tryConnect(code);
      if (r === 'ok') { peer.off('error', onMissing); return room; }
      if (r === 'missing') missing++; else unreachable++;
      const seenMissing = room.missingAt > 0;
      const left = (seenMissing ? JOIN_MISSING_MS : JOIN_TOTAL_MS) - (performance.now() - start);
      if (left <= 0) break;
      onStatus(seenMissing
        ? `Looking for room ${code}… (is the host's game open on screen?)`
        : `Connecting to the host… (${Math.ceil(left / 1000)}s)`);
      await new Promise((res) => setTimeout(res, r === 'missing' ? 2500 : 500));
    }
    room.close();
    if (missing) throw new Error(`Room ${code} not found. Check the code, and ask the host to keep the game open.`);
    throw new Error(hasRelay()
      ? 'Could not reach the host. Ask them to keep the game open on screen and try again.'
      : 'Could not reach the host\'s phone. Your networks block direct connections: try both on the same Wi-Fi (a relay server fixes this).');
  }

  /** One attempt: 'ok', 'missing' (no such room on the server) or 'unreachable' (found, no route). */
  #tryConnect(code) {
    return new Promise((resolve) => {
      const began = performance.now();
      const conn = this.peer.connect(CFG.ROOM_PREFIX + code, { reliable: true, serialization: 'json' });
      const done = (r) => { clearTimeout(timer); clearInterval(poll); if (r !== 'ok') { try { conn.close(); } catch { /* ignore */ } } resolve(r); };
      const timer = setTimeout(() => done(this.missingAt >= began ? 'missing' : 'unreachable'), JOIN_TRY_MS);
      const poll = setInterval(() => { if (this.missingAt >= began) done('missing'); }, 200);
      conn.on('open', () => {
        this.hostConn = conn;
        conn.on('data', (msg) => this.emit('message', conn.peer, msg));
        conn.on('close', () => this.emit('closed'));
        done('ok');
      });
    });
  }

  #accept(conn) {
    conn.on('open', () => {
      this.conns.set(conn.peer, conn);
      this.emit('join', conn.peer);
    });
    conn.on('data', (msg) => this.emit('message', conn.peer, msg));
    const gone = () => { if (this.conns.delete(conn.peer)) this.emit('leave', conn.peer); };
    conn.on('close', gone);
    conn.on('error', gone);
  }

  #watchPeer() {
    const again = () => { if (this.peer.disconnected && !this.peer.destroyed) { try { this.peer.reconnect(); } catch { /* ignore */ } } };
    this.peer.on('disconnected', again);
    // Phones drop the connection to the matchmaking server while the browser is in the background:
    // re-register the room as soon as the game is back on screen.
    this.onVisible = () => { if (!document.hidden) again(); };
    document.addEventListener('visibilitychange', this.onVisible);
    this.peer.on('error', (err) => {
      if (err?.type === 'peer-unavailable') return;          // handled where relevant
      this.emit('error', friendlyError(err));
    });
  }

  send(peerId, msg) {
    const c = this.conns.get(peerId);
    if (c?.open) c.send(msg);
  }

  broadcast(msg, exceptId) {
    for (const [id, c] of this.conns) if (id !== exceptId && c.open) c.send(msg);
  }

  sendToHost(msg) {
    if (this.hostConn?.open) this.hostConn.send(msg);
  }

  kick(peerId) {
    this.conns.get(peerId)?.close();
  }

  /** Forget a peer that went silent (its connection may never report closing). */
  drop(peerId) {
    const c = this.conns.get(peerId);
    try { c?.close(); } catch { /* ignore */ }
    if (this.conns.delete(peerId)) this.emit('leave', peerId);
  }

  close() {
    if (this.onVisible) document.removeEventListener('visibilitychange', this.onVisible);
    this.conns?.clear();
    try { this.peer.destroy(); } catch { /* ignore */ }
  }
}

async function openPeer(id) {
  const opts = { debug: 1, config: { iceServers: await iceServers() } };
  // ?relay=1 forces every connection through the relay (to test "different networks" from one PC).
  if (new URLSearchParams(location.search).has('relay')) opts.config.iceTransportPolicy = 'relay';
  return new Promise((resolve, reject) => {
    if (typeof Peer === 'undefined') { reject(new Error('Networking library failed to load.')); return; }
    const peer = id ? new Peer(id, opts) : new Peer(opts);
    const fail = (err) => { clearTimeout(timer); try { peer.destroy(); } catch { /* ignore */ } reject(err); };
    const timer = setTimeout(() => fail(new Error('Could not reach the matchmaking server. Check your internet.')), 12000);
    peer.once('open', () => { clearTimeout(timer); resolve(peer); });
    peer.once('error', fail);
  });
}

function friendlyError(err) {
  const map = {
    network: 'Lost connection to the matchmaking server.',
    'server-error': 'Matchmaking server error. Try again.',
    'browser-incompatible': 'This browser does not support online play.',
  };
  return map[err?.type] || err?.message || String(err);
}
