// lib/recall/questions.js — getting questions ready without ever making the
// student wait: saved ones are read when a session starts, missing ones are
// made in the background one note at a time, and until they arrive (or
// offline) the device makes its own from the note's highlights and key points.
import { supabase } from '../supabase';
import { newId } from '../newId';
import { contentHashHex } from '../contentHash';
import { hasEnoughText, makeGaps, words } from './text';
import { topicOptions } from './session';

const AI_ON = process.env.REACT_APP_AI_ENABLED === 'true';
const PAUSE_MS = 12000;          // between two notes, so other AI features always get a turn
const BUSY_MS = 3 * 60000;
const store = new Map();         // entryId → { notes, hash, saved, bad }
let stoppedUntil = 0;

const known = (entry) => { const s = store.get(entry.id); return s && s.notes === entry.notes ? s : null; };
const keep = (entry, hash, rows) => store.set(entry.id, { notes: entry.notes, hash,
  saved: rows.filter(q => !q.bad_at && q.note_hash === hash && q.slot != null), bad: rows.filter(q => q.bad_at) });

/** Reads the saved questions of notes not looked up yet. */
export async function loadQuestions(entries) {
  const todo = entries.filter(e => hasEnoughText(e.notes) && !known(e));
  for (let i = 0; i < todo.length; i += 80) {
    const part = todo.slice(i, i + 80);
    try {
      const { data, error } = await supabase.from('recall_questions').select('*').in('entry_id', part.map(e => e.id)).limit(1000);
      if (error || !Array.isArray(data)) return;
      const hashes = await Promise.all(part.map(e => contentHashHex(e.notes)));
      part.forEach((e, n) => keep(e, hashes[n], data.filter(q => q.entry_id === e.id)));
    } catch { return; /* offline: the device's own questions are used */ }
  }
}

async function post(body, signal) {
  const { data } = await supabase.auth.getSession();
  if (!data?.session) return { status: 401 };
  const res = await fetch('/api/key-points', { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}

/** Makes missing questions one note at a time until stopped. `upcoming()` lists the notes that matter now. */
export function makeInBackground(upcoming) {
  if (!AI_ON) return () => {};
  let live = true, timer = null;
  const tried = new Set();
  const step = async () => {
    let wait = PAUSE_MS;
    const entry = navigator.onLine === false || Date.now() < stoppedUntil ? null : upcoming().find(e => {
      const s = known(e);
      return s && s.hash && !s.saved.length && !s.bad.some(q => q.note_hash === s.hash && q.slot != null) && !tried.has(e.id);
    });
    if (entry) {
      tried.add(entry.id);
      try {
        const { status, body } = await post({ recall: 'make', entryId: entry.id });
        if (status === 200 && Array.isArray(body?.questions)) keep(entry, known(entry)?.hash, [...body.questions, ...(known(entry)?.bad || [])]);
        else if (status === 429 || status === 504) { tried.delete(entry.id); stoppedUntil = Date.now() + BUSY_MS; } 
        else if (status === 503 || status === 401 || status === 500) stoppedUntil = Date.now() + 10 * BUSY_MS;
      } catch { tried.delete(entry.id); }
    } else wait = 5000;
    if (live) timer = setTimeout(step, wait);
  };
  timer = setTimeout(step, 1500);
  return () => { live = false; clearTimeout(timer); };
}

const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const sayingOf = (q) => words(q.prompt).join(' ');
/** What marks a question as already asked: its id, and for the device's own ones its words. */
export const usedKeys = (q) => [q.id, sayingOf(q)];

/**
 * One question about a note, ready to show, or null when it has nothing to ask.
 * `want`: the kind to prefer. `avoid`: for the second try, the kind just missed.
 */
export function questionFor(entry, { want, avoid, used = [], pool = [] } = {}) {
  if (!hasEnoughText(entry?.notes)) return null;
  const s = known(entry), asked = new Set(used);
  const fresh = (q) => !usedKeys(q).some(k => asked.has(k));
  const ready = (q) => {
    if (q.kind !== 'mcq') return q;
    const wrong = q.answer.topic ? topicOptions(q, entry, shuffle(pool.slice(0, 40)).concat(shuffle(pool.slice(40)))) : q.options;
    return wrong?.length === 3 ? { ...q, options: shuffle([...wrong, q.answer.text]) } : null;
  };
  const badWords = new Set((s?.bad || []).map(sayingOf));
  const saved = shuffle((s?.saved || []).filter(fresh));
  const own = makeGaps(entry, 8).map(q => ({ ...q, id: newId(), note_hash: s?.hash || '', local: true })).filter(q => fresh(q) && !badWords.has(sayingOf(q)));
  const like = (k) => saved.filter(q => q.kind === k);
  const order = avoid ? [...saved.filter(q => q.kind !== avoid), ...own, ...like(avoid)] : [...like(want), ...saved.filter(q => q.kind !== want), ...own];
  for (const q of order) {
    const r = ready(q);
    if (r) { const { id, kind, prompt, options, answer, source_line, note_hash, local } = r; return { id, kind, prompt, options, answer, source_line, note_hash, local: !!local }; }
  }
  return null;
}

/** A bad question never comes back (the account is told through the offline queue). */
export function dropQuestion(entryId, q) {
  const s = store.get(entryId);
  if (s) store.set(entryId, { ...s, saved: s.saved.filter(x => x.id !== q.id), bad: [...s.bad, { ...q, slot: q.local ? null : 0 }] });
}

/** Asks the AI to mark. Resolves to [true, false, …] or null when it can't say in time. */
export async function markWithAI(question, answer) {
  if (!AI_ON || navigator.onLine === false) return null;
  const points = question.kind === 'facts' ? question.answer.points.map(p => p.text) : [question.answer.text];
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 9000);
  try {
    const { status, body } = await post({ recall: 'mark', question: question.prompt, points, line: question.source_line, answer: String(answer).slice(0, 1000) }, stop.signal);
    return status === 200 && body?.right?.length === points.length ? body.right : null;
  } catch { return null; } finally { clearTimeout(timer); }
}
