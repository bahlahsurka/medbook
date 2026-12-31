import { useState, useCallback } from 'react';
import { adjustHighlights, matchHighlightShortcutEditing, markedTextToHtml, toggleRichMarker, isRangeFullyMarked, translateOffset } from './highlights';
import { inlineTextWithMarks, locateInMarkedText, domPositionAt, planBulletToggleAtSelection } from './bulletList';

/**
 * Remove any part of existing highlights that overlaps [start,end).
 * Splits a highlight in two if the new range sits inside it.
 * This is what makes re-highlighting a range with a NEW colour actually work.
 */
export function clearRange(highlights, start, end) {
  const out = [];
  for (const h of highlights) {
    if (h.end <= start || h.start >= end) { out.push(h); continue; } // no overlap
    if (h.start < start) out.push({ ...h, end: start });             // keep left part
    if (h.end > end)     out.push({ ...h, start: end });             // keep right part
    // fully covered -> dropped
  }
  return out.filter(h => h.end > h.start);
}

/**
 * Moves highlights through a list of small text edits ({at, remove, insert},
 * applied in the given order, e.g. bullet markers added or removed at line
 * starts). Text inserted at or before a highlight's start pushes the whole
 * highlight along; inserted inside it, the highlight grows; removed text
 * pulls later offsets back. Exact per edit, unlike a whole-text diff.
 */
export function applyEditsToHighlights(highlights, edits) {
  let out = highlights;
  for (const { at, remove, insert } of edits) {
    const n = insert.length;
    const map = (p) => (p <= at ? p : p >= at + remove ? p - remove + n : at);
    out = out.map(h => {
      if (remove === 0) {
        if (h.end <= at) return h;
        if (h.start >= at) return { ...h, start: h.start + n, end: h.end + n };
        return { ...h, end: h.end + n };
      }
      return { ...h, start: map(h.start), end: map(h.end) };
    }).filter(h => h.end > h.start);
  }
  return out;
}

// Reads the current DOM selection as marker-string offsets — the Review
// Notes editor is a contentEditable div showing rendered (marker-stripped)
// content, same as the read-only view, so a raw window.getSelection() Range
// has to be translated via locateInMarkedText the same way DetailView.js's
// view-mode capture does, or an applied highlight lands on the wrong text
// the moment it's replayed against the raw stored string (see the
// highlight-offset bug this exact mapping fixed, in DetailView.js).
// `notes` is the text the highlights belong to. The editor read back can hold
// the same words with extra markers (a highlight ending inside a bold run
// splits it in two), so positions are translated into `notes`.
function getEditableSelection(root, notes) {
  if (!root) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const a = locateInMarkedText(root, range.startContainer, range.startOffset);
  const b = locateInMarkedText(root, range.endContainer, range.endOffset);
  if (a == null || b == null || a === b) return null;
  const shown = inlineTextWithMarks(root);
  const start = translateOffset(shown, notes ?? shown, Math.min(a, b), false);
  const end = translateOffset(shown, notes ?? shown, Math.max(a, b), true);
  return end > start ? { start, end } : null;
}

// Rebuilds root's DOM content from the current marker-string + highlights
// (markedTextToHtml — the SAME conversion the editor's initial render and
// RenderedNotes/RichRuns.js use everywhere else) and restores a collapsed
// caret at `caretAt` (a raw marker-string offset) afterward. Only called
// right after a highlight is applied/removed/cleared — a discrete,
// infrequent action, not on every keystroke — so this brief rebuild is an
// acceptable, standard tradeoff for guaranteeing the DOM's highlight
// colouring always matches the highlights array exactly, rather than
// trying to patch styling into the live DOM in place. Deferred a frame,
// same as the original textarea version's own selection-collapse: doing
// it immediately left a mobile OS's "Copy/Select All" bubble lingering
// over the (now stale) old selection.
function rebuild(root, notes, highlights, theme, caretAt) {
  requestAnimationFrame(() => {
    if (!root) return;
    root.innerHTML = markedTextToHtml(notes, highlights, theme.textColor, theme.isDark);
    root.focus();
    const sel = window.getSelection();
    if (!sel) return;
    const { node, offset } = domPositionAt(root, translateOffset(notes, inlineTextWithMarks(root), caretAt));
    const range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  });
}

/**
 * useHighlight — manages highlights for the Review Notes contentEditable
 * (`rootRef`). `theme` is `{ textColor, isDark }` — needed only to rebuild
 * the editor's DOM with correctly-coloured highlights after apply/remove/
 * clear; nothing else here depends on it. `notes` is the editor's current
 * text as the screen stores it — the text every highlight position refers to.
 * Changing highlights re-renders that same text, so it can never alter it.
 */
