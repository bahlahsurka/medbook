// lib/sharing/server.js — server only (POST /api/share).
//
// Sharing a system, a My Cards deck or chosen cards by link. The rules live in
// SUPABASE_MIGRATION_SHARING.sql; this checks who is asking, copies the images
// inside R2, and never takes a user id from the request.
//
//   preview                 anyone with the link (no sign-in)
//   create, list, off       the sender
//   begin, next, undo       the receiver ("next" saves one small batch)
//   report                  the receiver
import { createHash } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { imageBase } from '../imageUrl.js';
import { DEFAULT_SYSTEMS } from '../defaultSystems.js';
import { r2FromEnv } from '../media/MediaService.js';
import { BUCKET } from '../media/entryImageCopy.js';
import { trashImages } from '../media/imageTrash.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// One request saves at most this much, so it always ends well within the time limit.
const ITEMS = 25, IMAGES = 40, PARALLEL = 8;

const PROBLEMS = {
  SHARE_LIMIT: [429, 'You have made 50 links today. Try again tomorrow.'],
  SAVE_LIMIT: [429, 'You have added a lot from links today. Try again tomorrow.'],
  REPORT_LIMIT: [429, 'You have sent a lot of reports today. Try again tomorrow.'],
  SHARE_EMPTY: [400, 'There is nothing to share here.'],
  SHARE_TOO_BIG: [400, 'This is too much for one link. Share up to 1,000 notes, 5,000 cards and 1,000 images at a time.'],
  SHARE_OWN: [400, 'This is your own link.'],
  SHARE_UNAVAILABLE: [410, 'This link has expired or was turned off.'],
};

// Past every limit, so a list that is too long is refused by the database, never cut short.
const ids = (v) => (Array.isArray(v) ? [...new Set(v)].filter(x => UUID.test(x)).slice(0, 5001) : null);

/**
 * Copies one image into the receiver's folder. false: it no longer exists
 * anywhere. A failure throws: the batch is then tried again, never saved
 * without the image.
 */
export async function copyShared({ r2, db, from, to }) {
  if (await r2.copy(from, to)) return true;
  // An image from before R2 that was never copied there.
  const { data, error } = await db.storage.from(BUCKET).download(from);
  if (error) {
    // The download's own error can't be told apart from a bad connection, so ask whether the file is there.
    const [folder, name] = from.split('/');
    const { data: found, error: listError } = await db.storage.from(BUCKET).list(folder, { search: name });
    if (!listError && !found.some(f => f.name === name)) return false;
    throw new Error(`original not read: ${error.message}`);
  }
  const bytes = Buffer.from(await data.arrayBuffer());
  await r2.putIfAbsent(to, bytes, { type: data.type || 'image/jpeg', md5: createHash('md5').update(bytes).digest('hex'), cacheControl: 'public, max-age=31536000, immutable' });
  return true;
}

/** The first items that fit one request; always at least one. */
export function fitBatch(items) {
  let n = 0, images = 0;
  while (n < items.length && (n === 0 || images + items[n].images.length <= IMAGES)) images += items[n++].images.length;
  return items.slice(0, n);
}

async function saveNext({ db, r2, call, userId, token }) {
  const items = fitBatch(await call('share_save_next', { p_user: userId, p_token: token, p_limit: ITEMS }));
  if (!items.length) return call('share_progress', { p_user: userId, p_token: token });
  const jobs = items.flatMap(i => i.images.filter(m => m.from));
  const copied = new Set();
  const queue = [...jobs];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let m = queue.shift(); m; m = queue.shift()) if (await copyShared({ r2, db, ...m })) copied.add(m.to);
  }));
  return call('share_save_batch', { p_user: userId, p_token: token, p_image_base: imageBase(), p_defaults: DEFAULT_SYSTEMS,
    p_items: items.map(i => ({ id: i.id, images: i.images.map(m => m.to).filter(to => copied.has(to)) })) });
}

