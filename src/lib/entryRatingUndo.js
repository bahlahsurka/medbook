// lib/entryRatingUndo.js
//
// "Previous" in Review Queue / System-wise Review goes back one card AND
// undoes the rating given to it in this session, so rating it again counts
// once (not twice). Same design as the flashcard study screen's undo
// (ImportedDecks/StudySession.js) on the same shared outbox:
//   - rating still queued locally (never reached the server) -> drop it;
//   - already synced -> queue an undo correction: apply_entry_ratings marks
//     that review_log row undone_at (history is never deleted) and restores
//     the entry's previous scheduling fields.
import { enqueueRating, newRatingId, getPendingRating, dropPendingRating } from './ratingOutbox';

const FIELDS = ['review_count', 'last_reviewed', 'review_interval', 'ease_factor', 'next_review'];

/** An entry's scheduling fields before a rating (database defaults when unset). */
export function schedulingStateOf(entry) {
  return {
    review_count: entry?.review_count ?? 0,
    last_reviewed: entry?.last_reviewed ?? null,
    review_interval: entry?.review_interval ?? 1,
    ease_factor: entry?.ease_factor ?? 2.5,
    next_review: entry?.next_review ?? null,
  };
}

/** What a rating needs to remember so Previous, or a missed recall question, can undo it. */
export function ratingAction(ratingId, rating, entryBefore, entryAfter) {
  return { ratingId, rating, previousState: schedulingStateOf(entryBefore), after: schedulingStateOf(entryAfter) };
}

/**
 * Undo `action` (from ratingAction) for `entry`. Synchronous; never throws
 * client-side. Returns the entry with its previous scheduling fields.
 */
export function undoEntryRating(userId, entry, action) {
  if (userId) {
    const pending = getPendingRating(userId, 'entry', entry.id);
    if (pending && pending.id === action.ratingId) {
      dropPendingRating(userId, 'entry', entry.id);
    } else {
      enqueueRating(userId, {
        id: newRatingId(),
        kind: 'entry',
        itemId: entry.id,
        rating: action.rating,
        reviewedAt: new Date().toISOString(),
        newFields: { ...action.previousState },
        logFields: { system: entry.system },
        isUndo: true,
        undoOf: action.ratingId,
      });
    }
  }
  const restored = { ...entry };
  FIELDS.forEach(k => { restored[k] = action.previousState[k]; });
  return restored;
}