export function useHighlight(rootRef, initialHighlights = [], theme, notes) {
  const [highlights, setHighlights] = useState(initialHighlights);
  const [hasSel, setHasSel]         = useState(false);
  // Whether the selection is already all bold / all underlined (drives the
  // B and U buttons' pressed state).
  const [selFmt, setSelFmt]         = useState({ bold: false, underline: false });

  const onSelChange = useCallback(() => {
    const root = rootRef.current;
    const text = notes ?? inlineTextWithMarks(root);
    const sel = getEditableSelection(root, text);
    setHasSel(!!sel);
    if (!sel) { setSelFmt({ bold: false, underline: false }); return; }
    setSelFmt({
      bold: isRangeFullyMarked(text, sel.start, sel.end, 'bold'),
      underline: isRangeFullyMarked(text, sel.start, sel.end, 'underline'),
    });
  }, [rootRef, notes]);

  const applyHL = useCallback((color) => {
    const root = rootRef.current;
    const sel = getEditableSelection(root, notes);
    if (!sel) return;
    // Clear whatever was under the selection first, so applying a second
    // colour REPLACES the old one instead of being hidden behind it (and
    // so the array can't grow without bound).
    const cleared = clearRange(highlights, sel.start, sel.end);
    const next = [...cleared, { start: sel.start, end: sel.end, color }].sort((a, b) => a.start - b.start);
    rebuild(root, notes ?? inlineTextWithMarks(root), next, theme, sel.end);
    setHighlights(next);
  }, [rootRef, theme, highlights, notes]);

  const removeHL = useCallback(() => {
    const root = rootRef.current;
    const sel = getEditableSelection(root, notes);
    // NO SELECTION => do nothing. Previously this wiped every highlight in the
    // entry with no warning, which was easy to trigger by accident.
    if (!sel) return;
    const next = clearRange(highlights, sel.start, sel.end);
    rebuild(root, notes ?? inlineTextWithMarks(root), next, theme, sel.end);
    setHighlights(next);
  }, [rootRef, theme, highlights, notes]);

  /** Explicit, deliberate "remove every highlight" — requires confirmation. */
  const clearAllHL = useCallback(() => {
    if (highlights.length === 0) return;
    if (!window.confirm(`Remove all ${highlights.length} highlight${highlights.length !== 1 ? 's' : ''}?`)) return;
    const root = rootRef.current;
    if (root) {
      const text = notes ?? inlineTextWithMarks(root);
      rebuild(root, text, [], theme, text.length);
    }
    setHighlights([]);
  }, [rootRef, theme, highlights, notes]);

  /**
   * The "Bullets" button: adds or removes "• " on the current line (or the
   * selected lines), keeping bold/italic and every highlight on its words,
   * then re-renders the editor like a highlight change does. Returns the new
   * notes text for the caller to store (null when nothing changed).
   */
  const toggleBullets = useCallback(() => {
    const root = rootRef.current;
    const plan = planBulletToggleAtSelection(root);
    if (!plan) return null;
    // The plan is made on the editor's own text; bring the highlights there.
    const shown = inlineTextWithMarks(root);
    const next = applyEditsToHighlights(adjustHighlights(notes ?? shown, shown, highlights), plan.edits);
    rebuild(root, plan.text, next, theme, plan.caret);
    setHighlights(next);
    return plan.text;
  }, [rootRef, theme, highlights, notes]);

  /**
   * The B / U buttons: toggles bold or underline on the selected words (the
   * same toggleRichMarker the view page uses), keeps every highlight on its
   * words, and re-renders the editor. Returns the new notes text for the
   * caller to store (null when nothing changed), like toggleBullets.
   */
  const toggleRich = useCallback((kind) => {
    const root = rootRef.current;
    const sel = getEditableSelection(root, notes);
    if (!sel) return null;
    const oldText = notes ?? inlineTextWithMarks(root);
    const newText = toggleRichMarker(oldText, sel.start, sel.end, kind);
    if (newText === oldText) return null;
    const next = adjustHighlights(oldText, newText, highlights);
    rebuild(root, newText, next, theme, Math.max(0, sel.end + (newText.length - oldText.length)));
    setHighlights(next);
    setHasSel(false);
    setSelFmt({ bold: false, underline: false });
    return newText;
  }, [rootRef, theme, highlights, notes]);

  /**
   * Shows new notes and highlights at once (Auto format). The words are the
   * same, so the caret or selection stays where it was, and an editor that
   * isn't focused isn't given focus (that would open the tablet's keyboard).
   */
  const replaceContent = useCallback((newNotes, next) => {
    const root = rootRef.current;
    const sel = window.getSelection();
    const range = document.activeElement === root && sel?.rangeCount ? sel.getRangeAt(0) : null;
    const shown = inlineTextWithMarks(root);
    const points = range && root.contains(range.commonAncestorContainer)
      ? [locateInMarkedText(root, range.startContainer, range.startOffset), locateInMarkedText(root, range.endContainer, range.endOffset)] : null;
    root.innerHTML = markedTextToHtml(newNotes, next, theme.textColor, theme.isDark);
    if (points && points[0] != null && points[1] != null) {
      const after = inlineTextWithMarks(root);
      const [a, b] = points.map(p => domPositionAt(root, translateOffset(shown, after, p)));
      const r = document.createRange();
      r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset);
      sel.removeAllRanges(); sel.addRange(r);
    }
    setHighlights(next);
  }, [rootRef, theme]);

  const handleTextChange = useCallback((oldText, newText) => {
    setHighlights(prev => adjustHighlights(oldText, newText, prev));
  }, []);

  // Ready to wire straight to the editable's onKeyDown (compose with
  // handleBulletKeyDown the same way the editor already composes its
  // other keydown behaviour — see AddEntry/DetailView). A no-op, un-
  // prevented keydown whenever the chord doesn't match, exactly like
  // handleBulletKeyDown's own "not my key, don't touch it" contract.
  const handleShortcut = useCallback((e) => {
    const m = matchHighlightShortcutEditing(e);
    if (!m) return;
    e.preventDefault();
    if (m.remove) removeHL(); else applyHL(m.color);
  }, [applyHL, removeHL]);

  return { highlights, setHighlights, hasSel, selFmt, onSelChange, applyHL, removeHL, clearAllHL, toggleBullets, toggleRich, replaceContent, handleTextChange, handleShortcut };
}
