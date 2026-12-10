/**
 * Online room over WebRTC using PeerJS (its free public server only introduces peers;
 * game data then flows directly between browsers). Star topology: everyone connects to the host.
 *
 * Events: 'message' (fromId, msg), 'join' (id), 'leave' (id), 'error' (text), 'closed'.
 */
import { Emitter } from '../core/emitter.js';
import { CFG } from '../config.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const PEER_OPTS = { debug: 1, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }] } };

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

  static async join(code) {
    code = code.trim().toUpperCase();
    const peer = await openPeer();
    const room = new Room(peer, false, code);
    room.#watchPeer();
    await new Promise((resolve, reject) => {
      const conn = peer.connect(CFG.ROOM_PREFIX + code, { reliable: true, serialization: 'json' });
      const timer = setTimeout(() => reject(new Error('Room not found or not reachable.')), 12000);
      const onErr = (err) => { if (err?.type === 'peer-unavailable') { clearTimeout(timer); reject(new Error('Room not found. Check the code.')); } };
      peer.on('error', onErr);
      conn.on('open', () => {
        clearTimeout(timer);
        peer.off('error', onErr);
        room.hostConn = conn;
        conn.on('data', (msg) => room.emit('message', conn.peer, msg));
        conn.on('close', () => room.emit('closed'));
        resolve();
      });
    });
    return room;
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
    this.peer.on('disconnected', () => { try { this.peer.reconnect(); } catch { /* ignore */ } });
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

  close() {
    try { this.peer.destroy(); } catch { /* ignore */ }
  }
}

function openPeer(id) {
  return new Promise((resolve, reject) => {
    if (typeof Peer === 'undefined') { reject(new Error('Networking library failed to load.')); return; }
    const peer = id ? new Peer(id, PEER_OPTS) : new Peer(PEER_OPTS);
    const timer = setTimeout(() => reject(new Error('Could not reach the matchmaking server. Check your internet.')), 12000);
    peer.once('open', () => { clearTimeout(timer); resolve(peer); });
    peer.once('error', (err) => { clearTimeout(timer); reject(err); });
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
