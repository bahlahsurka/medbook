// services/ai/aiRouter.js
//
// One place that decides WHICH free AI provider answers a request, for every
// AI feature (diagrams, Key Points, flashcards/analysis, format recommend).
// Server-side only.
//
// Order: Groq → Gemini → Mistral.
//   - Route by size: Groq's free tier allows ~8,000 tokens per minute for the
//     whole organization, counting the prompt AND the answer (its reasoning
//     included). A request estimated above GROQ_MAX_REQUEST_TOKENS skips Groq
//     and goes straight to Gemini.
//   - Fallback: any provider failure (413 "request too large", 429 per-minute
//     tokens, daily quota, overload, cut-off or malformed output, output that
//     fails our own validation, timeouts) moves on to the next provider.
//   - A provider that isn't configured (no key) is skipped silently, so
//     Mistral stays inactive until MISTRAL_API_KEY is set.
//   - Users only ever get the short plain messages below; the real provider
//     errors go to the server log with which provider served each request.

import * as GroqService from './GroqService.js';
import * as GeminiService from './GeminiService.js';
import * as MistralService from './MistralService.js';
import { stripHighlightMarks } from './noteCompression.js';

// Conservative chars→tokens ratio for English medical prose + JSON schema
// (real tokenizers give ~4 chars/token on this text; 3.5 over-estimates a
// little, which errs on the side of skipping Groq rather than hitting 413).
export const CHARS_PER_TOKEN = 3.5;
const MESSAGE_OVERHEAD_TOKENS = 20;
export const GROQ_MAX_REQUEST_TOKENS = 6500;
// Notes longer than this get the "Long note…" wording when every provider is busy.
export const LONG_NOTE_CHARS = 2000;

// Max answer length per feature. For Groq this is the whole completion budget
// (its reasoning counts against it), so reasoning stays 'low' to leave room
// for the JSON. Gemini and Mistral have far larger per-minute allowances and
// get extra room on top (Gemini for its hidden thinking).
export const FEATURE_LIMITS = {
  diagram:    { maxOutputTokens: 4000, reasoningEffort: 'low' },
  keyPoints:  { maxOutputTokens: 3000, reasoningEffort: 'low' },
  flashcards: { maxOutputTokens: 3000, reasoningEffort: 'low' },
  recommend:  { maxOutputTokens: 2048, reasoningEffort: 'low' },
};
const THINKING_HEADROOM_TOKENS = 4096;

const DEADLINE_MS = 55_000;        // functions are allowed 60 s (vercel.json)
const RESERVE_FOR_NEXT_MS = 10_000; // time kept back for the next provider
const MIN_ATTEMPT_MS = 4_000;

export const FRIENDLY_MESSAGES = {
  busy: 'The AI is busy right now. Please try again in a minute.',
  busy_long: 'Long note, and the backup AI is busy right now. Please try again in a minute.',
  invalid_output: 'The AI had trouble with this one. Please try again.',
  timeout: 'This took too long. Please try again.',
  config: 'The AI isn’t set up yet.',
  api: 'Something went wrong. Please try again.',
};

export function estimateTokens(text) {
  return Math.ceil(String(text || '').length / CHARS_PER_TOKEN);
}

/** Prompt + system instruction + schema + the answer budget, in tokens. */
export function estimateRequestTokens({ systemInstruction, prompt, responseSchema }, maxOutputTokens) {
  return estimateTokens(systemInstruction) + estimateTokens(prompt)
    + (responseSchema ? estimateTokens(JSON.stringify(responseSchema)) : 0)
    + MESSAGE_OVERHEAD_TOKENS + (maxOutputTokens || 0);
}

export class AIRouteError extends Error {
  constructor(message, kind, route) {
    super(message);
    this.name = 'AIRouteError';
    this.kind = kind;   // 'busy' | 'invalid_output' | 'timeout' | 'config' | 'api'
    this.route = route; // [{provider, outcome}]
  }
}

const PROVIDERS = [
  { name: 'groq', svc: GroqService },
  { name: 'gemini', svc: GeminiService },
  { name: 'mistral', svc: MistralService },
];

const BUSY_KINDS = new Set(['rate_tpm', 'quota', 'quota_daily', 'overloaded']);

function callProvider(name, svc, task, limits, signal, hasBackup) {
  if (name === 'gemini') {
    return svc.generate(task.prompt, {
      signal,
      systemInstruction: task.systemInstruction,
      responseSchema: task.geminiSchema || GeminiService.toGeminiSchema(task.responseSchema),
      maxOutputTokens: limits.maxOutputTokens + THINKING_HEADROOM_TOKENS,
      label: task.schemaName,
    });
  }
  if (name === 'mistral') {
    return svc.generate(task.prompt, {
      signal,
      systemInstruction: task.systemInstruction,
      responseSchema: task.responseSchema,
      schemaName: task.schemaName,
      maxTokens: limits.maxOutputTokens + THINKING_HEADROOM_TOKENS,
    });
  }
  return svc.generate(task.prompt, {
    signal,
    systemInstruction: task.systemInstruction,
    responseSchema: task.responseSchema,
    schemaName: task.schemaName,
    reasoningEffort: limits.reasoningEffort,
    maxCompletionTokens: limits.maxOutputTokens,
    waitOnBusy: !hasBackup,
  });
}

const logDetail = (e) => JSON.stringify(String(e?.message || e || '').slice(0, 300));

