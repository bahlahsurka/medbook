// The recall quiz's part of /api/key-points (every Vercel function is in use).
//   { recall: 'make', entryId }                → { questions }   made, checked and saved
//   { recall: 'mark', question, points, line, answer } → { right: [true, false] }
import { createClient } from '@supabase/supabase-js';
import { allowAI } from './dailyLimit.js';
import { runAI, AIRouteError, statusForRouteKind } from './aiRouter.js';
import { compressNotesForAI } from './noteCompression.js';
import { computeContentHash } from './contentHash.js';
import { checkQuestions } from '../../lib/recall/check.js';
import { hasEnoughText } from '../../lib/recall/text.js';
import { MAKE_SCHEMA, MAKE_INSTRUCTION, makePrompt, MARK_SCHEMA, MARK_INSTRUCTION, markPrompt } from './recallPrompts.js';

const COLUMNS = 'id, entry_id, note_hash, slot, kind, prompt, options, answer, source_line, bad_at';
// Kept apart from the 200 a day for everything else, so the quiz can never use those up.
const MAKE_LIMIT = { key: 'recall', max: 60 };
const MARK_LIMIT = { key: 'recall-mark', max: 150 };

const fail = (res, e) => {
  if (!(e instanceof AIRouteError)) throw e;
  return res.status(statusForRouteKind(e.kind)).json({ error: e.message, kind: e.kind });
};

async function countUse(provider) {
  try {
    await createClient(process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
      .rpc('increment_ai_usage', { p_provider: provider });
  } catch { /* for information only */ }
}

async function make(req, res, db, user) {
  const { entryId } = req.body;
  if (typeof entryId !== 'string' || !entryId.trim()) return res.status(400).json({ error: 'entryId is required.', kind: 'validation' });
  const { data: entry } = await db.from('entries').select('id, user_id, title, notes, highlights').eq('id', entryId).maybeSingle();
  if (!entry || entry.user_id !== user.id) return res.status(404).json({ error: 'Entry not found.', kind: 'not_found' });
  if (!hasEnoughText(entry.notes)) return res.status(200).json({ questions: [] });

  const hash = computeContentHash(entry.notes, '');
  const { data: saved, error: readErr } = await db.from('recall_questions').select(COLUMNS).eq('entry_id', entryId);
  if (readErr) return res.status(503).json({ error: 'The quiz isn’t set up yet.', kind: 'config' }); // never spend AI on what can't be saved
  const current = saved.filter(q => q.note_hash === hash && q.slot != null);
  if (current.length) return res.status(200).json({ questions: current.filter(q => !q.bad_at) });
  if (!await allowAI(res, user.id, String(entry.notes), MAKE_LIMIT)) return undefined;

  const bad = saved.filter(q => q.bad_at);
  let result;
  try {
    result = await runAI({
      feature: 'recallMake', label: 'recall', noteChars: entry.notes.length,
      // Not the lanes the rest of the app leans on most (Groq's small model, Gemini).
      lanes: ['groq_large', 'openrouter', 'cloudflare'],
      task: { systemInstruction: MAKE_INSTRUCTION, prompt: makePrompt(entry.title, compressNotesForAI(entry.notes, entry.highlights)),
        responseSchema: MAKE_SCHEMA, schemaName: 'medbook_recall' },
      parse: (raw) => {
        const good = checkQuestions(JSON.parse(raw), entry, bad);
        if (!good.length) throw Object.assign(new Error('no question passed the checks'), { kind: 'invalid_output' });
        return good;
      },
    });
  } catch (e) { return fail(res, e); }
  await countUse(result.provider);

  // Questions for older text go; the ones marked bad stay, so they can't come back.
  await db.from('recall_questions').delete().eq('entry_id', entryId).neq('note_hash', hash).is('bad_at', null);
  const rows = result.value.map((q, slot) => ({ ...q, entry_id: entryId, note_hash: hash, slot }));
  const { data: added, error } = await db.from('recall_questions').insert(rows).select(COLUMNS);
  if (!error) return res.status(200).json({ questions: added });
  // Another device saved its set for the same text a moment ago: use that one.
  const { data: theirs } = await db.from('recall_questions').select(COLUMNS).eq('entry_id', entryId).eq('note_hash', hash).is('bad_at', null);
  return res.status(theirs?.length ? 200 : 503).json({ questions: theirs || [] });
}

async function mark(req, res, user) {
  const { question, points, line, answer } = req.body;
  const ok = (s, max) => typeof s === 'string' && s.trim() && s.length <= max;
  if (!ok(question, 2000) || !ok(line, 4000) || !ok(answer, 1000) || !Array.isArray(points) || !points.length || points.length > 6 || !points.every(p => ok(p, 300))) {
    return res.status(400).json({ error: 'Nothing to mark.', kind: 'validation' });
  }
  if (!await allowAI(res, user.id, '', MARK_LIMIT)) return undefined;
  try {
    const { value, provider } = await runAI({
      feature: 'recallMark', label: 'recall-mark', deadlineMs: 14_000,
      lanes: ['groq', 'groq_large', 'cloudflare'],
      task: { systemInstruction: MARK_INSTRUCTION, prompt: markPrompt(question, points, line, answer), responseSchema: MARK_SCHEMA, schemaName: 'medbook_recall_mark' },
      parse: (raw) => {
        const { right } = JSON.parse(raw);
        if (!Array.isArray(right) || right.length !== points.length || !right.every(r => typeof r === 'boolean')) throw Object.assign(new Error('wrong shape'), { kind: 'invalid_output' });
        return right;
      },
    });
    await countUse(provider);
    return res.status(200).json({ right: value });
  } catch (e) { return fail(res, e); }
}

export const recallHandler = (req, res, db, user) => (req.body.recall === 'mark' ? mark(req, res, user) : make(req, res, db, user));
