import { afterRating, orderNotes, roundSize, newRecall, coldGap, topicOptions, undoRating, keepRating, startOfTomorrow } from '../lib/recall/session';

const run = (n) => {
  let rs = newRecall(); const at = [];
  for (let i = 1; i <= n; i++) { const r = afterRating(rs, i, n - i); rs = r.rs; if (r.due) at.push(i); }
  return at;
};
test('checkpoints for 3, 11, 28 and 67 notes', () => {
  expect([3, 11, 13, 14, 28, 67].map(run)).toEqual([[], [], [], [10], [10, 20], [10, 20, 30, 40, 50, 60]]);
  expect([3, 4, 5, 67].map(n => roundSize('final', n))).toEqual([3, 3, 8, 8]);
});
test('earliest notes first, then Again and Hard, unasked before asked, missed never', () => {
  const rated = 'abcdefgh'.split('').map((id, i) => ({ id, rating: i === 5 ? 'again' : i === 6 ? 'hard' : 'good' }));
  expect(orderNotes(rated, 4).slice(0, 4).map(n => n.id)).toEqual(['a', 'b', 'f', 'g']);
  expect(orderNotes(rated, 4, { a: 'got', b: 'missed' }).map(n => n.id)).toEqual(['c', 'd', 'f', 'g', 'e', 'h', 'a']);
});
test('cold: due, and at least a whole day', () => {
  const now = Date.now(), ago = (h) => new Date(now - h * 3600000).toISOString();
  expect(coldGap({ last_reviewed: ago(50), next_review: ago(1) }, now)).toBe(2);
  expect(coldGap({ last_reviewed: ago(23), next_review: ago(1) }, now)).toBe(0);
  expect(coldGap({ last_reviewed: ago(50), next_review: ago(-5) }, now)).toBe(0);
  expect(coldGap({ last_reviewed: null, next_review: null }, now)).toBe(0);
});
test('topic options never include one that fits the clue', () => {
  const e = (id, title, notes) => ({ id, title, notes });
  const q = { prompt: 'goiter with bruit and low TSH', answer: { text: 'Graves disease' } };
  const pool = [e(2, 'Toxic adenoma', 'goiter bruit low TSH'), e(3, 'Hashimoto', 'high TSH'), e(4, 'SIADH', 'low sodium'), e(5, 'Conn syndrome', 'low potassium'), e(6, 'Graves disease', 'other copy')];
  expect(topicOptions(q, e(1, 'Graves disease', ''), pool)).toEqual(['Hashimoto', 'SIADH', 'Conn syndrome']);
  expect(topicOptions(q, e(1, 'Graves disease', ''), pool.slice(0, 2))).toBeNull();
});
test('a miss restores the exact earlier values, and keeping the rating brings the later ones back', () => {
  const before = { review_interval: 12, ease_factor: 2.36, review_count: 4, last_reviewed: '2026-12-01T10:00:00.000Z', next_review: '2026-12-13T10:00:00.000Z' };
  const after = { review_interval: 28, ease_factor: 2.46, review_count: 5, last_reviewed: '2027-01-01T10:00:00.000Z', next_review: '2027-01-29T10:00:00.000Z' };
  const miss = undoRating({ id: 'x', entry_id: 'n', changed_at: after.last_reviewed }, { ratingId: 'r', rating: 'good', previousState: before, after }, { id: 'n', ...after });
  expect(miss.fields).toMatchObject({ review_interval: 12, ease_factor: 2.36, review_count: 4, next_review: startOfTomorrow() });
  expect(new Date(miss.fields.recall_missed_at) > new Date(after.last_reviewed)).toBe(true);
  const kept = keepRating(miss.attempt, { id: 'n', ...miss.fields });
  expect(kept.fields).toMatchObject({ review_interval: 28, ease_factor: 2.46, review_count: 5, next_review: after.next_review, recall_missed_at: null });
  expect(new Date(kept.attempt.changed_at) > new Date(miss.attempt.changed_at)).toBe(true);
  expect(keepRating(miss.attempt, { last_reviewed: '2099-01-01' }).fields).toBeNull(); // rated again since: that rating stands
});
