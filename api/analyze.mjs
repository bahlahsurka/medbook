// api/analyze.mjs
//
// The ONLY place a browser ever reaches an AI provider for Review analysis.
// Groq is primary; Gemini is kept as a fallback for when Groq's free-tier
// quota (shared across every signed-in user, via one GROQ_API_KEY) runs out
// for the day. Gemini moved server-side here too, not left half-migrated —
// REACT_APP_GEMINI_API_KEY used to be baked straight into the browser
// bundle; now that nothing in client code imports GeminiService.js anymore
// (see services/ai/index.js), that key simply stops appearing in the CRA
// build output, with no Vercel env var rename needed to achieve it.
//
// GROQ_API_KEY is deliberately NOT REACT_APP_-prefixed (CRA only inlines
// REACT_APP_* vars into the browser bundle) — Groq enforces its rate limits
// per ORGANIZATION, not per key, so one extracted key could exhaust the
// shared quota for every MedBook user at once. Same reasoning now applies
// to Gemini's key, hence moving it here rather than leaving it client-side
// "because it was already like that".
//
// Provider choice (Groq → Gemini → Cerebras, routed by request size, with
// fallback on any provider failure) lives in services/ai/aiRouter.js, shared
// with every other AI feature. Users only get plain messages; the real
// provider errors and which provider served each request go to the logs.

import { createClient } from '@supabase/supabase-js';
import {
  buildAnalysisPrompt, buildSectionPrompt,
  buildGroqAnalysisPrompt, buildGroqSectionPrompt,
  GROQ_SYSTEM_INSTRUCTION, GROQ_RESPONSE_SCHEMA, SYSTEM_INSTRUCTION, RESPONSE_SCHEMA,
  limitsFor,
} from '../src/services/ai/PromptBuilder.js';
import { parseAnalysis } from '../src/services/ai/ResponseParser.js';
import { runAI, AIRouteError, statusForRouteKind, LONG_NOTE_CHARS } from '../src/services/ai/aiRouter.js';
import { compressNotesForAI, withHighlightInstruction } from '../src/services/ai/noteCompression.js';

const USER_MESSAGE_FOR_KIND = {
  // Never a provider's own error text — aiRouter.js logs that server-side.
  invalid_output: 'The AI had trouble structuring this analysis. Please try again.',
  api: 'Something went wrong analysing this Review. Please try again.',
  config: 'AI analysis isn’t set up yet.',
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authHeader = req.headers?.authorization || '';
  const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!accessToken) return res.status(401).json({ error: 'Missing Authorization bearer token' });

  const anonClient = createClient(
    process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL,
    process.env.REACT_APP_SUPABASE_ANON_KEY
  );
  const { data: { user }, error: authErr } = await anonClient.auth.getUser(accessToken);
  if (authErr || !user) return res.status(401).json({ error: 'Invalid or expired session' });

  const { reviewText, sectionKey, highlights } = req.body || {};
  const text = String(reviewText || '').trim();
  if (!text) return res.status(400).json({ error: 'There is nothing in the Review to analyse yet.' });
  // Same 40-char floor services/ai/index.js enforced client-side before this
  // moved server-side — kept here too (never trust the network), and only
  // for a full analysis; a single-section re-roll re-sends the same review
  // text, which has already cleared this bar once.
  if (!sectionKey && text.length < 40) {
    return res.status(400).json({ error: 'The Review is too short to analyse meaningfully. Write a bit more first.' });
  }

  // The AI gets the compressed Review (headings/bullets/bold kept, the
  // student's highlights as ==…==). `highlights` are offsets into the exact
  // reviewText sent, as stored with the entry.
  const aiText = compressNotesForAI(String(reviewText || ''), Array.isArray(highlights) ? highlights : []);
  // Groq/Cerebras (gpt-oss) get the richer, more explicit prompt; Gemini
  // keeps its original prompt and its own schema dialect — see
  // PromptBuilder.js.
  const groqPrompt = sectionKey ? buildGroqSectionPrompt(aiText, sectionKey) : buildGroqAnalysisPrompt(aiText);
  const geminiPrompt = sectionKey ? buildSectionPrompt(aiText, sectionKey) : buildAnalysisPrompt(aiText);

  let sections, provider, model, fallback, fallbackReason;
  try {
    ({ value: sections, provider, model, fallback, fallbackReason } = await runAI({
      feature: 'flashcards',
      label: sectionKey ? `flashcards/${sectionKey}` : 'flashcards',
      longNote: text.length > LONG_NOTE_CHARS,
      task: {
        systemInstruction: GROQ_SYSTEM_INSTRUCTION,
        prompt: withHighlightInstruction(groqPrompt, aiText),
        responseSchema: GROQ_RESPONSE_SCHEMA,
        schemaName: 'medbook_review_analysis',
      },
      tasks: {
        gemini: {
          systemInstruction: SYSTEM_INSTRUCTION,
          prompt: withHighlightInstruction(geminiPrompt, aiText),
          geminiSchema: RESPONSE_SCHEMA,
        },
      },
      parse: (raw) => parseAnalysis(raw),
    }));
  } catch (e) {
    if (e instanceof AIRouteError) {
      return res.status(statusForRouteKind(e.kind)).json({ error: USER_MESSAGE_FOR_KIND[e.kind] || e.message, kind: e.kind });
    }
    throw e;
  }

  // ---- 4. Durable, cross-user daily usage count for the provider that
  //         actually answered — the client's own session count can't mean
  //         anything for a quota shared across every MedBook user. ----
  let requestCountToday = null;
  try {
    const db = createClient(
      process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const { data, error } = await db.rpc('increment_ai_usage', { p_provider: provider });
    if (!error) requestCountToday = data;
  } catch {
    // Usage counting is informational only — never fail a successful
    // analysis just because the counter couldn't be incremented.
  }

  return res.status(200).json({
    sections, provider, model, fallback, fallbackReason,
    requestCountToday, limits: limitsFor(model),
  });
}