/**
 * Run one AI request through the provider chain.
 *
 * @param {object} opts
 * @param {string} opts.feature   'diagram' | 'keyPoints' | 'flashcards' | 'recommend'
 * @param {string} [opts.label]   log label, e.g. 'diagram/mind_map'
 * @param {object} opts.task      {systemInstruction, prompt, responseSchema, schemaName} (JSON Schema, strict)
 * @param {object} [opts.tasks]   per-provider overrides: {gemini: {...task, geminiSchema}, mistral: {...}}
 * @param {(raw:string, provider:string) => any} [opts.parse] validates/parses the output; a throw = try the next provider
 * @param {boolean} [opts.longNote] the note itself is long (picks the friendlier "Long note…" wording)
 * @returns {Promise<{value:any, rawText:string, provider:string, model:string, fallback:boolean, fallbackReason:string|null, estTokens:number, route:Array}>}
 */
export async function runAI({ feature, label, task, tasks = {}, parse, longNote = false, deadlineMs = DEADLINE_MS }) {
  const limits = FEATURE_LIMITS[feature];
  if (!limits) throw new Error(`Unknown AI feature "${feature}".`);
  const tag = label || feature;
  const startedAt = Date.now();
  const deadline = startedAt + deadlineMs;
  const estTokens = estimateRequestTokens(task, limits.maxOutputTokens);
  const route = [];
  let sawInvalid = false, sawTimeout = false, sawOther = false, sawBusy = false;

  const configured = PROVIDERS.filter(p => p.svc.isConfigured());
  for (const { name, svc } of PROVIDERS) {
    if (!svc.isConfigured()) { route.push({ provider: name, outcome: 'skipped:not_configured' }); continue; }
    const later = configured.slice(configured.findIndex(p => p.name === name) + 1);
    const hasBackup = later.length > 0;
    // Too big for Groq's per-minute token allowance: go straight to the
    // backup (when there is none, Groq still gets its chance).
    if (name === 'groq' && estTokens > GROQ_MAX_REQUEST_TOKENS && hasBackup) {
      route.push({ provider: name, outcome: 'skipped:too_large' });
      continue;
    }
    const remaining = deadline - Date.now();
    if (remaining < MIN_ATTEMPT_MS) { route.push({ provider: name, outcome: 'skipped:no_time' }); continue; }
    const budgetMs = hasBackup ? Math.max(MIN_ATTEMPT_MS, remaining - RESERVE_FOR_NEXT_MS) : remaining;

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, budgetMs);
    const providerTask = { ...task, ...(tasks[name] || {}) };
    let rawText;
    try {
      rawText = await callProvider(name, svc, providerTask, limits, controller.signal, hasBackup);
    } catch (e) {
      clearTimeout(timer);
      const kind = timedOut ? 'timeout' : (e?.kind || (e?.name === 'AbortError' ? 'aborted' : 'api'));
      if (BUSY_KINDS.has(kind)) sawBusy = true;
      else if (kind === 'timeout') sawTimeout = true;
      else if (kind === 'invalid_output' || kind === 'truncated') sawInvalid = true;
      else sawOther = true;
      route.push({ provider: name, outcome: kind });
      // eslint-disable-next-line no-console
      console.error(`[AI] feature=${tag} provider=${name} FAILED kind=${kind} estTokens=${estTokens} detail=${logDetail(e)}`);
      continue;
    }
    clearTimeout(timer);

    const cleaned = stripHighlightMarks(rawText);
    let value = cleaned;
    if (parse) {
      try {
        value = await parse(cleaned, name);
      } catch (e) {
        sawInvalid = true;
        route.push({ provider: name, outcome: 'invalid_output' });
        // eslint-disable-next-line no-console
        console.error(`[AI] feature=${tag} provider=${name} FAILED kind=invalid_output (failed validation: ${e?.kind || e?.name || 'error'}) estTokens=${estTokens} detail=${logDetail(e)}`);
        continue;
      }
    }

    route.push({ provider: name, outcome: 'ok' });
    const model = typeof svc.activeModel === 'function' ? svc.activeModel() : null;
    const first = route[0];
    const fallback = name !== 'groq';
    const fallbackReason = fallback && first && first.provider === 'groq'
      ? `groq_${first.outcome.replace(/^skipped:/, '')}` : null;
    // eslint-disable-next-line no-console
    console.log(`[AI] feature=${tag} served_by=${name} model=${model} estTokens=${estTokens} groqLimit=${GROQ_MAX_REQUEST_TOKENS} ` +
      `route=${route.map(r => `${r.provider}:${r.outcome}`).join(',')} elapsedMs=${Date.now() - startedAt}`);
    return { value, rawText: cleaned, provider: name, model, fallback, fallbackReason, estTokens, route };
  }

  let kind;
  if (!configured.length) kind = 'config';
  else if (sawBusy && !sawOther && !sawInvalid) kind = 'busy';
  else if (sawTimeout && !sawOther && !sawInvalid) kind = 'timeout';
  else if (sawInvalid && !sawOther) kind = 'invalid_output';
  else if (sawBusy) kind = 'busy';
  else kind = 'api';
  // eslint-disable-next-line no-console
  console.error(`[AI] feature=${tag} served_by=none kind=${kind} estTokens=${estTokens} groqLimit=${GROQ_MAX_REQUEST_TOKENS} ` +
    `route=${route.map(r => `${r.provider}:${r.outcome}`).join(',')} elapsedMs=${Date.now() - startedAt}`);
  const message = kind === 'busy' && longNote ? FRIENDLY_MESSAGES.busy_long : FRIENDLY_MESSAGES[kind];
  throw new AIRouteError(message, kind, route);
}

/** HTTP status for a final router failure. */
export function statusForRouteKind(kind) {
  switch (kind) {
    case 'busy': return 429;
    case 'config': return 500;
    case 'timeout': return 504;
    default: return 502;
  }
}
