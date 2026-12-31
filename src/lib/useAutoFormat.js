import { useCallback, useEffect, useRef, useState } from 'react';
import AIService from '../services/ai';
import { inlineTextWithMarks } from './bulletList';
import { splitRich, wordsOf } from './highlights';
import { getFormatOnPaste } from './autoFormatSetting';
import { applyAutoFormat, undoAutoFormat, pastedRange, followRange } from './autoFormat';
import { AUTO_FORMAT_MIN_CHARS, AUTO_FORMAT_MAX_CHARS } from '../services/ai/autoFormat';

const MIN_PASTE_CHARS = 80;   // a pasted word or short line is left alone
const TYPING_PAUSE_MS = 800;  // never re-render the editor under someone typing

/**
 * Auto format for a notes editor: after a paste (`afterPaste`) or on the whole
 * note (`run`), with `undo`. The text is already in the editor and usable
 * while the AI thinks; its picks are applied to wherever that text is by then.
 * `hl` is the editor's useHighlight.
 */
export function useAutoFormat({ rootRef, notes, setNotes, hl }) {
  const [busy, setBusy] = useState(0);
  const [undoInfo, setUndoInfo] = useState(null);
  const [message, setMessage] = useState('');
  const live = useRef();
  live.current = { notes, highlights: hl.highlights, setNotes, replaceContent: hl.replaceContent };
  const lastEdit = useRef(0);
  useEffect(() => { lastEdit.current = Date.now(); }, [notes]);

  const format = useCallback(async (range, opts) => {
    const root = rootRef.current;
    const asked = live.current.notes;
    const text = wordsOf(splitRich(asked)).slice(range.start, range.end);
    setMessage(''); setUndoInfo(null);
    if (text.trim().length < AUTO_FORMAT_MIN_CHARS) return setMessage('Write a bit more first.');
    if (text.length > AUTO_FORMAT_MAX_CHARS) return setMessage('Too long to auto format in one go.');
    setBusy(n => n + 1);
    try {
      const picks = await AIService.autoFormat(text);
      while (Date.now() - lastEdit.current < TYPING_PAUSE_MS) await new Promise(r => setTimeout(r, 200));
      if (!root?.isConnected || rootRef.current !== root) return; // saved or left
      const now = live.current;
      const at = followRange(asked, now.notes, range);
      const done = at && applyAutoFormat(now.notes, now.highlights, at, picks, opts);
      if (!done) { if (at) setMessage('Nothing new to mark.'); return; }
      now.replaceContent(done.notes, done.highlights);
      now.setNotes(done.notes);
      setUndoInfo(done.undo);
    } catch (e) {
      if (root?.isConnected) setMessage(e.message);
    } finally {
      setBusy(n => n - 1);
    }
  }, [rootRef]);

  const run = useCallback(() => format({ start: 0, end: wordsOf(splitRich(live.current.notes)).length }), [format]);

  /** Call at the start of a formatted paste; it looks again once the text is in. */
  const afterPaste = useCallback(() => {
    if (!AIService.isConfigured() || !getFormatOnPaste()) return;
    const before = inlineTextWithMarks(rootRef.current);
    setTimeout(() => {
      if (!rootRef.current) return;
      const range = pastedRange(before, live.current.notes);
      if (range.end - range.start >= MIN_PASTE_CHARS) format(range, { keepBold: true });
    }, 0);
  }, [rootRef, format]);

  const undo = useCallback(() => {
    const now = live.current;
    const back = undoAutoFormat(now.notes, now.highlights, undoInfo);
    now.replaceContent(back.notes, back.highlights);
    now.setNotes(back.notes);
    setUndoInfo(null);
  }, [undoInfo]);

  const reset = useCallback(() => { setUndoInfo(null); setMessage(''); }, []);

  return { available: AIService.isConfigured(), busy: busy > 0, canUndo: !!undoInfo, message, run, undo, afterPaste, reset };
}
