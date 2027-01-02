// lib/recall/owed.js — notes rated in a review that was never finished (thrown
// away, replaced or older than 3 days) and not quizzed yet. The next review
// opens with a short check on them. Kept for a week, on every device.
import { placeChanged, placeKey } from '../reviewPlaces';

const KEEP_MS = 7 * 86400000;
const time = (v) => new Date(v || 0).getTime();
const readAll = (userId) => {
  try { return (JSON.parse(localStorage.getItem(placeKey(userId, 'owed')))?.items || []).filter(i => Date.now() - time(i.at) < KEEP_MS); } catch { return []; }
};
function save(userId, items) {
  const now = new Date().toISOString();
  const row = { sessionId: 'owed', items, changedAt: now, lastActiveAt: now };
  try { localStorage.setItem(placeKey(userId, 'owed'), JSON.stringify(row)); } catch { return; }
  placeChanged(userId, 'owed', row);
}

/** Keeps what a review leaves behind. */
export function retireSession(userId, session) {
  if (!userId || !session?.actions) return;
  const asked = session.recall?.asked || {};
  const left = Object.entries(session.actions).filter(([id, a]) => !asked[id] && a?.after?.last_reviewed)
    .map(([entryId, action]) => ({ entryId, action, at: action.after.last_reviewed }));
  if (!left.length) return;
  const have = new Set(left.map(i => i.entryId));
  save(userId, [...readAll(userId).filter(i => !have.has(i.entryId)), ...left].slice(-60));
}

export const owedIds = (userId) => new Set(userId ? readAll(userId).map(i => i.entryId) : []);

/**
 * Takes the waiting notes that are among `entries` off the list. One rated
 * again since then is dropped; one in this session's own queue will be quizzed there.
 */
export function takeOwed(userId, entries, queueIds) {
  const all = userId ? readAll(userId) : [];
  if (!all.length) return [];
  const byId = new Map(entries.map(e => [e.id, e]));
  save(userId, all.filter(i => !byId.has(i.entryId)));
  return all.filter(i => byId.has(i.entryId) && !queueIds.has(i.entryId)
    && Math.abs(time(byId.get(i.entryId).last_reviewed) - time(i.action.after.last_reviewed)) < 1000);
}
