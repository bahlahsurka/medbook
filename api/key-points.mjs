// api/key-points.mjs
//
// Phase 5: generates the new "Key Points" summary — a dedicated Groq task,
// completely independent of api/analyze.mjs's existing six-section
// analysis (which stays untouched; see KeyPointsPromptBuilder.js's own
// header for why: that pipeline is also "the flashcard generation
// pipeline" the Phase 5 brief explicitly protects). Mirrors api/visualize.mjs's
// security/fetch pattern — entryId only from the client, entry.notes
// fetched here server-side through an RLS-scoped Supabase client, never
// trusted from the request body — rather than api/analyze.mjs's older
// "client sends reviewText directly" shape, since every other Phase 1-4
// endpoint already established the stricter pattern and there's no reason
// for a brand-new endpoint to regress to the older one.
//
// No caching/claim/dedup machinery here, unlike api/visualize.mjs — Key
// Points is ONE artifact per entry (not six independently-cacheable
// types), and the client already decides when to call this exactly the
// way it already decides when to call the old /api/analyze (an explicit
// Generate/Regenerate click, never automatic). The CLIENT writes the
// result into entries.ai_sections.keyPoints (merged alongside whatever
// the old six-section fields currently hold — see DetailView.js's own
// merge-safety comment), not this endpoint — same division of
// responsibility api/analyze.mjs already has with DetailView.js.

import { createClient } from '@supabase/supabase-js';
import { allowAI } from '../src/services/ai/dailyLimit.js';
import { runAI, AIRouteError, statusForRouteKind, LONG_NOTE_CHARS } from '../src/services/ai/aiRouter.js';
import { compressNotesForAI, withHighlightInstruction } from '../src/services/ai/noteCompression.js';
import { buildKeyPointsPrompt, KEY_POINTS_SYSTEM_INSTRUCTION, GROQ_KEY_POINTS_SCHEMA, GEMINI_KEY_POINTS_ADDENDUM } from '../src/services/ai/KeyPointsPromptBuilder.js';
import { validateKeyPoints } from '../src/services/ai/KeyPointsValidator.js';
import { checkKeyPointsFidelity } from '../src/services/ai/keyPointsFidelity.js';
import { recallHandler } from '../src/services/ai/recallHandler.js';
import { computeContentHash } from '../src/services/ai/contentHash.js';

const MIN_NOTES_LENGTH = 40; // same floor api/analyze.mjs and api/visualize.mjs both already enforce on entry.notes

const USER_MESSAGE_FOR_KIND = {
  // Never a provider's own error text — aiRouter.js logs that server-side.
  invalid_output: 'The AI had trouble structuring Key Points. Please try again.',
  api: 'Something went wrong generating Key Points. Please try again.',
  config: 'Key Points isn’t set up yet.',
};
function userMessageFor(kind, fallback) {
  return USER_MESSAGE_FOR_KIND[kind] || fallback;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authHeader = req.headers?.authorization || '';
  const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!accessToken) return res.status(401).json({ error: 'Missing Authorization bearer token', kind: 'auth' });

  const supabaseUrl = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });

  const { data: { user }, error: authErr } = await userClient.auth.getUser(accessToken);
  if (authErr || !user) return res.status(401).json({ error: 'Invalid or expired session', kind: 'auth' });

  if (req.body?.recall) return recallHandler(req, res, userClient, user);

  const { entryId } = req.body || {};
  if (typeof entryId !== 'string' || !entryId.trim()) {
    return res.status(400).json({ error: 'entryId is required.', kind: 'validation' });
  }

  const { data: entry, error: entryErr } = await userClient
    .from('entries')
    .select('id, user_id, notes, highlights')
    .eq('id', entryId)
    .maybeSingle();

  if (entryErr || !entry || entry.user_id !== user.id) {
    return res.status(404).json({ error: 'Entry not found.', kind: 'not_found' });
  }

  const notes = String(entry.notes || '').trim();
  if (!notes) {
    return res.status(400).json({ error: 'This entry has no Review text to summarize yet.', kind: 'validation' });
  }
  if (notes.length < MIN_NOTES_LENGTH) {
    return res.status(400).json({ error: 'The Review is too short to summarize meaningfully. Write a bit more first.', kind: 'validation' });
  }

  if (!await allowAI(res, user.id, notes)) return undefined;

  // Shared provider chain (Groq first, then the other free providers, then Gemini — see
  // aiRouter.js) on the compressed notes; Key Points that fail validation on
  // one provider are retried on the next. The fidelity check below still
  // compares against the stored notes.
  const aiNotes = compressNotesForAI(entry.notes, entry.highlights);
  const startedAt = Date.now();
  let keyPoints, provider, model;
  try {
    const result = await runAI({
      feature: 'keyPoints',
      label: 'keyPoints',
      longNote: notes.length > LONG_NOTE_CHARS,
      noteChars: notes.length,
      task: {
        systemInstruction: KEY_POINTS_SYSTEM_INSTRUCTION,
        prompt: withHighlightInstruction(buildKeyPointsPrompt(aiNotes), aiNotes),
        responseSchema: GROQ_KEY_POINTS_SCHEMA,
        schemaName: 'medbook_key_points',
      },
      // Same task for Gemini, plus its brevity/heading rules (see the addendum's comment).
      tasks: { gemini: { systemInstruction: KEY_POINTS_SYSTEM_INSTRUCTION + GEMINI_KEY_POINTS_ADDENDUM } },
      parse: (raw) => validateKeyPoints(raw),
    });
    ({ value: keyPoints, provider, model } = result);
  } catch (e) {
    if (e instanceof AIRouteError) {
      return res.status(statusForRouteKind(e.kind)).json({
        error: userMessageFor(e.kind, e.message), kind: e.kind, timing: { totalMs: Date.now() - startedAt },
      });
    }
    throw e;
  }
  const totalMs = Date.now() - startedAt;

  // Cheap, no-extra-Groq-call fidelity pass — see keyPointsFidelity.js's
  // own header for what this does and doesn't guarantee.
  const fidelity = checkKeyPointsFidelity(notes, keyPoints);

  // Same durable, cross-user daily usage counter api/analyze.mjs already
  // maintains — this is the SAME shared Groq quota, so Key Points
  // generations must count against it too, not be invisible to it.
  let requestCountToday = null;
  try {
    const db = createClient(supabaseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const { data, error } = await db.rpc('increment_ai_usage', { p_provider: provider });
    if (!error) requestCountToday = data;
  } catch {
    // Informational only — never fail a successful generation over this.
  }

  return res.status(200).json({
    keyPoints,
    sourceContentHash: computeContentHash(notes, ''),
    // A cheap client-side staleness hint (see KeyPointsPanel.js's caller
    // in DetailView.js) compares the CURRENT entry.notes length against
    // this — a changed length means the Review has definitely changed
    // since this was generated; an unchanged length is a good but not
    // airtight signal that it hasn't. sourceContentHash above is the
    // precise version, kept for any future server-side staleness check
    // that needs it, but isn't practical to compare from the browser
    // without re-implementing sha256 there for a soft UI hint.
    sourceNotesLength: notes.length,
    provider,
    model,
    generatedAt: new Date().toISOString(),
    fidelity,
    timing: { totalMs },
    requestCountToday,
  });
}
