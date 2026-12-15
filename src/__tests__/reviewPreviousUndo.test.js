// Previous in Review Queue / System-wise Review goes back one card AND undoes
// the rating it got this session — so rating it again counts once.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '../lib/theme';
import ReviewQueue from '../components/ReviewQueue';
import SystemReview from '../components/SystemReview';

jest.mock('../lib/supabase', () => {
  const chain = {
    select: () => chain, insert: () => chain, update: () => chain, delete: () => chain, upsert: () => chain,
    eq: () => chain, in: () => chain, order: () => chain, limit: () => chain, range: () => chain,
    single: () => chain, maybeSingle: () => chain, then: (resolve) => resolve({ data: null, error: null }),
  };
  return { supabase: { from: () => chain, rpc: jest.fn().mockResolvedValue({ error: null }),
    auth: { getSession: async () => ({ data: { session: null } }) } } };
});
jest.mock('../services/visualization', () => ({
  __esModule: true,
  VisualizationServiceError: class extends Error {},
  default: {
    isConfigured: () => false, listSaved: jest.fn(async () => []), peekSaved: () => undefined, getSavedTypes: () => undefined,
    subscribeSaved: () => () => {}, getSavedRevision: () => 0, prefetchSavedTypes: async () => {}, pendingGenerations: () => [],
  },
}));
// In-memory outbox: `mockOutbox` is the not-yet-synced queue.
const mockOutbox = [];
let mockIds = 0;
jest.mock('../lib/ratingOutbox', () => ({
  newRatingId: () => `r${++mockIds}`,
  enqueueRating: (_u, item) => { mockOutbox.push(item); },
  getPendingRating: (_u, kind, itemId) => mockOutbox.find(i => i.kind === kind && i.itemId === itemId && !i.isUndo) || null,
  dropPendingRating: (_u, kind, itemId) => {
    const i = mockOutbox.findIndex(x => x.kind === kind && x.itemId === itemId && !x.isUndo);
    if (i < 0) return false; mockOutbox.splice(i, 1); return true;
  },
  flushNow: () => {}, mergeOutboxIntoRows: (_u, _k, rows) => rows, getPendingCount: () => 0,
  subscribePendingCount: () => () => {}, subscribeSynced: () => () => {},
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
const PAST = '2026-11-01T00:00:00.000Z';
function entry(id, title, sched) {
  return { id, title, system: 'Cardiology', difficulty: 'Medium', highlights: [], images: [], notes: `${title} notes`, ai_sections: {}, ...sched };
}
// Both due; non-default schedules so a restore is distinguishable from defaults.
const A = entry('a', 'Alpha Entry', { review_count: 2, review_interval: 3, ease_factor: 2.3, next_review: PAST, last_reviewed: '2026-10-29T00:00:00.000Z' });
const B = entry('b', 'Beta Entry', { review_count: 5, review_interval: 8, ease_factor: 2.6, next_review: PAST, last_reviewed: '2026-10-24T00:00:00.000Z' });
const SCHED = (e) => ({ review_count: e.review_count, last_reviewed: e.last_reviewed, review_interval: e.review_interval, ease_factor: e.ease_factor, next_review: e.next_review });

let container, root;
beforeEach(() => {
  mockOutbox.length = 0; mockIds = 0; window.localStorage.clear();
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.restoreAllMocks(); });

const key = (k) => act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : k, bubbles: true })); });
const current = () => (container.textContent.includes('Alpha Entry') ? A : B);
const reveal = () => act(() => { Array.from(document.body.querySelectorAll('button')).find(b => /Tap to reveal|Show answer/.test(b.textContent)).click(); });

function scenario(name, renderScreen, counter) {
  describe(name, () => {
    test('Previous restores the previous card\'s schedule and drops its unsynced rating; re-rating counts once', () => {
      const onReviewed = jest.fn();
      renderScreen(onReviewed);
      const first = current();
      reveal(); key('g');                                   // rate Good
      expect(mockOutbox).toHaveLength(1);
      expect(onReviewed.mock.calls[0][0].review_count).toBe(first.review_count + 1);
      expect(current()).not.toBe(first);
      if (counter) expect(counter()).toBe('2 / 2');

      key('ArrowLeft');                                     // Previous
      expect(current()).toBe(first);
      if (counter) expect(counter()).toBe('1 / 2');
      expect(mockOutbox).toHaveLength(0);                   // never reached the server: just dropped
      expect(SCHED(onReviewed.mock.calls[1][0])).toEqual(SCHED(first));

      reveal(); key('h');                                   // rate again (Hard)
      expect(mockOutbox).toHaveLength(1);                   // one rating, not two
      expect(mockOutbox[0]).toMatchObject({ itemId: first.id, rating: 'hard', kind: 'entry' });
      // the new rating is computed from the RESTORED schedule
      expect(mockOutbox[0].newFields.review_count).toBe(first.review_count + 1);
    });

    test('an already-synced rating gets an undo correction that restores the old schedule', () => {
      const onReviewed = jest.fn();
      renderScreen(onReviewed);
      const first = current();
      reveal(); key('a');                                   // rate Again
      const ratingId = mockOutbox[0].id;
      mockOutbox.length = 0;                                // the background flush synced it
      key('ArrowLeft');
      expect(mockOutbox).toEqual([expect.objectContaining({
        kind: 'entry', itemId: first.id, isUndo: true, undoOf: ratingId, rating: 'again', newFields: SCHED(first),
        logFields: { system: 'Cardiology' },
      })]);
      expect(current()).toBe(first);
    });

    test('Previous onto a card not rated this session is plain navigation', () => {
      renderScreen(jest.fn());
      reveal(); key('g');
      key('ArrowLeft');                                     // undoes card 1
      mockOutbox.length = 0;
      key('ArrowLeft');                                     // already on the first card: nothing
      expect(mockOutbox).toHaveLength(0);
    });
  });
}

scenario('System-wise Review',
  (onReviewed) => act(() => {
    root.render(<ThemeProvider><SystemReview system="Cardiology" entries={[A, B]} color="#2563eb"
      onReviewed={onReviewed} onClose={() => {}} userId="u1" /></ThemeProvider>);
  }),
  () => { const m = container.textContent.match(/(\d+) of (\d+)/); return m ? `${m[1]} / ${m[2]}` : undefined; }); // shown as "N of M"

scenario('Review Queue',
  (onReviewed) => act(() => {
    root.render(<ThemeProvider><ReviewQueue allEntries={{ Cardiology: [A, B] }} onReviewed={onReviewed}
      userSystems={[{ name: 'Cardiology' }]} initialFilterSystem="Cardiology" userId="u1" /></ThemeProvider>);
  }),
  null); // its "N / M" counter lives in the app header, not rendered here

test('System-wise Review has a Previous button', () => {
  act(() => {
    root.render(<ThemeProvider><SystemReview system="Cardiology" entries={[A, B]} color="#2563eb"
      onReviewed={() => {}} onClose={() => {}} userId="u1" /></ThemeProvider>);
  });
  const btn = document.body.querySelector('button[aria-label="Previous card"]');
  expect(btn).toBeTruthy();
  expect(btn.disabled).toBe(true);                        // first card
  reveal(); key('g');
  expect(btn.disabled).toBe(false);
  act(() => { btn.click(); });
  expect(mockOutbox).toHaveLength(0);
});
