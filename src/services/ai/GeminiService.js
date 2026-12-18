// services/ai/GeminiService.js
//
// Transport only. Knows how to talk to Gemini; knows nothing about prompts or
// about MedBook's data shapes.
//
// Now the fallback provider, called ONLY from api/analyze.mjs when Groq's
// quota is exhausted (or Groq isn't configured at all) — see that file's
// header comment. Predicted correctly: moving the key server-side needed
// zero changes to this file itself, since it only ever used `fetch` and
// `process.env`, both available in Node. REACT_APP_GEMINI_API_KEY keeps its
// name (no Vercel env var rename needed) — the REACT_APP_ prefix only
// controls what Create React App inlines into the BROWSER bundle; nothing
// in client code imports this module anymore, so the key simply never
// appears there now, without this still being the var's "real" name.
import { SYSTEM_INSTRUCTION, RESPONSE_SCHEMA } from './PromptBuilder.js';

const API_KEY = process.env.REACT_APP_GEMINI_API_KEY;

// Gemini's model lineup turns over fast (2.0 shut down June 2026; 2.5 has been
// seen returning 404 "no longer available" ahead of its own documented
// deprecation date; 3.x is now current). Hardcoding one model name means this
// breaks again every few months. Two defenses instead:
//
// 1. Default to a pinned, known-good model rather than the `gemini-flash-
//    latest` alias. The alias sounded convenient (auto-hotswapped to
//    Google's current Flash model, no maintenance) but that's exactly what
//    bit us: it silently rolled onto Gemini 3.7 Flash, which turned out to
//    carry a much tighter free-tier quota (RPM 5 / RPD 20, confirmed in
//    Google AI Studio) than the older Flash models this app was built
//    around (RPM ~10 / RPD ~250). Pinning a specific version trades "never
//    needs touching" for "never silently degrades" — worth it after this.
// 2. If the configured model 404s anyway (rollout ahead of docs, a bad
//    override, etc.), automatically retry down a short list of known-good
//    fallbacks before giving up.
const MODEL = process.env.REACT_APP_GEMINI_MODEL || 'gemini-3.6-flash';
const FALLBACK_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.5-flash'];

function endpointFor(model) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

/** Typed error so the UI can react differently to quota vs. config vs. network. */
export class GeminiError extends Error {
  constructor(message, kind) {
    super(message);
    this.name = 'GeminiError';
    this.kind = kind; // 'config' | 'quota' | 'quota_daily' | 'auth' | 'network' | 'truncated' | 'empty' | 'api'
  }
}

export function isConfigured() {
  return typeof API_KEY === 'string' && API_KEY.length > 0;
}

export function activeModel() {
  return workingModel || MODEL;
}

const DEV = process.env.NODE_ENV !== 'production';

// Counts every outbound Gemini HTTP request in this page session, so the number
// of API calls per Analyze click can be verified rather than assumed.
let requestCount = 0;

/** Total Gemini requests made since page load. Also on window.__geminiRequests. */
export function getRequestCount() { return requestCount; }

// Actually expose it (the comment above promised this but nothing ever set
// it) so the real request count can be checked from any browser's console —
// the fastest way to confirm whether one Analyze click really sent one
// request, without trusting a UI label.
if (typeof window !== 'undefined') window.__geminiRequests = 0;

/** Reset the counter (used when measuring a single click). */
export function resetRequestCount() { requestCount = 0; }

/** One attempt against one specific model. Throws GeminiError on any failure. */
// Gemini 3 Flash models think at 'medium' by default, which is what pushed
// the last-resort answers past the function's time limit. Extraction into a
// fixed JSON schema doesn't need more than 'low'. Only models whose docs list
// 'low' get it; anything else keeps its default.
const LOW_THINKING_MODELS = /^gemini-3(\.\d+)?-flash(-lite|-preview)?$/;
export function thinkingConfigFor(model) {
  return LOW_THINKING_MODELS.test(model) ? { thinkingLevel: 'low' } : null;
}

