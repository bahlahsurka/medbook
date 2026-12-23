// lib/media/entryImageCopy.js — server only (api/owner-images.mjs).
//
// Copies the Supabase "entry-images" bucket into R2 and proves the copy.
// Nothing in this file can change or delete a file on either side: each one is
// only ever added where it's missing.
//
// A file's R2 key IS its Supabase path (<user id>/<file name>), unchanged.
// There is no list of pairs that could slip out of step, and nothing is
// matched by position, date or title. Imported deck media shares the R2
// bucket under <user id>/<deck id>/<hash>, one level deeper, so the two can't
// collide.
//
// No progress is stored either: what's left is always worked out by listing
// both sides, so stopping at any moment and starting again is safe.
import { createHash, randomInt } from 'crypto';
import { imagePath, pathFromSavedUrl } from '../imageUrl.js';

export const BUCKET = 'entry-images';
const CACHE_CONTROL = 'public, max-age=31536000, immutable'; // file names are never reused
const PARALLEL = 4;

const md5 = (bytes) => createHash('md5').update(bytes).digest('hex');
const cleanEtag = (e) => String(e || '').replace(/^W\//, '').replace(/"/g, '').toLowerCase();

/** Every file in the Supabase bucket: Map(path → { md5, size, type }). */
export async function listSupabase(storage, folder = '', out = new Map()) {
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await storage.list(folder, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`Supabase listing failed: ${error.message}`);
    for (const f of data) {
      const path = folder ? `${folder}/${f.name}` : f.name;
      if (!f.id) await listSupabase(storage, path, out); // a folder
      else out.set(path, { md5: cleanEtag(f.metadata?.eTag), size: Number(f.metadata?.size), type: f.metadata?.mimetype || 'application/octet-stream' });
    }
    if (data.length < 1000) return out;
  }
}

async function inParallel(items, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (queue.length) await fn(queue.shift()); }));
}

const differs = (file, there) => there.etag !== file.md5 || there.size !== file.size;

/**
 * Copies the next few files. `skip` holds paths that already failed in this
 * run, so one bad file can't hold up the rest.
 * If anything in R2 differs from Supabase, nothing is copied at all. If
 * nothing gets through, it gives up (`halted`) rather than download the whole
 * bucket for nothing.
 */
export async function copyBatch({ storage, r2, skip = [], maxFiles = 40, maxMs = 20000, now = Date.now }) {
  const started = now();
  const [files, there] = await Promise.all([listSupabase(storage), r2.list()]);
  const conflicts = [], todo = [], skipped = new Set(skip);
  let done = 0, doneBytes = 0, totalBytes = 0;
  for (const [path, file] of files) {
    totalBytes += file.size;
    const existing = there.get(path);
    if (!existing) { if (!skipped.has(path)) todo.push(path); }
    else if (differs(file, existing)) conflicts.push(path);
    else { done += 1; doneBytes += file.size; }
  }
  const problems = [];
  let copied = 0;
  if (!conflicts.length) {
    await inParallel(todo.slice(0, maxFiles), async (path) => {
      if (conflicts.length || now() - started > maxMs || (!copied && problems.length >= 5)) return;
      const file = files.get(path);
      try {
        const { data, error } = await storage.download(path);
        if (error) throw new Error('could not be read from Supabase');
        const bytes = Buffer.from(await data.arrayBuffer());
        // The bytes must be the ones Supabase says it holds, before they go anywhere.
        if (bytes.length !== file.size || md5(bytes) !== file.md5) throw new Error('arrived from Supabase incomplete or changed');
        const result = await r2.putIfAbsent(path, bytes, { type: file.type, md5: file.md5, cacheControl: CACHE_CONTROL });
        if (result === 'exists') {
          const now2 = await r2.head(path); // written meanwhile, e.g. by a second open tab
          if (!now2 || differs(file, now2)) { conflicts.push(path); return; }
        }
        copied += 1; done += 1; doneBytes += file.size;
      } catch (e) {
        problems.push({ path, reason: e.message });
      }
    });
  }
  return { total: files.size, done, totalBytes, doneBytes, copied, problems, conflicts, halted: !copied && problems.length >= 5,
    finished: !conflicts.length && todo.length === copied + problems.length };
}

// Supabase's free plan holds 1 GB. Going over could restrict the whole project,
// so the backup stops well before that.
const BACKUP_LIMIT = 900 * 1024 * 1024;

