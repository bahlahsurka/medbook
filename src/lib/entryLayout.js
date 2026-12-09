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
// chooseImageSide() is pure (unit tested). useAdaptiveImagePlacement()
// does the DOM measuring.
import { useLayoutEffect, useRef, useState } from 'react';

export const CARD_GAP = 14;          // .mb-entry > * margin-bottom (public/index.html)
export const LEFT_MIN_THUMB = 180;   // smallest thumbnail width in the left gallery
export const RAIL_COLS = 2;          // the right column's gallery: 2 per row (index.html)
export const THUMB_RATIO = 0.75;     // 4:3 thumbnails (index.html aspect-ratio)
export const MOVE_LEFT_GAIN = 48;
export const STAY_LEFT_GAIN = 8;

export function leftGalleryCols(width, gap) {
  return Math.max(2, Math.floor((width + gap) / (LEFT_MIN_THUMB + gap)));
}

export function galleryHeight({ width, count, cols, gap, ratio = THUMB_RATIO }) {
  if (!count || width <= 0) return 0;
  const thumbW = (width - (cols - 1) * gap) / cols;
  const rows = Math.ceil(count / cols);
  return rows * thumbW * ratio + (rows - 1) * gap;
}

/**
 * notesH     height of the notes card (+ its gap below)
 * rightH     total height of the right column's other cards (+ gaps); 0 if none
 * chrome     the gallery card's height minus its thumbnails (padding, title, + gap)
 * count      number of images
 * leftW/railW  inner (content-box) width the gallery gets in each column
 * gap        gap between thumbnails
 * singleRatio  height/width of a lone image (the right column shows it whole)
 * current    the side the gallery is on now ('left' | 'right')
 * → { side, cols } — cols is the left gallery's column count.
 */
export function chooseImageSide({ notesH, rightH, chrome, count, leftW, railW, gap, singleRatio = THUMB_RATIO, current = 'right' }) {
  const cols = leftGalleryCols(leftW, gap);
  // Nothing else in the right column: moving the gallery would leave that
  // whole column empty, which is the asymmetry this exists to avoid.
  if (!count || rightH <= 0) return { side: 'right', cols };
  // A Review at least as long as everything beside it is a "long entry":
  // there's no gap under it to fill, so the gallery stays on the right.
  if (notesH >= rightH) return { side: 'right', cols };
  const railGallery = count === 1
    ? railW * singleRatio
    : galleryHeight({ width: railW, count, cols: RAIL_COLS, gap });
  const leftGallery = galleryHeight({ width: leftW, count, cols, gap });
  const pageIfRight = Math.max(notesH, rightH + chrome + railGallery);
  const pageIfLeft = Math.max(notesH + chrome + leftGallery, rightH);
  const gain = pageIfRight - pageIfLeft;
  const side = gain > (current === 'left' ? STAY_LEFT_GAIN : MOVE_LEFT_GAIN) ? 'left' : 'right';
  return { side, cols };
}

const px = (v) => parseFloat(v) || 0;

function measure(root, count, current) {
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
  const gap = px(getComputedStyle(grid).columnGap) || 10;
  const img = grid.querySelector('img');
  const singleRatio = img && img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : THUMB_RATIO;
  const viztop = root.classList.contains('mb-entry--viztop');
  const rightH = Array.from(root.children)
    .filter(el => el.matches('.mb-e-kp, .mb-e-fc') || (!viztop && el.matches('.mb-e-vl')))
    .reduce((sum, el) => sum + el.offsetHeight + CARD_GAP, 0);

  return chooseImageSide({
    notesH: notes.offsetHeight + CARD_GAP,
    rightH,
    chrome: card.offsetHeight - grid.offsetHeight + CARD_GAP,
    count,
    leftW: tracks[0] - insetX,
    railW: tracks[1] - insetX,
    gap,
    singleRatio,
    current,
  });
}

/**
 * Keeps the entry page's gallery on whichever side fits it best.
 * containerRef → the .mb-entry grid. Returns { side, cols }.
 */
export function useAdaptiveImagePlacement(containerRef, { enabled, count }) {
  const [plan, setPlan] = useState({ side: 'right', cols: RAIL_COLS });
  const planRef = useRef(plan);
  planRef.current = plan;

  useLayoutEffect(() => {
    const root = containerRef.current;
    if (!enabled || !count || !root) {
      if (planRef.current.side !== 'right') setPlan({ side: 'right', cols: RAIL_COLS });
      return undefined;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const next = measure(root, count, planRef.current.side);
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
  }, [containerRef, enabled, count, plan.side]);

  return plan;
}
