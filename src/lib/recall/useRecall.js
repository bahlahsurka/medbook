// lib/recall/useRecall.js — the quiz inside one review session, shared by
// Review Queue and System Review. The screen keeps the notes, its place and the
// ratings; this keeps the quiz. `state` is saved with the session, so a round
// carries on at the same question after a pause, a closed app or a new device.
import { useCallback, useEffect, useRef, useState } from 'react';
import { enqueueRating } from '../ratingOutbox';
import { newId } from '../newId';
import { markLocally, scoreOf } from './text';
import { newRecall, restoreRecall, afterRating, orderNotes, roundSize, coldGap, coldTurn, undoRating, keepRating, COLD_MAX } from './session';
import { loadQuestions, makeInBackground, questionFor, usedKeys, dropQuestion, markWithAI } from './questions';
import { takeOwed, owedIds } from './owed';

const KINDS = ['facts', 'mcq', 'gap'];

/**
 * screen: { userId, active, sessionId(), queue, idx, actions, entries, patchEntry(id, fields), setAction(id, action|null), onRoundEnd(kind) }
 * entries: every note this screen may ask about or take topics from.
 */
export function useRecall(screen) {
  const now = useRef(screen); now.current = screen;
  const [state, setState] = useState(newRecall);
  const ref = useRef(state);
  const set = useCallback((next) => { ref.current = typeof next === 'function' ? next(ref.current) : next; setState(ref.current); }, []);

  // Saved questions first, then the missing ones, a few notes ahead.
  const { active, queue, idx } = screen;
  useEffect(() => { const ids = owedIds(screen.userId); if (ids.size) loadQuestions(now.current.entries().filter(e => ids.has(e.id))); }, [screen.userId]);
  useEffect(() => { if (active && queue?.length) loadQuestions(queue.slice(0, 400)); }, [active, queue?.length, screen.userId]);
  useEffect(() => {
    if (!active) return undefined;
    return makeInBackground(() => { const s = now.current; return (s.queue || []).slice(Math.max(0, s.idx - 10), s.idx + 12); });
  }, [active]);

  const entryOf = (id) => now.current.queue?.find(e => e.id === id) || now.current.entries().find(e => e.id === id);
  const pool = () => { const q = now.current.queue || [], ids = new Set(q.map(e => e.id)); return [...q, ...now.current.entries().filter(e => !ids.has(e.id))]; };

  const send = (attempt, q, fields) => {
    const { userId } = now.current;
    if (!userId) return;
    const question = q.local ? { note_hash: q.note_hash, kind: q.kind, prompt: q.prompt, options: q.options, answer: q.answer, source_line: q.source_line } : null;
    enqueueRating(userId, { id: newId(), kind: 'recall', itemId: attempt.entry_id, reviewedAt: attempt.changed_at, payload: { ...attempt, question }, ...(fields ? { newFields: fields } : {}) });
  };

  const open = (kind, picks, size, extra = {}) => {
    let rs = ref.current;
    const items = [], others = pool();
    for (const p of picks) {
      if (items.length === size) break;
      const entry = entryOf(p.id);
      const q = entry && questionFor(entry, { want: KINDS[items.length % 3], used: rs.used, pool: others });
      if (!q) continue;
      rs = { ...rs, used: [...rs.used, ...usedKeys(q)] };
      items.push({ entryId: p.id, title: entry.title, system: entry.system, q, phase: 'ask', draft: '', askedAt: new Date().toISOString(), ...(p.action ? { action: p.action } : {}) });
    }
    if (!items.length) return false;
    set({ ...rs, round: { kind, items, pos: 0, size: items.length, ...extra } });
    return true;
  };

  const rated = (q, actions) => (q || []).filter(e => actions[e.id]).map(e => ({ id: e.id, rating: actions[e.id].rating }));

  const start = ({ owed = true, queue: q = [], saved } = {}) => {
    if (saved) { set(restoreRecall(saved)); return true; }
    set(newRecall());
    const { userId, entries } = now.current;
    const left = owed && userId ? takeOwed(userId, entries(), new Set(q.map(e => e.id))) : [];
    return left.length > 0 && open('owed', orderNotes(left.map(i => ({ id: i.entryId, rating: i.action.rating, action: i.action })), 4), 4);
  };

  /** After a rating (with the screen's newest queue and actions). True when a checkpoint opened. */
  const rate = (count, left, q, actions) => {
    const { due, rs } = afterRating(ref.current, count, left);
    set(rs);
    return due && open('checkpoint', orderNotes(rated(q, actions).filter(n => !rs.asked[n.id]), 4), 4);
  };
  /** All notes done. True when a final round opened. */
  const finish = (q, actions) => {
    const list = rated(q, actions), size = roundSize('final', list.length);
    return list.length > 0 && open('final', orderNotes(list, size, ref.current.asked), size);
  };
  /** Before a note is shown: sometimes one question first, if it has been a day or more. */
  const cold = (entry) => {
    const rs = ref.current;
    if (!entry || rs.round || rs.coldAsked >= COLD_MAX || rs.cold.includes(entry.id) || now.current.actions[entry.id]) return false;
    const gap = coldGap(entry);
    if (!gap) return false;
    set({ ...rs, cold: [...rs.cold, entry.id] });
    if (!coldTurn(now.current.sessionId(), entry.id) || !open('cold', [{ id: entry.id }], 1, { gap })) return false;
    set(r => ({ ...r, coldAsked: r.coldAsked + 1 }));
    return true;
  };

  const patch = (fn) => set(rs => (rs.round ? { ...rs, round: { ...rs.round, items: rs.round.items.map((i, n) => (n === rs.round.pos ? { ...i, ...fn(i) } : i)) } } : rs));
  const current = () => { const r = ref.current.round; return r ? r.items[r.pos] : null; };

  const close = () => { const kind = ref.current.round?.kind; if (!kind) return; set(rs => ({ ...rs, round: null })); now.current.onRoundEnd(kind); };
  const next = () => {
    const r = ref.current.round;
    if (!r) return;
    if (r.pos + 1 >= r.items.length) close(); else set(rs => ({ ...rs, round: { ...rs.round, pos: rs.round.pos + 1 } }));
  };

  const settle = (result, points) => {
    const item = current(), { round } = ref.current;
    if (!item || item.phase === 'marked') return;
    const at = new Date().toISOString();
    if (item.again) { // the second try is kept, but the first one decided
      const attempt = { ...keepFirst(item.again), retry_result: result };
      send(attempt, item.again.q);
      set(rs => ({ ...rs, misses: rs.misses.map(m => (m.attempt.id === attempt.id ? { ...m, attempt } : m)) }));
      patch(() => ({ phase: 'marked', result, points }));
      return;
    }
    let attempt = { id: newId(), entry_id: item.entryId, question_id: item.q.id, session_id: now.current.sessionId() || null, system: item.system,
      round: round.kind === 'cold' || round.kind === 'final' ? round.kind : 'checkpoint', result, retry_result: null, voided: false,
      gap_days: round.kind === 'cold' ? round.gap : null, asked_at: item.askedAt, changed_at: at, undo: null };
    const action = item.action || now.current.actions[item.entryId], entry = entryOf(item.entryId);
    let fields = null, miss = null;
    if (result === 'missed' && round.kind !== 'cold' && action && entry) {
      ({ attempt, fields } = undoRating(attempt, action, entry));
      miss = { entryId: item.entryId, title: item.title, system: item.system, action, attempt, q: item.q };
      now.current.patchEntry(item.entryId, fields);
      now.current.setAction(item.entryId, null);
    }
    send(attempt, item.q, fields);
    set(rs => {
      let used = rs.used, items = rs.round.items;
      if (result === 'missed' && round.kind !== 'cold' && entry) { // once more, in another way, before the round ends
        const q = questionFor(entry, { avoid: item.q.kind, used, pool: pool() }) || item.q;
        used = [...used, ...usedKeys(q)];
        items = [...items, { entryId: item.entryId, title: item.title, system: item.system, q, phase: 'ask', draft: '', again: { attempt, q: item.q } }];
      }
      return { ...rs, used, misses: miss ? [...rs.misses, miss] : rs.misses, round: { ...rs.round, items },
        asked: round.kind === 'cold' ? rs.asked : { ...rs.asked, [item.entryId]: result } };
    });
    patch(() => ({ phase: 'marked', result, points, attempt }));
  };
  // The newest copy of a first answer: it may have been changed since the second question was lined up.
  const keepFirst = ({ attempt }) => {
    const live = ref.current.misses.find(m => m.attempt.id === attempt.id)?.attempt || attempt;
    return { ...live, changed_at: new Date(Math.max(Date.now(), new Date(live.changed_at).getTime() + 1)).toISOString() };
  };

  const answer = async (text) => {
    const item = current();
    if (!item || item.phase !== 'ask') return;
    if (item.q.kind === 'mcq') { patch(() => ({ draft: text })); settle(text === item.q.answer.text ? 'got' : 'missed'); return; }
    const local = markLocally(item.q, text);
    patch(() => ({ draft: text, phase: 'checking', points: local.points }));
    if (local.sure) { settle(local.result, local.points); return; }
    const right = await markWithAI(item.q, text);
    const still = current();
    if (still?.q.id !== item.q.id || still.phase !== 'checking') return; // moved on, or marking it by hand
    if (!right) { patch(() => ({ phase: 'choose' })); return; }
    const points = item.q.kind === 'facts' ? right.map((r, n) => r || local.points[n] === true) : null;
    settle(points ? scoreOf(points) : (right[0] ? 'got' : 'missed'), points || undefined);
  };

  /** Takes a miss back: 'right' (I was right), 'bad' (Bad question) or 'keep' (Keep my rating). */
  const takeBack = (attempt, q, entryId, how) => {
    const change = how === 'right' ? { result: 'got' } : how === 'bad' ? { voided: true } : {};
    const miss = ref.current.misses.find(m => m.attempt.id === attempt.id);
    const out = keepRating(miss?.attempt || attempt, entryOf(entryId), change);
    if (miss && out.fields) { now.current.patchEntry(entryId, out.fields); now.current.setAction(entryId, { ...miss.action, after: { ...miss.action.after, last_reviewed: out.attempt.changed_at } }); }
    send(out.attempt, q, out.fields);
    if (how === 'bad') dropQuestion(entryId, q);
    const asked = { ...ref.current.asked };
    if (how === 'bad') delete asked[entryId]; // it may still be asked something better
    else if (asked[entryId]) asked[entryId] = 'got';
    set(rs => ({ ...rs, asked, misses: rs.misses.filter(m => m.attempt.id !== attempt.id),
      round: rs.round && { ...rs.round, items: rs.round.items.filter(i => i.again?.attempt.id !== attempt.id) } }));
  };

  return {
    state, round: state.round, start, rate, finish, cold,
    reset: () => set(newRecall()),
    /** The screen's Previous went back to this note: its miss is settled by rating it again. */
    forget: (entryId) => { const had = ref.current.misses.some(m => m.entryId === entryId); if (had) set(rs => ({ ...rs, misses: rs.misses.filter(m => m.entryId !== entryId) })); return had; },
    answer, next, skip: close, settle,
    draft: (text) => patch(() => ({ draft: text })),
    chooseMyself: () => patch(i => (i.phase === 'checking' ? { phase: 'choose' } : {})),
    wasRight: () => { const i = current(); takeBack(i.attempt, i.q, i.entryId, 'right'); next(); },
    badQuestion: () => {
      const i = current();
      if (i.again) { // only the second question was bad: it goes, the first answer stands
        send({ ...i.again.attempt, id: newId(), question_id: i.q.id, voided: true, undo: null, retry_result: null, changed_at: new Date().toISOString() }, i.q);
        dropQuestion(i.entryId, i.q);
      } else takeBack(i.attempt, i.q, i.entryId, 'bad');
      next();
    },
    keep: (miss) => takeBack(miss.attempt, miss.q, miss.entryId, 'keep'),
  };
}
