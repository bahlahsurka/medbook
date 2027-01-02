// lib/retention.js — Review Queue ratings, for Insights' day details.
import { supabase } from './supabase';
import { fetchAllRows } from './fetchAllRows';

export function fetchRatings(userId, days) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  return fetchAllRows((from, to) =>
    supabase.from('review_log').select('rating,system,reviewed_at')
      .eq('user_id', userId).gte('reviewed_at', since).is('undone_at', null)
      .order('reviewed_at', { ascending: true }).order('id', { ascending: true }).range(from, to));
}
