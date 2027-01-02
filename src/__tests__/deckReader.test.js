// Re-reading one note's deck cards: free for a minute, never wrong.
jest.mock('../lib/supabase', () => ({ supabase: {} }));
const { createDeckReader } = require('../lib/entryDeck');

const ask = (...fronts) => ({ cards: fronts.map(front => ({ front })) });
let now, db, reads, reader;
beforeEach(() => {
  now = 1e12; db = [{ id: 1, question: 'A' }]; reads = 0;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  reader = createDeckReader(async () => { reads += 1; return db; });
});
afterEach(() => jest.restoreAllMocks());

test('the same cards within a minute are read once, also when asked twice at once', async () => {
  await Promise.all([reader.read(ask('A', 'B')), reader.read(ask('A', 'B'))]);
  expect(await reader.read(ask('B'))).toBe(db);
  expect(reads).toBe(1);
});
test('a card not read yet, or a minute gone, reads the deck again', async () => {
  await reader.read(ask('A'));
  await reader.read(ask('A', 'new'));
  now += 60000;
  await reader.read(ask('A'));
  expect(reads).toBe(3);
});
test('a change made here shows at once, also when a read was under way', async () => {
  await reader.read(ask('A', 'B'));
  reader.set([...db, { id: 2, question: 'B' }]);
  expect(await reader.read(ask('B'))).toHaveLength(2);
  now += 60000;
  const late = reader.read(ask('A'));
  reader.set([{ id: 3 }]);
  await late;
  expect(reader.rows()).toEqual([{ id: 3 }]);
  await reader.read(ask('A'));
  expect(reads).toBe(3);
});
test('a failed read is not remembered', async () => {
  let fail = true;
  reader = createDeckReader(async () => { reads += 1; if (fail) throw new Error('offline'); return db; });
  await expect(reader.read(ask('A'))).rejects.toThrow('offline');
  fail = false;
  expect(await reader.read(ask('A'))).toBe(db);
});