/**
 * The other direction, for the nightly backup: images saved straight to R2 are
 * added to Supabase at the same path. A file already there is left alone.
 */
export async function backupBatch({ storage, r2, maxFiles = 200, maxMs = 60000, limit = BACKUP_LIMIT, now = Date.now }) {
  const started = now();
  const [files, there] = await Promise.all([listSupabase(storage), r2.list()]);
  const todo = [...there].filter(([key]) => key.split('/').length === 2 && !files.has(key)); // deck media sits one level deeper
  let used = [...files.values()].reduce((sum, f) => sum + f.size, 0), copied = 0, full = false;
  const problems = [];
  await inParallel(todo.slice(0, maxFiles), async ([path, object]) => {
    if (now() - started > maxMs) return;
    if (used + object.size > limit) { full = true; return; }
    used += object.size;
    try {
      const { bytes, type } = await r2.read(path);
      if (bytes.length !== object.size || md5(bytes) !== object.etag) throw new Error('arrived from R2 incomplete or changed');
      const { error } = await storage.upload(path, bytes, { contentType: type, cacheControl: '31536000', upsert: false });
      if (error && !/already exists|duplicate/i.test(error.message || '')) throw new Error(`could not be saved to Supabase: ${error.message}`);
      copied += 1;
    } catch (e) {
      used -= object.size;
      problems.push({ path, reason: e.message });
    }
  });
  return { copied, left: todo.length - copied, problems, full };
}

/**
 * Checks the next few files after the path `after`: the bytes R2 really holds
 * are read back and hashed, then compared with Supabase's own MD5.
 */
export async function verifyBatch({ storage, r2, ownerId, after = '', maxFiles = 60 }) {
  const [files, there] = await Promise.all([listSupabase(storage), r2.list()]);
  const paths = [...files.keys()].sort();
  const batch = paths.filter(p => p > after).slice(0, maxFiles);
  const matched = { yours: 0, others: 0 }, missing = [], different = [], unchecked = [];
  await inParallel(batch, async (path) => {
    if (!there.has(path)) { missing.push(path); return; }
    const file = files.get(path);
    let got;
    try { got = await r2.read(path); } catch { unchecked.push(path); return; }
    if (md5(got.bytes) !== file.md5 || got.bytes.length !== file.size || got.type !== file.type) different.push(path);
    else matched[path.startsWith(`${ownerId}/`) ? 'yours' : 'others'] += 1;
  });
  const last = batch[batch.length - 1];
  return { total: paths.length, checked: batch.length, matched, missing, different, unchecked,
    next: last && last !== paths[paths.length - 1] ? last : null,
    // New uploads, and images deleted from Supabase since the copy.
    onlyInR2: last === paths[paths.length - 1] ? [...there.keys()].filter(k => k.split('/').length === 2 && !files.has(k)) : undefined };
}

/** Random entries of ONE user, each image next to its R2 copy. Reads only. */
export async function sampleEntries({ db, storage, r2, userId, supabaseUrl, count = 30 }) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('entries').select('id,title,system,images').eq('user_id', userId).order('id').range(from, from + 999);
    if (error) throw new Error('Your entries could not be read');
    all.push(...data);
    if (data.length < 1000) break;
  }
  // Images uploaded straight to R2 have no Supabase side to compare.
  const onlyR2 = (url) => !pathFromSavedUrl(url, supabaseUrl) && !!imagePath(url);
  const pool = all.map(e => ({ ...e, images: (e.images || []).filter(u => !onlyR2(u)) })).filter(e => e.images.length), picked = [];
  while (pool.length && picked.length < count) picked.push(pool.splice(randomInt(pool.length), 1)[0]);
  const [files, there] = await Promise.all([listSupabase(storage), r2.list()]);
  return Promise.all(picked.map(async e => ({ id: e.id, title: e.title, system: e.system, images: await Promise.all(e.images.map(async url => {
    const path = pathFromSavedUrl(url, supabaseUrl);
    if (!path || !path.startsWith(`${userId}/`)) return { path: null, status: 'unknown address' };
    const file = files.get(path), copy = there.get(path);
    return { path, supabaseUrl: url, r2Url: copy ? await r2.getUrl(path) : null,
      status: !file ? 'missing in Supabase' : !copy ? 'missing in R2' : differs(file, copy) ? 'different' : 'same' };
  })) })));
}
