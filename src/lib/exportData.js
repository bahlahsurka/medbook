// lib/exportData.js — "Export my data": everything stored for the signed-in
// user, as one JSON file. Read with their own session, so the database's own
// rules guarantee it can only ever contain their rows.
import { supabase } from './supabase';
import { fetchAllRows } from './fetchAllRows';
import { APP_NAME } from './site';

// [table, unique column to page by]
export const EXPORT_TABLES = [
  ['profiles', 'user_id'], ['user_systems', 'id'], ['entries', 'id'], ['entry_visualizations', 'id'], ['shared_entries', 'token'],
  ['flashcards', 'id'], ['imported_decks', 'id'], ['imported_models', 'id'], ['imported_notes', 'id'], ['imported_cards', 'id'],
  ['imported_media', 'id'], ['imported_card_favorites', 'id'], ['import_jobs', 'id'], ['review_log', 'id'], ['flashcard_review_log', 'id'],
  ['imported_review_log', 'id'], ['review_sessions', 'id'], ['review_places', 'scope'],
  ['recall_questions', 'id'], ['recall_attempts', 'id'], ['study_sessions', 'id'],
  ['practice_tests', 'id'], ['study_plans', 'id'], ['study_days_off', 'day'], ['study_settings', 'user_id'],
];

export async function collectMyData(user) {
  const tables = await Promise.all(EXPORT_TABLES.map(async ([table, key]) => {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase.from(table).select('*').eq('user_id', user.id).order(key).range(from, to));
    // All or nothing: a file with a silent gap is worse than no file.
    if (error?.code === 'PGRST205') return [table, []]; // a table this project doesn't have
    if (error) throw new Error("Couldn't collect all of your data. Check your connection and try again.");
    return [table, data];
  }));
  return { app: APP_NAME, exported_at: new Date().toISOString(), account: { email: user.email, created_at: user.created_at },
    note: 'Images appear as links. They stop working if the account is deleted.', ...Object.fromEntries(tables) };
}

export async function downloadMyData(user) {
  const data = await collectMyData(user);
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${APP_NAME.toLowerCase()}-my-data-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
