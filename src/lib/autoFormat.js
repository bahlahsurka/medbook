import { splitRich, wordsOf, fromWordPos, adjustInWords, adjustHighlights, toggleRichMarker, HL_COLORS } from './highlights';
import { findPhrase } from '../services/ai/autoFormat';

// Applies and undoes "Auto format" (services/ai/autoFormat.js). Pure text in,
// text out. Every position here counts the words only, without markers, so
// adding bold never moves anything else.

const [YELLOW, GREEN, BLUE, PINK] = HL_COLORS;
const KIND_COLOR = { clue: YELLOW, treatment: GREEN, test: BLUE, risk: PINK };

const MOSTLY_BOLD = 0.4; // of a paste: more bold on top would drown its own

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

/** Bolds what isn't bold yet in a stretch; `added` lists exactly those parts, for Undo. */
function addBold(text, range) {
  const added = [];
  let n = 0;
  for (const r of splitRich(text)) {
    const start = Math.max(range.start, n), end = Math.min(range.end, n + r.t.length);
    n += r.t.length;
    if (start >= end) continue;
    if (r.size === 'lg' || r.size === 'xl') return { text, added: [] }; // a heading already stands out
    if (!r.bold && /[\p{L}\p{N}]/u.test(r.t.slice(start - n + r.t.length, end - n + r.t.length))) added.push({ start, end });
  }
  for (const at of added) text = setBold(text, at, true);
  return { text, added };
}

function setBold(text, range, on) {
  const runs = splitRich(text).filter(r => r.t);
  const start = fromWordPos(runs, range.start, false), end = fromWordPos(runs, range.end, true);
  const inside = runs.filter(r => r.start < end && r.start + r.t.length > start);
  // Only a stretch that is wholly the other way round.
  if (!inside.length || inside.some(r => r.bold === on)) return text;
  return toggleRichMarker(text, start, end, 'bold');
}

/** Bold words between two places, and how much of that stretch they are. */
function boldShare(text, range) {
  let n = 0, bold = 0;
  for (const r of splitRich(text)) {
    if (r.bold) bold += Math.max(0, Math.min(range.end, n + r.t.length) - Math.max(range.start, n));
    n += r.t.length;
  }
  return bold / Math.max(1, range.end - range.start);
}

/**
 * @returns {{notes, highlights, undo}|null} null when there was nothing new to
 * mark. Existing bold and highlights are left alone. A paste that arrives
 * mostly bold (`keepBold`) only gets bold in the sentences that have none.
 */
export function applyAutoFormat(notes, highlights, range, picks, { keepBold = false } = {}) {
  const all = words(notes);
  const part = all.slice(range.start, range.end);
  const homeOf = (sentence) => {
    const start = sentence ? part.indexOf(sentence) : -1;
    return start < 0 ? sentence && findPhrase(part, sentence) : { start, end: start + sentence.length, exact: true };
  };
  const locate = (phrase, sentence, at = 0) => {
    const home = homeOf(sentence);
    const f = (home && findPhrase(part, phrase, home.start + (home.exact ? at : 0))) || findPhrase(part, phrase);
    return f && { start: f.start + range.start, end: f.end + range.start };
  };

  let text = notes;
  const bold = [];
  const mostlyBold = keepBold && boldShare(notes, range) > MOSTLY_BOLD;
  for (const pick of picks.bold) {
    const at = locate(pick.text, pick.in, pick.at);
    if (!at) continue;
    const home = mostlyBold && homeOf(pick.in);
    if (home && boldShare(notes, { start: home.start + range.start, end: home.end + range.start }) > 0) continue;
    const next = addBold(text, at);
    text = next.text; bold.push(...next.added);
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
