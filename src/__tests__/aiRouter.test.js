// Provider chain for every AI feature (aiRouter.js): Groq → Gemini → Mistral.
// Mocks only: every provider is a simulated HTTP response — no real network.
process.env.GROQ_API_KEY = 'groq-test-key';
process.env.REACT_APP_GEMINI_API_KEY = 'gemini-test-key';
delete process.env.MISTRAL_API_KEY;

const { createClient } = require('@supabase/supabase-js');
const {
  runAI, AIRouteError, estimateRequestTokens, GROQ_MAX_REQUEST_TOKENS, FEATURE_LIMITS, FRIENDLY_MESSAGES,
} = require('../services/ai/aiRouter.js');
const analyzeHandler = require('../../api/analyze.mjs').default;

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));

const RAW_413 = 'Request too large for model `openai/gpt-oss-20b` in organization `org_secret` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Requested 9867, please reduce your message size and try again. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing';

const headers = (h = {}) => ({ get: (k) => h[k.toLowerCase()] ?? null });
const R = {
  groqOk: (text) => ({ ok: true, status: 200, headers: headers(), json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: { prompt_tokens: 10, completion_tokens: 20 } }) }),
  groq413: () => ({ ok: false, status: 413, headers: headers(), json: async () => ({ error: { message: RAW_413, type: 'tokens', code: 'rate_limit_exceeded' } }) }),
  groq429Tpm: () => ({ ok: false, status: 429, headers: headers({ 'x-ratelimit-remaining-requests': '900', 'x-ratelimit-remaining-tokens': '0', 'retry-after': '12' }), json: async () => ({ error: { message: 'Rate limit reached for model in organization org_secret on tokens per minute (TPM)', type: 'tokens', code: 'rate_limit_exceeded' } }) }),
  geminiOk: (text) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 6 } }) }),
  gemini429: () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'Resource has been exhausted (e.g. check quota).', details: [] } }) }),
  mistralOk: (text) => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: {} }) }),
};

let calls, queue;
function providerOf(url) {
  if (url.includes('api.groq.com')) return 'groq';
  if (url.includes('generativelanguage.googleapis.com')) return 'gemini';
  if (url.includes('api.mistral.ai')) return 'mistral';
  throw new Error(`unexpected URL ${url}`);
}
let logs;
beforeEach(() => {
  calls = []; queue = { groq: [], gemini: [], mistral: [] }; logs = [];
  global.fetch = jest.fn(async (url, init) => {
    const p = providerOf(url);
    calls.push({ provider: p, body: JSON.parse(init.body), headers: init.headers, url });
    const next = queue[p].shift();
    if (!next) throw new Error(`no simulated response left for ${p}`);
    return next();
  });
  jest.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
  jest.spyOn(console, 'error').mockImplementation((...a) => logs.push(a.join(' ')));
  delete process.env.MISTRAL_API_KEY;
});
afterEach(() => jest.restoreAllMocks());

const SMALL = { systemInstruction: 'Short system.', prompt: 'Short notes.', responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, schemaName: 'medbook_test' };
const BIG = { ...SMALL, systemInstruction: 'x'.repeat(20000) };
const OK = '{"ok":true}';
const providersCalled = () => calls.map(c => c.provider);
const summaryLog = () => logs.find(l => l.startsWith('[AI]') && l.includes('served_by='));

