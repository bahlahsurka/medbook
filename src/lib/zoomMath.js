// lib/zoomMath.js
//
// Geometry for the image viewer's own zoom (components/ZoomableImage.js).
// A view is { s, x, y }: the image is drawn at its normal, centred size,
// then translated by (x, y) and scaled by s around its centre. Points are
// measured relative to that centre. Pure functions, unit tested.

export const MIN_SCALE = 1;
export const MAX_SCALE = 5;
export const DOUBLE_TAP_SCALE = 2.5;

export const IDENTITY = Object.freeze({ s: 1, x: 0, y: 0 });

export function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/**
 * Zoom to scale `s` keeping the image point under `p` (relative to the
 * centre) where it is.
 */
export function zoomAround(view, s, p) {
  const q = { x: (p.x - view.x) / view.s, y: (p.y - view.y) / view.s }; // image point under p
  return { s, x: p.x - s * q.x, y: p.y - s * q.y };
}

/**
 * A two-finger pinch: `start` is the view when the second finger landed,
 * m0/d0 the fingers' midpoint and distance then; m/d now. The image point
 * that was under m0 follows the midpoint, so pinching also pans.
 */
export function pinchView(start, m0, d0, m, d, maxScale = MAX_SCALE) {
  const s = clamp(start.s * (d / Math.max(1, d0)), MIN_SCALE * 0.75, maxScale * 1.15);
  const q = { x: (m0.x - start.x) / start.s, y: (m0.y - start.y) / start.s };
  return { s, x: m.x - s * q.x, y: m.y - s * q.y };
}

/**
 * Settles a view: scale within [1, max], and no panning further than the
 * scaled image's own overflow (a zoomed image never drifts away from the
 * screen edges, and one that fits stays centred).
 * `img` = the image's unscaled size, `box` = the viewing area's size.
 */
export function settleView(view, img, box, maxScale = MAX_SCALE) {
  const s = clamp(view.s, MIN_SCALE, maxScale);
  if (s <= 1.001) return { ...IDENTITY };
  const maxX = Math.max(0, (img.w * s - box.w) / 2);
  const maxY = Math.max(0, (img.h * s - box.h) / 2);
  // Scale the offset along with any clamp of s (a pinch past the limit).
  const k = s / view.s;
  // (+ 0 turns a clamped -0 into 0.)
  return { s, x: clamp(view.x * k, -maxX, maxX) + 0, y: clamp(view.y * k, -maxY, maxY) + 0 };
}

/** Wheel / trackpad delta → zoom factor (ctrlKey = trackpad pinch, finer). */
export function wheelFactor(deltaY, ctrlKey, deltaMode = 0) {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-px * (ctrlKey ? 0.01 : 0.0018));
}
