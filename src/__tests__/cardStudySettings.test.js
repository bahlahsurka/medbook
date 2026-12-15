// Cards → Study settings: session size, daily limits, scheduling timings.
// "Study due" used to stop at 20 cards (a fixed 20-new-cards-a-day limit and
// a 50-card session); limits are now off by default and the session size is
// chosen per session.
jest.mock('../lib/supabase', () => {
  const mockTables = { flashcards: [], imported_decks: [], imported_cards: [] };
  const build = (table) => {
    const q = { filters: [], orders: [], limit: null, head: false };
    const api = {
      select(_c, opts) { if (opts?.head) q.head = true; return api; },
      eq(c, v) { q.filters.push(r => r[c] === v); return api; },
      in(c, vs) { q.filters.push(r => vs.includes(r[c])); return api; },
      maybeSingle() { q.single = true; return api; },
      neq(c, v) { q.filters.push(r => r[c] !== v); return api; },
      is(c, v) { q.filters.push(r => (r[c] ?? null) === v); return api; },
      lte(c, v) { q.filters.push(r => r[c] != null && r[c] <= v); return api; },
      gte(c, v) { q.filters.push(r => r[c] != null && r[c] >= v); return api; },
      gt(c, v) { q.filters.push(r => r[c] != null && r[c] > v); return api; },
      order(c, { ascending = true } = {}) { q.orders.push([c, ascending]); return api; },
      limit(n) { q.limit = n; return api; },
      then(res, rej) {
        let rows = (mockTables[table] || []).filter(r => q.filters.every(f => f(r)));
        if (q.head) return Promise.resolve({ count: rows.length, error: null }).then(res, rej);
        rows = [...rows].sort((x, y) => {
          for (const [c, asc] of q.orders) {
            if (x[c] < y[c]) return asc ? -1 : 1;
            if (x[c] > y[c]) return asc ? 1 : -1;
          }
          return 0;
        });
        if (q.limit != null) rows = rows.slice(0, q.limit);
        if (q.single) return Promise.resolve({ data: rows[0] ?? null, error: null }).then(res, rej);
        return Promise.resolve({ data: rows, error: null }).then(res, rej);
      },
    };
    return api;
  };
  return { supabase: { from: (t) => build(t), auth: { getSession: async () => ({ data: {} }) } }, mockTables };
});

const { mockTables } = require('../lib/supabase');
const S = require('../lib/cardStudySettings');
const { SimpleScheduler, INITIAL_INTERVALS } = require('../lib/srs/Scheduler');
const ownCards = require('../lib/ownCards/api');
const imported = require('../lib/importedDecks/api');

describe('settings', () => {
  test('defaults: no daily limits, 50 per session, ask each time, 6m/1d/3d/7d', () => {
    expect(S.DEFAULT_CARD_STUDY).toEqual({ sessionSize: 50, alwaysAsk: true, newPerDay: null, reviewsPerDay: null,
      againMinutes: 6, hardDays: 1, goodDays: 3, easyDays: 7 });
    expect(S.normalizeCardStudy(null)).toEqual(S.DEFAULT_CARD_STUDY);
  });

  test('normalizes stored values and keeps "no limit" as null', () => {
    const n = S.normalizeCardStudy({ sessionSize: '75', newPerDay: '', reviewsPerDay: 0, againMinutes: 0, easyDays: 9000, alwaysAsk: false });
    expect(n.sessionSize).toBe(75);
    expect(n.newPerDay).toBeNull();
    expect(n.reviewsPerDay).toBe(0);
    expect(n.againMinutes).toBe(1);
    expect(n.easyDays).toBe(365);
    expect(n.alwaysAsk).toBe(false);
    expect(S.normalizeCardStudy({ sessionSize: 'all' }).sessionSize).toBe('all');
    expect(S.normalizeCardStudy({ sessionSize: 5000 }).sessionSize).toBe(S.ALL_CARDS_CAP);
  });

  test('session limit and timing checks', () => {
    expect(S.sessionLimit(20)).toBe(20);
    expect(S.sessionLimit('all')).toBe(S.ALL_CARDS_CAP);
    expect(S.timingsProblem({ hardDays: 1, goodDays: 3, easyDays: 7 })).toBe('');
    expect(S.timingsProblem({ hardDays: 4, goodDays: 3, easyDays: 7 })).toMatch(/Hard/);
    expect(S.timingsProblem({ hardDays: 1, goodDays: 8, easyDays: 7 })).toMatch(/Good/);
  });

  test('updateCardStudy saves locally and notifies', () => {
    S.updateCardStudy({ sessionSize: 100, newPerDay: 30 });
    expect(S.getCardStudy().sessionSize).toBe(100);
    expect(S.getCardStudy().newPerDay).toBe(30);
    expect(JSON.parse(localStorage.getItem('medbook_card_study')).sessionSize).toBe(100);
    S.updateCardStudy(S.DEFAULT_CARD_STUDY);
  });
});

