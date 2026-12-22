// lib/retention.js — retention from Review Queue ratings, shared by Insights
// and the Profile page so both always show the same numbers.
import { supabase } from './supabase';
import { fetchAllRows } from './fetchAllRows';

export function fetchRatings(userId, days) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  return fetchAllRows((from, to) =>
    supabase.from('review_log').select('rating,system,reviewed_at')
      .eq('user_id', userId).gte('reviewed_at', since).is('undone_at', null)
      .order('reviewed_at', { ascending: true }).order('id', { ascending: true }).range(from, to));
}

/** Share of ratings that were Good or Easy, or null with none. */
export function retentionPct(rows) {
  if (rows.length === 0) return null;
  const good = rows.filter(r => r.rating === 'good' || r.rating === 'easy').length;
  return Math.round((good / rows.length) * 100);
}

export function retentionBySystem(rows) {
  const groups = {};
  rows.forEach(r => { (groups[r.system] ||= []).push(r); });
  return Object.fromEntries(Object.entries(groups).map(([sys, list]) => [sys, retentionPct(list)]));
}

/** Strongest and weakest as [name, pct]; null until two systems really differ. */
export function bestAndWorst(bySystem) {
  const scored = Object.entries(bySystem || {}).filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]);
  if (scored.length < 2) return null;
  const best = scored[0], worst = scored[scored.length - 1];
  return best[1] === worst[1] ? null : { best, worst };
}
