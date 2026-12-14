import { clamp } from './physics.js';

export const defaults = Object.freeze({ background: '#d8d2c7', light: '#fff4de', intensity: 1 });
export const storageKey = 'entre-paginas:appearance';

export function backgroundTextColors(background) {
  const luminance = color => {
    const channels = color.slice(1).match(/../g).map(hex => {
      const value = parseInt(hex, 16) / 255;
      return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    });
    return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  };
  const bg = luminance(background);
  const contrast = color => { const fg = luminance(color); return (Math.max(bg, fg) + .05) / (Math.min(bg, fg) + .05); };
  const light = contrast('#ffffff') > contrast('#000000');
  const fallback = light ? '#ffffff' : '#000000';
  const accessible = color => contrast(color) >= 4.5 ? color : fallback;
  return {
    ink: accessible(light ? '#f5f0e7' : '#293c33'),
    muted: accessible(light ? '#bfc9bf' : '#657065'),
    danger: accessible(light ? '#f0b7a3' : '#75463e'),
  };
}

export function sanitizePreferences(value) {
  const color = (v, fallback) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v : fallback;
  return {
    background: color(value?.background, defaults.background),
    light: color(value?.light, defaults.light),
    intensity: typeof value?.intensity === 'number' && Number.isFinite(value.intensity) ? clamp(value.intensity, .25, 2) : defaults.intensity,
  };
}

export function readPreferences(storage) {
  try { return sanitizePreferences(JSON.parse(storage.getItem(storageKey))); }
  catch { return { ...defaults }; }
}

export function limitView(yaw, tilt) {
  return { yaw: clamp(yaw, -1.15, 1.15), tilt: clamp(tilt, .08, 1.12) };
}

export const defaultView = Object.freeze({ yaw: 0, tilt: .366 });
