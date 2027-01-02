// lib/recall/results.js — what cold questions really showed: notes asked about
// before they were opened, a day or more after their last review. Nothing here
// is estimated; under MIN answers there is no figure at all.
import { supabase } from '../supabase';
import { fetchAllRows } from '../fetchAllRows';

export const MIN = 5;
export const GAPS = [['1–3 days', 1, 3], ['4–14 days', 4, 14], ['15 days or more', 15, Infinity]];

export async function fetchColdAnswers(userId) {
  const { data, error } = await fetchAllRows((from, to) =>
    supabase.from('recall_attempts').select('entry_id,system,result,gap_days,asked_at')
      .eq('user_id', userId).eq('round', 'cold').eq('voided', false)
      .order('asked_at', { ascending: true }).order('id', { ascending: true }).range(from, to));
  if (error) throw error;
  return data || [];
}

/** { got, of } counting each note once, by its latest answer. Only "Got it" counts as remembered. */
export function remembered(rows, min = 1, max = Infinity) {
  const latest = new Map();
  rows.forEach(r => { if (r.gap_days >= min && r.gap_days <= max) latest.set(r.entry_id, r.result); });
  return { got: [...latest.values()].filter(r => r === 'got').length, of: latest.size };
}
export const coldBySystem = (rows) => [...new Set(rows.map(r => r.system || 'Other'))]
  .map(name => ({ name, ...remembered(rows.filter(r => (r.system || 'Other') === name)) }))
  .sort((a, b) => (b.of >= MIN) - (a.of >= MIN) || a.got / a.of - b.got / b.of || a.name.localeCompare(b.name));
