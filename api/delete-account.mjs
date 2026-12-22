// POST /api/delete-account  { confirm: "DELETE" }  → { deleted: true }
//
// Permanently deletes the CALLER's own account. The user id comes only from
// their verified session, never from the request, so nobody can name someone
// else. Order matters:
//   1. files (entry images, profile photo, imported deck media, leftover
//      import uploads), because nothing in the database can find them later;
//   2. their rows, children first;
//   3. the auth user, which cascades to anything left.
// A failure stops there with the account intact, and trying again is safe.
import { createClient } from '@supabase/supabase-js';
import { list as listBlobs, del as delBlobs } from '@vercel/blob';
import { R2Provider } from '../src/lib/media/MediaService.js';

export const TABLES = ['shared_entries', 'entry_visualizations', 'review_log', 'flashcard_review_log', 'imported_review_log',
  'imported_card_favorites', 'review_sessions', 'study_sessions', 'flashcards', 'imported_cards', 'imported_notes', 'imported_models',
  'imported_media', 'import_jobs', 'imported_decks', 'entries', 'user_systems', 'profiles'];

async function removeStorageFolder(admin, bucket, userId) {
  // The listing always restarts at 0 because each round removes what it saw.
  for (;;) {
    const { data, error } = await admin.storage.from(bucket).list(userId, { limit: 1000 });
    if (error) {
      if (/not found/i.test(error.message)) return; // bucket not created yet
      throw error;
    }
    if (!data?.length) return;
    const { data: gone, error: rmErr } = await admin.storage.from(bucket).remove(data.map(f => `${userId}/${f.name}`));
    if (rmErr) throw rmErr;
    if (!gone?.length) throw new Error(`${bucket}: files could not be removed`);
  }
}

async function hasRows(admin, table, userId) {
  const { data, error } = await admin.from(table).select('id').eq('user_id', userId).limit(1);
  if (error) throw error;
  return data.length > 0;
}

async function removeDeckMedia(admin, userId) {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) {
    if (await hasRows(admin, 'imported_media', userId)) throw new Error('R2 is not configured but the user has deck media');
    return;
  }
  const r2 = new R2Provider({ accountId: R2_ACCOUNT_ID, accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, bucket: R2_BUCKET });
  await r2.deletePrefix(`${userId}/`);
}

async function removeImportUploads(admin, userId) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    if (await hasRows(admin, 'import_jobs', userId)) throw new Error('Blob storage is not configured but the user has imports');
    return;
  }
  let cursor;
  do {
    const page = await listBlobs({ prefix: `imported-decks/${userId}/`, cursor });
    if (page.blobs.length) await delBlobs(page.blobs.map(b => b.url));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const header = req.headers?.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Sign in again, then retry.' });

  const url = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const { data: { user } = {}, error: authErr } = await createClient(url, process.env.REACT_APP_SUPABASE_ANON_KEY).auth.getUser(token);
  if (authErr || !user?.id) return res.status(401).json({ error: 'Sign in again, then retry.' });
  if (req.body?.confirm !== 'DELETE') return res.status(400).json({ error: 'Type DELETE to confirm.' });

  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  let step = 'files';
  try {
    await Promise.all([
      removeStorageFolder(admin, 'entry-images', user.id),
      removeStorageFolder(admin, 'avatars', user.id),
      removeDeckMedia(admin, user.id),
      removeImportUploads(admin, user.id),
    ]);
    for (const table of TABLES) {
      step = table;
      const { error } = await admin.from(table).delete().eq('user_id', user.id);
      if (error && error.code !== 'PGRST205' && error.code !== '42P01') throw error; // a table this project doesn't have
    }
    step = 'auth user';
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;
    return res.status(200).json({ deleted: true });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[delete-account] failed', { step, message: e?.message });
    return res.status(502).json({ error: 'Your account could not be fully deleted. Try again, which picks up where this stopped.' });
  }
}
