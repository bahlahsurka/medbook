// lib/dashboardModel.js
//
// Pure data for the Dashboard, read from the fields every screen already
// uses (next_review, review_count, created_at): nothing new is stored or
// invented. Kept out of the component so it can be unit tested.
//
//   buildForecast   reviews scheduled for each of the next N days
//   oldestDueDays   how long the oldest due entry has been waiting
//   buildSystemRows one row per system: entries, reviewed, coverage, due
//   filterSystemRows / sortSystemRows   the systems table's controls
//   addedSince      entries captured in the last N days
import { allActiveEntries, computeProgress } from './syllabusProgress';
import { SYS_COLOR } from './constants';

const DAY = 86400e3;

function startOfDay(d) {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  return s;
}

/**
 * Reviews scheduled per day for `days` days from today (local time).
 * Today's bar holds everything due by the end of today, overdue included;
 * `dueNow` is the part already due (what Start review would serve now).
 * → { days: [{ date, count, isToday }], dueNow, laterToday, total }
 */
export function buildForecast(entriesObj, now = new Date(), days = 7) {
  const today = startOfDay(now).getTime();
  const counts = new Array(days).fill(0);
  let dueNow = 0;
  for (const e of allActiveEntries(entriesObj)) {
    if (!e.next_review) continue;
    const at = new Date(e.next_review).getTime();
    if (!Number.isFinite(at)) continue;
    if (at <= now.getTime()) { dueNow++; counts[0]++; continue; }
    const idx = Math.floor((startOfDay(at).getTime() - today) / DAY);
    if (idx >= 0 && idx < days) counts[idx]++;
  }
  return {
    days: counts.map((count, i) => ({ date: new Date(today + i * DAY), count, isToday: i === 0 })),
    dueNow,
    laterToday: counts[0] - dueNow,
    total: counts.reduce((a, b) => a + b, 0),
  };
}

/** Whole days the longest-waiting due entry has been due (0 = became due today); null if none due. */
export function oldestDueDays(entriesObj, now = new Date()) {
  let oldest = null;
  for (const e of allActiveEntries(entriesObj)) {
    if (!e.next_review) continue;
    const at = new Date(e.next_review).getTime();
    if (!Number.isFinite(at) || at > now.getTime()) continue;
    if (oldest === null || at < oldest) oldest = at;
  }
  if (oldest === null) return null;
  return Math.max(0, Math.round((startOfDay(now).getTime() - startOfDay(oldest).getTime()) / DAY));
}

/**
 * One row per system with entries (plus an "Uncategorized" row for entries
 * under a system name that no longer exists), each with the same
 * Reviewed/Total/Coverage arithmetic as the rest of the app, and its due count.
 * Systems without entries are left out: they have nothing to show.
 */
export function buildSystemRows(entriesObj, userSystems, fallbackColor = '#2563eb', now = new Date()) {
  const known = new Map();
  for (const s of userSystems || []) {
    known.set(s.name, { name: s.name, color: s.color || SYS_COLOR[s.name] || fallbackColor, list: [], uncategorized: false });
  }
  const loose = [];
  for (const [key, list] of Object.entries(entriesObj || {})) {
    if (known.has(key)) known.get(key).list.push(...list);
    else loose.push(...list);
  }
  const groups = Array.from(known.values());
  if (loose.length) groups.push({ name: 'Uncategorized', color: null, list: loose, uncategorized: true });
  const t = now.getTime();
  return groups
    .filter(g => g.list.length > 0)
    .map(g => {
      const p = computeProgress(g.list);
      const due = g.list.filter(e => e.next_review && new Date(e.next_review).getTime() <= t).length;
      const status = p.reviewed === 0 ? 'not-started' : p.reviewed === p.total ? 'completed' : 'in-progress';
      return { name: g.name, color: g.color, uncategorized: g.uncategorized, ...p, due, status };
    });
}

export const SYSTEM_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'due', label: 'Due' },
  { key: 'in-progress', label: 'In progress' },
  { key: 'not-started', label: 'Not started' },
  { key: 'completed', label: 'Completed' },
];

export function filterSystemRows(rows, filter) {
  if (filter === 'due') return rows.filter(r => r.due > 0);
  if (filter === 'all' || !filter) return rows;
  return rows.filter(r => r.status === filter);
}

export function countByFilter(rows) {
  return Object.fromEntries(SYSTEM_FILTERS.map(f => [f.key, filterSystemRows(rows, f.key).length]));
}

/**
 * key: 'due' (most due first, then most left to review),
 *      'coverage' (least covered first), 'name', 'entries' (largest first).
 * dir: 'desc' | 'asc' flips that natural order. Ties fall back to name.
 */
export function sortSystemRows(rows, key = 'due', dir = 'natural') {
  const byName = (a, b) => a.name.localeCompare(b.name);
  const cmp = {
    due: (a, b) => (b.due - a.due) || (b.unreviewed - a.unreviewed) || byName(a, b),
    coverage: (a, b) => (a.coverage - b.coverage) || (b.total - a.total) || byName(a, b),
    name: byName,
    entries: (a, b) => (b.total - a.total) || byName(a, b),
  }[key] || ((a, b) => byName(a, b));
  const out = [...rows].sort(cmp);
  return dir === 'reverse' ? out.reverse() : out;
}

/** Entries created in the last `days` days. */
export function addedSince(entriesObj, now = new Date(), days = 7) {
  const from = startOfDay(now).getTime() - (days - 1) * DAY;
  return allActiveEntries(entriesObj).filter(e => new Date(e.created_at).getTime() >= from).length;
}

/** Most recently created entries, newest first. */
export function recentEntries(entriesObj, n = 6) {
  return allActiveEntries(entriesObj)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, n);
}
