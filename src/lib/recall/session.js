// lib/recall/session.js — the quiz's rules: when it appears, which notes it
// asks about, and what an answer does to a note. Plain functions, no screen.
import { words } from './text';

export const CHECK_EVERY = 10, CHECK_SIZE = 4, FINAL_SIZE = 8, SHORT_SIZE = 3, COLD_MAX = 5;
const DAY = 86400000;

export const newRecall = () => ({
  asked: {},      // entryId → result of its first try
  used: [],       // questions asked in this session, never repeated
  nextAt: CHECK_EVERY,
  cold: [],       // notes already considered for a cold question
  coldAsked: 0,
  misses: [],     // notes coming back tomorrow
  round: null,
});

/** A saved session's quiz, ready to carry on. An answer that was being checked is asked for again. */
export function restoreRecall(saved) {
  const rs = { ...newRecall(), ...(saved && typeof saved === 'object' ? saved : {}) };
  if (!rs.round) return rs;
  return { ...rs, round: { ...rs.round, items: rs.round.items.map(i => (i.phase === 'checking' ? { ...i, phase: 'ask' } : i)) } };
}

/** After a rating: is a checkpoint due, and when is the next one? `left` = notes still to come. */
export function afterRating(rs, rated, left) {
  if (rated < rs.nextAt) return { due: false, rs };
  const nextAt = (Math.floor(rated / CHECK_EVERY) + 1) * CHECK_EVERY;
  return { due: left > 3, rs: { ...rs, nextAt } };
}

/**
 * The notes to ask about, best first. `rated` is [{ id, rating }] in the order
 * they were studied. Half the round goes to the earliest notes, the rest to
 * ones rated Again or Hard; then whatever is left, earliest first.
 */
export function orderNotes(rated, size, asked = {}) {
  const rank = (list) => {
    const early = list.slice(0, Math.ceil(size / 2));
    const hard = list.filter(n => !early.includes(n) && (n.rating === 'again' || n.rating === 'hard'));
    return [...new Set([...early, ...hard, ...list])];
  };
  return [...rank(rated.filter(n => !asked[n.id])), ...rank(rated.filter(n => asked[n.id] && asked[n.id] !== 'missed'))];
}

export const roundSize = (kind, ratedCount) => (kind === 'final' ? (ratedCount < 5 ? SHORT_SIZE : FINAL_SIZE) : CHECK_SIZE);

/** Whole days since the note was last reviewed, when it is due and at least one has passed. */
export function coldGap(entry, now = Date.now()) {
  if (!entry?.last_reviewed || !entry.next_review || new Date(entry.next_review).getTime() > now) return 0;
  return Math.max(0, Math.floor((now - new Date(entry.last_reviewed).getTime()) / DAY));
}
/** "Sometimes": about every second due note, the same answer each time it's asked for one session. */
export const coldTurn = (sessionId, entryId) => [...`${sessionId}${entryId}`].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 2 === 0;

/** Three other topics to choose from, never one whose own note fits the clue as well. */
export function topicOptions(question, entry, pool) {
  const clue = [...new Set(words(question.prompt))], mine = words(entry.title).join(' ');
  const out = [], seen = new Set([mine]);
  for (const e of pool) {
    if (e.id === entry.id || !e.title || e.title.length > 90) continue;
    const name = words(e.title).join(' ');
    if (!name || seen.has(name) || [...seen].some(s => s.includes(name) || name.includes(s))) continue;
    const theirs = new Set(words(`${e.title} ${e.notes}`));
    if (clue.filter(w => theirs.has(w)).length >= clue.length * 0.6) continue;
    seen.add(name); out.push(e.title);
    if (out.length === 3) return out;
  }
  return null;
}

/**
 * The notes of a saved session as they are now. Ratings made on another device
 * are filled in from the session itself if they haven't reached this copy yet;
 * notes still to come that were rated elsewhere since it began are left out.
 */
export function resumeNotes(saved, entries) {
  const byId = new Map(entries.map(e => [e.id, e])), actions = saved.actions || {}, at = (v) => new Date(v || 0).getTime();
  const all = (saved.entryIds || []).map(id => byId.get(id)).filter(Boolean).map(e => {
    const after = actions[e.id]?.after;
    return after && at(after.last_reviewed) > at(e.last_reviewed) ? { ...e, ...after } : e;
  });
  const place = saved.idx || 0;
  const rest = all.filter((e, i) => i < place || actions[e.id] || e.recall_missed_at
    || !saved.createdAt || at(e.last_reviewed) <= at(saved.createdAt));
  return rest.length > place ? rest : all;
}

export const startOfTomorrow = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();

const later = (...times) => new Date(Math.max(Date.now(), ...times.map(t => (new Date(t || 0).getTime() || 0) + 1))).toISOString();

/** A miss: the note's values from before its rating, due tomorrow. `entry` is the note as it is now. */
export function undoRating(attempt, action, entry) {
  const changed_at = later(action.after?.last_reviewed, entry.last_reviewed, attempt.changed_at);
  const pick = ({ review_interval, ease_factor, review_count }) => ({ review_interval, ease_factor, review_count });
  const after = action.after || entry, due = startOfTomorrow();
  return {
    attempt: { ...attempt, changed_at, undo: { state: 'undone', rating_id: action.ratingId, rating: action.rating, reviewed_at: after.last_reviewed,
      before: pick(action.previousState), after: { ...pick(after), next_review: after.next_review }, due_tomorrow: due } },
    fields: { ...pick(action.previousState), next_review: due, last_reviewed: changed_at, recall_missed_at: changed_at },
  };
}

/** Takes an undo back (I was right, Bad question, Keep my rating). No fields when the note was rated again since. */
export function keepRating(attempt, entry, change = {}) {
  const changed_at = later(attempt.changed_at);
  if (!attempt.undo) return { attempt: { ...attempt, ...change, changed_at }, fields: null };
  const ratedSince = entry?.last_reviewed && new Date(entry.last_reviewed) > new Date(attempt.changed_at);
  return {
    attempt: { ...attempt, ...change, changed_at, undo: { ...attempt.undo, state: 'kept' } },
    fields: !entry || ratedSince ? null : { ...attempt.undo.after, last_reviewed: changed_at, recall_missed_at: null },
  };
}
