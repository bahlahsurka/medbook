// services/ai/CloudflareService.js
//
// Free backup provider: Cloudflare Workers AI, via its native REST endpoint
// (accounts/{id}/ai/run/{model}) with JSON Mode. Transport only,
// server-side ONLY: CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN have no
// REACT_APP_ prefix. Inactive without both.
//
// Free allocation (developers.cloudflare.com/workers-ai/platform/pricing,
// checked 2026-12-18): 10,000 Neurons/day on the Workers Free plan; past it
// requests fail until 00:00 UTC (never billed on the Free plan). The default
// model is one Cloudflare lists as supporting JSON Mode
// (workers-ai/features/json-mode). CLOUDFLARE_AI_MODEL overrides it.

const DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

const accountId = () => process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = () => process.env.CLOUDFLARE_API_TOKEN;
const model = () => process.env.CLOUDFLARE_AI_MODEL || DEFAULT_MODEL;

export function activeModel() { return model(); }

export class CloudflareError extends Error {
  constructor(message, kind) {
    super(message);
    this.name = 'CloudflareError';
    this.kind = kind; // 'config' | 'quota' | 'auth' | 'network' | 'overloaded' | 'invalid_output' | 'empty' | 'api'
  }
}

export function isConfigured() {
  const a = accountId(); const k = apiToken();
  return typeof a === 'string' && a.length > 0 && typeof k === 'string' && k.length > 0;
}

/** Send a prompt, get raw text back. */
export async function generate(userPrompt, { signal, systemInstruction, responseSchema, schemaName, maxTokens = 4096 } = {}) {
  if (!isConfigured()) throw new CloudflareError('Cloudflare Workers AI is not set up. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in Vercel.', 'config');
  const m = model();
  const startedAt = Date.now();
  const body = {
    messages: [
      ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
    max_tokens: maxTokens,
    ...(responseSchema ? { response_format: { type: 'json_schema', json_schema: responseSchema } } : {}),
  };
  let res;
  try {
    res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId())}/ai/run/${m}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken()}` },
      signal,
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new CloudflareError('Network error reaching Cloudflare.', 'network');
  }
  const elapsedMs = Date.now() - startedAt;

  let data = null;
  try { data = await res.json(); } catch { /* non-JSON body */ }
  if (!res.ok || data?.success === false) {
    const message = (data?.errors || []).map(e => e?.message).filter(Boolean).join('; ') || '';
    // eslint-disable-next-line no-console
    console.error(`[Cloudflare] FAILED schema=${schemaName || 'none'} model=${m} http=${res.status} elapsedMs=${elapsedMs} detail=${JSON.stringify(message.slice(0, 300))}`);
    if (/JSON Mode couldn't be met/i.test(message)) throw new CloudflareError('Cloudflare could not meet the JSON schema.', 'invalid_output');
    if (res.status === 401 || res.status === 403) throw new CloudflareError('Cloudflare rejected the token. Check CLOUDFLARE_API_TOKEN.', 'auth');
    if (res.status === 429 || /neuron|daily|quota|limit/i.test(message)) throw new CloudflareError('Cloudflare free daily allocation used up.', 'quota_daily');
    if (res.status >= 500) throw new CloudflareError('Cloudflare is temporarily unavailable.', 'overloaded');
    throw new CloudflareError(message || `Cloudflare error (HTTP ${res.status}).`, 'api');
  }
  const out = data?.result?.response;
  // With JSON Mode the response may arrive already parsed.
  const text = (out && typeof out === 'object') ? JSON.stringify(out) : String(out ?? '').trim();
  if (!text) throw new CloudflareError('Cloudflare returned an empty response.', 'empty');
  const u = data?.result?.usage;
  // eslint-disable-next-line no-console
  console.log(`[Cloudflare] OK schema=${schemaName || 'none'} model=${m} elapsedMs=${elapsedMs}` +
    (u ? ` promptTokens=${u.prompt_tokens ?? 'n/a'} completionTokens=${u.completion_tokens ?? 'n/a'}` : ''));
  return text;
}
