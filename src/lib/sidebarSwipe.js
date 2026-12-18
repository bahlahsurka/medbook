// lib/sidebarSwipe.js
//
// Phones only: swipe right to open the navigation drawer, swipe left (or tap
// outside) to close it. The drawer follows the finger while dragging and
// snaps open or closed on release.
//
// Staying out of the way:
//   - The open swipe starts a little INSIDE the left edge (16–60px), never at
//     the very edge, which Android gesture navigation and iOS Safari keep for
//     their own "back" gesture.
//   - Only a clearly horizontal movement counts (well above the vertical
//     distance), so scrolling never opens it; a press held still for a
//     moment before moving is treated as a long-press / text selection, not
//     a swipe.
//   - It never starts on text you can select (notes, answers), form fields,
//     the Visual Learning diagram, anything that scrolls sideways (filter
//     chips, tables), sliders, or anything floating on top (modals,
//     lightboxes, full-screen views) — nor while a review or flashcard
//     session card is on screen.
import { useEffect, useRef } from 'react';

export const SWIPE = {
  edgeMin: 16,      // px from the left edge where an open swipe may start…
  edgeMax: 60,      // …and where it must have started by
  lockPx: 10,       // movement before deciding horizontal vs vertical
  minPx: 50,        // horizontal distance a swipe needs to count
  ratio: 2,         // horizontal must be this many times the vertical
  holdMs: 350,      // still for longer than this before moving = long-press
  openAt: 0.35,     // past this share of the drawer, release opens it
  flickPxMs: 0.45,  // or a flick this fast
};

const clamp01 = (n) => Math.max(0, Math.min(1, n));

/** Is this touch start a candidate for opening the drawer? (pure) */
export function inOpenZone(x) {
  return x >= SWIPE.edgeMin && x <= SWIPE.edgeMax;
}

/**
 * Given movement so far, 'horizontal' | 'vertical' | null (undecided). (pure)
 * A movement that only starts after a long still press is 'vertical' (i.e.
 * not ours), so text selection by long-press keeps working.
 */
export function classifyMove(dx, dy, elapsedMs) {
  const ax = Math.abs(dx); const ay = Math.abs(dy);
  if (ax < SWIPE.lockPx && ay < SWIPE.lockPx) return null;
  if (elapsedMs > SWIPE.holdMs) return 'vertical';
  if (ax >= SWIPE.ratio * ay) return 'horizontal';
  return 'vertical';
}

/** Drawer progress 0 (closed) … 1 (open) while dragging. (pure) */
export function dragProgress(mode, dx, width) {
  const w = Math.max(1, width);
  return mode === 'open' ? clamp01(dx / w) : clamp01(1 + dx / w);
}

/** On release: should the drawer end up open? (pure) */
export function settlesOpen(mode, dx, width, velocityPxMs) {
  const p = dragProgress(mode, dx, width);
  if (mode === 'open') {
    if (dx < SWIPE.minPx) return false;
    return p >= SWIPE.openAt || velocityPxMs >= SWIPE.flickPxMs;
  }
  if (-dx < SWIPE.minPx) return true;
  const closes = p <= 1 - SWIPE.openAt || velocityPxMs <= -SWIPE.flickPxMs;
  return !closes;
}

const EXCLUDE_SELECTOR = [
  'input', 'textarea', 'select', '[contenteditable=""]', '[contenteditable="true"]',
  '[role="slider"]', '.react-flow', '[data-no-swipe]',
  '.mb-study-scope', '[data-selectable="true"]',
].join(',');

/** Should a touch that starts on `el` be left alone? (DOM, not pure) */
export function isExcludedTarget(el, { stopAt } = {}) {
  if (!el || !el.closest) return false;
  if (el.closest(EXCLUDE_SELECTOR)) return true;
  // The card around selectable text (its padding is where a finger lands
  // when starting a selection at the beginning of a line).
  const card = el.closest('.mb-detail-card');
  if (card && card.querySelector('.mb-study-scope, [data-selectable="true"]')) return true;
  // A review or flashcard session card is on screen (it puts its toolbar
  // into the header slot while it runs).
  if (document.querySelector('#mb-study-toolbar-slot > *')) return true;
  // Text currently selected: the touch is probably adjusting the selection.
  try { if (String(window.getSelection?.() || '').length > 0) return true; } catch { /* ignore */ }
  for (let n = el; n && n !== document.body && n !== stopAt; n = n.parentElement) {
    const cs = window.getComputedStyle(n);
    // Floating on top of the page: a modal, lightbox, full-screen view.
    if (cs.position === 'fixed') return true;
    // Scrolls sideways (filter chips, tables, image strips).
    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && n.scrollWidth > n.clientWidth + 1) return true;
  }
  return false;
}

