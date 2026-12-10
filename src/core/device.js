/** Detects phones/tablets and picks a graphics profile. `?touch=1` / `?touch=0` override. */
const params = new URLSearchParams(location.search);
const forced = params.get('touch');

export const IS_TOUCH = forced != null ? forced === '1' : matchMedia('(pointer: coarse)').matches;
export const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Graphics settings: phones trade shadows and resolution for frame rate. */
export const QUALITY = IS_TOUCH
  ? { antialias: false, shadows: false, renderScale: 0.75, fogFar: 85, camFar: 160, maxZombies: 26 }
  : { antialias: true, shadows: true, renderScale: 1, fogFar: 110, camFar: 400, maxZombies: 40 };

if (params.get('scale')) QUALITY.renderScale = Number(params.get('scale'));
