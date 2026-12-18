// services/ai/OpenRouterService.js
//
// Free backup provider: OpenRouter's free model variants (IDs ending in
// ":free"), OpenAI-compatible chat completions with strict JSON-schema
// output. Transport only, server-side ONLY: OPENROUTER_API_KEY has no
// REACT_APP_ prefix, so it never reaches the browser bundle. Inactive
// (isConfigured() false) without the key.
//
// Free limits (openrouter.ai/docs/api_reference/limits, checked 2026-12-18):
// 20 requests/minute and 50/day while the account has bought under $10 of
// credits. Only models listed as free AND supporting structured outputs are
// used; OpenRouter tries them in order ("models"), and require_parameters
// keeps it from routing to an endpoint that would ignore the JSON schema.

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
export const DEFAULT_MODELS = ['nvidia/nemotron-3.5-super-vl:free', 'z-ai/glm-5.3:free'];

// Read at call time so tests can toggle them and a key added in Vercel is
// picked up by the next deployment without code changes.
const apiKey = () => process.env.OPENROUTER_API_KEY;
const models = () => (process.env.OPENROUTER_MODELS
  ? process.env.OPENROUTER_MODELS.split(',').map(s => s.trim()).filter(Boolean)
  : DEFAULT_MODELS);

let lastModel = null;
export function activeModel() { return lastModel || models()[0]; }

export class OpenRouterError extends Error {
  constructor(message, kind) {
    super(message);
    this.name = 'OpenRouterError';
    this.kind = kind; // 'config' | 'quota' | 'auth' | 'billing' | 'network' | 'overloaded' | 'truncated' | 'empty' | 'api'
  }
}

export function isConfigured() {
  const k = apiKey();
  return typeof k === 'string' && k.length > 0;
}

const OVERLOAD_RETRY_DELAYS_MS = [1000];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function attempt(userPrompt, signal, { systemInstruction, responseSchema, schemaName, maxTokens }) {
  const list = models();
  const startedAt = Date.now();
  const body = {
    model: list[0],
    ...(list.length > 1 ? { models: list } : {}),
    messages: [
      ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
    max_tokens: maxTokens,
    // Keep thinking short (these are extraction tasks) and out of the answer.
    reasoning: { effort: 'low', exclude: true },
    provider: { require_parameters: true },
  };
  if (responseSchema) {
    body.response_format = { type: 'json_schema', json_schema: { name: schemaName || 'medbook_output', strict: true, schema: responseSchema } };
  }

  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${apiKey()}`,
        'X-Title': 'MedBook',
      },
      signal,
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new OpenRouterError('Network error reaching OpenRouter.', 'network');
  }
  const elapsedMs = Date.now() - startedAt;

  if (!res.ok) {
    let message = '';
    try { const b = await res.json(); message = String(b?.error?.message || b?.message || ''); } catch { /* non-JSON body */ }
    // Server log only — users never see provider text.
    // eslint-disable-next-line no-console
    console.error(`[OpenRouter] FAILED schema=${schemaName || 'none'} models=${list.join('|')} http=${res.status} elapsedMs=${elapsedMs} detail=${JSON.stringify(message.slice(0, 300))}`);
    if (res.status === 429) throw new OpenRouterError('OpenRouter free limit reached.', 'quota');
    if (res.status === 401 || res.status === 403) throw new OpenRouterError('OpenRouter rejected the credential. Check OPENROUTER_API_KEY.', 'auth');
    if (res.status === 402) throw new OpenRouterError('OpenRouter account needs credits for this request.', 'billing');
    if (res.status >= 500 || res.status === 408) throw new OpenRouterError('OpenRouter is temporarily unavailable.', 'overloaded');
    throw new OpenRouterError(message || `OpenRouter error (HTTP ${res.status}).`, 'api');
  }

  const data = await res.json();
  if (data?.error) {
    // An upstream failure can arrive inside a 200.
    // eslint-disable-next-line no-console
    console.error(`[OpenRouter] FAILED schema=${schemaName || 'none'} upstream error detail=${JSON.stringify(String(data.error.message || '').slice(0, 300))}`);
    throw new OpenRouterError('OpenRouter upstream error.', data.error.code === 429 ? 'quota' : 'overloaded');
  }
  const choice = data?.choices?.[0];
  if (!choice) throw new OpenRouterError('OpenRouter returned no result.', 'empty');
  if (choice.finish_reason === 'length') throw new OpenRouterError('OpenRouter response was cut short.', 'truncated');
  if (choice.finish_reason === 'error') throw new OpenRouterError('OpenRouter stopped with an error.', 'api');
  const content = choice.message?.content;
  const text = (Array.isArray(content) ? content.map(c => c?.text || '').join('') : String(content || '')).trim();
  if (!text) throw new OpenRouterError('OpenRouter returned an empty response.', 'empty');
  lastModel = data.model || list[0];
  const u = data.usage;
  // eslint-disable-next-line no-console
  console.log(`[OpenRouter] OK schema=${schemaName || 'none'} model=${lastModel} elapsedMs=${elapsedMs}` +
    (u ? ` promptTokens=${u.prompt_tokens ?? 'n/a'} completionTokens=${u.completion_tokens ?? 'n/a'}` : ''));
  return text;
}

/** Send a prompt, get raw text back. */
export async function generate(userPrompt, { signal, systemInstruction, responseSchema, schemaName, maxTokens = 4096 } = {}) {
  if (!isConfigured()) throw new OpenRouterError('No OpenRouter API key found. Set OPENROUTER_API_KEY in Vercel (server-side only).', 'config');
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
