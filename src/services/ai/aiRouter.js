// services/ai/aiRouter.js
//
// One place that decides WHICH free AI provider answers a request, for every
// AI feature (diagrams, Key Points, flashcards/analysis, format recommend).
// Server-side only.
//
// Order (every one a free tier): Groq (gpt-oss-20b) → Groq's second model
// (gpt-oss-120b) → OpenRouter free models → Cloudflare Workers AI → Gemini.
//   - Groq's free tier limits each model separately, so its second model is
//     a free second lane with its own token and daily allowance.
//   - A provider that refuses on account grounds (no plan, bad key) is set
//     aside for a while instead of being asked, and waited on, every time.
//   - Flashcards start with Groq's larger model instead (LARGE_FIRST below).
//   - Auto format has a Groq model of its own ('groq_format') and may only use
//     the lanes api/analyze.mjs gives it, so it can't use up the allowances the
//     other features need, nor they its own.
//   - Groq always answers first, for every request and every note length
//     (no size-based skipping: that sent most diagrams straight to Gemini,
//     which was slow and ran out of quota). Groq gets the same per-feature
//     settings it had before this router existed (GROQ_SETTINGS below).
//   - Fallback: any provider failure (413 "request too large", 429 per-minute
//     tokens, daily quota, overload, cut-off or malformed output, output that
//     fails our own validation, timeouts) moves on to the next provider.
//     The other free providers come next; Gemini, the slowest (and with the
//     smallest daily allowance), is the last resort.
//   - Load on Groq is kept down: notes are compressed before sending
//     (noteCompression.js), a 413 is never retried (it can't succeed), and
//     on a 429 Groq is only waited for when it says the minute frees up
//     within GROQ_MAX_WAIT_WITH_BACKUP_MS; otherwise the next lane answers.
//   - A provider that isn't configured (no key) is skipped silently.
//   - Users only ever get the short plain messages below; the real provider
//     errors go to the server log with which provider served each request.

import * as GroqService from './GroqService.js';
import * as GeminiService from './GeminiService.js';
import * as OpenRouterService from './OpenRouterService.js';
import * as CloudflareService from './CloudflareService.js';
import { stripHighlightMarks } from './noteCompression.js';

// Rough chars→tokens ratio for English medical prose + JSON schema, used
// only for the estTokens figure in the server log.
export const CHARS_PER_TOKEN = 3.5;
const MESSAGE_OVERHEAD_TOKENS = 20;
// Notes longer than this get the "Long note…" wording when every provider is busy.
export const LONG_NOTE_CHARS = 2000;

// Groq's settings per feature: exactly what each endpoint used before this
// router (the fast, reliable setup). max_completion_tokens is Groq's whole
// budget (reasoning + answer); it is a ceiling, not what gets used, and too
// low a ceiling cuts the JSON short. Diagrams keep 'low' reasoning (at
// 'medium' one diagram used ~10k tokens, more than Groq's 8k per minute).
const byNoteLength = (short, medium, long) => (chars) => (chars < 400 ? short : chars < 1200 ? medium : long);
export const GROQ_SETTINGS = {
  diagram:    { reasoningEffort: 'low',    maxCompletionTokens: byNoteLength(8192, 16384, 24576) },
  keyPoints:  { reasoningEffort: 'medium', maxCompletionTokens: byNoteLength(4096, 8192, 12288) },
  flashcards: { reasoningEffort: 'medium', maxCompletionTokens: byNoteLength(3072, 4096, 6144) },
  recommend:  { reasoningEffort: 'low',    maxCompletionTokens: () => 2048 },
  classifyIcon: { reasoningEffort: 'low',  maxCompletionTokens: () => 1024 },
  autoFormat: { reasoningEffort: 'low',    maxCompletionTokens: byNoteLength(3072, 5120, 8192) },
  recallMake: { reasoningEffort: 'low',    maxCompletionTokens: () => 3500 },
  recallMark: { reasoningEffort: 'low',    maxCompletionTokens: () => 700 },
};
// With a backup lined up, a 429 from Groq is only waited out when Groq says
// its minute frees up this soon; otherwise the backup answers straight away.
export const GROQ_MAX_WAIT_WITH_BACKUP_MS = 10_000;

