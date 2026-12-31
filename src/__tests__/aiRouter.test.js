// Provider chain for every AI feature (aiRouter.js): Groq → OpenRouter → (Cloudflare) → Gemini.
// Groq answers first for every request and note length, with its own
// per-feature settings from before the router; OpenRouter is the fast backup;
// Gemini is the last resort.
// Mocks only: every provider is a simulated HTTP response — no real network.
process.env.GROQ_API_KEY = 'groq-test-key';
process.env.REACT_APP_GEMINI_API_KEY = 'gemini-test-key';
delete process.env.OPENROUTER_API_KEY;
// These tests cover the Groq → OpenRouter → Gemini order; Groq's second model
// (its own lane) is covered in aiRouterResilience.test.js.
process.env.GROQ_BACKUP_MODEL = 'off';
process.env.GROQ_FORMAT_MODEL = 'off'; // Auto format's own model: same file

const { createClient } = require('@supabase/supabase-js');
const {
  runAI, AIRouteError, estimateRequestTokens, FEATURE_LIMITS, GROQ_SETTINGS, FRIENDLY_MESSAGES,
} = require('../services/ai/aiRouter.js');
const analyzeHandler = require('../../api/analyze.mjs').default;

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));

const RAW_413 = 'Request too large for model `openai/gpt-oss-20b` in organization `org_secret` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Requested 9867, please reduce your message size and try again. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing';

const headers = (h = {}) => ({ get: (k) => h[k.toLowerCase()] ?? null });
const R = {
  groqOk: (text) => ({ ok: true, status: 200, headers: headers(), json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: { prompt_tokens: 10, completion_tokens: 20 } }) }),
  groq413: () => ({ ok: false, status: 413, headers: headers(), json: async () => ({ error: { message: RAW_413, type: 'tokens', code: 'rate_limit_exceeded' } }) }),
  groq429Tpm: () => ({ ok: false, status: 429, headers: headers({ 'x-ratelimit-remaining-requests': '900', 'x-ratelimit-remaining-tokens': '0', 'retry-after': '12' }), json: async () => ({ error: { message: 'Rate limit reached for model in organization org_secret on tokens per minute (TPM)', type: 'tokens', code: 'rate_limit_exceeded' } }) }),
  groqBadJson: () => ({ ok: false, status: 400, headers: headers(), json: async () => ({ error: { message: 'Failed to generate JSON', code: 'json_validate_failed' } }) }),
  geminiOk: (text) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 6 } }) }),
  gemini429: () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'Resource has been exhausted (e.g. check quota).', details: [] } }) }),
  openrouterOk: (text) => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: {} }) }),
  openrouter429: () => ({ ok: false, status: 429, json: async () => ({ error: { code: 429, message: 'Rate limit exceeded: free-models-per-day' } }) }),
};

let calls, queue;
function providerOf(url) {
  if (url.includes('api.groq.com')) return 'groq';
  if (url.includes('generativelanguage.googleapis.com')) return 'gemini';
  if (url.includes('openrouter.ai')) return 'openrouter';
  throw new Error(`unexpected URL ${url}`);
}
let logs;
beforeEach(() => {
  calls = []; queue = { groq: [], gemini: [], openrouter: [] }; logs = [];
  global.fetch = jest.fn(async (url, init) => {
    const p = providerOf(url);
    calls.push({ provider: p, body: JSON.parse(init.body), headers: init.headers, url });
    const next = queue[p].shift();
    if (!next) throw new Error(`no simulated response left for ${p}`);
    return next();
  });
  jest.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
  jest.spyOn(console, 'error').mockImplementation((...a) => logs.push(a.join(' ')));
  process.env.OPENROUTER_API_KEY = 'openrouter-test-key';
});
afterEach(() => jest.restoreAllMocks());

const SMALL = { systemInstruction: 'Short system.', prompt: 'Short notes.', responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, schemaName: 'medbook_test' };
const BIG = { ...SMALL, systemInstruction: 'x'.repeat(20000) };
const OK = '{"ok":true}';
const providersCalled = () => calls.map(c => c.provider);
const summaryLog = () => logs.find(l => l.startsWith('[AI]') && l.includes('served_by='));

