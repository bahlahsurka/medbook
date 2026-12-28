// lib/entryLayout.js
//
// Adaptive image placement for the entry page's two-column layout (tablet
// and up). The Review sits on the left; Key Points, Visual Learning,
// Flashcards and the image gallery sit in the right column.
//
// With a SHORT Review and a busy right column, that left a tall empty gap
// under the notes while the images sat at the bottom of the right column.
// With a LONG Review the right column is the shorter one, and the images
// belong there as before.
//
// So the page measures both columns and puts the gallery wherever the page
// ends up shortest and most even:
// - right: notes alone on the left; images under the other side cards;
// - left:  images directly under the notes, in a wider gallery
//          (more thumbnails per row), side cards alone on the right.
// The right column is the default ("as it is"): the gallery moves left only
// when that makes the page clearly shorter (MOVE_LEFT_GAIN), and returns once
// the gain falls below STAY_LEFT_GAIN. The gap between the two thresholds
// stops small height changes from bouncing it back and forth.
//
// The gallery shows every image complete, like the Review Queue: real
// aspect ratio, never cropped, never drawn above its real size, no tile or
// letterbox around it. planEntryGallery() packs the images into justified
// rows: images in a row share one height and together fill the column
// width, so a wide table fills the column, and photos sit side by side
// instead of each taking a full-width row. The side chooser compares the
// real heights this gives on each side.
//
// chooseImageSide() is pure (unit tested). useAdaptiveImagePlacement()
// does the DOM measuring.
import { useLayoutEffect, useRef, useState } from 'react';
import { atNormalWidths } from './columnBalance';

export const CARD_GAP = 14;          // .mb-entry > * margin-bottom (public/index.html)
export const LEFT_MIN_THUMB = 180;   // smallest thumbnail width in the left gallery
export const RAIL_COLS = 2;          // the right column's gallery: 2 per row (index.html)
export const THUMB_RATIO = 0.75;     // 4:3 thumbnails (index.html aspect-ratio)
export const MOVE_LEFT_GAIN = 48;
export const STAY_LEFT_GAIN = 8;
export const GALLERY_GAP = 12;       // between images, both ways (matches the Review Queue)
export const MAX_HEIGHT_RATIO = 0.6; // tallest an entry image may be, as a share of the viewport
export const BALANCE_WEIGHT = 0.5;   // how much uneven column ends count against a layout
// Until an image's real size is known: a typical photo (planned 4:3; the
// planner never draws an image above its real size, so it must be a real size).
const FALLBACK_DIMS = { w: 1200, h: 900 };

/** Tallest an image may be drawn on the entry page for this viewport height. */
export function entryImageMaxH(viewportHeight) {
  return Math.max(200, Math.round((viewportHeight || 800) * MAX_HEIGHT_RATIO));
}

/** Target row height for a column `width`: about a third of it, 140-260px. */
export function rowTarget(width) {
  return Math.max(140, Math.min(260, Math.round(width * 0.33)));
}

/**
 * Justified rows for a column `width`.
 * dims: Array<{w,h}|null>, one per image (unknown ones planned as 4:3).
 * Images join a row while its shared height stays above the target, and the
 * next one joins only if that lands closer to the target than stopping. A
 * full row fills the width. The last row isn't stretched past 1.3× the
 * target, except when it's the only row (one or two images), which may fill
 * the width up to maxH. A row never exceeds maxH or the real height of any
 * image in it (then it's narrower than the column, left-aligned).
 * → { rows: [{ items: [{ index, width, height }] }], height }
 */
export function planEntryGallery(dims, width, maxH, gap = GALLERY_GAP) {
  const d = (dims || []).map(x => (x && x.w > 0 && x.h > 0 ? x : FALLBACK_DIMS));
  const W = Math.floor(width);
  if (!d.length || W <= 0) return { rows: [], height: 0 };
  const ar = d.map(x => x.w / x.h);
  const target = rowTarget(W);
  const fill = (k, sum) => (W - gap * (k - 1)) / sum; // shared height that fills the width
  const rows = [];
  let i = 0;
  while (i < d.length) {
    const row = [i];
    let sum = ar[i];
    let j = i + 1;
    let complete = false;
    while (j < d.length) {
      const hNow = fill(row.length, sum);
      if (hNow <= target) { complete = true; break; }
      const hNext = fill(row.length + 1, sum + ar[j]);
      if (hNext < target && target / hNext > hNow / target) { complete = true; break; }
      row.push(j); sum += ar[j]; j++;
    }
    const last = !complete;
    let h = fill(row.length, sum);
    if (last) h = Math.min(h, rows.length === 0 ? maxH : target * 1.3);
    h = Math.min(h, maxH, ...row.map(k => d[k].h));
    rows.push({ items: row.map(k => ({ index: k, width: Math.floor(h * ar[k]), height: Math.floor(h) })) });
    i = j;
  }
  const height = rows.reduce((t, r) => t + r.items[0].height, 0) + (rows.length - 1) * gap;
  return { rows, height };
}

export function leftGalleryCols(width, gap) {
  return Math.max(2, Math.floor((width + gap) / (LEFT_MIN_THUMB + gap)));
}

// The 4:3 thumbnail estimate, used when no real sizes are passed (heightAt).
export function galleryHeight({ width, count, cols, gap, ratio = THUMB_RATIO }) {
  if (!count || width <= 0) return 0;
  const thumbW = (width - (cols - 1) * gap) / cols;
  const rows = Math.ceil(count / cols);
  return rows * thumbW * ratio + (rows - 1) * gap;
}

/** A layout's cost: the page height, plus part of the empty space left under the shorter column. */
export function placementCost(leftH, rightH) {
  return Math.max(leftH, rightH) + BALANCE_WEIGHT * Math.abs(leftH - rightH);
}

