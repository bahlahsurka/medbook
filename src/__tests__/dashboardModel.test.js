import { buildForecast, oldestDueDays, buildSystemRows, filterSystemRows, sortSystemRows,
  countByFilter, addedSince, recentEntries } from '../lib/dashboardModel';

const NOW = new Date(2026, 11, 11, 15, 0, 0); // Fri 11 Dec 2026, 15:00 local
const at = (dayOffset, hour = 9) => new Date(2026, 11, 11 + dayOffset, hour, 0, 0).toISOString();
let n = 0;
const e = (system, extra = {}) => ({ id: `e${++n}`, system, title: `t${n}`, review_count: 0,
  created_at: at(-30), next_review: null, ...extra });

describe('buildForecast', () => {
  const entries = {
    Cardiology: [
      e('Cardiology', { next_review: at(-3) }),          // overdue
      e('Cardiology', { next_review: at(0, 10) }),       // due earlier today
      e('Cardiology', { next_review: at(0, 18) }),       // later today
      e('Cardiology', { next_review: at(1) }),
      e('Cardiology', { next_review: at(6, 23) }),       // last day of the window
      e('Cardiology', { next_review: at(7) }),           // outside
      e('Cardiology'),                                   // never scheduled
    ],
  };
  const f = buildForecast(entries, NOW, 7);

  test('today holds everything due by the end of today, overdue included', () => {
    expect(f.days[0].count).toBe(3);
    expect(f.days[0].isToday).toBe(true);
    expect(f.dueNow).toBe(2);
    expect(f.laterToday).toBe(1);
  });

  test('later days by local calendar day; outside the window is left out', () => {
    expect(f.days.map(d => d.count)).toEqual([3, 1, 0, 0, 0, 0, 1]);
    expect(f.total).toBe(5);
    expect(f.days).toHaveLength(7);
    expect(f.days[1].date.getDate()).toBe(12);
  });

  test('deduplicates an entry listed under two keys', () => {
    const one = e('Neurology', { next_review: at(-1) });
    expect(buildForecast({ Neurology: [one], Other: [one] }, NOW).dueNow).toBe(1);
  });
});

test('oldestDueDays', () => {
  expect(oldestDueDays({ A: [e('A', { next_review: at(-4, 20) }), e('A', { next_review: at(-1) })] }, NOW)).toBe(4);
  expect(oldestDueDays({ A: [e('A', { next_review: at(0, 8) })] }, NOW)).toBe(0);
  expect(oldestDueDays({ A: [e('A', { next_review: at(2) })] }, NOW)).toBeNull();
});

describe('system rows', () => {
  const systems = [{ name: 'Cardiology', color: '#dc2626' }, { name: 'Neurology', color: '#0891b2' },
    { name: 'Anatomy', color: '#78350f' }, { name: 'Dermatology' }];
  const entries = {
    Cardiology: [e('Cardiology', { review_count: 1, next_review: at(-1) }), e('Cardiology', { next_review: at(-2) }), e('Cardiology')],
    Neurology: [e('Neurology', { review_count: 2, next_review: at(3) })],
    Dermatology: [e('Dermatology'), e('Dermatology')],
    Removed: [e('Removed', { next_review: at(-1) })],
  };
  const rows = buildSystemRows(entries, systems, '#000', NOW);
  const get = (name) => rows.find(r => r.name === name);

  test('progress, due and status per system; empty systems left out', () => {
    expect(get('Cardiology')).toMatchObject({ total: 3, reviewed: 1, unreviewed: 2, due: 2, status: 'in-progress' });
    expect(get('Neurology')).toMatchObject({ total: 1, reviewed: 1, due: 0, status: 'completed' });
    expect(get('Dermatology')).toMatchObject({ total: 2, reviewed: 0, status: 'not-started' });
    expect(get('Anatomy')).toBeUndefined();
    expect(get('Cardiology').coverage).toBeCloseTo(100 / 3);
  });

  test('entries under an unknown system are pooled as Uncategorized', () => {
    expect(get('Uncategorized')).toMatchObject({ total: 1, due: 1, uncategorized: true, color: null });
  });

  test('a system without its own colour gets the shared palette colour', () => {
    expect(get('Dermatology').color).toBeTruthy();
  });

  test('filters and counts', () => {
    expect(filterSystemRows(rows, 'due').map(r => r.name).sort()).toEqual(['Cardiology', 'Uncategorized']);
    expect(countByFilter(rows)).toEqual({ all: 4, due: 2, 'in-progress': 1, 'not-started': 2, completed: 1 });
  });

  test('sorting', () => {
    expect(sortSystemRows(rows, 'due').map(r => r.name)).toEqual(['Cardiology', 'Uncategorized', 'Dermatology', 'Neurology']);
    expect(sortSystemRows(rows, 'coverage')[0].coverage).toBe(0);
    expect(sortSystemRows(rows, 'coverage', 'reverse')[0].name).toBe('Neurology');
    expect(sortSystemRows(rows, 'name').map(r => r.name)).toEqual(['Cardiology', 'Dermatology', 'Neurology', 'Uncategorized']);
    expect(sortSystemRows(rows, 'entries')[0].name).toBe('Cardiology');
  });
});

test('addedSince and recentEntries', () => {
  const list = [e('A', { created_at: at(0, 8) }), e('A', { created_at: at(-6, 1) }), e('A', { created_at: at(-7, 23) })];
  expect(addedSince({ A: list }, NOW, 7)).toBe(2);
  expect(recentEntries({ A: list }, 2).map(x => x.id)).toEqual([list[0].id, list[1].id]);
});