// Only images that nothing shows any more; the trash keeps them 30 more days.
async function trashUnused(db, userId, paths) {
  if (!paths?.length) return;
  const own = paths.map(p => p.slice(p.indexOf(`${userId}/`))).filter(p => p.startsWith(`${userId}/`));
  const { data: used, error } = await db.rpc('image_paths_in_use', { p_paths: own });
  if (error) throw new Error(error.message);
  await trashImages({ db, userId, urls: own.filter(p => !used.includes(p)).map(p => `${imageBase()}/${p}`) });
}

export async function shareHandler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const { share: action, token, kind, system, entryIds, cardIds, withCards, reason, note } = req.body;
  const url = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const header = req.headers?.authorization || '';
  const access = header.startsWith('Bearer ') ? header.slice(7) : null;
  let userId = null;
  if (access) {
    const { data: { user } = {} } = await createClient(url, process.env.REACT_APP_SUPABASE_ANON_KEY).auth.getUser(access);
    userId = user?.id || null;
  }
  if (!userId && action !== 'preview') return res.status(401).json({ error: 'Sign in again, then retry.' });
  if (!['create', 'list'].includes(action) && !UUID.test(token)) return res.status(404).json({ error: 'This link isn’t available.' });

  const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const call = async (fn, args) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };
  const mine = { p_user: userId, p_token: token };
  // Erases what expired links held. Nothing waits for its images.
  const tidy = async () => trashUnused(db, userId, await call('share_turn_off', { p_user: userId, p_token: null }));
  const ok = (data) => res.status(200).json(data);
  try {
    if (action === 'preview') {
      const preview = await call('share_preview', { p_token: token, p_user: userId });
      return ok(userId && preview.state === 'ok' ? { ...preview, saved: await call('share_progress', mine) } : preview);
    }
    if (action === 'create') {
      await tidy().catch(e => console.error('[share] tidy failed', e?.message));
      return ok(await call('share_create', { p_user: userId, p_kind: kind === 'system' ? 'system' : 'cards',
        p_system: typeof system === 'string' ? system : null, p_entry_ids: ids(entryIds), p_card_ids: ids(cardIds), p_with_cards: withCards === true }));
    }
    if (action === 'list') {
      await tidy().catch(e => console.error('[share] tidy failed', e?.message));
      const { data, error } = await db.from('shared_entries').select('token, kind, title, entry_count, card_count, created_at, expires_at')
        .eq('user_id', userId).is('turned_off_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(200);
      if (error) throw new Error(error.message);
      return ok({ links: data });
    }
    if (action === 'off') {
      const images = await call('share_turn_off', mine);
      await trashUnused(db, userId, images).catch(e => console.error('[share] images kept', e?.message));
      return ok({ off: true });
    }
    if (action === 'begin') return ok(await call('share_save_begin', mine));
    if (action === 'next') {
      const r2 = imageBase() ? r2FromEnv() : null;
      if (!r2) return res.status(503).json({ error: 'Images can’t be copied right now, so nothing was added.' });
      return ok(await saveNext({ db, r2, call, userId, token }));
    }
    if (action === 'undo') {
      const { images, ...done } = await call('share_undo', mine);
      await trashUnused(db, userId, images).catch(e => console.error('[share] images kept', e?.message));
      return ok(done);
    }
    if (action === 'report') {
      await call('share_report', { ...mine, p_reason: ['patient_details', 'not_their_work', 'offensive'].includes(reason) ? reason : 'other',
        p_note: typeof note === 'string' ? note.slice(0, 500) : null });
      return ok({ reported: true });
    }
    return res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    const [status, error] = PROBLEMS[Object.keys(PROBLEMS).find(k => e?.message?.includes(k))] || [502, 'Something went wrong. Nothing was lost; try again.'];
    // eslint-disable-next-line no-console
    if (status === 502) console.error('[share] failed', { action, message: e?.message });
    return res.status(status).json({ error });
  }
}
