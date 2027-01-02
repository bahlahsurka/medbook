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
// Provider choice (Groq, then the other free providers, then Gemini, with fallback
// on any provider failure) lives in services/ai/aiRouter.js, shared
// with every other AI feature. Users only get plain messages; the real
// provider errors and which provider served each request go to the logs.

import { createClient } from '@supabase/supabase-js';
import { allowAI } from '../src/services/ai/dailyLimit.js';
import { limitsFor } from '../src/services/ai/PromptBuilder.js';
import {
  FLASHCARDS_SYSTEM_INSTRUCTION, FLASHCARDS_SCHEMA, buildFlashcardsPrompt, flashcardTarget, flashcardsParser,
} from '../src/services/ai/FlashcardsPromptBuilder.js';
import * as GroqService from '../src/services/ai/GroqService.js';
import { runAI, AIRouteError, statusForRouteKind, LONG_NOTE_CHARS } from '../src/services/ai/aiRouter.js';
import {
  AUTO_FORMAT_SYSTEM_INSTRUCTION, AUTO_FORMAT_SCHEMA, AUTO_FORMAT_MIN_CHARS, AUTO_FORMAT_MAX_CHARS, buildAutoFormatPrompt, parseAutoFormat, missedText, mergePicks, finishPicks,
} from '../src/services/ai/autoFormat.js';
import { compressNotesForAI, withHighlightInstruction } from '../src/services/ai/noteCompression.js';

const USER_MESSAGE_FOR_KIND = {
  // Never a provider's own error text — aiRouter.js logs that server-side.
  invalid_output: 'The AI had trouble writing flashcards for this one. Please try again.',
  api: 'Something went wrong generating flashcards. Please try again.',
  config: 'AI analysis isn’t set up yet.',
};

// Auto format's own model, then the shared ones: together inside the 60 s a function gets.
const FORMAT_OWN_MS = 22_000;
const FORMAT_SMALL_MS = 16_000;
const FORMAT_LARGE_MS = 16_000;
// The second look at skipped sentences only runs while the wait stays short.
const FORMAT_DEADLINE_MS = 30_000;
const FORMAT_RETRY_MIN_MS = 8_000;
const FORMAT_RETRY_MAX_MS = 15_000;

// Auto format's daily share of the Groq models it borrows when its own can't
// answer, for all users together, so it can't use up what flashcards, Visual
// Learning and Key Points need. Each model allows 100 requests and 200K tokens a day. A unit is one request, plus one
// for every further UNIT_CHARS of text (roughly 3K tokens each).
export const FORMAT_SHARE = { groq: 35, groq_large: 20 };
const UNIT_CHARS = 2500;

const usageName = (provider) => (provider === 'groq_large' ? 'groq' : provider);