async function attemptModel(model, userPrompt, signal, task = {}, allowThinkingConfig = true) {
  const {
    systemInstruction = SYSTEM_INSTRUCTION,
    responseSchema = RESPONSE_SCHEMA,
    maxOutputTokens = 2048,
    label = 'analysis',
  } = task;
  const n = ++requestCount;
  if (typeof window !== 'undefined') window.__geminiRequests = requestCount;
  const startedAt = Date.now();
  if (DEV) {
    // eslint-disable-next-line no-console
    console.log(`[Gemini] request #${n} → ${model} (prompt ${userPrompt.length} chars)`);
  }

  let res;
  try {
    res = await fetch(endpointFor(model), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': API_KEY,
      },
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.2,      // low: we're extracting, not brainstorming
          maxOutputTokens,
          ...(allowThinkingConfig && thinkingConfigFor(model) ? { thinkingConfig: thinkingConfigFor(model) } : {}),
        },
      }),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new GeminiError('Network error reaching Gemini. Check your connection.', 'network');
  }

  if (DEV) {
    // eslint-disable-next-line no-console
    console.log(`[Gemini] request #${n} ← HTTP ${res.status} from ${model} in ${Date.now() - startedAt}ms`);
  }

  if (!res.ok) {
    let detail = '';
    let details = null;
    try {
      const body = await res.json();
      detail = body?.error?.message || '';
      details = body?.error?.details || null;
    } catch { /* non-JSON error body */ }

    // A request Google rejects only because of the thinking setting is sent
    // again without it, once, rather than failing the answer.
    if (res.status === 400 && allowThinkingConfig && thinkingConfigFor(model) && /thinking/i.test(detail)) {
      // eslint-disable-next-line no-console
      console.error(`[Gemini] thinkingConfig rejected on ${model}; retrying without it. detail=${JSON.stringify(String(detail).slice(0, 200))}`);
      return attemptModel(model, userPrompt, signal, task, false);
    }

    // Always-on, metadata plus Google's short error text (server logs only —
    // users never see provider text; the endpoints map kinds to plain copy).
    // eslint-disable-next-line no-console
    console.error(`[Gemini] FAILED task=${label} model=${model} attempt=#${n} http=${res.status} elapsedMs=${Date.now() - startedAt} detail=${JSON.stringify(String(detail).slice(0, 300))}`);

    if (res.status === 429) {
      // Free-tier ceilings are small and per-model: Pro ~5/min, Flash ~10/min,
      // Flash-Lite ~15/min. We deliberately do NOT retry or fall back here —
      // both would spend more of the quota that just ran out.
      //
      // Google's 429 body carries the REAL answer to "how long do I actually
      // wait", via two structured detail types we can read straight out of
      // `details` instead of guessing:
      //   - google.rpc.QuotaFailure.violations[].quotaId — names which cap
      //     was hit. A "PerDay" id means waiting a minute does nothing; the
      //     daily cap only clears on Google's quota-day rollover.
      //   - google.rpc.RetryInfo.retryDelay — the exact wait Google itself
      //     recommends (e.g. "38s"), when Google chooses to send one.
      // Falling back to the old "about a minute" guess only when neither is
      // present keeps this correct instead of just less wrong.
      const quotaFailure = details?.find(d => /QuotaFailure$/.test(d['@type'] || ''));
      const retryInfo     = details?.find(d => /RetryInfo$/.test(d['@type'] || ''));
      const violations = quotaFailure?.violations || [];
      const isDaily  = violations.some(v => /PerDay/i.test(v.quotaId || ''));
      const retryDelay = retryInfo?.retryDelay; // e.g. "38s"

      const isPro = /pro/i.test(model);
      let waitAdvice;
      if (isDaily) {
        waitAdvice = "This is the DAILY free-tier cap, not the per-minute one. Waiting a minute will NOT help. " +
          "It only clears on Google's next quota-day rollover (Pacific time), so Analyze will keep failing until then.";
      } else if (retryDelay) {
        waitAdvice = `Google says to wait ${retryDelay}, then click Analyze once.`;
      } else {
        // Neither structured field was present — fall back to the documented
        // per-minute ceiling as the best available guess.
        waitAdvice = 'Wait about a minute, then click Analyze once.';
      }

      throw new GeminiError(
        `Gemini rate limit reached on ${model}` +
        (isPro ? ' (Pro free tier allows only ~5 requests/minute). ' : '. ') +
        waitAdvice +
        // NOTE: this used to suggest falling back to `gemini-flash-latest`
        // for a higher limit — that alias is what silently rolled onto the
        // tightly-quota'd 3.7 Flash in the first place, so it's no longer
        // trustworthy advice. Nothing points back to it now.
        (isPro ? ' If this keeps happening, a lighter-weight model may have a higher free limit. Check REACT_APP_GEMINI_MODEL against Google AI Studio\'s current quotas.' : ''),
        isDaily ? 'quota_daily' : 'quota'
      );
    }
    // Google is migrating keys from Standard (AIza…) to Auth keys (AQ.Ab…).
    // Auth keys are valid on THIS native endpoint, but a few accounts have been
    // reported hitting this. The message matters: the key looks "invalid" but isn't.
    if (res.status === 401 || /ACCESS_TOKEN_TYPE_UNSUPPORTED/i.test(detail)) {
      throw new GeminiError(
        'Gemini rejected the credential (401). If your key starts with "AQ." this is a known ' +
        'issue with Google\'s new Auth keys on some accounts. The key itself is usually fine. ' +
        'Try creating a fresh key in AI Studio; if it persists it is a Google-side account issue, ' +
        'not your setup.',
        'auth'
      );
    }
    if (res.status === 400 && /API key/i.test(detail)) {
      throw new GeminiError('Gemini rejected the API key. Check REACT_APP_GEMINI_API_KEY.', 'auth');
    }
    if (res.status === 403) {
      throw new GeminiError('Gemini denied access. The key may be restricted or the API not enabled.', 'auth');
    }
    if (res.status === 404) {
      // Special "kind" so generate() knows this one is worth retrying on a
      // fallback model rather than surfacing immediately.
      throw new GeminiError(`Model "${model}" not found or retired.`, 'model_not_found');
    }
    if (res.status === 503 || /overloaded|UNAVAILABLE/i.test(detail)) {
      // Free-tier capacity is temporarily busy — not a config problem.
      // "kind" lets generate() auto-retry this a couple of times before
      // asking the user to.
      throw new GeminiError('Gemini is temporarily overloaded (free tier).', 'overloaded');
    }
    throw new GeminiError(detail || `Gemini error (HTTP ${res.status}).`, 'api');
  }

  const data = await res.json();

  // Blocked by safety filters, or nothing came back at all.
  const candidate = data?.candidates?.[0];
  if (!candidate) {
    const blocked = data?.promptFeedback?.blockReason;
    throw new GeminiError(
      blocked ? `Gemini blocked this request (${blocked}).` : 'Gemini returned no result.',
      'empty'
    );
  }

  // Known Gemini issue: output can be cut off mid-way. MAX_TOKENS is the honest
  // signal; we surface it instead of handing a half-object to the parser.
  if (candidate.finishReason && !['STOP', 'MAX_TOKENS'].includes(candidate.finishReason)) {
    throw new GeminiError(`Gemini stopped unexpectedly (${candidate.finishReason}).`, 'api');
  }
  if (candidate.finishReason === 'MAX_TOKENS') {
    throw new GeminiError('Gemini response was cut short. Try shortening the review.', 'truncated');
  }

  const text = (candidate.content?.parts || [])
    .map(p => p.text || '')
    .join('')
    .trim();

  if (!text) throw new GeminiError('Gemini returned an empty response.', 'empty');
  const usage = data?.usageMetadata;
  // eslint-disable-next-line no-console
  console.log(`[Gemini] OK task=${label} model=${model} attempt=#${n} elapsedMs=${Date.now() - startedAt}` +
    (usage ? ` promptTokens=${usage.promptTokenCount ?? 'n/a'} outputTokens=${usage.candidatesTokenCount ?? 'n/a'} thinkingTokens=${usage.thoughtsTokenCount ?? 0}` : ''));
  return text;
}

