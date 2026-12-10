import { zoomAround, pinchView, settleView, wheelFactor, IDENTITY, MAX_SCALE } from '../lib/zoomMath';

// The image viewers zoom themselves now (an iPhone home-screen app can't
// pinch-zoom the page). These pin the geometry they rely on.

const img = { w: 400, h: 300 };   // unscaled image
const box = { w: 800, h: 600 };   // viewing area

test('zooming around a point keeps that point of the image under it', () => {
  const p = { x: 100, y: -50 };
  const v = zoomAround(IDENTITY, 2.5, p);
  // The image point under p before (p itself at scale 1) is still under p.
  expect(v.s * p.x + v.x).toBeCloseTo(p.x);
  expect(v.s * p.y + v.y).toBeCloseTo(p.y);
});

test('pinch: spreading fingers zooms, moving them pans', () => {
  const start = { s: 1, x: 0, y: 0 };
  const v = pinchView(start, { x: 0, y: 0 }, 100, { x: 30, y: 10 }, 200);
  expect(v.s).toBeCloseTo(2);
  expect(v.x).toBeCloseTo(30);   // the image point under the midpoint followed it
  expect(v.y).toBeCloseTo(10);
});

test('pinch overshoot is allowed a little, then settles within limits', () => {
  const v = pinchView(IDENTITY, { x: 0, y: 0 }, 100, { x: 0, y: 0 }, 1000);
  expect(v.s).toBeGreaterThan(MAX_SCALE);
  expect(settleView(v, img, box).s).toBe(MAX_SCALE);
  const small = pinchView(IDENTITY, { x: 0, y: 0 }, 100, { x: 0, y: 0 }, 50);
  expect(settleView(small, img, box)).toEqual(IDENTITY);
});

test('settling never pans past the zoomed image edges, and centres an image that fits', () => {
  // 2x: 800x600 image in an 800x600 box → no room to pan at all.
  expect(settleView({ s: 2, x: 300, y: -200 }, img, box)).toEqual({ s: 2, x: 0, y: 0 });
  // 4x: 1600x1200 → may pan up to 400 / 300.
  expect(settleView({ s: 4, x: 999, y: -999 }, img, box)).toEqual({ s: 4, x: 400, y: -300 });
  expect(settleView({ s: 4, x: 120, y: 80 }, img, box)).toEqual({ s: 4, x: 120, y: 80 });
});

test('wheel: scrolling up zooms in, down zooms out; trackpad pinch is finer per unit', () => {
  expect(wheelFactor(-100, false)).toBeGreaterThan(1);
  expect(wheelFactor(100, false)).toBeLessThan(1);
  expect(wheelFactor(-10, true)).toBeGreaterThan(1);
  expect(wheelFactor(-3, false, 1)).toBeCloseTo(wheelFactor(-48, false, 0));
});
