// Resilience added after production showed: a backup refusing every request
// (no API plan), Groq's free per-model limits, and Gemini timing out.
// Mocks only: every provider is a simulated HTTP response.
process.env.GROQ_API_KEY = 'groq-test-key';
process.env.REACT_APP_GEMINI_API_KEY = 'gemini-test-key';
process.env.OPENROUTER_API_KEY = 'openrouter-test-key';
process.env.CLOUDFLARE_ACCOUNT_ID = 'acct123';
process.env.CLOUDFLARE_API_TOKEN = 'cf-test-token';
delete process.env.GROQ_BACKUP_MODEL; // default: openai/gpt-oss-120b

const { runAI, SIDELINE_MS, _resetSidelined } = require('../services/ai/aiRouter.js');
const { thinkingConfigFor } = require('../services/ai/GeminiService.js');

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));

const headers = (h = {}) => ({ get: (k) => h[k.toLowerCase()] ?? null });
const R = {
  groqOk: (text) => ({ ok: true, status: 200, headers: headers(), json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: {} }) }),
  groq413: () => ({ ok: false, status: 413, headers: headers(), json: async () => ({ error: { message: 'Request too large', type: 'tokens', code: 'rate_limit_exceeded' } }) }),
  or402: () => ({ ok: false, status: 402, json: async () => ({ error: { code: 402, message: 'Insufficient credits' } }) }),
  or429: () => ({ ok: false, status: 429, json: async () => ({ error: { code: 429, message: 'Rate limit exceeded: free-models-per-day' } }) }),
  orOk: (text) => ({ ok: true, status: 200, json: async () => ({ model: 'nvidia/nemotron-3.5-super-vl:free', choices: [{ finish_reason: 'stop', message: { content: text } }], usage: {} }) }),
  cfOk: (obj) => ({ ok: true, status: 200, json: async () => ({ success: true, result: { response: obj, usage: {} }, errors: [] }) }),
  cfDaily: () => ({ ok: false, status: 429, json: async () => ({ success: false, errors: [{ code: 4006, message: 'you have used up your daily free allocation of 10,000 neurons' }] }) }),
  geminiOk: (text) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }], usageMetadata: {} }) }),
  gemini400Thinking: () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Invalid JSON payload received. Unknown name "thinkingLevel" at generation_config.thinking_config' } }) }),
};
const providerOf = (url) => (url.includes('api.groq.com') ? 'groq' : url.includes('openrouter.ai') ? 'openrouter' : url.includes('api.cloudflare.com') ? 'cloudflare' : url.includes('generativelanguage') ? 'gemini' : null);

