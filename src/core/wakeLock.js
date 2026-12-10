/**
 * Keep the phone screen on while in a room: a sleeping host phone pauses the game and nobody can join.
 * The browser drops the lock when the page is hidden, so it is taken again on return.
 */
let lock = null;
let wanted = false;

async function take() {
  if (!wanted || document.hidden || lock || !navigator.wakeLock) return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
  } catch { /* battery saver or unsupported: fine */ }
}

export function keepAwake() {
  if (wanted) return;
  wanted = true;
  document.addEventListener('visibilitychange', take);
  take();
}