const GEMINI_SCHEMA_KEYS = new Set(['type', 'format', 'description', 'nullable', 'enum', 'items', 'properties', 'required', 'minItems', 'maxItems']);

/**
 * Converts a standard JSON Schema (the strict-mode schemas Groq/OpenRouter use)
 * into Gemini's responseSchema dialect: upper-case types, no
 * additionalProperties/strict-only keys, properties kept in their order.
 */
export function toGeminiSchema(schema) {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (!GEMINI_SCHEMA_KEYS.has(k)) continue;
    if (k === 'type') out.type = String(v).toUpperCase();
    else if (k === 'items') out.items = toGeminiSchema(v);
    else if (k === 'properties') {
      out.properties = Object.fromEntries(Object.entries(v).map(([name, sub]) => [name, toGeminiSchema(sub)]));
      out.propertyOrdering = Object.keys(v);
    } else out[k] = v;
  }
  return out;
}

let workingModel = null; // set ONLY when a 404 forces a legitimate model swap

const OVERLOAD_RETRY_DELAYS_MS = [1000, 3000];  // 503 busy: usually clears in seconds

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/**
 * Send a prompt, get raw text back.
 *
 * REQUEST BUDGET — deliberately minimal, because free-tier ceilings are small
 * (Pro is ~5 requests/minute). One user click must not become many requests.
 *
 *   Normal success ......... 1 request
 *   Rate limited (429) ..... 1 request  (surface immediately — see below)
 *   Overloaded (503) ....... up to 3 requests, SAME model only
 *   Model retired (404) .... 1 request per model until one answers
 *
 * Why 429 does NOT retry or fall back:
 *   Retrying a rate limit just spends more of the very quota that ran out, and
 *   falling back to a different model both multiplies requests AND silently
 *   changes which model you're using. Neither helps; both made it worse.
 *   A rate limit is information for the user, not something to fight.
 *
 * Why 404 DOES fall back:
 *   It means the model is genuinely gone (Google retires these on their own
 *   schedule). Trying another is the only way to recover, and a 404 is a cheap
 *   rejection rather than real work.
 */