describe('fallback when Groq is over its per-minute token limit', () => {
  test('413 "Request too large" → Gemini, immediately (no 15 s wait), and the log says who served it', async () => {
    queue.groq.push(R.groq413); queue.gemini.push(() => R.geminiOk(OK));
    const t0 = Date.now();
    const out = await runAI({ feature: 'diagram', label: 'diagram/mind_map', task: SMALL });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(out).toMatchObject({ value: OK, provider: 'gemini', fallback: true, fallbackReason: 'groq_rate_tpm' });
    expect(providersCalled()).toEqual(['groq', 'gemini']);
    expect(summaryLog()).toMatch(/\[AI\] feature=diagram\/mind_map served_by=gemini model=\S+ estTokens=\d+ groqLimit=6500 route=groq:rate_tpm,gemini:ok/);
    // the real Groq error is logged server-side
    expect(logs.some(l => l.includes('provider=groq FAILED kind=rate_tpm'))).toBe(true);
    expect(logs.some(l => l.startsWith('[Groq] FAILED') && l.includes('http=413') && l.includes('Request too large'))).toBe(true);
  });

  test('429 with no tokens left this minute → Gemini, for every feature', async () => {
    for (const feature of ['diagram', 'keyPoints', 'flashcards', 'recommend']) {
      calls = [];
      queue.groq.push(R.groq429Tpm); queue.gemini.push(() => R.geminiOk(OK));
      const out = await runAI({ feature, task: SMALL });
      expect(out.provider).toBe('gemini');
      expect(providersCalled()).toEqual(['groq', 'gemini']);
    }
  });

  test('output that fails our own validation on Groq is retried on Gemini', async () => {
    queue.groq.push(() => R.groqOk('{"bad":1}')); queue.gemini.push(() => R.geminiOk(OK));
    const parse = (raw) => { const v = JSON.parse(raw); if (!v.ok) throw Object.assign(new Error('missing ok'), { kind: 'invalid_diagram' }); return v; };
    const out = await runAI({ feature: 'diagram', task: SMALL, parse });
    expect(out).toMatchObject({ provider: 'gemini', value: { ok: true } });
    expect(summaryLog()).toContain('route=groq:invalid_output,gemini:ok');
  });
});

describe('route by size', () => {
  test('estimate over ~6,500 tokens skips Groq and goes straight to Gemini', async () => {
    expect(estimateRequestTokens(BIG, FEATURE_LIMITS.diagram.maxOutputTokens)).toBeGreaterThan(GROQ_MAX_REQUEST_TOKENS);
    queue.gemini.push(() => R.geminiOk(OK));
    const out = await runAI({ feature: 'diagram', task: BIG });
    expect(providersCalled()).toEqual(['gemini']);
    expect(out.fallbackReason).toBe('groq_too_large');
    expect(summaryLog()).toContain('route=groq:skipped:too_large,gemini:ok');
  });

  test('the estimate counts system instruction, prompt, schema AND the answer budget', () => {
    const base = estimateRequestTokens({ systemInstruction: '', prompt: '' }, 0);
    expect(estimateRequestTokens({ systemInstruction: 'a'.repeat(350), prompt: '' }, 0) - base).toBe(100);
    expect(estimateRequestTokens({ systemInstruction: '', prompt: 'a'.repeat(700) }, 0) - base).toBe(200);
    expect(estimateRequestTokens({ systemInstruction: '', prompt: '', responseSchema: { a: 'b'.repeat(339) } }, 0) - base).toBe(100); // JSON is 350 chars
    expect(estimateRequestTokens({ systemInstruction: '', prompt: '' }, 3000) - base).toBe(3000);
  });

  test('just under the limit still uses Groq', async () => {
    const limits = FEATURE_LIMITS.keyPoints.maxOutputTokens;
    const base = estimateRequestTokens({ ...SMALL, prompt: '' }, limits);
    const task = { ...SMALL, prompt: 'a'.repeat(Math.floor((GROQ_MAX_REQUEST_TOKENS - base) * 3.5)) };
    expect(estimateRequestTokens(task, limits)).toBeLessThanOrEqual(GROQ_MAX_REQUEST_TOKENS);
    queue.groq.push(() => R.groqOk(OK));
    await runAI({ feature: 'keyPoints', task });
    expect(providersCalled()).toEqual(['groq']);
  });

  test('per-feature answer caps are sent (Groq: whole budget incl. reasoning; Gemini: plus thinking room)', async () => {
    const seen = {};
    for (const feature of Object.keys(FEATURE_LIMITS)) {
      calls = [];
      queue.groq.push(R.groq413); queue.gemini.push(() => R.geminiOk(OK));
      await runAI({ feature, task: SMALL });
      seen[feature] = { groq: calls[0].body.max_completion_tokens, effort: calls[0].body.reasoning_effort, gemini: calls[1].body.generationConfig.maxOutputTokens };
    }
    expect(seen).toEqual({
      diagram: { groq: 4000, effort: 'low', gemini: 8096 },
      keyPoints: { groq: 3000, effort: 'low', gemini: 7096 },
      flashcards: { groq: 3000, effort: 'low', gemini: 7096 },
      recommend: { groq: 2048, effort: 'low', gemini: 6144 },
    });
  });
});

