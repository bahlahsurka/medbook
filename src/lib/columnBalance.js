// Two columns that end level: a note on the left, Key Points beside it.
//
// Every screen keeps its own normal column widths. Only when the Key Points
// column is clearly the longer one does it get wider, by exactly as much as
// it takes for both columns to end together, and never wider than the note.
// When Key Points are the shorter column nothing changes.
//
// The grid opts in by reading its side column from a variable whose fallback
// is that screen's normal width:
//   grid-template-columns: minmax(0,1fr) var(--mb-side, 320px)
//
// Widths are found by trying them on the real columns before paint, so text
// size, fonts, diagrams and collapsed sections are all accounted for.
import { useLayoutEffect, useRef, useState } from 'react';

const VAR = '--mb-side';
export const LONGER_BY = 28;  // about a line: a smaller difference isn't worth moving for
const LEVEL_WITHIN = 64;      // leftover this small is absorbed by the shorter box
const SETTLE_MS = 120;        // wait for collapses and loading to finish before re-fitting

/**
 * The side column width that makes both columns end together, or null to keep
 * the normal width. diffAt(width) → side height minus note height.
 */
export function findSideWidth({ base, max, diffAt }) {
  if (!(max - base >= 8) || diffAt(base) <= LONGER_BY) return null;
  if (diffAt(max) >= 0) return max; // still longer at equal widths: stop there
  let lo = base; let hi = max;      // side longer at lo, not at hi
  while (hi - lo > 4) {
    const mid = Math.round((lo + hi) / 2);
    if (diffAt(mid) > 0) lo = mid; else hi = mid;
  }
  return Math.abs(diffAt(lo)) < Math.abs(diffAt(hi)) && lo > base ? lo : hi;
}

/** Runs `read` with the grid at its normal widths, then puts any widening back. */
export function atNormalWidths(root, read) {
  if (!root) return read();
  const side = root.style.getPropertyValue(VAR);
  const levelled = Array.from(root.querySelectorAll('[data-mb-level]'), el => [el, el.style.minHeight]);
  const held = root.style.minHeight;
  // Hold the page's height meanwhile, so the reader's scroll position stays put.
  root.style.minHeight = `${root.offsetHeight}px`;
  root.style.removeProperty(VAR);
  levelled.forEach(([el]) => { el.style.minHeight = ''; });
  try { return read(); } finally {
    if (side) root.style.setProperty(VAR, side);
    levelled.forEach(([el, h]) => { el.style.minHeight = h; });
    root.style.minHeight = held;
  }
}

const unlevel = (root) => root.querySelectorAll('[data-mb-level]').forEach(el => {
  el.style.minHeight = ''; el.removeAttribute('data-mb-level');
});

function fit(root, { left, right, leftBox, rightBox, extraLeft }) {
  unlevel(root);
  root.style.removeProperty(VAR);
  const cs = getComputedStyle(root);
  const tracks = cs.gridTemplateColumns.split(' ').map(parseFloat).filter(Number.isFinite);
  if (cs.display !== 'grid' || tracks.length !== 2) return null;
  const gap = parseFloat(cs.columnGap) || 0;
  const space = root.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - gap;
  const base = Math.round(tracks[1]);
  const noteMax = tracks[0]; // the note never gets wider than usual, so neither do Key Points
  const max = Math.floor(Math.min(space / 2, noteMax));
  const height = (els) => els.reduce((sum, el) => sum + el.offsetHeight, 0);
  const diffNow = (w) => height(right) - height(left)
    - (extraLeft ? extraLeft(Math.min(noteMax, space - w)) : 0);
  const diffAt = (w) => { root.style.setProperty(VAR, `${w}px`); return diffNow(w); };

  const held = root.style.minHeight;
  root.style.minHeight = `${root.offsetHeight}px`;
  const width = findSideWidth({ base, max, diffAt });
  if (width == null) root.style.removeProperty(VAR);
  else {
    const diff = diffAt(width);
    const box = diff > 0 ? leftBox : rightBox;
    if (box && diff && Math.abs(diff) <= LEVEL_WITHIN) {
      const h = box.offsetHeight + Math.abs(diff);
      box.setAttribute('data-mb-level', '');
      box.style.minHeight = `${h}px`;
      // Content-box elements add their padding on top; take it back off.
      if (box.offsetHeight > h) box.style.minHeight = `${2 * h - box.offsetHeight}px`;
    }
  }
  root.style.minHeight = held;
  return width;
}

/**
 * Keeps a two-column grid level. `find()` returns null when there's nothing to
 * balance, or { root, left, right, leftBox, rightBox, extraLeft }: the elements
 * stacked in each column, the visible box on each side, and optionally the
 * height of anything else in the left column for a given left width.
 * `watch` changes whenever find() would answer differently.
 * Returns the widened side width, or null at the normal width.
 */
export function useColumnBalance(find, watch) {
  const [side, setSide] = useState(null);
  const findRef = useRef(find);
  findRef.current = find;

  useLayoutEffect(() => {
    const cols = findRef.current();
    if (!cols || !cols.root) { setSide(null); return undefined; }
    const { root } = cols;
    const boxes = [cols.leftBox, cols.rightBox].filter(Boolean);
    // Contents, not the boxes: a levelled box keeps its height when its
    // contents shrink.
    const watched = [root, ...cols.left, ...cols.right, ...boxes.flatMap(b => Array.from(b.children))];
    const signature = () => [root.clientWidth, ...watched.slice(1).map(el => el.offsetHeight)].join();
    let seen = '';
    let timer = 0;
    const update = () => { setSide(fit(root, findRef.current() || cols)); seen = signature(); };
    update(); // before paint, so the old widths never flash
    let ro = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => {
        if (signature() === seen) return; // our own change
        unlevel(root);
        clearTimeout(timer);
        timer = setTimeout(update, SETTLE_MS);
      });
      watched.forEach(el => ro.observe(el));
    }
    return () => {
      clearTimeout(timer);
      if (ro) ro.disconnect();
      unlevel(root);
      root.style.removeProperty(VAR);
    };
  }, [watch]);

  return side;
}