/**
 * notesH     height of the notes card (+ its gap below)
 * rightH     total height of the right column's other cards (+ gaps); 0 if none
 * chrome     the gallery card's height minus its thumbnails (padding, title, + gap)
 * count      number of images
 * leftW/railW  inner (content-box) width the gallery gets in each column
 * gap        gap between thumbnails
 * singleRatio  height/width of a lone image (the right column shows it whole)
 * heightAt   optional (width) => gallery height from the images' real sizes;
 *            when given it replaces the 4:3 thumbnail estimate on both sides
 * current    the side the gallery is on now ('left' | 'right')
 * → { side, cols } — cols is the left gallery's column count.
 */
export function chooseImageSide({ notesH, rightH, chrome, count, leftW, railW, gap, singleRatio = THUMB_RATIO, heightAt = null, current = 'right' }) {
  const cols = leftGalleryCols(leftW, gap);
  // Nothing else in the right column: moving the gallery would leave that
  // whole column empty, which is the asymmetry this exists to avoid.
  if (!count || rightH <= 0) return { side: 'right', cols };
  // A Review at least as long as everything beside it is a "long entry":
  // there's no gap under it to fill, so the gallery stays on the right.
  if (notesH >= rightH) return { side: 'right', cols };
  const railGallery = heightAt ? heightAt(railW) : count === 1
    ? railW * singleRatio
    : galleryHeight({ width: railW, count, cols: RAIL_COLS, gap });
  const leftGallery = heightAt ? heightAt(leftW) : galleryHeight({ width: leftW, count, cols, gap });
  // Lower cost wins: a shorter page, and less empty space under one column.
  const gain = placementCost(notesH, rightH + chrome + railGallery)
    - placementCost(notesH + chrome + leftGallery, rightH);
  const side = gain > (current === 'left' ? STAY_LEFT_GAIN : MOVE_LEFT_GAIN) ? 'left' : 'right';
  return { side, cols };
}

const px = (v) => parseFloat(v) || 0;

function measure(root, count, current, dims) {
  const cs = getComputedStyle(root);
  if (cs.display !== 'grid') return { side: 'right', cols: RAIL_COLS };
  const tracks = cs.gridTemplateColumns.split(' ').map(parseFloat).filter(Number.isFinite);
  if (tracks.length < 2) return { side: 'right', cols: RAIL_COLS };
  const notes = root.querySelector('.mb-e-notes');
  const card = root.querySelector('.mb-e-img .mb-detail-card');
  const grid = card && card.querySelector('.mb-detail-images');
  if (!notes || !card || !grid) return null;

  const cardCs = getComputedStyle(card);
  const insetX = px(cardCs.paddingLeft) + px(cardCs.paddingRight) + px(cardCs.borderLeftWidth) + px(cardCs.borderRightWidth);
  const gap = px(getComputedStyle(grid).rowGap) || GALLERY_GAP;
  const maxH = entryImageMaxH(window.innerHeight);
  const heightAt = (w) => planEntryGallery(dims, w, maxH, gap).height;
  const viztop = root.classList.contains('mb-entry--viztop');
  const rightH = Array.from(root.children)
    // Key Points + Flashcards sit together in .mb-e-rail (the separate
    // .mb-e-kp/.mb-e-fc selectors cover the older two-card layout).
    .filter(el => el.matches('.mb-e-rail, .mb-e-kp, .mb-e-fc') || (!viztop && el.matches('.mb-e-vl')))
    .reduce((sum, el) => sum + el.offsetHeight + CARD_GAP, 0);

  return chooseImageSide({
    notesH: notes.offsetHeight + CARD_GAP,
    rightH,
    chrome: card.offsetHeight - grid.offsetHeight + CARD_GAP,
    count,
    leftW: tracks[0] - insetX,
    railW: tracks[1] - insetX,
    gap,
    heightAt,
    current,
  });
}

/**
 * Keeps the entry page's gallery on whichever side fits it best.
 * containerRef → the .mb-entry grid. dims → the images' real sizes
 * (useImageDims), so each side is judged by the gallery it would really
 * show. Returns { side, cols }.
 */
export function useAdaptiveImagePlacement(containerRef, { enabled, count, dims }) {
  const [plan, setPlan] = useState({ side: 'right', cols: RAIL_COLS });
  const planRef = useRef(plan);
  planRef.current = plan;
  const dimsRef = useRef(dims);
  dimsRef.current = dims;
  // Re-plan once real sizes arrive (they change the gallery's height).
  const dimsKey = (dims || []).map(d => (d ? `${d.w}x${d.h}` : '-')).join(',');

  useLayoutEffect(() => {
    const root = containerRef.current;
    if (!enabled || !count || !root) {
      if (planRef.current.side !== 'right') setPlan({ side: 'right', cols: RAIL_COLS });
      return undefined;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      // Judged at the normal widths, so widening Key Points can't undo it.
      const next = atNormalWidths(root, () => measure(root, count, planRef.current.side, dimsRef.current));
      if (next && (next.side !== planRef.current.side || next.cols !== planRef.current.cols)) setPlan(next);
    };
    update(); // before first paint, so a short entry never flashes the old layout
    if (typeof ResizeObserver !== 'function') return undefined;
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const ro = new ResizeObserver(schedule);
    ro.observe(root);
    // Every card on both sides: the grid's own children, plus the notes
    // (and the gallery, when it's on the left) inside the left stack.
    Array.from(root.children).forEach(el => ro.observe(el));
    const main = root.querySelector('.mb-e-main');
    if (main) Array.from(main.children).forEach(el => ro.observe(el));
    return () => { ro.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [containerRef, enabled, count, plan.side, dimsKey]);

  return plan;
}
