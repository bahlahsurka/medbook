import { deriveCardStats, computeStreak } from '../components/StatsCharts';

const NOW = new Date(2026, 11, 21, 15, 0, 0); // Mon 21 Dec, 3pm local
const at = (daysAgo, h = 10) => { const d = new Date(2026, 11, 21 - daysAgo, h); return d.toISOString(); };
const r = (daysAgo, rating) => ({ reviewed_at: at(daysAgo), rating });

test('counts this week by day, ratings, and change vs last week', () => {
  const rows = [r(0, 'good'), r(0, 'again'), r(1, 'easy'), r(6, 'hard'), r(7, 'good'), r(8, 'again'), r(30, 'easy')];
  const s = deriveCardStats(rows, 500, NOW);
  expect(s.days).toHaveLength(7);
  expect(s.byDay.map(d => d.total)).toEqual([1, 0, 0, 0, 0, 1, 2]);
  expect(s.byDay[6]).toMatchObject({ good: 1, again: 1 });
  expect(s.weekCount).toBe(4);
  expect(s.weekChange).toBe(2); // 4 this week vs 2 last week
  expect(s.breakdown).toEqual({ again: 2, hard: 1, good: 2, easy: 2 });
  expect(s.totalAllTime).toBe(500);
});

test('retention is this week Good/Easy share, change in points vs last week', () => {
  const rows = [r(0, 'good'), r(1, 'easy'), r(2, 'again'), r(3, 'good'), r(8, 'good'), r(9, 'again')];
  const s = deriveCardStats(rows, 6, NOW);
  expect(s.retentionPct).toBe(75);
  expect(s.retentionChange).toBe(25); // 75 vs 50
});

test('no ratings this week: retention null, no trend', () => {
  const s = deriveCardStats([r(10, 'good')], 1, NOW);
  expect(s.retentionPct).toBeNull();
  expect(s.retentionChange).toBeNull();
  expect(s.hasAnyData).toBe(true);
});

test('streak keeps going when today has no review yet, and studiedToday', () => {
  expect(deriveCardStats([r(1, 'good'), r(2, 'good')], 2, NOW)).toMatchObject({ streak: 2, studiedToday: false });
  expect(deriveCardStats([r(0, 'good'), r(1, 'good')], 2, NOW)).toMatchObject({ streak: 2, studiedToday: true });
  expect(computeStreak(new Set(), NOW)).toBe(0);
});

test('empty', () => {
  expect(deriveCardStats([], 0, NOW).hasAnyData).toBe(false);
});
