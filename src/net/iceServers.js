/**
 * Which servers help two phones find a route to each other.
 * STUN (free, always on) works when at least one side has an open network. Mobile data and many
 * home routers block that, so a TURN relay is needed too: set CFG.TURN_CREDENTIALS_URL to a
 * Metered Open Relay credentials URL (free plan, no card, so it can never charge you) and the
 * game fetches short-lived relay credentials from it. Without it, the game still works on most Wi-Fi.
 */
import { CFG } from '../config.js';

const STUN = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

let cached = null;

/** Resolves to an iceServers list; never throws (falls back to STUN only). */
export async function iceServers() {
  if (cached) return cached;
  cached = CFG.TURN?.username ? [...STUN, { ...CFG.TURN }] : STUN;
  const url = CFG.TURN_CREDENTIALS_URL;
  if (!url) return cached;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    const res = await fetch(url, { signal: ctl.signal });
    clearTimeout(t);
    const list = await res.json();
    if (Array.isArray(list) && list.length) cached = [...cached, ...list];
  } catch { /* relay unavailable: STUN only */ }
  return cached;
}

export const hasRelay = () => !!(CFG.TURN?.username || CFG.TURN_CREDENTIALS_URL);