// Max answer length per feature for the backups (OpenRouter, Cloudflare, Gemini), plus
// extra room for their own thinking.
export const FEATURE_LIMITS = {
  diagram:    { maxOutputTokens: 4000 },
  keyPoints:  { maxOutputTokens: 3000 },
  flashcards: { maxOutputTokens: 1500 },
  recommend:  { maxOutputTokens: 2048 },
  classifyIcon: { maxOutputTokens: 256 },
  autoFormat: { maxOutputTokens: 4000 },
  recallMake: { maxOutputTokens: 2000 },
  recallMark: { maxOutputTokens: 300 },
};
const THINKING_HEADROOM_TOKENS = 4096;

const DEADLINE_MS = 55_000;        // functions are allowed 60 s (vercel.json)
// Time kept back for the providers after this one. Failures on the free
// tiers (429/413) come back in well under a second, so in practice each
// lane only spends real time when it is actually answering.
const RESERVE_AFTER_MS = { groq: 32_000, groq_large: 24_000, openrouter: 16_000, cloudflare: 10_000, gemini: 8_000 };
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

/** Prompt + system instruction + schema (+ an answer budget), in tokens. For the log only. */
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

const groqLargeService = {
  isConfigured: () => GroqService.isConfigured() && typeof GroqService.backupModel === 'function' && !!GroqService.backupModel()
    && GroqService.backupModel() !== GroqService.activeModel(),
  activeModel: () => GroqService.backupModel(),
  generate: (prompt, opts) => GroqService.generate(prompt, { ...opts, model: GroqService.backupModel() }),
};

// Only answers a request that names it in `lanes`.
const GROQ_FORMAT = {
  name: 'groq_format',
  svc: {
    isConfigured: () => GroqService.isConfigured() && !!GroqService.formatModel(),
    activeModel: () => GroqService.formatModel(),
    generate: (prompt, opts) => GroqService.generate(prompt, { ...opts, model: GroqService.formatModel() }),
  },
};

const PROVIDERS = [
  { name: 'groq', svc: GroqService },
  { name: 'groq_large', svc: groqLargeService },
  { name: 'openrouter', svc: OpenRouterService },
  { name: 'cloudflare', svc: CloudflareService },
  { name: 'gemini', svc: GeminiService },
];

// Flashcards ask Groq's larger model first: choosing what to ask and wording
// it tightly is where the smaller one falls short, and the larger one has its
// own free allowance. The smaller one is then the first backup.
const [GROQ, GROQ_LARGE, ...OTHERS] = PROVIDERS;
const LARGE_FIRST = new Set(['flashcards']);
const providersFor = (feature) => (LARGE_FIRST.has(feature) ? [GROQ_LARGE, GROQ, ...OTHERS] : PROVIDERS);

// Account-level refusals ('billing': no plan/credits; 'auth': bad key) won't fix
// themselves between requests. The provider is skipped for a while (per
// server instance) so it stops costing every request a round trip.
const ACCOUNT_KINDS = new Set(['billing', 'auth']);
export const SIDELINE_MS = 10 * 60_000;
const sidelinedUntil = new Map();
const isSidelined = (name) => (sidelinedUntil.get(name) || 0) > Date.now();
export function _resetSidelined() { sidelinedUntil.clear(); }

const BUSY_KINDS = new Set(['rate_tpm', 'too_large', 'quota', 'quota_daily', 'overloaded']);

