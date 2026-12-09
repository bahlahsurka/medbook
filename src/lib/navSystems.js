// lib/navSystems.js
//
// Pure helpers behind the navigation's system lists (the expanded panel's
// quick list and the Systems Explorer). They only read the per-system rollup
// computeSystemStats() already produces (count, reviewedCount, dueCount,
// lastStudied) — nothing new is derived from the entries themselves.
//
// Status uses the same definitions as the Dashboard's System Progress
// register (lib/syllabusProgress.js): completed = every entry reviewed,
// not started = none reviewed, in progress = some; a system with no
// entries is 'empty'.

export function systemStatus(s) {
  if (!s || !s.count) return 'empty';
  if (s.reviewedCount >= s.count) return 'completed';
  if (!s.reviewedCount) return 'not-started';
  return 'in-progress';
}

export function progressPct(s) {
  if (!s || !s.count) return 0;
  return Math.round((s.reviewedCount / s.count) * 100);
}

export const EXPLORER_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'due', label: 'Due' },
  { key: 'in-progress', label: 'In progress' },
  { key: 'not-started', label: 'Not started' },
  { key: 'completed', label: 'Completed' },
  { key: 'empty', label: 'No entries' },
];

export function matchesFilter(s, key) {
  if (!key || key === 'all') return true;
  if (key === 'due') return s.dueCount > 0;
  return systemStatus(s) === key;
}

export function filterCounts(stats) {
  const counts = {};
  for (const f of EXPLORER_FILTERS) counts[f.key] = stats.filter(s => matchesFilter(s, f.key)).length;
  return counts;
}

const norm = (v) => String(v || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Does `name` match the search `query`? A plain substring match, or every
 * query word being the start of some word in the name ("ob gyn" finds
 * "Obstetrics & Gynecology", "infect" finds "Infectious Disease").
 */
export function systemMatches(name, query) {
  const q = norm(query);
  if (!q) return true;
  const n = norm(name);
  if (n.includes(q)) return true;
  const words = n.split(' ');
  return q.split(' ').every(part => words.some(w => w.startsWith(part)));
}

export const EXPLORER_SORTS = [
  { key: 'yours', label: 'Your order' },
  { key: 'due', label: 'Most due' },
  { key: 'recent', label: 'Recently studied' },
  { key: 'az', label: 'A–Z' },
];

/** Returns a new array; 'yours' keeps the Manage Systems order. Ties keep that order too. */
export function sortSystems(list, key) {
  const indexed = list.map((s, i) => ({ s, i }));
  const byOrder = (a, b) => a.i - b.i;
  const cmp = {
    due: (a, b) => (b.s.dueCount - a.s.dueCount) || byOrder(a, b),
    recent: (a, b) => ((b.s.lastStudied ? +b.s.lastStudied : 0) - (a.s.lastStudied ? +a.s.lastStudied : 0)) || byOrder(a, b),
    az: (a, b) => a.s.name.localeCompare(b.s.name) || byOrder(a, b),
  }[key] || byOrder;
  return indexed.sort(cmp).map(x => x.s);
}

export function recentSystems(stats, n = 3) {
  return stats
    .filter(s => s.count > 0 && s.lastStudied)
    .sort((a, b) => b.lastStudied - a.lastStudied)
    .slice(0, n);
}

export function totalDue(stats) {
  return stats.reduce((sum, s) => sum + (s.dueCount || 0), 0);
}

const SMALL_WORDS = new Set(['and', 'of', 'the', 'in', 'for']);
/** Two-letter monogram for the rail: "Obstetrics & Gynecology" → "OG", "Psychiatry" → "Ps". */
export function monogram(name) {
  const words = norm(name).split(' ').filter(w => w && !SMALL_WORDS.has(w));
  if (words.length === 0) return '?';
  if (words.length === 1) {
    const w = words[0];
    return w.charAt(0).toUpperCase() + (w.charAt(1) || '');
  }
  return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
}

/** "99+" style compact count for badges. */
export function compactCount(n) {
  if (!n || n < 0) return '0';
  return n > 99 ? '99+' : String(n);
}
