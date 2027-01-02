// lib/profileStats.js — today's study time for the Dashboard greeting.
import { supabase } from './supabase';
import { fetchAllRows } from './fetchAllRows';
import { flushStudySessionNow } from './useStudySession';

/** Total app study time today, the same measure as Insights' Study Time. */
export async function fetchStudySecondsToday(userId) {
  const now = new Date(), midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  await flushStudySessionNow();
  const { data, error } = await fetchAllRows((from, to) => supabase.from('study_sessions').select('duration_seconds')
    .eq('user_id', userId).gte('started_at', midnight.toISOString()).order('id').range(from, to));
  return error ? null : data.reduce((n, r) => n + r.duration_seconds, 0);
}