export async function generate(userPrompt, { signal, systemInstruction, responseSchema, maxOutputTokens, label } = {}) {
  if (!isConfigured()) {
    throw new GeminiError(
      'No Gemini API key found. Add REACT_APP_GEMINI_API_KEY to .env.local (and to Vercel), then restart.',
      'config'
    );
  }

  const primary = workingModel || MODEL;
  const candidates = [primary, ...FALLBACK_MODELS.filter(m => m !== primary)];
  const tried = [];

  for (const model of candidates) {
    tried.push(model);

    for (let attempt = 0; ; attempt++) {
      try {
        const text = await attemptModel(model, userPrompt, signal, { systemInstruction, responseSchema, maxOutputTokens, label });
        // Only remember a model that differs from the configured one when a 404
        // forced us here — so a transient blip can't silently pin you to a
        // model you didn't choose.
        if (model !== MODEL) workingModel = model;
        return text;
      } catch (e) {
        if (e.name === 'AbortError') throw e;

        // Transient traffic problem: retry the SAME model briefly. Never chain
        // to other models — that multiplies requests for no benefit.
        if (e.kind === 'overloaded' && attempt < OVERLOAD_RETRY_DELAYS_MS.length) {
          await sleep(OVERLOAD_RETRY_DELAYS_MS[attempt]);
          continue;
        }

        // Model is gone — the one case where trying another model is right.
        if (e.kind === 'model_not_found') break;

        // 429 / exhausted 503 / auth / network → tell the user now.
        throw e;
      }
    }
  }

  throw new GeminiError(
    `No working Gemini model found (tried: ${tried.join(', ')}). ` +
    'Google may have changed its model lineup. Check REACT_APP_GEMINI_MODEL.',
    'api'
  );
}