describe('Groq answers first, for every feature and every note length', () => {
  test('a big request goes to Groq (no size-based skipping)', async () => {
    queue.groq.push(() => R.groqOk(OK));
    const out = await runAI({ feature: 'diagram', label: 'diagram/visual_summary', task: BIG, noteChars: 3700 });
    expect(out).toMatchObject({ provider: 'groq', fallback: false, fallbackReason: null });
    expect(providersCalled()).toEqual(['groq']);
    expect(summaryLog()).toMatch(/\[AI\] feature=diagram\/visual_summary served_by=groq model=\S+ estTokens=\d+ route=groq:ok elapsedMs=\d+/);
  });

  test('Groq gets its own settings from before the router: reasoning and answer room by note length', async () => {
    const seen = {};
    for (const [feature, chars] of [['diagram', 100], ['diagram', 800], ['diagram', 3700], ['keyPoints', 100], ['keyPoints', 800],
      ['keyPoints', 3700], ['flashcards', 3700], ['recommend', 3700]]) {
      calls = [];
      queue.groq.push(() => R.groqOk(OK));
      await runAI({ feature, task: SMALL, noteChars: chars });
      seen[`${feature}/${chars}`] = `${calls[0].body.reasoning_effort}:${calls[0].body.max_completion_tokens}`;
    }
    expect(seen).toEqual({
      'diagram/100': 'low:8192', 'diagram/800': 'low:16384', 'diagram/3700': 'low:24576',
      'keyPoints/100': 'medium:4096', 'keyPoints/800': 'medium:8192', 'keyPoints/3700': 'medium:12288',
      'flashcards/3700': 'medium:6144', 'recommend/3700': 'low:2048',
    });
    expect(Object.keys(GROQ_SETTINGS).sort()).toEqual(Object.keys(FEATURE_LIMITS).sort());
  });

  test('"==" highlight marks echoed by the model are removed from its output', async () => {
    queue.groq.push(() => R.groqOk('{"q":"==calcium gluconate== first"}'));
    const out = await runAI({ feature: 'keyPoints', task: SMALL, parse: (raw) => JSON.parse(raw) });
    expect(out.value).toEqual({ q: 'calcium gluconate first' });
  });
});

