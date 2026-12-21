// lib/backdropColor.js — small WCAG colour helpers for the System page backdrop.
export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
export const rgbToHex = (rgb) => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');

/**
 * The system colour, nudged toward white (on dark) or black (on light) just
 * enough to reach `min` contrast against the page background, so very dark
 * or very light system colours still read as a graphic. Unchanged if it
 * already passes.
 */
export function readableTint(hex, bgHex, isDark, min = 3) {
  const c = hexToRgb(hex) || [37, 99, 235];
  const bg = hexToRgb(bgHex) || (isDark ? [13, 15, 19] : [232, 234, 237]);
  if (contrast(c, bg) >= min) return rgbToHex(c);
  const target = isDark ? [255, 255, 255] : [0, 0, 0];
  for (let t = 0.05; t <= 1; t += 0.05) {
    const m = mix(c, target, t);
    if (contrast(m, bg) >= min) return rgbToHex(m);
  }
  return rgbToHex(target);
}
