/** Detects phones/tablets and picks a graphics profile. `?touch=1` / `?touch=0` override. */
const params = new URLSearchParams(location.search);
const forced = params.get('touch');

export const IS_TOUCH = forced != null ? forced === '1' : matchMedia('(pointer: coarse)').matches;
export const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Graphics settings. Phones: no shadows, a frame-rate cap (the biggest saver of heat and battery)
 * and a sharpness level picked with the Graphics setting. renderScale = pixels drawn per CSS pixel. */
export const QUALITY = IS_TOUCH
  ? { antialias: false, shadows: false, renderScale: 1.5, fpsCap: 30, lampLights: 2, fogFar: 85, camFar: 160, maxZombies: 26, realChars: false }
  : { antialias: true, shadows: true, renderScale: 1, fpsCap: 0, lampLights: 4, fogFar: 110, camFar: 400, maxZombies: 40, realChars: true };

const DPR = Math.min(window.devicePixelRatio || 1, 3);

/** Phone presets. density: wanted sharpness (never more than the screen really has). real: realistic people. */
export const GFX = {
  battery: { label: '🔋 Battery saver', hint: 'Coolest and longest battery. A bit softer picture.', fps: 30, density: 1, lamps: 1, real: false },
  balanced: { label: '⚖ Balanced', hint: 'Sharp picture, 30 frames a second. Good for most phones.', fps: 30, density: 1.5, lamps: 2, real: false },
  sharp: { label: '✨ Sharp', hint: 'Sharpest and smoothest. Phone gets warmer, battery drains faster.', fps: 60, density: 2, lamps: 4, real: true },
};

/** Apply a phone preset (saved for next time). Desktop keeps its own settings. */
export function applyGfx(name) {
  const p = GFX[name] || GFX.balanced;
  localStorage.setItem('deadtown-gfx', GFX[name] ? name : 'balanced');
  if (!IS_TOUCH) return;
  Object.assign(QUALITY, { renderScale: Math.min(DPR, p.density), fpsCap: p.fps, lampLights: p.lamps, realChars: p.real });
}
export const savedGfx = () => localStorage.getItem('deadtown-gfx') || 'balanced';
applyGfx(savedGfx());

if (params.get('scale')) QUALITY.renderScale = Number(params.get('scale'));
