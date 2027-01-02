// lib/recall/check.js — which AI questions are good enough to keep. Everything
// is checked against the note's own text; a question that fails is dropped.
import { plainNote, findInNote, words, sameWord } from './text.js';

const clean = (s, max) => String(s ?? '').replace(/==/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const list = (v) => (Array.isArray(v) ? v : []);
const same = (a, b) => { const x = words(a), y = words(b); return x.length > 0 && x.length === y.length && x.every((w, i) => sameWord(w, y[i])); };
const within = (a, b) => { const y = words(b); const x = words(a); return x.length > 0 && x.every(w => y.includes(w)); };
// Words the question may use although the note doesn't: how questions are asked.
const numbers = (s) => String(s).match(/\d+(?:\.\d+)?/g) || [];

/** One raw AI question → a question to save, or null. */
export function checkQuestion(raw, { title, notes, plain = plainNote(notes) }) {
  const kind = raw?.kind;
  const prompt = clean(raw?.prompt, 600);
  const accept = list(raw?.accept).map(a => clean(a, 120)).filter(Boolean).slice(0, 8);
  const inNote = (s) => numbers(s).every(n => numbers(plain).includes(n));
  if (!inNote(prompt)) return null;

  if (kind === 'facts') {
    const points = [];
    for (const p of list(raw.points)) {
      const line = findInNote(plain, clean(p?.line, 1000)), text = clean(p?.text, 200);
      // The point must be said by its own line, not only stand near it.
      if (!line || !text || !inNote(text)) continue;
      const w = words(text), has = words(line);
      if (w.filter(x => has.some(h => sameWord(h, x))).length < w.length * 0.6) continue;
      if (points.some(q => same(q.text, text))) continue;
      points.push({ text, accept: list(p.accept).map(a => clean(a, 120)).filter(a => a && inNote(a)).slice(0, 6), line });
    }
    if (points.length < 2) return null;
    const kept = points.slice(0, 4);
    return { kind, prompt: prompt || 'What matters most here?', options: [], answer: { points: kept },
      source_line: [...new Set(kept.map(p => p.line))].join('\n') };
  }

  const line = findInNote(plain, clean(raw?.line, 1000));
  if (!line || line.length < 8 || (!prompt && kind !== 'gap')) return null;

  if (kind === 'topic') {
    // The answer is the note's own title; the clue must not give it away.
    const given = words(prompt), named = words(title).filter(w => w.length > 3);
    if (!named.length || title.length > 90 || named.some(w => given.some(g => sameWord(g, w)))) return null;
    return { kind: 'mcq', prompt, options: [], answer: { text: title, topic: true }, source_line: line };
  }

  const correct = clean(raw?.correct, 160);
  if (!correct || !findInNote(line, correct)) return null; // the line must say it in those words
  if (kind === 'gap') {
    const whole = findInNote(line, correct);
    if (line.split(whole).length !== 2 || correct.split(' ').length > 4 || line.length > 400) return null;
    if (words(title).length && within(correct, title)) return null;
    return { kind, prompt: line.replace(whole, '____'), options: [], answer: { text: whole, accept: accept.filter(a => !same(a, whole)) }, source_line: line };
  }
  if (kind === 'mcq') {
    const wrong = [];
    for (const o of list(raw.wrong).map(x => clean(x, 160)).filter(Boolean)) {
      const there = findInNote(plain, o);
      // Every option comes from the note; one the source line also mentions could be right too.
      if (!there || findInNote(line, o) || within(o, correct) || within(correct, o) || accept.some(a => same(a, o)) || wrong.some(w => same(w, o))) continue;
      wrong.push(there);
    }
    if (wrong.length < 3 || within(correct, prompt)) return null;
    return { kind, prompt, options: wrong.slice(0, 3), answer: { text: correct, accept }, source_line: line };
  }
  return null;
}

/** The good ones out of an AI answer, without repeats and without any marked bad before. */
export function checkQuestions(raw, note, bad = []) {
  const plain = plainNote(note.notes), out = [];
  for (const r of list(raw?.questions)) {
    const q = checkQuestion(r, { ...note, plain });
    if (!q || [...out, ...bad].some(o => o.kind === q.kind && (same(o.prompt, q.prompt) || (q.kind !== 'facts' && o.source_line === q.source_line && same(o.answer?.text, q.answer.text))))) continue;
    out.push(q);
  }
  return out.slice(0, 5);
}
