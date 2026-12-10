// lib/selectionTracking.js
//
// One shared "follow the reader's text selection" loop for the three
// screens that put a floating highlight toolbar (HLPopover) over a text
// selection: the entry page (DetailView), the Review Queue and System
// Review. They previously each carried their own copy of this loop, and all
// three had the same two iPhone problems:
//
// 1. The toolbar disappeared and didn't come back. The toolbar's position
//    (onRect) is held back while a finger or mouse button is still down,
//    so it doesn't jump around under the finger mid-drag. "Down" was only
//    cleared by touchend/mouseup. On iOS, long-pressing text or dragging a
//    native selection handle hands the touch to the OS. The page then gets
//    a `touchcancel`, or nothing at all, instead of `touchend`. So "down"
//    stayed true for the rest of the interaction. The first time the
//    selection briefly went away (e.g. a re-select), the toolbar was
//    cleared and never shown again, even though selecting kept working.
//    Fixed by:
//    - treating `touchcancel` as the end of a touch, and
//    - a settle fallback: once a touch-driven selection has stopped
//      changing for SETTLE_MS, the touch is over in practice, whatever
//      events did or didn't arrive.
//
// 2. The native selection highlight itself can turn invisible on iOS. The
//    text is still selected, and the magnifier still tracks it, but the
//    blue highlight and handles aren't drawn. These answers sit inside the
//    review screen's own scrolling area, and iOS WebKit clips its
//    selection drawing to that area. It has had several bugs where that
//    clipping hides a selection that is plainly on screen (WebKit bugs
//    280702, 283018). The page can't repair iOS's own drawing. On iOS
//    only, we mirror the live selection into a CSS Custom Highlight
//    (`::highlight(mb-live-selection)`, styled in public/index.html). The
//    selected words stay visibly tinted however iOS draws its own layer.
//    A Custom Highlight is painted by the browser from a Range: it adds
//    no elements and changes no text, so it can't shift the
//    highlight-offset maths (rawOffsetAt) or disturb the selection.

export const SETTLE_MS = 450;
export const LIVE_SELECTION_HIGHLIGHT = 'mb-live-selection';

export function isAppleTouchDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
}

function highlightRegistry() {
  if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight !== 'function') return null;
  return CSS.highlights;
}

/**
 * Starts following the document's selection. Returns { sync, stop }: sync()
 * re-reads the selection now, stop() removes every listener and the mirror.
 *
 * read()      → { start, end, rect, range? } for a usable selection inside
 *               the caller's own text, or null.
 * onRange(s)  → called on every change with the current selection (never
 *               held back, so a toolbar elsewhere always knows what's
 *               selected; see DetailView's note on the Android handle drag).
 * onRect(r)   → the floating toolbar's anchor rect, or null to hide it.
 * onClear()   → there is no usable selection any more.
 * mirror      → paint the live-selection Custom Highlight (defaults to
 *               iOS/iPadOS only, where the native highlight can vanish).
 */
export function trackTextSelection({ read, onRange, onRect, onClear, mirror = isAppleTouchDevice(), settleMs = SETTLE_MS }) {
  let down = false;
  let touchDown = false;
  let settleTimer = null;
  const registry = mirror ? highlightRegistry() : null;

  // Safari doesn't always repaint text when a highlight is removed, so a
  // cancelled selection's tint could linger until something re-rendered
  // the notes (e.g. applying a highlight). Clearing therefore empties the
  // highlight, removes it, and nudges the painted text to repaint.
  let paintedEl = null;
  const nudged = new Set(); // elements with a restore pending (never nudge twice, or 0.999 would stick)
  const repaint = (el) => {
    if (!el || !el.style || nudged.has(el)) return;
    nudged.add(el);
    const prev = el.style.opacity;
    el.style.opacity = '0.999';
    const restore = () => { el.style.opacity = prev; nudged.delete(el); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restore); else restore();
  };
  const clearMirror = () => {
    if (!registry || !registry.has(LIVE_SELECTION_HIGHLIGHT)) return;
    try { registry.set(LIVE_SELECTION_HIGHLIGHT, new Highlight()); } catch { /* unsupported */ }
    registry.delete(LIVE_SELECTION_HIGHLIGHT);
    repaint(paintedEl);
    paintedEl = null;
  };
  const paintMirror = (range) => {
    if (!registry || !range) return;
    try { registry.set(LIVE_SELECTION_HIGHLIGHT, new Highlight(range.cloneRange())); } catch { return; /* unsupported */ }
    const node = range.commonAncestorContainer;
    paintedEl = node && (node.nodeType === 1 ? node : node.parentElement);
  };
  // A new touch or click anywhere but the highlight toolbar starts a new
  // gesture: drop the tint now (iOS doesn't always report a tap that
  // dismisses a selection). A selection that's still there repaints it on
  // its next change.
  const onToolbar = (target) => !!(target && target.closest
    && target.closest('[role="toolbar"][aria-label="Highlight selection"]'));
  const cancelSettle = () => { if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; } };

  const sync = () => {
    const s = read();
    if (!s) { cancelSettle(); clearMirror(); onClear(); return; }
    onRange(s);
    paintMirror(s.range);
    if (!down) { onRect(s.rect); return; }
    // Still "down". If that's a touch, iOS may never tell us it ended, so
    // show the toolbar once the selection has stopped changing.
    if (touchDown) {
      cancelSettle();
      settleTimer = setTimeout(() => {
        settleTimer = null;
        down = false; touchDown = false;
        sync();
      }, settleMs);
    }
  };

  const onMouseDown = (e) => { down = true; touchDown = false; if (!onToolbar(e && e.target)) clearMirror(); };
  const onTouchStart = (e) => { down = true; touchDown = true; if (!onToolbar(e && e.target)) clearMirror(); };
  const onUp = () => { cancelSettle(); down = false; touchDown = false; sync(); };
  const onTouchUp = (e) => {
    // Another finger is still on the screen: the gesture isn't over yet.
    if (e && e.touches && e.touches.length > 0) return;
    onUp();
  };
  const onScrollOrResize = () => {
    const s = read();
    onRect(s ? s.rect : null);
    if (s) paintMirror(s.range);
  };

  document.addEventListener('selectionchange', sync);
  document.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mouseup', onUp);
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchend', onTouchUp);
  document.addEventListener('touchcancel', onTouchUp);
  window.addEventListener('scroll', onScrollOrResize, true);
  window.addEventListener('resize', onScrollOrResize);

  return {
    sync,
    stop() {
      cancelSettle();
      clearMirror();
      document.removeEventListener('selectionchange', sync);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchend', onTouchUp);
      document.removeEventListener('touchcancel', onTouchUp);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    },
  };
}