/** Counts one request under `name`; returns today's total, or null. */
async function countUsage(name) {
  try {
    const db = createClient(
      process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const { data, error } = await db.rpc('increment_ai_usage', { p_provider: name });
    return error ? null : data;
  } catch {
    // Usage counting is informational only — never fail a successful
    // analysis just because the counter couldn't be incremented.
    return null;
  }
}

/** Books this request in Auto format's share of a model; false when it doesn't fit. */
async function bookShare(model, chars) {
  const units = Math.ceil(chars / UNIT_CHARS);
  const totals = await Promise.all(Array.from({ length: units }, () => countUsage(`format_${model}`)));
  // Not countable: the larger model stays off limits, the smaller one still works.
  if (totals.includes(null)) return model === 'groq';
  return Math.max(...totals) <= FORMAT_SHARE[model];
}

// Auto format shares this endpoint because the hosting plan allows 12
// functions and all 12 are used.
async function autoFormat(text, res) {
  if (text.length < AUTO_FORMAT_MIN_CHARS || text.length > AUTO_FORMAT_MAX_CHARS) {
    return res.status(400).json({ error: 'This text is too short or too long to auto format.', kind: 'validation' });
  }
  try {
    const startedAt = Date.now();
    // Its own model first, so the others' allowances stay with the other features. Never Gemini.
    const own = { lanes: ['groq_format'], moreAfter: true };
    const small = { lanes: ['groq', 'openrouter', 'cloudflare'], moreAfter: true };
    const large = { lanes: ['groq_large'], reasoningEffort: 'medium' };
    const largeFits = async (part) => !!GroqService.backupModel() && bookShare('groq_large', part.length);
    const ask = async (part, again, opts) => {
      const { value, provider } = await runAI({
        feature: 'autoFormat',
        noteChars: part.length,
        longNote: part.length > LONG_NOTE_CHARS,
        task: {
          systemInstruction: AUTO_FORMAT_SYSTEM_INSTRUCTION,
          prompt: buildAutoFormatPrompt(part, again),
          responseSchema: AUTO_FORMAT_SCHEMA,
          schemaName: 'medbook_auto_format',
        },
        parse: (raw) => parseAutoFormat(raw, part),
        ...opts,
      });
      await countUsage(usageName(provider));
      return value;
    };
    const firstLook = [
      { opts: own, deadlineMs: FORMAT_OWN_MS, fits: () => !!GroqService.formatModel() },
      { opts: small, deadlineMs: FORMAT_SMALL_MS, fits: () => bookShare('groq', text.length) },
      { opts: large, deadlineMs: FORMAT_LARGE_MS, fits: () => largeFits(text) },
    ];
    let picks, answeredBy, failure;
    for (const { opts, deadlineMs, fits } of firstLook) {
      if (!await fits()) continue;
      try { picks = await ask(text, false, { ...opts, deadlineMs }); answeredBy = opts; break; } catch (e) {
        if (!(e instanceof AIRouteError)) throw e;
        failure = e;
      }
    }
    if (!picks) {
      // Out of requests, not a busy minute: "try again in a minute" would be wrong.
      const usedUp = !failure || failure.route.some(r => r.outcome === 'quota');
      if (usedUp) return res.status(429).json({ error: 'Auto format isn’t available right now. Please try again later.', kind: 'busy' });
      throw failure;
    }
    // Sentences left plain, or plain for a long stretch: ask about just those once more.
    // One model only: finding nothing more is a fine answer. After the larger
    // model there is nobody better to ask.
    const missed = answeredBy !== large && missedText(text, picks);
    const timeLeft = FORMAT_DEADLINE_MS - (Date.now() - startedAt);
    let again = null;
    if (missed && timeLeft >= FORMAT_RETRY_MIN_MS) {
      if (answeredBy === own) again = own;
      else if (await largeFits(missed)) again = large;
      else if (await bookShare('groq', missed.length)) again = { lanes: ['groq'] };
    }
    if (again) {
      try { picks = mergePicks(picks, await ask(missed, true, { ...again, deadlineMs: Math.min(timeLeft, FORMAT_RETRY_MAX_MS) })); } catch (e) {
        if (!(e instanceof AIRouteError)) throw e; // the first answer is still good
      }
    }
    return res.status(200).json({ picks: finishPicks(picks, text) });
  } catch (e) {
    if (!(e instanceof AIRouteError)) throw e;
    return res.status(statusForRouteKind(e.kind)).json({ error: e.message, kind: e.kind });
  }
}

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

  const { reviewText, highlights } = req.body || {};
  const text = String(reviewText || '').trim();
  if (req.body?.task === 'format') {
    if (!await allowAI(res, user.id, text)) return undefined;
    return autoFormat(text, res);
  }
  if (!text) return res.status(400).json({ error: 'There is nothing in the Review to make flashcards from yet.' });
  if (text.length < 40) {
    return res.status(400).json({ error: 'The Review is too short to make flashcards from. Write a bit more first.' });
  }

  if (!await allowAI(res, user.id, text)) return undefined;

  // Flashcards only (FlashcardsPromptBuilder.js): one short prompt for every
  // provider, a card count scaled to the note, near-duplicates removed. The
  // AI gets the compressed Review (headings/bullets/bold kept, highlights as
  // ==…==); `highlights` are offsets into the exact reviewText sent.
  const aiText = compressNotesForAI(String(reviewText || ''), Array.isArray(highlights) ? highlights : []);
  const target = flashcardTarget(text.length);

  const parser = flashcardsParser(target + 2, text);
  let flashcards, provider, model, fallback, fallbackReason;
  try {
    ({ value: flashcards, provider, model, fallback, fallbackReason } = await runAI({
      feature: 'flashcards',
      label: 'flashcards',
      longNote: text.length > LONG_NOTE_CHARS,
      noteChars: text.length,
      task: {
        systemInstruction: FLASHCARDS_SYSTEM_INSTRUCTION,
        prompt: withHighlightInstruction(buildFlashcardsPrompt(aiText, target), aiText),
        responseSchema: FLASHCARDS_SCHEMA,
        schemaName: 'medbook_flashcards',
      },
      parse: parser.parse,
    }));
  } catch (e) {
    if (!(e instanceof AIRouteError)) throw e;
    flashcards = parser.best(); // good cards from an answer that was one of too few
    if (!flashcards.length) {
      return res.status(statusForRouteKind(e.kind)).json({ error: USER_MESSAGE_FOR_KIND[e.kind] || e.message, kind: e.kind });
    }
    provider = 'groq'; model = null; fallback = false; fallbackReason = null;
  }
  const sections = { flashcards };

  const requestCountToday = await countUsage(usageName(provider));

  return res.status(200).json({
    sections, provider, model, fallback, fallbackReason,
    requestCountToday, limits: limitsFor(model),
  });
}
