// Groq strict mode (json_validate_failed) returns the rejected output as
// error.failed_generation. After the one resample also fails, the latest
// complete JSON object is handed to the caller's own validator instead of
// being thrown away; truncated/non-JSON output never is.
process.env.GROQ_API_KEY = 'test-key';
const Groq = require('../services/ai/GroqService.js');

const rejected = (failed_generation) => ({
  ok: false, status: 400, headers: { get: () => null },
  json: async () => ({ error: { message: 'Failed to validate JSON', type: 'invalid_request_error', code: 'json_validate_failed', failed_generation } }),
});
const ok = (content) => ({
  ok: true, status: 200, headers: { get: () => null },
  json: async () => ({ choices: [{ finish_reason: 'stop', message: { content } }], usage: {} }),
});

beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => {}); jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

test('a resample that succeeds is used as before', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce(rejected('{"a":1}')).mockResolvedValueOnce(ok('{"b":2}'));
  await expect(Groq.generate('p', { schemaName: 's' })).resolves.toBe('{"b":2}');
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('both attempts rejected: the latest complete JSON is returned for the caller to validate', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce(rejected('{"first":true}')).mockResolvedValueOnce(rejected('```json\n{"second":true}\n```'));
  await expect(Groq.generate('p', { schemaName: 's' })).resolves.toBe('{"second":true}');
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('falls back to the earlier attempt when the later one is not usable JSON', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce(rejected('{"first":true}')).mockResolvedValueOnce(rejected('{"cut off": "mid'));
  await expect(Groq.generate('p', { schemaName: 's' })).resolves.toBe('{"first":true}');
});

test('nothing usable: still fails as invalid_output, so the router tries the next provider', async () => {
  global.fetch = jest.fn().mockResolvedValue(rejected('{"truncated": [1, 2'));
  const e = await Groq.generate('p', { schemaName: 's' }).catch(x => x);
  expect(e.kind).toBe('invalid_output');
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('salvageable accepts only a complete JSON object', () => {
  expect(Groq.salvageable('noise {"x":1} noise')).toBe('{"x":1}');
  expect(Groq.salvageable('[1,2]')).toBeNull();
  expect(Groq.salvageable('')).toBeNull();
  expect(Groq.salvageable('{"x":')).toBeNull();
});
