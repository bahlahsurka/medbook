// api/visualize-recommend.mjs
//
// The optional "Recommend" feature's backend: a small, STATELESS
// classification call suggesting which of the six Visual Learning types
// fit an entry's Review content. Deliberately its own endpoint, not a mode
// of api/visualize.mjs — this never writes to entry_visualizations (it
// recommends a format, it doesn't generate one), so it needs none of that
// file's caching/dedup/claim machinery. Shares its auth/ownership pattern
// (fetch entry.notes server-side through an RLS-scoped client) and its
// Groq transport (GroqService.js) with api/visualize.mjs, since both of
// those are correct to reuse as-is, not re-litigate.
import { createClient } from '@supabase/supabase-js';
import { allowAI } from '../src/services/ai/dailyLimit.js';
import { runAI, AIRouteError, statusForRouteKind } from '../src/services/ai/aiRouter.js';
import { compressNotesForAI } from '../src/services/ai/noteCompression.js';
import {
  buildRecommendPrompt, RECOMMEND_SYSTEM_INSTRUCTION, GROQ_RECOMMEND_SCHEMA, validateRecommendation,
} from '../src/services/ai/visualizationRecommender.js';

const MIN_NOTES_LENGTH = 40;

// Never a provider's own error text — aiRouter.js logs that server-side.
const USER_MESSAGE_FOR_KIND = {
  busy: 'The AI is busy right now. Try again in a minute, or just pick a format directly.',
  invalid_output: 'Could not work out a recommendation this time. Just pick a format directly.',
  timeout: 'Could not get a suggestion right now. Just pick a format directly.',
  api: 'Could not get a suggestion right now. Just pick a format directly.',
  config: 'Could not get a suggestion right now. Just pick a format directly.',
};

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

  const { entryId } = req.body || {};
  if (typeof entryId !== 'string' || !entryId.trim()) {
    return res.status(400).json({ error: 'entryId is required.', kind: 'validation' });
  }

  const { data: entry, error: entryErr } = await userClient
    .from('entries')
    .select('id, user_id, notes')
    .eq('id', entryId)
    .maybeSingle();

  if (entryErr || !entry || entry.user_id !== user.id) {
    return res.status(404).json({ error: 'Entry not found.', kind: 'not_found' });
  }

  const notes = String(entry.notes || '').trim();
  if (!notes || notes.length < MIN_NOTES_LENGTH) {
    return res.status(400).json({ error: 'The Review is too short to recommend a format for. Write a bit more first.', kind: 'validation' });
  }

  if (!await allowAI(res, user.id, notes)) return undefined;

  // A small classification call through the shared provider chain (see
  // aiRouter.js). Highlights aren't needed to pick a format, so only the
  // compressed text is sent.
  let recommendation;
  try {
    ({ value: recommendation } = await runAI({
      feature: 'recommend',
      label: 'recommend',
      task: {
        systemInstruction: RECOMMEND_SYSTEM_INSTRUCTION,
        prompt: buildRecommendPrompt(compressNotesForAI(entry.notes)),
        responseSchema: GROQ_RECOMMEND_SCHEMA,
        schemaName: 'medbook_visualization_recommendation',
      },
      parse: (raw) => validateRecommendation(raw),
    }));
  } catch (e) {
    if (e instanceof AIRouteError) {
      return res.status(statusForRouteKind(e.kind)).json({ error: USER_MESSAGE_FOR_KIND[e.kind] || USER_MESSAGE_FOR_KIND.api, kind: e.kind });
    }
    throw e;
  }

  return res.status(200).json(recommendation); // { recommended, rationale }
}