function callProvider(name, svc, task, limits, signal, hasBackup, groq) {
  if (name === 'gemini') {
    return svc.generate(task.prompt, {
      signal,
      systemInstruction: task.systemInstruction,
      responseSchema: task.geminiSchema || GeminiService.toGeminiSchema(task.responseSchema),
      maxOutputTokens: limits.maxOutputTokens + THINKING_HEADROOM_TOKENS,
      label: task.schemaName,
    });
  }
  if (name === 'openrouter' || name === 'cloudflare') {
    return svc.generate(task.prompt, {
      signal,
      systemInstruction: task.systemInstruction,
      responseSchema: task.responseSchema,
      schemaName: task.schemaName,
      maxTokens: limits.maxOutputTokens + THINKING_HEADROOM_TOKENS,
    });
  }
  // groq, groq_large and groq_format
  return svc.generate(task.prompt, {
    signal,
    systemInstruction: task.systemInstruction,
    responseSchema: task.responseSchema,
    schemaName: task.schemaName,
    reasoningEffort: groq.reasoningEffort,
    maxCompletionTokens: groq.maxCompletionTokens,
    // No backup: wait up to Groq's own 20 s as before. With a backup: only
    // wait when Groq says the minute frees up soon.
    ...(hasBackup ? { maxTpmWaitMs: GROQ_MAX_WAIT_WITH_BACKUP_MS } : {}),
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
 * @param {object} [opts.tasks]   per-provider overrides: {gemini: {...task, geminiSchema}, openrouter: {...}}
 * @param {(raw:string, provider:string) => any} [opts.parse] validates/parses the output; a throw = try the next provider
 * @param {boolean} [opts.longNote] the note itself is long (picks the friendlier "Long note…" wording)
 * @param {number}  [opts.noteChars] length of the student's note (picks Groq's answer budget, as before)
 * @param {string[]} [opts.lanes] only these providers may answer
 * @param {boolean} [opts.moreAfter] the caller has another way to answer, so don't wait long for a full minute to clear
 * @param {string} [opts.reasoningEffort] overrides the feature's Groq setting
 * @returns {Promise<{value:any, rawText:string, provider:string, model:string, fallback:boolean, fallbackReason:string|null, estTokens:number, route:Array}>}
 */
export async function runAI({ feature, label, task, tasks = {}, parse, longNote = false, noteChars = 0, deadlineMs = DEADLINE_MS, lanes, moreAfter = false, reasoningEffort }) {
  const limits = FEATURE_LIMITS[feature];
  if (!limits) throw new Error(`Unknown AI feature "${feature}".`);
  const groqSettings = GROQ_SETTINGS[feature];
  const groq = { reasoningEffort: reasoningEffort || groqSettings.reasoningEffort, maxCompletionTokens: groqSettings.maxCompletionTokens(noteChars) };
  const tag = label || feature;
  const startedAt = Date.now();
  const deadline = startedAt + deadlineMs;
  const estTokens = estimateRequestTokens(task, 0); // input only
  const route = [];
  let sawInvalid = false, sawTimeout = false, sawOther = false, sawBusy = false;

  const chain = lanes ? [GROQ_FORMAT, ...providersFor(feature)].filter(p => lanes.includes(p.name)) : providersFor(feature);
  const configured = chain.filter(p => p.svc.isConfigured() && !isSidelined(p.name));
  for (const [lane, { name, svc }] of chain.entries()) {
    if (!svc.isConfigured()) {
      // Groq's second model is a lane of Groq, not a provider of its own:
      // when it's switched off it simply isn't part of the route.
      if (name !== 'groq_large') route.push({ provider: name, outcome: 'skipped:not_configured' });
      continue;
    }
    if (isSidelined(name)) { route.push({ provider: name, outcome: 'skipped:sidelined' }); continue; }
    const later = configured.slice(configured.findIndex(p => p.name === name) + 1);
    const hasBackup = later.length > 0;
    const remaining = deadline - Date.now();
    if (remaining < MIN_ATTEMPT_MS) { route.push({ provider: name, outcome: 'skipped:no_time' }); continue; }
    const budgetMs = hasBackup ? Math.max(MIN_ATTEMPT_MS, remaining - RESERVE_AFTER_MS[PROVIDERS[lane].name]) : remaining;

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, budgetMs);
    const providerTask = { ...task, ...(tasks[name] || {}) };
    let rawText;
    try {
      rawText = await callProvider(name, svc, providerTask, limits, controller.signal, hasBackup || moreAfter, groq);
    } catch (e) {
      clearTimeout(timer);
      const kind = timedOut ? 'timeout' : (e?.kind || (e?.name === 'AbortError' ? 'aborted' : 'api'));
      if (ACCOUNT_KINDS.has(kind)) sidelinedUntil.set(name, Date.now() + SIDELINE_MS);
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
    const lead = chain.find(p => p.svc.isConfigured())?.name;
    const fallback = name !== 'groq' && name !== lead;
    const fallbackReason = fallback && first && first.provider.startsWith('groq')
      ? `groq_${first.outcome.replace(/^skipped:/, '')}` : null;
    // eslint-disable-next-line no-console
    console.log(`[AI] feature=${tag} served_by=${name} model=${model} estTokens=${estTokens} ` +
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
  console.error(`[AI] feature=${tag} served_by=none kind=${kind} estTokens=${estTokens} ` +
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
