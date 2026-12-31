import { splitRich, wordsOf, fromWordPos, adjustInWords, adjustHighlights, toggleRichMarker, HL_COLORS } from './highlights';
import { findPhrase } from '../services/ai/autoFormat';

// Applies and undoes "Auto format" (services/ai/autoFormat.js). Pure text in,
// text out. Every position here counts the words only, without markers, so
// adding bold never moves anything else.

const [YELLOW, GREEN, BLUE, PINK] = HL_COLORS;
const KIND_COLOR = { clue: YELLOW, treatment: GREEN, test: BLUE, risk: PINK };

const overlaps = (a, b) => a.start < b.end && b.start < a.end;
const words = (text) => wordsOf(splitRich(text));

/** The part of the text that was just pasted, from the text before and after. */
export function pastedRange(before, after) {
  const a = words(before), b = words(after);
  let start = 0, tail = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (tail < a.length - start && tail < b.length - start && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { start, end: b.length - tail };
}

/** The same range after more editing, or null if it is gone. */
export function followRange(before, after, range) {
  return adjustInWords(words(before), words(after), [range])[0] || null;
}

function setBold(text, range, on) {
  const runs = splitRich(text).filter(r => r.t);
  const start = fromWordPos(runs, range.start, false), end = fromWordPos(runs, range.end, true);
  const inside = runs.filter(r => r.start < end && r.start + r.t.length > start);
  // Only a stretch that is wholly the other way round: never undo or redo
  // part of the bold the notes already had.
  if (!inside.length || inside.some(r => r.bold === on || (on && (r.size === 'lg' || r.size === 'xl')))) return text;
  return toggleRichMarker(text, start, end, 'bold');
}

/**
 * @returns {{notes, highlights, undo}|null} null when there was nothing new to
 * mark. Existing bold and highlights are left alone. A paste that arrives with
 * its own bold keeps that (`keepBold`) and only gets highlights.
 */
export function applyAutoFormat(notes, highlights, range, picks, { keepBold = false } = {}) {
  const all = words(notes);
  const part = all.slice(range.start, range.end);
  const locate = (phrase, sentence) => {
    const home = sentence && findPhrase(part, sentence);
    const f = (home && findPhrase(part, phrase, home.start)) || findPhrase(part, phrase);
    return f && { start: f.start + range.start, end: f.end + range.start };
  };

  let text = notes;
  const bold = [];
  const ownBold = splitRich(notes).filter((r, i, runs) => r.bold && wordsOf(runs.slice(0, i)).length >= range.start
    && wordsOf(runs.slice(0, i)).length < range.end).length;
  if (!(keepBold && ownBold >= 3)) {
    for (const pick of picks.bold) {
      const at = locate(pick.text, pick.in);
      if (!at) continue;
      const next = setBold(text, at, true);
      if (next !== text) { text = next; bold.push(at); }
    }
  }

  const runs = splitRich(text);
  const taken = adjustHighlights(notes, text, highlights);
  const added = [];
  for (const { text: quote, kind } of picks.highlights) {
    const at = locate(quote);
    if (!at) continue;
    // A fresh colour object marks this highlight as ours, for Undo.
    const h = { start: fromWordPos(runs, at.start, false), end: fromWordPos(runs, at.end, true), color: { ...KIND_COLOR[kind] } };
    if (![...taken, ...added].some(x => overlaps(x, h))) added.push(h);
  }
  if (!bold.length && !added.length) return null;
  return {
    notes: text,
    highlights: [...taken, ...added].sort((a, b) => a.start - b.start),
    undo: { words: all, bold, colors: new Set(added.map(h => h.color)) },
  };
}

/** Takes back what applyAutoFormat added, and nothing the user did since. */
export function undoAutoFormat(notes, highlights, undo) {
  let text = notes;
  for (const at of adjustInWords(undo.words, words(notes), undo.bold)) text = setBold(text, at, false);
  return { notes: text, highlights: adjustHighlights(notes, text, highlights.filter(h => !undo.colors.has(h.color))) };
}