describe('OpenRouter (free models) is the fast backup', () => {
  test('413 "Request too large" → OpenRouter at once (never retried on Groq), and the log says who served it', async () => {
    queue.groq.push(R.groq413); queue.openrouter.push(() => R.openrouterOk(OK));
    const t0 = Date.now();
    const out = await runAI({ feature: 'diagram', label: 'diagram/mind_map', task: SMALL });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(out).toMatchObject({ value: OK, provider: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free', fallback: true, fallbackReason: 'groq_too_large' });
    expect(providersCalled()).toEqual(['groq', 'openrouter']);
    expect(summaryLog()).toContain('route=groq:too_large,openrouter:ok');
    expect(logs.some(l => l.includes('provider=groq FAILED kind=too_large'))).toBe(true);
    expect(logs.some(l => l.startsWith('[Groq] FAILED') && l.includes('http=413') && l.includes('Request too large'))).toBe(true);
  });

  test('429 with the minute used up (Groq says 12 s) → OpenRouter at once, for every feature', async () => {
    for (const feature of ['diagram', 'keyPoints', 'flashcards', 'recommend']) {
      calls = [];
      queue.groq.push(R.groq429Tpm); queue.openrouter.push(() => R.openrouterOk(OK));
      const t0 = Date.now();
      const out = await runAI({ feature, task: SMALL });
      expect(Date.now() - t0).toBeLessThan(2000);
      expect(out.provider).toBe('openrouter');
      expect(providersCalled()).toEqual(['groq', 'openrouter']);
    }
  });

  test('malformed JSON is resampled once on Groq first (as before); a second failure goes to OpenRouter', async () => {
    queue.groq.push(R.groqBadJson, () => R.groqOk(OK));
    expect((await runAI({ feature: 'diagram', task: SMALL })).provider).toBe('groq');
    expect(providersCalled()).toEqual(['groq', 'groq']);

    calls = [];
    queue.groq.push(R.groqBadJson, R.groqBadJson); queue.openrouter.push(() => R.openrouterOk(OK));
    expect((await runAI({ feature: 'diagram', task: SMALL })).provider).toBe('openrouter');
    expect(providersCalled()).toEqual(['groq', 'groq', 'openrouter']);
  });

  test('output that fails our own validation on Groq is retried on OpenRouter', async () => {
    queue.groq.push(() => R.groqOk('{"bad":1}')); queue.openrouter.push(() => R.openrouterOk(OK));
    const parse = (raw) => { const v = JSON.parse(raw); if (!v.ok) throw Object.assign(new Error('missing ok'), { kind: 'invalid_diagram' }); return v; };
    const out = await runAI({ feature: 'diagram', task: SMALL, parse });
    expect(out).toMatchObject({ provider: 'openrouter', value: { ok: true } });
    expect(summaryLog()).toContain('route=groq:invalid_output,openrouter:ok');
  });

  test('OpenRouter request: free models in order, strict JSON schema, low thinking, answer cap plus room, key server-side', async () => {
    queue.groq.push(R.groq413); queue.openrouter.push(() => R.openrouterOk(OK));
    await runAI({ feature: 'keyPoints', task: SMALL });
    const c = calls[1];
    expect(c.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(c.headers.Authorization).toBe('Bearer openrouter-test-key');
    expect(c.body).toEqual({
      model: 'nvidia/nemotron-3.5-super-vl:free', models: ['nvidia/nemotron-3.5-super-vl:free', 'z-ai/glm-5.3:free'],
      temperature: 0.2, max_tokens: 3000 + 4096,
      reasoning: { effort: 'low', exclude: true }, provider: { require_parameters: true },
      response_format: { type: 'json_schema', json_schema: { name: 'medbook_test', strict: true, schema: SMALL.responseSchema } },
      messages: [{ role: 'system', content: SMALL.systemInstruction }, { role: 'user', content: SMALL.prompt }],
    });
  });

  test('OPENROUTER_MODELS overrides the free models', async () => {
    process.env.OPENROUTER_MODELS = 'a/one:free, b/two:free';
    queue.groq.push(R.groq413); queue.openrouter.push(() => R.openrouterOk(OK));
    const out = await runAI({ feature: 'diagram', task: SMALL });
    expect(out.model).toBe('a/one:free');
    expect(calls[1].body).toMatchObject({ model: 'a/one:free', models: ['a/one:free', 'b/two:free'] });
    delete process.env.OPENROUTER_MODELS;
  });
});

describe('Gemini is the last resort', () => {
  test('Groq and OpenRouter both busy → Gemini, with its own system instruction and schema dialect', async () => {
    queue.groq.push(R.groq413); queue.openrouter.push(R.openrouter429); queue.gemini.push(() => R.geminiOk(OK));
    const schema = { type: 'object', properties: { b: { type: 'string', enum: ['x'] }, a: { type: 'array', items: { type: 'object', properties: { z: { type: 'boolean' } }, required: ['z'], additionalProperties: false } } }, required: ['a', 'b'], additionalProperties: false };
    const out = await runAI({ feature: 'diagram', task: { ...BIG, responseSchema: schema } });
    expect(out).toMatchObject({ provider: 'gemini', fallbackReason: 'groq_too_large' });
    expect(providersCalled()).toEqual(['groq', 'openrouter', 'gemini']);
    expect(summaryLog()).toContain('route=groq:too_large,openrouter:quota,cloudflare:skipped:not_configured,gemini:ok');
    const body = calls[2].body;
    expect(body.systemInstruction.parts[0].text).toBe(BIG.systemInstruction);
    expect(body.generationConfig.maxOutputTokens).toBe(FEATURE_LIMITS.diagram.maxOutputTokens + 4096);
    expect(body.generationConfig.responseSchema).toEqual({
      type: 'OBJECT', propertyOrdering: ['b', 'a'], required: ['a', 'b'],
      properties: {
        b: { type: 'STRING', enum: ['x'] },
        a: { type: 'ARRAY', items: { type: 'OBJECT', properties: { z: { type: 'BOOLEAN' } }, propertyOrdering: ['z'], required: ['z'] } },
      },
    });
    expect(calls[2].headers['x-goog-api-key']).toBe('gemini-test-key');
  });

  test('without OPENROUTER_API_KEY: Groq → Gemini', async () => {
    delete process.env.OPENROUTER_API_KEY;
    queue.groq.push(R.groq413); queue.gemini.push(() => R.geminiOk(OK));
    const out = await runAI({ feature: 'diagram', task: SMALL });
    expect(out.provider).toBe('gemini');
    expect(summaryLog()).toContain('route=groq:too_large,openrouter:skipped:not_configured,cloudflare:skipped:not_configured,gemini:ok');
  });

  test('Groq alone (no backups): it still waits out a busy minute, as before', async () => {
    delete process.env.OPENROUTER_API_KEY;
    const gemKey = process.env.REACT_APP_GEMINI_API_KEY;
    delete process.env.REACT_APP_GEMINI_API_KEY;
    jest.resetModules();
    const { runAI: runAlone } = require('../services/ai/aiRouter.js');
    jest.useFakeTimers();
    queue.groq.push(() => ({ ...R.groq429Tpm(), headers: headers({ 'x-ratelimit-remaining-requests': '900', 'x-ratelimit-remaining-tokens': '0', 'retry-after': '12' }) }), () => R.groqOk(OK));
    const p = runAlone({ feature: 'diagram', task: SMALL });
    for (let t = 0; t < 12500; t += 100) { jest.advanceTimersByTime(100); for (let i = 0; i < 10; i++) await Promise.resolve(); }
    jest.useRealTimers();
    expect((await p).provider).toBe('groq');
    expect(providersCalled()).toEqual(['groq', 'groq']);
    process.env.REACT_APP_GEMINI_API_KEY = gemKey;
  });
});

describe('no raw provider errors for users', () => {
  test('every provider busy → the plain message; a long note gets the "Long note…" wording', async () => {
    queue.groq.push(R.groq413); queue.openrouter.push(R.openrouter429); queue.gemini.push(R.gemini429);
    const e = await runAI({ feature: 'diagram', task: SMALL }).catch(x => x);
    expect(e).toBeInstanceOf(AIRouteError);
    expect(e.kind).toBe('busy');
    expect(e.message).toBe(FRIENDLY_MESSAGES.busy);
    expect(logs.find(l => l.includes('served_by=none'))).toContain('route=groq:too_large,openrouter:quota,cloudflare:skipped:not_configured,gemini:quota');
    expect(logs.some(l => l.startsWith('[OpenRouter] FAILED') && l.includes('http=429'))).toBe(true);

    queue.groq.push(R.groq413); queue.openrouter.push(R.openrouter429); queue.gemini.push(R.gemini429);
    const e2 = await runAI({ feature: 'diagram', task: SMALL, longNote: true }).catch(x => x);
    expect(e2.message).toBe('Long note, and the backup AI is busy right now. Please try again in a minute.');
    expect(e2.message).not.toMatch(/org_|billing|Dev Tier|quota|Groq|Gemini|OpenRouter|Cloudflare/i);
  });

  test('a cut-off answer stays out of what users see', async () => {
    queue.groq.push(R.groq413);
    queue.openrouter.push(() => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'length', message: { content: '{"ok":' } }] }) }));
    queue.gemini.push(R.gemini429);
    const e = await runAI({ feature: 'diagram', task: SMALL }).catch(x => x);
    expect(e).toBeInstanceOf(AIRouteError);
    expect(e.message).not.toMatch(/OpenRouter|Gemini|cut short/);
  });

  test('the log estimate counts system instruction, prompt and schema', () => {
    const base = estimateRequestTokens({ systemInstruction: '', prompt: '' }, 0);
    expect(estimateRequestTokens({ systemInstruction: 'a'.repeat(350), prompt: '' }, 0) - base).toBe(100);
    expect(estimateRequestTokens({ systemInstruction: '', prompt: 'a'.repeat(700) }, 0) - base).toBe(200);
    expect(estimateRequestTokens({ systemInstruction: '', prompt: '', responseSchema: { a: 'b'.repeat(339) } }, 0) - base).toBe(100);
  });
});

