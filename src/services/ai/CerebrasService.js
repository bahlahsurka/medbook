// services/ai/CerebrasService.js
//
// Third AI provider (after Groq, then Gemini): Cerebras' free tier, through
// its OpenAI-compatible chat completions API. Transport only, server-side
// ONLY — CEREBRAS_API_KEY is deliberately not REACT_APP_-prefixed, so Create
// React App never puts it in the browser bundle, and no client code imports
// this module. Inactive (isConfigured() false) until CEREBRAS_API_KEY is set
// in Vercel; CEREBRAS_MODEL optionally overrides the model.

const ENDPOINT = 'https://api.cerebras.ai/v1/chat/completions';
const DEFAULT_MODEL = 'gpt-oss-120b';

// Read at call time (not module load) so the key can be added in Vercel and
// picked up by the next deployment without code changes, and so tests can
// toggle it.
const apiKey = () => process.env.CEREBRAS_API_KEY;
const model = () => process.env.CEREBRAS_MODEL || DEFAULT_MODEL;

export class CerebrasError extends Error {
  constructor(message, kind) {
    super(message);
    this.name = 'CerebrasError';
    this.kind = kind; // 'config' | 'quota' | 'auth' | 'network' | 'overloaded' | 'truncated' | 'empty' | 'api'
  }
}

export function isConfigured() {
  const k = apiKey();
  return typeof k === 'string' && k.length > 0;
}

export function activeModel() { return model(); }

const OVERLOAD_RETRY_DELAYS_MS = [1000];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function attempt(userPrompt, signal, { systemInstruction, responseSchema, schemaName, maxCompletionTokens, reasoningEffort }) {
  const m = model();
  const startedAt = Date.now();
  const body = {
    model: m,
    messages: [
      ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
    max_completion_tokens: maxCompletionTokens,
  };
  if (responseSchema) {
    body.response_format = { type: 'json_schema', json_schema: { name: schemaName || 'medbook_output', strict: true, schema: responseSchema } };
  }
  // Only reasoning models (gpt-oss) take reasoning_effort.
  if (reasoningEffort && /gpt-oss/i.test(m)) body.reasoning_effort = reasoningEffort;

  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey()}` },
      signal,
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new CerebrasError('Network error reaching Cerebras.', 'network');
  }
  const elapsedMs = Date.now() - startedAt;

  if (!res.ok) {
    let message = '', code = '', type = '';
    try {
      const b = await res.json();
      const err = b?.error && typeof b.error === 'object' ? b.error : b;
      message = err?.message || ''; code = err?.code || ''; type = err?.type || '';
    } catch { /* non-JSON error body */ }
    // eslint-disable-next-line no-console
    console.error(`[Cerebras] FAILED schema=${schemaName || 'none'} model=${m} http=${res.status} code=${code || 'none'} type=${type || 'none'} elapsedMs=${elapsedMs} detail=${JSON.stringify(String(message).slice(0, 300))}`);
    if (res.status === 429) throw new CerebrasError('Cerebras rate limit reached.', 'quota');
    if (res.status === 401 || res.status === 403) throw new CerebrasError('Cerebras rejected the credential. Check CEREBRAS_API_KEY.', 'auth');
    if (res.status === 404) throw new CerebrasError(`Cerebras model "${m}" not found. Check CEREBRAS_MODEL.`, 'config');
    if (res.status >= 500) throw new CerebrasError('Cerebras is temporarily unavailable.', 'overloaded');
    throw new CerebrasError(message || `Cerebras error (HTTP ${res.status}).`, 'api');
  }

  const data = await res.json();
  const choice = data?.choices?.[0];
  if (!choice) throw new CerebrasError('Cerebras returned no result.', 'empty');
  if (choice.finish_reason === 'length') throw new CerebrasError('Cerebras response was cut short.', 'truncated');
  const text = String(choice.message?.content || '').trim();
  if (!text) throw new CerebrasError('Cerebras returned an empty response.', 'empty');
  const u = data.usage;
  // eslint-disable-next-line no-console
  console.log(`[Cerebras] OK schema=${schemaName || 'none'} model=${m} elapsedMs=${elapsedMs}` +
    (u ? ` promptTokens=${u.prompt_tokens ?? 'n/a'} completionTokens=${u.completion_tokens ?? 'n/a'} reasoningTokens=${u.completion_tokens_details?.reasoning_tokens ?? 'n/a'}` : ''));
  return text;
}

/** Send a prompt, get raw text back. Same option names as GroqService.generate. */
export async function generate(userPrompt, { signal, systemInstruction, responseSchema, schemaName, maxCompletionTokens = 4096, reasoningEffort } = {}) {
  if (!isConfigured()) throw new CerebrasError('No Cerebras API key found. Set CEREBRAS_API_KEY in Vercel (server-side only).', 'config');
  const task = { systemInstruction, responseSchema, schemaName, maxCompletionTokens, reasoningEffort };
  for (let i = 0; ; i++) {
    try {
      return await attempt(userPrompt, signal, task);
    } catch (e) {
      if (e.name !== 'AbortError' && e.kind === 'overloaded' && i < OVERLOAD_RETRY_DELAYS_MS.length) {
        await sleep(OVERLOAD_RETRY_DELAYS_MS[i]);
        continue;
      }
      throw e;
    }
  }
}
