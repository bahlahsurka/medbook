// lib/profileStats.js
//
// The Profile page's and Dashboard greeting's figures, built from per-day
// activity (profile_activity() in SUPABASE_MIGRATION_PROFILES.sql: study
// seconds and ratings per local day). Coverage, retention and the streak
// rule are the app's existing ones; nothing is re-defined here.
import { supabase } from './supabase';
import { fetchAllRows } from './fetchAllRows';
import { computeStreak } from '../components/StatsCharts';
import { allActiveEntries } from './syllabusProgress';
import { parseDay } from './profile';

const DAY = 86400000;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));

/** Raw study sessions and ratings, summed per local day like profile_activity(). */
export function activityFromRows(sessions, entryRatings, cardRatings) {
  const days = new Map();
  const on = (iso) => {
    const date = startOfDay(new Date(iso)), k = date.getTime();
    if (!days.has(k)) days.set(k, { date, studySeconds: 0, ratings: 0, entryRatings: 0 });
    return days.get(k);
  };
  sessions.forEach(r => { on(r.started_at).studySeconds += r.duration_seconds; });
  entryRatings.forEach(r => { const d = on(r.reviewed_at); d.ratings += 1; d.entryRatings += 1; });
  cardRatings.forEach(r => { on(r.reviewed_at).ratings += 1; });
  return [...days.values()].sort((a, b) => a.date - b.date);
}

// The same figures without the database function: more rows to download, so
// only used where SUPABASE_MIGRATION_PROFILES.sql hasn't been run.
async function fetchActivityRows(userId) {
  const read = (table, cols, live) => fetchAllRows((from, to) => {
    const q = supabase.from(table).select(cols).eq('user_id', userId);
    return (live ? q.is('undone_at', null) : q).order('id').range(from, to);
  });
  const res = await Promise.all([read('study_sessions', 'started_at,duration_seconds'), read('review_log', 'reviewed_at', true),
    read('flashcard_review_log', 'reviewed_at', true), read('imported_review_log', 'reviewed_at', true)]);
  if (res.some(r => r.error)) return null; // a partial total would be a wrong one
  return activityFromRows(res[0].data, res[1].data, [...res[2].data, ...res[3].data]);
}

/** [{ date, studySeconds, ratings, entryRatings }] oldest first, or null if it couldn't load. */
export async function fetchActivity(userId) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const { data, error } = await fetchAllRows((from, to) => supabase.rpc('profile_activity', { p_tz: tz }).order('day').range(from, to));
  if (error) return fetchActivityRows(userId);
  return data.map(r => ({ date: parseDay(r.day), studySeconds: Number(r.study_seconds), ratings: Number(r.ratings), entryRatings: Number(r.entry_ratings) }));
}

/** Total app study time today, the same measure as Insights' Study Time. */
export async function fetchStudySecondsToday(userId) {
  const { data, error } = await fetchAllRows((from, to) => supabase.from('study_sessions').select('duration_seconds')
    .eq('user_id', userId).gte('started_at', startOfDay(new Date()).toISOString()).order('id').range(from, to));
  return error ? null : data.reduce((n, r) => n + r.duration_seconds, 0);
}

export function longestStreak(days) {
  const ts = [...days].sort((a, b) => a - b);
  let best = 0, run = 0, prev = null;
  for (const t of ts) {
    run = prev !== null && Math.round((t - prev) / DAY) === 1 ? run + 1 : 1; // rounded: DST days aren't 24h
    if (run > best) best = run;
    prev = t;
  }
  return best;
}

export function activityTotals(activity, entries, now = new Date()) {
  const today = startOfDay(now);
  const since = (n) => activity.filter(a => a.date > addDays(today, -n));
  const active = new Set(activity.filter(a => a.ratings > 0).map(a => a.date.getTime()));
  const logged = activity.reduce((n, a) => n + a.ratings, 0);
  // Entry reviews made before ratings were logged live only in review_count.
  const entryReviews = allActiveEntries(entries).reduce((n, e) => n + (e.review_count || 0), 0);
  const entryLogged = activity.reduce((n, a) => n + a.entryRatings, 0);
  return {
    streak: computeStreak(active, now), longest: longestStreak(active), logged,
    studyToday: activity.find(a => a.date.getTime() === today.getTime())?.studySeconds || 0,
    study30: since(30).reduce((n, a) => n + a.studySeconds, 0),
    reviews7: since(7).reduce((n, a) => n + a.ratings, 0),
    reviews: logged + Math.max(0, entryReviews - entryLogged),
  };
}

const MILESTONES = [
  ...[100, 1000, 5000, 10000].map(n => ({ kind: 'reviews', target: n, label: n === 100 ? 'First 100 reviews' : `${n.toLocaleString('en-US')} reviews` })),
  ...[7, 30, 100].map(n => ({ kind: 'streak', target: n, label: `${n}-day streak` })),
];

// The day a milestone was reached, from the daily log.
function reachedOn(m, activity) {
  let n = 0, prev = null;
  for (const a of activity) {
    if (!a.ratings) continue;
    if (m.kind === 'reviews') n += a.ratings;
    else { n = prev && Math.round((a.date - prev) / DAY) === 1 ? n + 1 : 1; prev = a.date; }
    if (n >= m.target) return a.date;
  }
  return null;
}

/**
 * Reached milestones (newest first, undated ones last) and the closest one
 * still ahead. A date is shown only when every review was logged; with older
 * unlogged reviews the real date can't be known, so none is given.
 */
export function buildMilestones(activity, totals) {
  const { reviews } = totals;
  const complete = reviews === totals.logged;
  const value = (m) => (m.kind === 'reviews' ? reviews : totals.longest);
  const reached = MILESTONES.filter(m => value(m) >= m.target)
    .map(m => ({ ...m, date: complete ? reachedOn(m, activity) : null }))
    .sort((a, b) => (b.date || 0) - (a.date || 0) || b.target - a.target);
  // A streak ahead is measured from the current run, not the best one.
  const next = MILESTONES.filter(m => value(m) < m.target)
    .map(m => ({ ...m, now: m.kind === 'reviews' ? reviews : totals.streak }))
    .sort((a, b) => b.now / b.target - a.now / a.target)[0] || null;
  return { reached, next };
}

export const PAST_WEEKS = 14;
const MAX_AHEAD = 40;
/**
 * The road: hours studied in each past week, this week, and the weeks left
 * until the exam. `beyond` is true when the exam is further than fits.
 */
export function buildRoad(activity, examDate, now = new Date()) {
  const thisWeek = mondayOf(startOfDay(now));
  const exam = examDate && examDate >= startOfDay(now) ? examDate : null;
  const ahead = exam ? Math.round((mondayOf(exam) - thisWeek) / (7 * DAY)) : 0;
  const past = exam ? PAST_WEEKS : PAST_WEEKS + 12;
  const secs = new Map();
  activity.forEach(a => { const k = mondayOf(a.date).getTime(); secs.set(k, (secs.get(k) || 0) + a.studySeconds); });
  const weeks = [];
  for (let i = -(past - 1); i <= Math.min(ahead, MAX_AHEAD); i++) {
    const start = addDays(thisWeek, i * 7);
    weeks.push({ start, seconds: secs.get(start.getTime()) || 0, current: i === 0, future: i > 0, exam: !!exam && i === ahead });
  }
  return { weeks, beyond: ahead > MAX_AHEAD, max: Math.max(...weeks.map(w => w.seconds)) };
}
