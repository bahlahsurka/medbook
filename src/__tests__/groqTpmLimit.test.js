// Groq's free tier: ~8000 tokens/minute per organization. A request over the
// limit gets 413 "Request too large … tokens per minute" (code
// rate_limit_exceeded, type tokens). GroqService waits and retries once, and
// never surfaces Groq's raw text (it names the organization + billing link).
process.env.GROQ_API_KEY = 'test-key';
const Groq = require('../services/ai/GroqService.js');

const RAW = 'Request too large for model `openai/gpt-oss-20b` in organization `org_secret` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Requested 9867, please reduce your message size and try again. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing';
const tooLarge = (headers = {}) => ({
  ok: false, status: 413,
  headers: { get: (h) => headers[h.toLowerCase()] ?? null },
  json: async () => ({ error: { message: RAW, type: 'tokens', code: 'rate_limit_exceeded' } }),
});
const ok = () => ({
  ok: true, status: 200, headers: { get: () => null },
  json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }], usage: {} }),
});

// Advance fake time in small steps, letting awaited promises settle in between.
async function advance(ms) {
  for (let t = 0; t < ms; t += 100) {
    jest.advanceTimersByTime(Math.min(100, ms - t));
    for (let i = 0; i < 10; i++) await Promise.resolve();
  }
}

beforeEach(() => { jest.useFakeTimers(); jest.spyOn(console, 'error').mockImplementation(() => {}); jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

test('waits (Retry-After) and retries once, then succeeds', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce(tooLarge({ 'retry-after': '7' })).mockResolvedValueOnce(ok());
  const p = Groq.generate('prompt', { schemaName: 'medbook_mind_map' });
  await advance(6900);
  expect(global.fetch).toHaveBeenCalledTimes(1);           // still waiting
  await advance(200);
  await expect(p).resolves.toBe('{"ok":true}');
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('gives up after one retry with a plain message (no org id, no billing link)', async () => {
  global.fetch = jest.fn().mockResolvedValue(tooLarge());
  const p = Groq.generate('prompt', { schemaName: 'medbook_mind_map' });
  const caught = p.catch(e => e);
  await advance(20000);
  const e = await caught;
  expect(e.kind).toBe('rate_tpm');
  expect(e.message).toBe('The AI is busy right now. Please try again in a minute.');
  expect(e.message).not.toMatch(/org_|billing|Dev Tier/);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('a 429 with no tokens left this minute is the same "busy" case; the daily cap is not', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 429,
    headers: { get: (h) => ({ 'x-ratelimit-remaining-requests': '5', 'x-ratelimit-remaining-tokens': '0' })[h.toLowerCase()] ?? null },
    json: async () => ({ error: { message: 'Rate limit reached', type: 'tokens', code: 'rate_limit_exceeded' } }) });
  const c1 = Groq.generate('p').catch(e => e);
  await advance(20000);
  expect((await c1).kind).toBe('rate_tpm');

  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 429,
    headers: { get: (h) => ({ 'x-ratelimit-remaining-requests': '0' })[h.toLowerCase()] ?? null },
    json: async () => ({ error: { message: 'Rate limit reached', type: 'requests', code: 'rate_limit_exceeded' } }) });
  const e2 = await Groq.generate('p').catch(e => e);
  expect(e2.kind).toBe('quota');
  expect(global.fetch).toHaveBeenCalledTimes(1);           // daily cap: never retried
});
