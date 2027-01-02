import { remembered, coldBySystem } from '../lib/recall/results';
jest.mock('../lib/supabase', () => ({ supabase: {} }));

const row = (entry_id, result, gap_days, system = 'Renal') => ({ entry_id, result, gap_days, system });

test('each note counts once, by its latest answer, and only Got it is remembered', () => {
  const rows = [row('a', 'missed', 8), row('a', 'got', 9), row('b', 'partly', 20), row('c', 'got', 2)];
  expect(remembered(rows)).toEqual({ got: 2, of: 3 });
  expect(remembered(rows, 7)).toEqual({ got: 1, of: 2 });
  expect(remembered(rows, 1, 3)).toEqual({ got: 1, of: 1 });
  expect(remembered([])).toEqual({ got: 0, of: 0 });
});
test('systems with enough answers come first, weakest first', () => {
  const many = (system, got) => [0, 1, 2, 3, 4].map(i => row(system + i, i < got ? 'got' : 'missed', 5, system));
  expect(coldBySystem([...many('Cardiology', 4), row('x', 'missed', 5, 'Ward'), ...many('Renal', 1)]).map(s => s.name)).toEqual(['Renal', 'Cardiology', 'Ward']);
});
