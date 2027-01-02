import { fetchAllRows } from '../lib/fetchAllRows';

test('six pages arrive in order in three rounds, not six', async () => {
  const all = Array.from({ length: 5200 }, (_, i) => i);
  let open = 0, rounds = 0;
  const { data } = await fetchAllRows(async (from, to) => {
    if (!open) rounds += 1;
    open += 1;
    await new Promise(r => setTimeout(r, 5 - from / 1500));
    open -= 1;
    return { data: all.slice(from, to + 1), error: null };
  });
  expect(data).toEqual(all);
  expect(rounds).toBe(3);
});
