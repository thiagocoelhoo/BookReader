import { storage } from './storage.js';

export const epubDefaults = Object.freeze({ font: 'georgia', size: 28, lineHeight: 1.45, paragraphGap: 14, marginX: 88, marginY: 88, align: 'left' });
export const epubFonts = Object.freeze({ georgia: 'Georgia, serif', serif: '"Times New Roman", "Liberation Serif", serif', sans: 'Arial, "Liberation Sans", sans-serif', system: 'system-ui, sans-serif', mono: '"Courier New", monospace' });
const KEY = 'entre-paginas:epub-typography:v1';
export function sanitizeTypography(value) {
  const number = (key, min, max) => Number.isFinite(value?.[key]) ? Math.max(min, Math.min(max, value[key])) : epubDefaults[key];
  return { font: Object.hasOwn(epubFonts, value?.font) ? value.font : epubDefaults.font, size: number('size', 18, 48), lineHeight: number('lineHeight', 1.1, 2.2), paragraphGap: number('paragraphGap', 0, 48), marginX: number('marginX', 30, 180), marginY: number('marginY', 30, 180), align: ['left', 'center', 'right'].includes(value?.align) ? value.align : 'left' };
}
export function readTypography() {
  try { return sanitizeTypography(JSON.parse(storage.getItem(KEY))); } catch { return { ...epubDefaults }; }
}
export function saveTypography(value) { try { storage.setItem(KEY, JSON.stringify(value)); } catch { /* Keep session settings. */ } }
export function typographySuffix(value) {
  return JSON.stringify(value) === JSON.stringify(epubDefaults) ? '' : `:epub-layout:${Object.values(value).join(',')}`;
}