let calls, queue, logs;
beforeEach(() => {
  _resetSidelined();
  calls = []; logs = []; queue = { groq: [], openrouter: [], cloudflare: [], gemini: [] };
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

test('an account refusal (OpenRouter 402) sets that provider aside instead of asking it every time', async () => {
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.openrouter.push(() => R.or402());
  queue.cloudflare.push(() => R.cfOk({ ok: true }));
  await runAI({ feature: 'keyPoints', task: TASK });
  expect(route()).toBe('groq:too_large,groq_large:too_large,openrouter:billing,cloudflare:ok');

  logs = []; calls = [];
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.cloudflare.push(() => R.cfOk({ ok: true }));
  await runAI({ feature: 'keyPoints', task: TASK });
  expect(calls.map(c => c.provider)).not.toContain('openrouter');
  expect(route()).toBe('groq:too_large,groq_large:too_large,openrouter:skipped:sidelined,cloudflare:ok');

  // After the pause it is tried again.
  const now = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(now + SIDELINE_MS + 1);
  logs = []; calls = [];
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.openrouter.push(() => R.orOk(OK));
  const out = await runAI({ feature: 'keyPoints', task: TASK });
  expect(out.provider).toBe('openrouter');
});

test('every free lane in order: Groq 20b → Groq 120b → OpenRouter → Cloudflare → Gemini', async () => {
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.openrouter.push(() => R.or429());
  queue.cloudflare.push(() => R.cfDaily());
  queue.gemini.push(() => R.geminiOk(OK));
  const out = await runAI({ feature: 'diagram', task: TASK });
  expect(out.provider).toBe('gemini');
  expect(route()).toBe('groq:too_large,groq_large:too_large,openrouter:quota,cloudflare:quota_daily,gemini:ok');
});

test('Cloudflare request: native endpoint, JSON Mode schema, token server-side; a parsed JSON answer is passed on as text', async () => {
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.openrouter.push(() => R.or429());
  queue.cloudflare.push(() => R.cfOk({ ok: true }));
  const out = await runAI({ feature: 'flashcards', task: TASK, parse: (raw) => JSON.parse(raw) });
  expect(out).toMatchObject({ provider: 'cloudflare', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', value: { ok: true } });
  const c = calls.find(x => x.provider === 'cloudflare');
  expect(c.url).toBe('https://api.cloudflare.com/client/v4/accounts/acct123/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  expect(c.body).toEqual({
    messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'P' }],
    temperature: 0.2, max_tokens: 1500 + 4096,
    response_format: { type: 'json_schema', json_schema: TASK.responseSchema },
  });
});

test('Gemini 3 Flash is asked to think at "low" (it timed out at its default "medium")', async () => {
  expect(thinkingConfigFor('gemini-3.6-flash')).toEqual({ thinkingLevel: 'low' });
  expect(thinkingConfigFor('gemini-3.5-flash-lite')).toEqual({ thinkingLevel: 'low' });
  expect(thinkingConfigFor('gemini-2.5-flash')).toBeNull();
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.openrouter.push(() => R.or429());
  queue.cloudflare.push(() => R.cfDaily());
  queue.gemini.push(() => R.geminiOk(OK));
  await runAI({ feature: 'diagram', task: TASK });
  const g = calls.find(c => c.provider === 'gemini');
  expect(g.url).toMatch(/gemini-3\.6-flash/);
  expect(g.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
});

test('if Google rejects the thinking setting, the same request is sent once without it', async () => {
  queue.groq.push(() => R.groq413(), () => R.groq413());
  queue.openrouter.push(() => R.or429());
  queue.cloudflare.push(() => R.cfDaily());
  queue.gemini.push(() => R.gemini400Thinking(), () => R.geminiOk(OK));
  const out = await runAI({ feature: 'diagram', task: TASK });
  expect(out.provider).toBe('gemini');
  const g = calls.filter(c => c.provider === 'gemini');
  expect(g).toHaveLength(2);
  expect(g[0].body.generationConfig.thinkingConfig).toBeDefined();
  expect(g[1].body.generationConfig.thinkingConfig).toBeUndefined();
});

test("Flashcards ask Groq's larger model first, then the smaller one; other features keep the usual order", async () => {
  queue.groq.push(() => R.groqOk(OK));
  expect(await runAI({ feature: 'flashcards', task: TASK })).toMatchObject({ provider: 'groq_large', fallback: false, fallbackReason: null });
  expect(calls[0].body).toMatchObject({ model: 'openai/gpt-oss-120b', reasoning_effort: 'medium' });
  calls = []; queue.groq.push(() => R.groq413(), () => R.groqOk(OK));
  expect((await runAI({ feature: 'flashcards', task: TASK })).provider).toBe('groq');
  expect(calls.map(c => c.body.model)).toEqual(['openai/gpt-oss-120b', 'openai/gpt-oss-20b']);
  calls = []; queue.groq.push(() => R.groqOk(OK));
  await runAI({ feature: 'keyPoints', task: TASK });
  expect(calls[0].body.model).toBe('openai/gpt-oss-20b');
});

describe('Auto format stays inside its daily share', () => {
  const { createClient } = require('@supabase/supabase-js');
  const analyze = require('../../api/analyze.mjs');
  const LARGE = 'openai/gpt-oss-120b', SMALL = 'openai/gpt-oss-20b';
  const text = 'Uterine sarcoma presents with bleeding after menopause. Decreased sensation in the feet lets deep wounds go unnoticed.';
  const marks = (n, ...bold) => R.groqOk(JSON.stringify({ sentences: [{ n, bold, highlight: '', kind: 'clue', importance: 1 }] }));
  let used, broken;
  const format = async (reviewText = text) => {
    createClient.mockReturnValue({
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      rpc: async (_, { p_provider: p }) => (broken ? { data: null, error: {} } : { data: (used[p] = (used[p] || 0) + 1), error: null }),
    });
    const res = { status: jest.fn(() => res), json: jest.fn(() => res) };
    await analyze.default({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { task: 'format', reviewText } }, res);
    return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
  };
  const models = () => calls.map(c => c.body?.model || c.provider);
  const OWN = 'qwen/qwen3.8-27b';
  const usedUp = () => ({ ok: false, status: 429, headers: headers({ 'x-ratelimit-remaining-requests': '0' }), json: async () => ({ error: { message: 'requests per day (RPD): Limit 100, Used 100', type: 'requests', code: 'rate_limit_exceeded' } }) });
  // The shared models, as when its own model is switched off.
  beforeEach(() => { used = {}; broken = false; process.env.GROQ_FORMAT_MODEL = 'off'; });
  afterEach(() => { delete process.env.GROQ_FORMAT_MODEL; });

  test('its own model reads the notes and takes the second look, so nothing is borrowed', async () => {
    delete process.env.GROQ_FORMAT_MODEL;
    queue.groq.push(() => marks(1, 'Uterine sarcoma'), () => marks(1, 'Decreased sensation'));
    const { body } = await format();
    expect(models()).toEqual([OWN, OWN]);
    expect(body.picks.bold.map(b => b.text)).toEqual(expect.arrayContaining(['Uterine sarcoma', 'Decreased sensation']));
    expect(used).toEqual({ groq_format: 2, 'user:u1': 1 });
  });

  test('no other feature ever asks that model', async () => {
    delete process.env.GROQ_FORMAT_MODEL;
    for (const feature of ['flashcards', 'keyPoints', 'diagram']) {
      queue.groq.push(() => R.groq413(), () => R.groq413());
      queue.openrouter.push(() => R.orOk(OK));
      await runAI({ feature, task: TASK });
    }
    expect(models()).not.toContain(OWN);
  });

  test('its own model used up: the smaller one answers; that used up too: the larger one, with no second look', async () => {
    delete process.env.GROQ_FORMAT_MODEL;
    queue.groq.push(usedUp, () => marks(1, 'Uterine sarcoma'), () => marks(1, 'Decreased sensation'));
    expect((await format()).status).toBe(200);
    expect(models()).toEqual([OWN, SMALL, LARGE]);

    calls = []; queue.groq = [usedUp, usedUp, () => marks(1, 'Uterine sarcoma')];
    queue.openrouter.push(() => R.or429()); queue.cloudflare.push(() => R.cfDaily());
    expect((await format()).status).toBe(200);
    expect(models().filter(m => m === LARGE)).toHaveLength(1);
  });

  test('everything used up: says so instead of "try again in a minute"', async () => {
    delete process.env.GROQ_FORMAT_MODEL;
    queue.groq.push(usedUp, usedUp, usedUp);
    queue.openrouter.push(() => R.or429()); queue.cloudflare.push(() => R.cfDaily());
    expect(await format()).toEqual({ status: 429, body: { error: 'Auto format isn’t available right now. Please try again later.', kind: 'busy' } });
  });

  test('the smaller model reads the notes; the larger one only sees what was left plain', async () => {
    queue.groq.push(() => marks(1, 'Uterine sarcoma'), () => marks(1, 'Decreased sensation'));
    const { body } = await format();
    expect(models()).toEqual([SMALL, LARGE]);
    expect(calls[1].body.messages[1].content).not.toContain('Uterine sarcoma');
    expect(body.picks.bold.map(b => b.text)).toEqual(expect.arrayContaining(['Uterine sarcoma', 'Decreased sensation']));
    expect(used).toMatchObject({ format_groq: 1, format_groq_large: 1 });
  });

  test('a second look that finds nothing asks nobody else', async () => {
    queue.groq.push(() => marks(1, 'Uterine sarcoma'), () => marks(1, 'invented'));
    expect((await format()).status).toBe(200);
    expect(models()).toEqual([SMALL, LARGE]);
  });

  test('once its share of the larger model is used, the smaller one does the second look', async () => {
    used.format_groq_large = analyze.FORMAT_SHARE.groq_large;
    queue.groq.push(() => marks(1, 'Uterine sarcoma'), () => marks(1, 'Decreased sensation'));
    await format();
    expect(models()).toEqual([SMALL, SMALL]);
  });

  test('when both shares are used, nothing is sent', async () => {
    used = { format_groq: analyze.FORMAT_SHARE.groq, format_groq_large: analyze.FORMAT_SHARE.groq_large };
    expect(await format()).toEqual({ status: 429, body: { error: 'Auto format isn’t available right now. Please try again later.', kind: 'busy' } });
    expect(calls).toHaveLength(0);
  });

  test('a long note counts for more, and the larger model is off limits when use cannot be counted', async () => {
    queue.groq.push(() => marks(1, 'Uterine sarcoma'), () => marks(1, 'invented'));
    await format(`${text} ${'More plain words here. '.repeat(250)}`);
    expect(used.format_groq).toBeGreaterThanOrEqual(3);
    calls = []; queue.groq = [() => marks(1, 'Uterine sarcoma'), () => marks(1, 'invented')]; broken = true;
    await format();
    expect(models()).toEqual([SMALL, SMALL]);
  });

  test('Gemini is never asked, even when everything else is busy', async () => {
    queue.groq.push(() => R.groq413(), () => R.groq413());
    queue.openrouter.push(() => R.or429()); queue.cloudflare.push(() => R.cfDaily());
    expect((await format()).status).toBe(429);
    expect(calls.map(c => c.provider)).not.toContain('gemini');
    expect(models()).toContain(LARGE);
  });
});
