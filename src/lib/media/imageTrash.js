// lib/media/imageTrash.js — server only.
//
// Deleting a note marks its images as trash (SUPABASE_MIGRATION_IMAGE_TRASH.sql).
// 30 days later a file is removed, and only if no note, shared copy, diagram,
// system cover or card of any user shows it. Any doubt keeps the file.
import { BUCKET } from './entryImageCopy.js';
import { imagePath } from '../imageUrl.js';

export const KEEP_DAYS = 30;
const PER_RUN = 50;

/** Marks the caller's own images in `urls` as trash. Removes nothing. */
export async function trashImages({ db, userId, urls }) {
  const own = (Array.isArray(urls) ? urls : []).slice(0, 5000).map(imagePath).filter(p => p?.startsWith(`${userId}/`));
  const paths = [...new Set(own)];
  if (!paths.length) return [];
  // An image already in the trash keeps its first date.
  const { error } = await db.from('image_trash').upsert(paths.map(path => ({ path, user_id: userId })), { onConflict: 'path', ignoreDuplicates: true });
  if (error) throw new Error(`not marked as trash, so kept: ${error.message}`);
  return paths;
}

/** Removes the caller's images that have been trash for 30 days and that nothing uses. */
export async function purgeTrash({ db, r2, userId, now = Date.now() }) {
  const before = new Date(now - KEEP_DAYS * 86400000).toISOString();
  const { data: due, error } = await db.from('image_trash').select('path').eq('user_id', userId).lt('trashed_at', before).order('trashed_at').limit(PER_RUN);
  if (error) throw new Error(`trash not read: ${error.message}`);
  const paths = due.map(d => d.path).filter(p => p.startsWith(`${userId}/`));
  if (!paths.length) return [];
  const { data: used, error: usedError } = await db.rpc('image_paths_in_use', { p_paths: paths });
  if (usedError || !Array.isArray(used)) throw new Error(`use not known, so kept: ${usedError?.message || 'no answer'}`);
  const gone = paths.filter(p => !used.includes(p));
  if (gone.length) {
    await r2?.delete(gone);
    const { error: rmError } = await db.storage.from(BUCKET).remove(gone);
    if (rmError) throw new Error(`not removed: ${rmError.message}`);
  }
  // The ones in use leave the trash too: a later delete starts a new 30 days.
  const { error: rowError } = await db.from('image_trash').delete().in('path', paths);
  if (rowError) throw new Error(`trash not updated: ${rowError.message}`);
  return gone;
}