describe('api/analyze.mjs (flashcards) uses the same chain', () => {
  const SECTIONS = JSON.stringify({ flashcards: [{ front: 'Q', back: 'A' }] });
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

  test('Groq answers with the flashcards settings and the compressed notes; only flashcards come back', async () => {
    queue.groq.push(() => R.groqOk(SECTIONS));
    const s = notes.indexOf('calcium');
    const { status, body } = await call({ reviewText: notes, highlights: [{ start: s, end: s + 17, color: {} }] });
    expect(status).toBe(200);
    expect(body).toMatchObject({ provider: 'groq', fallback: false, requestCountToday: 3, sections: { flashcards: [{ front: 'Q', back: 'A' }] } });
    expect(Object.keys(body.sections)).toEqual(['flashcards']);
    expect(calls[0].body).toMatchObject({ reasoning_effort: 'medium', max_completion_tokens: 3072 });
    expect(calls[0].body.messages[0].content).toMatch(/^You write Anki-style flashcards/);
    const groqUser = calls[0].body.messages[1].content;
    expect(groqUser).toContain('## Hyperkalemia\n- Give ==calcium gluconate== first');
    expect(groqUser).toMatch(/^Text wrapped in ==…== is what the student highlighted/);
    expect(groqUser).not.toMatch(/\{\{|•/);
  });

  test('auto format: only real quotes come back, and a made-up answer goes to the next provider', async () => {
    const text = 'Uterine sarcoma presents with postmenopausal bleeding. Treatment is total hysterectomy.';
    const marks = (...bold) => JSON.stringify({ sentences: [{ n: 1, bold, highlight: '', kind: 'clue', importance: 1 }] });
    queue.groq.push(() => R.groqOk(marks('invented')), () => R.groqOk(marks('invented')));
    queue.openrouter.push(() => R.openrouterOk(marks('uterine sarcoma', 'invented')));
    queue.groq.push(() => R.groqOk('nope'), () => R.groqOk('nope')); // the second look finds nothing more
    const { status, body } = await call({ task: 'format', reviewText: text });
    expect(status).toBe(200);
    expect(body).toEqual({ picks: { bold: [{ text: 'Uterine sarcoma', in: 'Uterine sarcoma presents with postmenopausal bleeding.', at: 0 }], highlights: [] } });
    expect((await call({ task: 'format', reviewText: 'short' })).status).toBe(400);
  });

  test('auto format: passages the answer skipped are asked about once more; a failed second look keeps the first answer', async () => {
    const text = 'X-rays of the foot are the most appropriate next step in this patient. He has signs of sepsis including fever, tachycardia and hypotension. ' +
      'Decreased sensation in the feet allows deep wounds to go undetected by patients.';
    const marks = (...rows) => JSON.stringify({ sentences: rows.map(([n, ...bold]) => ({ n, bold, highlight: '', kind: 'clue', importance: 1 })) });
    queue.groq.push(() => R.groqOk(marks([1, 'X-rays'])), () => R.groqOk(marks([1, 'sepsis', 'fever'], [2, 'decreased sensation'])));
    const { body } = await call({ task: 'format', reviewText: text });
    expect(body.picks.bold.map(b => b.text)).toEqual(['X-rays', 'most appropriate next step', 'sepsis', 'fever', 'tachycardia', 'hypotension', 'Decreased sensation']);
    expect(calls).toHaveLength(2);
    expect(calls[1].body.messages[1].content).not.toContain('X-rays');

    queue.groq.push(() => R.groqOk(marks([1, 'X-rays'])), () => R.groqOk('nope'), () => R.groqOk('nope'));
    const again = await call({ task: 'format', reviewText: text });
    expect(again.status).toBe(200);
    expect(again.body.picks.bold.map(b => b.text)).toEqual(['X-rays', 'most appropriate next step']);
  });

  test('Groq 413 → OpenRouter; OpenRouter busy too → Gemini, all with the same flashcards prompt', async () => {
    queue.groq.push(R.groq413); queue.openrouter.push(() => R.openrouterOk(SECTIONS));
    let r = await call({ reviewText: notes });
    expect(r.body).toMatchObject({ provider: 'openrouter', fallback: true, fallbackReason: 'groq_too_large' });
    expect(calls[1].body.messages[0].content).toBe(calls[0].body.messages[0].content);

    calls = [];
    queue.groq.push(R.groq413); queue.openrouter.push(R.openrouter429); queue.gemini.push(() => R.geminiOk(SECTIONS));
    r = await call({ reviewText: notes });
    expect(r.body).toMatchObject({ provider: 'gemini', fallback: true, fallbackReason: 'groq_too_large' });
    const gem = calls[2].body;
    expect(gem.generationConfig.responseSchema.type).toBe('OBJECT');
    expect(gem.systemInstruction.parts[0].text).toBe(calls[0].body.messages[0].content);
    expect(Object.keys(gem.generationConfig.responseSchema.properties)).toEqual(['flashcards']);
  });

  test('"this patient" cards: the next provider is asked; if it is busy, the good card already written is used', async () => {
    const mixed = JSON.stringify({ flashcards: [{ front: 'Hyperkalemia: first drug?', back: 'Calcium gluconate' }, { front: 'What next for this patient?', back: 'Insulin' }] });
    const full = JSON.stringify({ flashcards: ['One', 'Two', 'Three'].map(x => ({ front: `${x} question about topic${x}?`, back: `answer${x}` })) });
    queue.groq.push(() => R.groqOk(mixed)); queue.openrouter.push(() => R.openrouterOk(full));
    expect((await call({ reviewText: notes })).body.sections.flashcards).toHaveLength(3);
    queue.groq.push(() => R.groqOk(mixed)); queue.openrouter.push(R.openrouter429); queue.gemini.push(R.gemini429);
    const { status, body } = await call({ reviewText: notes });
    expect(status).toBe(200);
    expect(body.sections.flashcards).toEqual([{ front: 'Hyperkalemia: first drug?', back: 'Calcium gluconate' }]);
  });

  test('every provider busy → plain message only', async () => {
    queue.groq.push(R.groq413); queue.openrouter.push(R.openrouter429); queue.gemini.push(R.gemini429);
    const { status, body } = await call({ reviewText: notes });
    expect(status).toBe(429);
    expect(body).toEqual({ error: FRIENDLY_MESSAGES.busy, kind: 'busy' });
  });
});
