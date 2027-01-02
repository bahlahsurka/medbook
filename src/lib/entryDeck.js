import { supabase } from './supabase';
import { isRewordingOf } from '../services/ai/FlashcardsPromptBuilder';

// The link between an entry's suggested flashcards (entries.ai_sections) and
// the student's deck (the `flashcards` table). A suggestion is "in the deck"
// when the deck holds the same text from this entry or its system, so every
// edit changes both sides together; otherwise an edited card would
// look new and could be added a second time.

const COLS = 'id, question, answer, system, source_entry_id';
const trim = (s) => String(s || '').trim();

/** Deck rows that may belong to these cards. Throws when they can't be read. */
export async function fetchDeckRows({ userId, entryId, cards }) {
  const fronts = [...new Set((cards || []).map(c => trim(c.front)).filter(Boolean))];
  if (!userId || !fronts.length) return [];
  const mine = () => supabase.from('flashcards').select(COLS).eq('user_id', userId);
  const results = await Promise.all([mine().eq('source_entry_id', entryId), mine().in('question', fronts)]);
  const byId = new Map();
  for (const { data, error } of results) {
    if (error) throw new Error(error.message);
    (data || []).forEach(r => byId.set(r.id, r));
  }
  return [...byId.values()];
}

const FRESH_MS = 60000;
/**
 * One open entry's view of its deck cards. Reading the same cards again within
 * a minute costs no request: adding suggestions one by one used to re-read the
 * deck every time. `set` records what this screen just changed. A minute later,
 * or for a card not read yet, the deck is read again.
 */
export function createDeckReader(fetchRows = fetchDeckRows) {
  let at = 0, fronts = new Set(), rows = [], pending = null;
  return {
    rows: () => rows,
    set(next) { rows = next; if (pending) { pending = null; at = 0; } }, // a read under way may not have the change
    async read(args) {
      const asked = (args.cards || []).map(c => trim(c.front)).filter(Boolean);
      if (Date.now() - at < FRESH_MS && asked.every(f => fronts.has(f))) { if (pending) await pending; return rows; }
      at = Date.now(); fronts = new Set(asked);
      const mine = pending = fetchRows(args);
      try {
        const got = await mine;
        if (pending === mine) { rows = got; pending = null; }
        return got;
      } catch (e) { if (pending === mine) { pending = null; at = 0; } throw e; }
    },
  };
}

/**
 * For each card: { status: 'in', row } when the deck has it word for word,
 * { status: 'similar', row } when the deck has another wording of it (the
 * same question with another answer, or the same fact from this entry),
 * else { status: null, row: null }.
 */
export function matchDeck(cards, rows, { entryId, system }) {
  const list = rows || [];
  const own = list.filter(r => r.source_entry_id === entryId);
  const near = [...own, ...list.filter(r => r.source_entry_id !== entryId && r.system === system)];
  const out = (cards || []).map(c => {
    const asked = near.filter(r => trim(r.question) === trim(c.front));
    const row = asked.find(r => trim(r.answer) === trim(c.back));
    if (row) return { status: 'in', row };
    return asked[0] ? { status: 'similar', row: asked[0] } : { status: null, row: null };
  });
  const used = new Set(out.filter(m => m.row).map(m => m.row.id));
  return out.map((m, i) => {
    if (m.row) return m;
    const row = own.find(r => !used.has(r.id) && isRewordingOf(cards[i], { front: r.question, back: r.answer }));
    if (!row) return m;
    used.add(row.id);
    return { status: 'similar', row };
  });
}

/**
 * Rewrites a deck card in place: same row, so its review progress stays.
 * Identical copies filed under other systems change with it.
 */
export async function updateDeckCard({ userId, row, rows, front, back }) {
  const ids = [row.id, ...(rows || []).filter(r => r.id !== row.id
    && r.question === row.question && r.answer === row.answer).map(r => r.id)];
  const { data, error } = await supabase.from('flashcards')
    .update({ question: trim(front), answer: trim(back) })
    .in('id', ids).eq('user_id', userId).select(COLS);
  if (error) throw new Error(error.message);
  return data || [];
}

/**
 * The deck cards an entry's Re-generate replaces: every card added from this
 * entry or from its copies in other systems (same title and notes), plus an
 * unlinked card in its system with exactly the text of a current suggestion.
 * Cards the student wrote in My Cards have no entry link, so they never count.
 */
export async function fetchGeneratedRows({ userId, entry, cards }) {
  if (!userId) return [];
  const { data: twins, error } = await supabase.from('entries').select('id, notes').eq('user_id', userId).eq('title', entry.title);
  if (error) throw new Error(error.message);
  const ids = [entry.id, ...(twins || []).filter(r => r.id !== entry.id && trim(r.notes) && trim(r.notes) === trim(entry.notes)).map(r => r.id)];
  const { data: linked, error: linkErr } = await supabase.from('flashcards').select(COLS).eq('user_id', userId).in('source_entry_id', ids);
  if (linkErr) throw new Error(linkErr.message);
  const rows = await fetchDeckRows({ userId, entryId: entry.id, cards });
  const unlinked = rows.filter(r => !r.source_entry_id && r.system === entry.system
    && (cards || []).some(c => trim(c.front) === trim(r.question) && trim(c.back) === trim(r.answer)));
  return [...(linked || []), ...unlinked];
}

/**
 * The deck cards that go when suggestion `i` is deleted from its entry: its
 * own card, in this or its older wording, and the copies filed under other
 * systems. A deck card that another suggestion still stands for is kept.
 */
export async function fetchRowsOfCard({ userId, entry, cards, i }) {
  const [generated, rows] = await Promise.all([
    fetchGeneratedRows({ userId, entry, cards }), fetchDeckRows({ userId, entryId: entry.id, cards })]);
  const match = matchDeck(cards, rows, { entryId: entry.id, system: entry.system });
  const { status, row } = match[i];
  const same = (r, front, back) => trim(r.question) === trim(front) && trim(r.answer) === trim(back);
  const kept = (r) => cards.some((c, j) => j !== i && (match[j].row?.id === r.id || same(r, c.front, c.back)));
  const own = generated.filter(r => same(r, cards[i].front, cards[i].back) || (row && same(r, row.question, row.answer)));
  const all = new Map([...own, ...(status === 'in' ? [row] : [])].map(r => [r.id, r]));
  return [...all.values()].filter(r => !kept(r));
}

/** Deletes these deck cards, with their review progress. */
export async function removeDeckCards({ userId, ids }) {
  const { error } = await supabase.from('flashcards').delete().in('id', ids).eq('user_id', userId);
  if (error) throw new Error(error.message);
}

/**
 * A card edited in My Cards: give the entry it came from the same text.
 * Best effort (the deck card is already saved). Returns the entry's patch.
 */
export async function syncEntryCard({ entryId, oldQuestion, question, answer }) {
  try {
    const { data: entry } = await supabase.from('entries').select('id, system, ai_sections').eq('id', entryId).maybeSingle();
    const cards = entry?.ai_sections?.flashcards;
    if (!Array.isArray(cards) || !cards.some(c => trim(c.front) === trim(oldQuestion))) return null;
    const flashcards = cards.map(c => (trim(c.front) === trim(oldQuestion) ? { ...c, front: question, back: answer, edited: true } : c));
    const fields = { ai_sections: { ...entry.ai_sections, flashcards } };
    const { error } = await supabase.from('entries').update(fields).eq('id', entry.id);
    return error ? null : { id: entry.id, system: entry.system, fields };
  } catch { return null; }
}
