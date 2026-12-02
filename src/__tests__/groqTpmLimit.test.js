// Groq's free tier: ~8000 tokens/minute per organization.
//   - 413 "Request too large … tokens per minute": this one request is bigger
//     than the whole allowance. Waiting can't help, so it is never retried
//     ('too_large'); the router moves on to the next provider at once.
//   - 429 with no tokens left: the minute is used up. GroqService waits
//     (Retry-After, 3–20 s) and retries once; with a backup lined up it only
//     waits when Groq says the minute frees up within maxTpmWaitMs.
// Groq's raw text (it names the organization + billing link) is never shown.
process.env.GROQ_API_KEY = 'test-key';
const Groq = require('../services/ai/GroqService.js');

const RAW_413 = 'Request too large for model `openai/gpt-oss-20b` in organization `org_secret` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Requested 9867, please reduce your message size and try again. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing';
const RAW_429 = 'Rate limit reached for model `openai/gpt-oss-20b` in organization `org_secret` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 5912, Requested 4676. Please try again in 7s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing';
const tooLarge = () => ({
  ok: false, status: 413, headers: { get: () => null },
  json: async () => ({ error: { message: RAW_413, type: 'tokens', code: 'rate_limit_exceeded' } }),
});
const minuteUsedUp = (headers = {}) => ({
  ok: false, status: 429,
  headers: { get: (h) => ({ 'x-ratelimit-remaining-requests': '900', ...headers })[h.toLowerCase()] ?? null },
  json: async () => ({ error: { message: RAW_429, type: 'tokens', code: 'rate_limit_exceeded' } }),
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

test('413 "Request too large" is never retried: plain message, no org id, no billing link', async () => {
  global.fetch = jest.fn().mockResolvedValue(tooLarge());
  const e = await Groq.generate('prompt', { schemaName: 'medbook_mind_map' }).catch(x => x);
  expect(e.kind).toBe('too_large');
  expect(e.message).toBe('The AI is busy right now. Please try again in a minute.');
  expect(e.message).not.toMatch(/org_|billing|Dev Tier/);
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('429 (minute used up): waits for Retry-After and retries once, then succeeds', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce(minuteUsedUp({ 'retry-after': '7' })).mockResolvedValueOnce(ok());
  const p = Groq.generate('prompt', { schemaName: 'medbook_mind_map' });
  await advance(6900);
  expect(global.fetch).toHaveBeenCalledTimes(1);           // still waiting
  await advance(200);
  await expect(p).resolves.toBe('{"ok":true}');
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('429 twice: gives up after one retry with a plain message', async () => {
  global.fetch = jest.fn().mockResolvedValue(minuteUsedUp());
  const caught = Groq.generate('prompt', { schemaName: 'medbook_mind_map' }).catch(e => e);
  await advance(20000);
  const e = await caught;
  expect(e.kind).toBe('rate_tpm');
  expect(e.message).not.toMatch(/org_|billing|Dev Tier/);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('with a backup lined up: a short wait is still taken, a long one is not', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce(minuteUsedUp({ 'retry-after': '6' })).mockResolvedValueOnce(ok());
  const p = Groq.generate('prompt', { maxTpmWaitMs: 10000 });
  await advance(6100);
  await expect(p).resolves.toBe('{"ok":true}');

  global.fetch = jest.fn().mockResolvedValue(minuteUsedUp({ 'retry-after': '19' }));
  const e = await Groq.generate('prompt', { maxTpmWaitMs: 10000 }).catch(x => x);
  expect(e.kind).toBe('rate_tpm');
  expect(global.fetch).toHaveBeenCalledTimes(1);           // straight back, the backup answers

  global.fetch = jest.fn().mockResolvedValue(minuteUsedUp()); // no Retry-After: default 15 s is too long
  const e2 = await Groq.generate('prompt', { maxTpmWaitMs: 10000 }).catch(x => x);
  expect(e2.kind).toBe('rate_tpm');
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('a 429 with no tokens left this minute is the "busy" case; the daily cap is not', async () => {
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

test('malformed JSON from Groq is resampled once on Groq, as before', async () => {
  const bad = () => ({ ok: false, status: 400, headers: { get: () => null },
    json: async () => ({ error: { message: 'Failed to generate JSON', code: 'json_validate_failed' } }) });
  global.fetch = jest.fn().mockResolvedValueOnce(bad()).mockResolvedValueOnce(ok());
  await expect(Groq.generate('p', { maxTpmWaitMs: 10000 })).resolves.toBe('{"ok":true}');
  expect(global.fetch).toHaveBeenCalledTimes(2);
});