describe('scheduler timings', () => {
  const NOW = new Date('2026-12-15T10:00:00Z');
  const fresh = { state: 'new', review_count: 0 };
  const days = (r) => (new Date(r.due_at) - NOW) / 86400000;

  test('default scheduler is unchanged: 6m / 1d / 3d / 7d', () => {
    const s = new SimpleScheduler();
    expect(s.intervals).toBe(INITIAL_INTERVALS);
    expect(days(s.calculateNextReview(fresh, 'again', NOW)) * 1440).toBeCloseTo(6);
    expect(days(s.calculateNextReview(fresh, 'hard', NOW))).toBeCloseTo(1);
    expect(days(s.calculateNextReview(fresh, 'good', NOW))).toBeCloseTo(3);
    expect(days(s.calculateNextReview(fresh, 'easy', NOW))).toBeCloseTo(7);
    expect(s.previewIntervals(fresh, NOW).again.label).toBe('6m');
    // the settings' default intervals give the same results
    const fromSettings = new SimpleScheduler(S.schedulerIntervals(S.DEFAULT_CARD_STUDY));
    for (const r of ['again', 'hard', 'good', 'easy']) {
      expect(fromSettings.calculateNextReview(fresh, r, NOW)).toEqual(s.calculateNextReview(fresh, r, NOW));
    }
  });

  test('custom timings change first answers, Again and the labels', () => {
    const s = new SimpleScheduler(S.schedulerIntervals({ againMinutes: 10, hardDays: 2, goodDays: 4, easyDays: 10 }));
    expect(days(s.calculateNextReview(fresh, 'again', NOW)) * 1440).toBeCloseTo(10);
    expect(days(s.calculateNextReview(fresh, 'good', NOW))).toBeCloseTo(4);
    expect(days(s.calculateNextReview(fresh, 'easy', NOW))).toBeCloseTo(10);
    const labels = s.previewIntervals(fresh, NOW);
    expect(labels.again.label).toBe('10m');
    expect(labels.good.label).toBe('4d');
    // an established card still grows from its own interval
    const known = { state: 'review', review_count: 3, interval_days: 10, ease_factor: 2.5 };
    expect(s.calculateNextReview(known, 'good', NOW).interval_days).toBe(25);
  });
});

describe('My Cards session cards', () => {
  const U = 'u1';
  const past = new Date(Date.now() - 3600e3).toISOString();
  const today = new Date().toISOString();
  const seed = ({ due = 0, fresh = 0, newDoneToday = 0, reviewsDoneToday = 0 }) => {
    const rows = [];
    for (let i = 0; i < due; i++) rows.push({ id: `d${i}`, user_id: U, state: 'review', due_at: past, review_count: 3, created_at: `2026-01-${String(i % 28 + 1).padStart(2, '0')}` });
    for (let i = 0; i < fresh; i++) rows.push({ id: `n${i}`, user_id: U, state: 'new', due_at: null, review_count: 0, created_at: `2026-02-01T00:00:${String(i % 60).padStart(2, '0')}` });
    for (let i = 0; i < newDoneToday; i++) rows.push({ id: `t${i}`, user_id: U, state: 'review', due_at: '2099-01-01', review_count: 1, last_reviewed_at: today });
    for (let i = 0; i < reviewsDoneToday; i++) rows.push({ id: `r${i}`, user_id: U, state: 'review', due_at: '2099-01-01', review_count: 4, last_reviewed_at: today });
    mockTables.flashcards = rows;
  };

  test('no daily limit: a session can go past 20 new cards (the reported bug)', async () => {
    seed({ due: 5, fresh: 300, newDoneToday: 40 });
    const cards = await ownCards.getSessionCards({ userId: U, system: null, limit: 100 });
    expect(cards).toHaveLength(100);
    expect(cards.slice(0, 5).every(c => c.state === 'review')).toBe(true); // due first
    expect(cards.filter(c => c.state === 'new')).toHaveLength(95);
  });

  test('"All" takes every due and new card', async () => {
    seed({ due: 12, fresh: 230 });
    const cards = await ownCards.getSessionCards({ userId: U, system: null, limit: S.sessionLimit('all') });
    expect(cards).toHaveLength(242);
  });

  test('daily limits, when set, count what was studied today', async () => {
    seed({ due: 30, fresh: 50, newDoneToday: 15, reviewsDoneToday: 20 });
    const cards = await ownCards.getSessionCards({ userId: U, system: null, limit: 100, newCardsPerDay: 20, reviewsPerDay: 25 });
    expect(cards.filter(c => c.state === 'new')).toHaveLength(5);    // 20 − 15 done
    expect(cards.filter(c => c.state === 'review')).toHaveLength(5); // 25 − 20 done
  });
});

describe('Imported Decks session cards', () => {
  const U = 'u1';
  const past = new Date(Date.now() - 3600e3).toISOString();
  const seed = (deckLimits) => {
    mockTables.imported_decks = [{ id: 'D', user_id: U, parent_id: null, new_cards_per_day: null, max_reviews_per_day: null, ...deckLimits }];
    const cards = [];
    for (let i = 0; i < 10; i++) cards.push({ id: `d${i}`, deck_id: 'D', state: 'review', due_at: past, review_count: 3 });
    for (let i = 0; i < 80; i++) cards.push({ id: `n${i}`, deck_id: 'D', state: 'new', review_count: 0 });
    mockTables.imported_cards = cards;
  };

  test('no limits anywhere: the chosen size decides', async () => {
    seed({});
    expect(await imported.getSessionCards(['D'], { limit: 60, userId: U, defaults: { newPerDay: null, reviewsPerDay: null } })).toHaveLength(60);
  });
  test('global Study settings limit applies when the deck has none', async () => {
    seed({});
    const cards = await imported.getSessionCards(['D'], { limit: 100, userId: U, defaults: { newPerDay: 15, reviewsPerDay: null } });
    expect(cards.filter(c => c.state === 'new')).toHaveLength(15);
    expect(cards.filter(c => c.state === 'review')).toHaveLength(10);
  });
  test("the deck's own Deck Options limit wins", async () => {
    seed({ new_cards_per_day: 5 });
    const cards = await imported.getSessionCards(['D'], { limit: 100, userId: U, defaults: { newPerDay: 15, reviewsPerDay: null } });
    expect(cards.filter(c => c.state === 'new')).toHaveLength(5);
  });
});
