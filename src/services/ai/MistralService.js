// services/ai/MistralService.js
//
// Third AI provider (after Groq, then Gemini): Mistral's chat completions API
// (OpenAI-compatible), with strict JSON-schema output. Transport only,
// server-side ONLY — MISTRAL_API_KEY is deliberately not REACT_APP_-prefixed,
// so Create React App never puts it in the browser bundle, and no client code
// imports this module. Inactive (isConfigured() false) without the key;
// MISTRAL_MODEL optionally overrides the model.

const ENDPOINT = 'https://api.mistral.ai/v1/chat/completions';
const DEFAULT_MODEL = 'mistral-small-latest';

// Read at call time (not module load) so tests can toggle them and a key added
// in Vercel is picked up by the next deployment without code changes.
const apiKey = () => process.env.MISTRAL_API_KEY;
const model = () => process.env.MISTRAL_MODEL || DEFAULT_MODEL;

export class MistralError extends Error {
  constructor(message, kind) {
    super(message);
    this.name = 'MistralError';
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

async function attempt(userPrompt, signal, { systemInstruction, responseSchema, schemaName, maxTokens }) {
  const m = model();
  const startedAt = Date.now();
  const body = {
    model: m,
    messages: [
      ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
    max_tokens: maxTokens,
  };
  if (responseSchema) {
    body.response_format = { type: 'json_schema', json_schema: { name: schemaName || 'medbook_output', strict: true, schema: responseSchema } };
  }

  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${apiKey()}` },
      signal,
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new MistralError('Network error reaching Mistral.', 'network');
  }
  const elapsedMs = Date.now() - startedAt;

  if (!res.ok) {
    let message = '', type = '', code = '';
    try {
      const b = await res.json();
      const err = b?.error && typeof b.error === 'object' ? b.error : b;
      message = (typeof err?.message === 'string' ? err.message : JSON.stringify(err?.message || err?.detail || '')) || '';
      type = err?.type || ''; code = err?.code || '';
    } catch { /* non-JSON error body */ }
    // Server log only — users never see provider text.
    // eslint-disable-next-line no-console
    console.error(`[Mistral] FAILED schema=${schemaName || 'none'} model=${m} http=${res.status} code=${code || 'none'} type=${type || 'none'} elapsedMs=${elapsedMs} detail=${JSON.stringify(String(message).slice(0, 300))}`);
    if (res.status === 402) throw new MistralError('Mistral account has no API plan active.', 'billing');
    if (res.status === 429) throw new MistralError('Mistral rate limit reached.', 'quota');
    if (res.status === 401 || res.status === 403) throw new MistralError('Mistral rejected the credential. Check MISTRAL_API_KEY.', 'auth');
    if (res.status === 404) throw new MistralError(`Mistral model "${m}" not found. Check MISTRAL_MODEL.`, 'config');
    if (res.status >= 500) throw new MistralError('Mistral is temporarily unavailable.', 'overloaded');
    throw new MistralError(message || `Mistral error (HTTP ${res.status}).`, 'api');
  }

  const data = await res.json();
  const choice = data?.choices?.[0];
  if (!choice) throw new MistralError('Mistral returned no result.', 'empty');
  if (choice.finish_reason === 'length' || choice.finish_reason === 'model_length') {
    throw new MistralError('Mistral response was cut short.', 'truncated');
  }
  if (choice.finish_reason === 'error') throw new MistralError('Mistral stopped with an error.', 'api');
  const content = choice.message?.content;
  // content is normally a string; newer models may return content chunks.
  const text = (Array.isArray(content) ? content.map(c => c?.text || '').join('') : String(content || '')).trim();
  if (!text) throw new MistralError('Mistral returned an empty response.', 'empty');
  const u = data.usage;
  // eslint-disable-next-line no-console
  console.log(`[Mistral] OK schema=${schemaName || 'none'} model=${m} elapsedMs=${elapsedMs}` +
    (u ? ` promptTokens=${u.prompt_tokens ?? 'n/a'} completionTokens=${u.completion_tokens ?? 'n/a'}` : ''));
  return text;
}

/** Send a prompt, get raw text back. */
export async function generate(userPrompt, { signal, systemInstruction, responseSchema, schemaName, maxTokens = 4096 } = {}) {
  if (!isConfigured()) throw new MistralError('No Mistral API key found. Set MISTRAL_API_KEY in Vercel (server-side only).', 'config');
  const task = { systemInstruction, responseSchema, schemaName, maxTokens };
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