/**
 * Wires the gesture to the document while `enabled`.
 *   isOpen      whether the drawer is open now
 *   panelWidth  drawer width in px
 *   panelEl()   the drawer element (close swipes may start on it or the scrim)
 *   onDrag(p)   progress while dragging (0…1), or null when not dragging
 *   onSettle(open)  release: true = end open, false = end closed
 */
export function useSidebarSwipe({ enabled, isOpen, panelWidth, panelEl, onDrag, onSettle }) {
  const live = useRef({});
  live.current = { isOpen, panelWidth, panelEl, onDrag, onSettle };

  useEffect(() => {
    if (!enabled) return undefined;
    let g = null; // the gesture in progress

    const onStart = (e) => {
      g = null;
      if (e.touches.length !== 1) return;
      const tch = e.touches[0];
      const { isOpen: open, panelEl: getPanel } = live.current;
      const panel = getPanel?.();
      if (open) {
        // Closing: anywhere on the drawer or the dimmed page beside it.
        const onPanel = panel && panel.contains(e.target);
        if (onPanel && isExcludedTarget(e.target, { stopAt: panel })) return;
        g = { mode: 'close', x0: tch.clientX, y0: tch.clientY, t0: e.timeStamp, locked: false };
        return;
      }
      if (!inOpenZone(tch.clientX) || isExcludedTarget(e.target)) return;
      g = { mode: 'open', x0: tch.clientX, y0: tch.clientY, t0: e.timeStamp, locked: false };
    };

    const onMove = (e) => {
      if (!g) return;
      const tch = e.touches[0];
      const dx = tch.clientX - g.x0; const dy = tch.clientY - g.y0;
      if (!g.locked) {
        const kind = classifyMove(dx, dy, e.timeStamp - g.t0);
        if (kind === null) return;
        if (kind === 'vertical' || (g.mode === 'open' && dx <= 0) || (g.mode === 'close' && dx >= 0)) { g = null; return; }
        g.locked = true;
      }
      if (!moveOpts.passive && e.cancelable) e.preventDefault(); // we own this gesture now: no scroll
      g.lastX = tch.clientX; g.lastT = e.timeStamp; g.prevX = g.prevX ?? g.x0; g.prevT = g.prevT ?? g.t0;
      live.current.onDrag?.(dragProgress(g.mode, dx, live.current.panelWidth));
      g.velX = (tch.clientX - g.prevX) / Math.max(1, e.timeStamp - g.prevT);
      g.prevX = tch.clientX; g.prevT = e.timeStamp;
    };

    const onEnd = () => {
      if (!g) return;
      const gesture = g; g = null;
      if (!gesture.locked) return;
      const dx = (gesture.lastX ?? gesture.x0) - gesture.x0;
      live.current.onSettle?.(settlesOpen(gesture.mode, dx, live.current.panelWidth, gesture.velX || 0));
    };

    // A blocking (non-passive) touchmove listener on the document makes the
    // browser wait for JavaScript before EVERY scroll step on every screen,
    // which is what made scrolling feel stiff and laggy on phones. Only the
    // close swipe needs to block scrolling (the page under the open drawer
    // must not move); the open swipe is clearly horizontal on a page that
    // can't scroll sideways, so it can listen passively.
    const opts = { passive: true };
    const moveOpts = { passive: !isOpen };
    document.addEventListener('touchstart', onStart, opts);
    document.addEventListener('touchmove', onMove, moveOpts);
    document.addEventListener('touchend', onEnd, opts);
    document.addEventListener('touchcancel', onEnd, opts);
    return () => {
      document.removeEventListener('touchstart', onStart, opts);
      document.removeEventListener('touchmove', onMove, moveOpts);
      document.removeEventListener('touchend', onEnd, opts);
      document.removeEventListener('touchcancel', onEnd, opts);
    };
  }, [enabled, isOpen]);
}