describe('Gemini request', () => {
  test('gets the task\'s own system instruction and a Gemini-dialect schema', async () => {
    queue.gemini.push(() => R.geminiOk(OK));
    const schema = { type: 'object', properties: { b: { type: 'string', enum: ['x'] }, a: { type: 'array', items: { type: 'object', properties: { z: { type: 'boolean' } }, required: ['z'], additionalProperties: false } } }, required: ['a', 'b'], additionalProperties: false };
    await runAI({ feature: 'diagram', task: { ...BIG, responseSchema: schema } });
    const body = calls[0].body;
    expect(body.systemInstruction.parts[0].text).toBe(BIG.systemInstruction);
    expect(body.generationConfig.responseSchema).toEqual({
      type: 'OBJECT', propertyOrdering: ['b', 'a'], required: ['a', 'b'],
      properties: {
        b: { type: 'STRING', enum: ['x'] },
        a: { type: 'ARRAY', items: { type: 'OBJECT', properties: { z: { type: 'BOOLEAN' } }, propertyOrdering: ['z'], required: ['z'] } },
      },
    });
    expect(calls[0].headers['x-goog-api-key']).toBe('gemini-test-key');
  });
});

describe('Mistral, the third provider', () => {
  test('without MISTRAL_API_KEY it is skipped, and users get a plain message', async () => {
    queue.groq.push(R.groq413); queue.gemini.push(R.gemini429);
    const e = await runAI({ feature: 'diagram', task: SMALL }).catch(x => x);
    expect(e).toBeInstanceOf(AIRouteError);
    expect(e.kind).toBe('busy');
    expect(e.message).toBe(FRIENDLY_MESSAGES.busy);
    expect(providersCalled()).toEqual(['groq', 'gemini']);
    expect(logs.find(l => l.includes('served_by=none'))).toContain('route=groq:rate_tpm,gemini:quota,mistral:skipped:not_configured');
  });

  test('with the key: Groq and Gemini busy → Mistral answers (strict JSON schema, key server-side)', async () => {
    process.env.MISTRAL_API_KEY = 'mistral-test-key';
    queue.groq.push(R.groq413); queue.gemini.push(R.gemini429); queue.mistral.push(() => R.mistralOk(OK));
    const out = await runAI({ feature: 'keyPoints', task: SMALL });
    expect(out).toMatchObject({ provider: 'mistral', model: 'mistral-small-latest', fallback: true });
    const c = calls[2];
    expect(c.url).toBe('https://api.mistral.ai/v1/chat/completions');
    expect(c.headers.Authorization).toBe('Bearer mistral-test-key');
    expect(c.body).toEqual({
      model: 'mistral-small-latest', temperature: 0.2, max_tokens: 3000 + 4096,
      response_format: { type: 'json_schema', json_schema: { name: 'medbook_test', strict: true, schema: SMALL.responseSchema } },
      messages: [{ role: 'system', content: SMALL.systemInstruction }, { role: 'user', content: SMALL.prompt }],
    });
    expect(summaryLog()).toContain('served_by=mistral model=mistral-small-latest');
    expect(summaryLog()).toContain('route=groq:rate_tpm,gemini:quota,mistral:ok');
  });

  test('MISTRAL_MODEL overrides the model', async () => {
    process.env.MISTRAL_API_KEY = 'mistral-test-key';
    process.env.MISTRAL_MODEL = 'mistral-medium-latest';
    queue.gemini.push(R.gemini429); queue.mistral.push(() => R.mistralOk(OK));
    const out = await runAI({ feature: 'diagram', task: BIG });
    expect(out.model).toBe('mistral-medium-latest');
    expect(calls[1].body.model).toBe('mistral-medium-latest');
    delete process.env.MISTRAL_MODEL;
  });

  test('a long request skips Groq and can still land on Mistral', async () => {
    process.env.MISTRAL_API_KEY = 'mistral-test-key';
    queue.gemini.push(R.gemini429); queue.mistral.push(() => R.mistralOk(OK));
    const out = await runAI({ feature: 'diagram', task: BIG });
    expect(out.provider).toBe('mistral');
    expect(providersCalled()).toEqual(['gemini', 'mistral']);
  });

  test('Mistral errors (429, cut-off) stay out of what users see', async () => {
    process.env.MISTRAL_API_KEY = 'mistral-test-key';
    queue.gemini.push(R.gemini429);
    queue.mistral.push(() => ({ ok: false, status: 429, json: async () => ({ message: 'Requests rate limit exceeded', type: 'rate_limited' }) }));
    const e = await runAI({ feature: 'diagram', task: BIG, longNote: true }).catch(x => x);
    expect(e.message).toBe(FRIENDLY_MESSAGES.busy_long);
    expect(logs.some(l => l.startsWith('[Mistral] FAILED') && l.includes('http=429'))).toBe(true);

    queue.gemini.push(R.gemini429);
    queue.mistral.push(() => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'length', message: { content: '{"ok":' } }] }) }));
    const e2 = await runAI({ feature: 'diagram', task: BIG }).catch(x => x);
    expect(e2).toBeInstanceOf(AIRouteError);
    expect(e2.message).not.toMatch(/Mistral|Gemini|cut short/);
  });
});

