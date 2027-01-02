/** @jest-environment node */
// The server side of the recall quiz: saved once, checked against the note, kept apart from the daily allowance.
import { recallHandler } from '../services/ai/recallHandler';
import { computeContentHash } from '../services/ai/contentHash';
import { runAI } from '../services/ai/aiRouter';
import { allowAI } from '../services/ai/dailyLimit';

jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc: async () => ({}) }) }));
jest.mock('../services/ai/dailyLimit', () => ({ allowAI: jest.fn(async () => true) }));
jest.mock('../services/ai/aiRouter', () => ({ ...jest.requireActual('../services/ai/aiRouter'), runAI: jest.fn() }));

const entry = { id: 'e1', user_id: 'me', title: 'Graves disease', highlights: [], notes: 'Diffuse goiter with a bruit and low TSH.\nMethimazole is first line in most adults.' };
const good = { kind: 'gap', correct: 'bruit', line: 'Diffuse goiter with a bruit and low TSH.', accept: [] };
const made = { kind: 'gap', correct: 'TRAb', line: 'TRAb is positive in most.', accept: [] };

function db(saved, readError = null) {
  const inserted = [];
  const chain = (result) => { const c = { eq: () => c, neq: () => c, is: () => c, select: () => c, maybeSingle: async () => result, then: (ok) => ok(result) }; return c; };
  return { inserted, from: (t) => (t === 'entries' ? chain({ data: entry }) : {
    select: () => chain({ data: saved, error: readError }), delete: () => chain({}),
    insert: (rows) => { inserted.push(...rows); return chain({ data: rows }); } }) };
}
const call = async (body, d) => { const res = { status(s) { this.code = s; return this; }, json(b) { this.body = b; return this; } }; await recallHandler({ body }, res, d, { id: 'me' }); return res; };
beforeEach(() => { runAI.mockReset(); allowAI.mockReset().mockResolvedValue(true); });

test('only questions found in the note are saved', async () => {
  runAI.mockImplementation(async ({ parse }) => ({ value: parse(JSON.stringify({ questions: [good, made] })), provider: 'groq' }));
  const d = db([]), res = await call({ recall: 'make', entryId: 'e1' }, d);
  expect(res.code).toBe(200);
  expect(d.inserted).toEqual([expect.objectContaining({ entry_id: 'e1', slot: 0, kind: 'gap', source_line: good.line, note_hash: computeContentHash(entry.notes, '') })]);
  expect(allowAI.mock.calls[0][3].key).toBe('recall');
});
test('an answer with nothing usable is refused, so the next provider is tried', async () => {
  runAI.mockImplementation(async ({ parse }) => { expect(() => parse(JSON.stringify({ questions: [made] }))).toThrow(); return { value: [], provider: 'x' }; });
  await call({ recall: 'make', entryId: 'e1' }, db([]));
  expect(runAI).toHaveBeenCalled();
});
test('saved questions are reused while the text is the same, without the AI', async () => {
  const res = await call({ recall: 'make', entryId: 'e1' }, db([{ id: 'q', slot: 0, note_hash: computeContentHash(entry.notes, '') }]));
  expect(res.body.questions).toHaveLength(1);
  expect(runAI).not.toHaveBeenCalled();
});
test('no AI is spent when the tables are not there yet', async () => {
  expect((await call({ recall: 'make', entryId: 'e1' }, db(null, { message: 'missing' }))).code).toBe(503);
  expect(runAI).not.toHaveBeenCalled();
});
test('marking returns one answer per point', async () => {
  runAI.mockImplementation(async ({ parse }) => { expect(() => parse('{"right":[true]}')).toThrow(); return { value: parse('{"right":[true,false]}'), provider: 'groq' }; });
  const body = { recall: 'mark', question: 'Q', points: ['a', 'b'], line: 'a and b', answer: 'a' };
  expect((await call(body)).body).toEqual({ right: [true, false] });
  expect((await call({ ...body, answer: ' ' })).code).toBe(400);
});
