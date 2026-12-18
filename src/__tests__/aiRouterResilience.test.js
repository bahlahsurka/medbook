// Resilience added after production showed: Mistral refusing every request
// (no API plan), Groq's free per-model limits, and Gemini timing out.
// Mocks only: every provider is a simulated HTTP response.
process.env.GROQ_API_KEY = 'groq-test-key';
process.env.REACT_APP_GEMINI_API_KEY = 'gemini-test-key';
process.env.MISTRAL_API_KEY = 'mistral-test-key';
delete process.env.GROQ_BACKUP_MODEL; // default: openai/gpt-oss-120b

const { runAI, SIDELINE_MS, _resetSidelined } = require('../services/ai/aiRouter.js');
const { thinkingConfigFor } = require('../services/ai/GeminiService.js');

const headers = (h = {}) => ({ get: (k) => h[k.toLowerCase()] ?? null });
const R = {
  groqOk: (text) => ({ ok: true, status: 200, headers: headers(), json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: {} }) }),
  groq413: () => ({ ok: false, status: 413, headers: headers(), json: async () => ({ error: { message: 'Request too large', type: 'tokens', code: 'rate_limit_exceeded' } }) }),
  mistral402: () => ({ ok: false, status: 402, json: async () => ({ message: 'You need a subscription to access this API.', type: 'billing_no_api_budget_configured', code: '2314' }) }),
  mistralOk: (text) => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: {} }) }),
  geminiOk: (text) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }], usageMetadata: {} }) }),
  gemini400Thinking: () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Invalid JSON payload received. Unknown name "thinkingLevel" at generation_config.thinking_config' } }) }),
};
const providerOf = (url) => (url.includes('api.groq.com') ? 'groq' : url.includes('api.mistral.ai') ? 'mistral' : url.includes('generativelanguage') ? 'gemini' : null);

let calls, queue, logs;
beforeEach(() => {
  _resetSidelined();
  calls = []; logs = []; queue = { groq: [], mistral: [], gemini: [] };
  global.fetch = jest.fn(async (url, init) => {
    const p = providerOf(url);
    calls.push({ provider: p, url, body: JSON.parse(init.body) });
    const next = queue[p].shift();
    if (!next) throw new Error(`no simulated response left for ${p}`);
    return next();
  });
  jest.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
  jest.spyOn(console, 'error').mockImplementation((...a) => logs.push(a.join(' ')));
});
afterEach(() => jest.restoreAllMocks());

const TASK = { systemInstruction: 'S', prompt: 'P', responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, schemaName: 'medbook_test' };
const OK = '{"ok":true}';
const route = () => logs.find(l => l.includes('served_by=')).match(/route=(\S+)/)[1];

test("Groq's second free model is the next lane when the first is full", async () => {
  queue.groq.push(() => R.groq413(), () => R.groqOk(OK));
  const out = await runAI({ feature: 'diagram', task: TASK });
  expect(out.provider).toBe('groq_large');
  expect(out.model).toBe('openai/gpt-oss-120b');
  expect(calls.map(c => c.body.model)).toEqual(['openai/gpt-oss-20b', 'openai/gpt-oss-120b']);
  expect(route()).toBe('groq:too_large,groq_large:ok');
});

test('a Mistral "no plan" refusal sets Mistral aside instead of asking it every time', async () => {
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.mistral.push(() => R.mistral402());
  queue.gemini.push(() => R.geminiOk(OK));
  await runAI({ feature: 'keyPoints', task: TASK });
  expect(route()).toBe('groq:too_large,groq_large:too_large,mistral:billing,gemini:ok');

  logs = []; calls = [];
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.gemini.push(() => R.geminiOk(OK));
  await runAI({ feature: 'keyPoints', task: TASK });
  expect(calls.map(c => c.provider)).not.toContain('mistral');
  expect(route()).toBe('groq:too_large,groq_large:too_large,mistral:skipped:sidelined,gemini:ok');

  // After the pause it is tried again (e.g. once the free plan is switched on).
  const now = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(now + SIDELINE_MS + 1);
  logs = []; calls = [];
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.mistral.push(() => R.mistralOk(OK));
  const out = await runAI({ feature: 'keyPoints', task: TASK });
  expect(out.provider).toBe('mistral');
});

test('Gemini 3 Flash is asked to think at "low" (it timed out at its default "medium")', async () => {
  expect(thinkingConfigFor('gemini-3.6-flash')).toEqual({ thinkingLevel: 'low' });
  expect(thinkingConfigFor('gemini-3.5-flash-lite')).toEqual({ thinkingLevel: 'low' });
  expect(thinkingConfigFor('gemini-2.5-flash')).toBeNull();
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.mistral.push(() => R.mistral402());
  queue.gemini.push(() => R.geminiOk(OK));
  await runAI({ feature: 'diagram', task: TASK });
  const g = calls.find(c => c.provider === 'gemini');
  expect(g.url).toMatch(/gemini-3\.6-flash/);
  expect(g.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
});

test('if Google rejects the thinking setting, the same request is sent once without it', async () => {
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.mistral.push(() => R.mistral402());
  queue.gemini.push(() => R.gemini400Thinking(), () => R.geminiOk(OK));
  const out = await runAI({ feature: 'diagram', task: TASK });
  expect(out.provider).toBe('gemini');
  const g = calls.filter(c => c.provider === 'gemini');
  expect(g).toHaveLength(2);
  expect(g[0].body.generationConfig.thinkingConfig).toBeDefined();
  expect(g[1].body.generationConfig.thinkingConfig).toBeUndefined();
});