describe('no raw provider errors for users', () => {
  test('a long note that every provider rejects gets the short "Long note…" message, never Groq\'s text', async () => {
    queue.gemini.push(R.gemini429);
    const e = await runAI({ feature: 'diagram', task: BIG, longNote: true }).catch(x => x);
    expect(e.message).toBe('Long note, and the backup AI is busy right now. Please try again in a minute.');
    expect(e.message).not.toMatch(/org_|billing|Dev Tier|quota|Groq|Gemini/i);
  });

  test('"==" highlight marks echoed by the model are removed from its output', async () => {
    queue.groq.push(() => R.groqOk('{"q":"==calcium gluconate== first"}'));
    const out = await runAI({ feature: 'keyPoints', task: SMALL, parse: (raw) => JSON.parse(raw) });
    expect(out.value).toEqual({ q: 'calcium gluconate first' });
  });
});

describe('api/analyze.mjs (flashcards) uses the same chain', () => {
  const SECTIONS = JSON.stringify({ keyLearningPoints: ['a'], highYield: ['b'], clinicalPearls: [], redFlags: [], relatedTopics: [], flashcards: [{ front: 'Q', back: 'A' }] });
  const call = async (body) => {
    createClient.mockReturnValue({
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      rpc: async () => ({ data: 3, error: null }),
    });
    const req = { method: 'POST', headers: { authorization: 'Bearer t' }, body };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    await analyzeHandler(req, res);
    return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
  };
  const notes = '{{lg}}Hyperkalemia{{/lg}}\n• Give calcium gluconate first to stabilize the myocardium.';

  test('Groq 413 → Gemini with Gemini\'s own prompt and schema; compressed notes with highlights', async () => {
    queue.groq.push(R.groq413); queue.gemini.push(() => R.geminiOk(SECTIONS));
    const s = notes.indexOf('calcium');
    const { status, body } = await call({ reviewText: notes, highlights: [{ start: s, end: s + 17, color: {} }] });
    expect(status).toBe(200);
    expect(body).toMatchObject({ provider: 'gemini', fallback: true, fallbackReason: 'groq_rate_tpm', requestCountToday: 3 });
    const groqUser = calls[0].body.messages[1].content;
    expect(groqUser).toContain('## Hyperkalemia\n- Give ==calcium gluconate== first');
    expect(groqUser).toMatch(/^Text wrapped in ==…== is what the student highlighted/);
    expect(groqUser).not.toMatch(/\{\{|•/);
    const gem = calls[1].body;
    expect(gem.generationConfig.responseSchema.type).toBe('OBJECT');
    expect(gem.systemInstruction.parts[0].text).toMatch(/^You are a senior internal medicine attending/);
    expect(gem.contents[0].parts[0].text).toContain('==calcium gluconate==');
  });

  test('every provider busy → plain message only', async () => {
    queue.groq.push(R.groq413); queue.gemini.push(R.gemini429);
    const { status, body } = await call({ reviewText: notes });
    expect(status).toBe(429);
    expect(body).toEqual({ error: FRIENDLY_MESSAGES.busy, kind: 'busy' });
  });
});
