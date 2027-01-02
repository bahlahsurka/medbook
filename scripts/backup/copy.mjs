// What the backup may do in R2: add dumps and images, and delete dumps older than
// the newest 8. Never overwrites, and never deletes an image.
import { createHash } from 'node:crypto';

export const KEEP = 8;
export const DUMP = /^database\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\.dump\.gpg$/;
// <user id>/<file>. Imported Anki media sits one folder deeper and is left out.
export const NOTE_IMAGE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const FREE_BYTES = 9.5e9; // R2's free plan is 10 GB for all buckets together
const md5 = (b) => createHash('md5').update(b).digest('hex');
const total = (list) => [...list.values()].reduce((n, f) => n + f.size, 0);

export async function upload(backup, bytes, now = new Date()) {
  const key = `database/${now.toISOString().slice(0, 19).replace(/:/g, '-')}Z.dump.gpg`;
  const result = await backup.putIfAbsent(key, bytes, { type: 'application/octet-stream', md5: md5(bytes) });
  if (result !== 'stored') throw new Error('A dump with this name exists already');
  return key;
}

export async function newest(backup) {
  const key = [...(await backup.list('database/')).keys()].filter(k => DUMP.test(k)).sort().pop();
  if (!key) throw new Error('The backup bucket holds no dump');
  return key;
}

/** Deletes dumps only, and only when more than KEEP newer ones exist. */
export async function prune(backup) {
  const old = [...(await backup.list('database/')).keys()].filter(k => DUMP.test(k)).sort().slice(0, -KEEP);
  if (old.length) await backup.delete(old);
  return old.length;
}

/** Copies what is missing. `add`/`strip` are the "images/" prefix on either side. Nothing is overwritten or deleted. */
export async function copyImages({ from, to, strip = '', add = 'images/', limit = FREE_BYTES }) {
  const [src, dst] = await Promise.all([from.list(), to.list()]);
  const todo = [], out = { found: 0, copied: 0, failed: 0, changed: 0 };
  let bytes = total(src) + total(dst);
  for (const [key, file] of src) {
    const path = key.startsWith(strip) ? key.slice(strip.length) : '';
    if (!NOTE_IMAGE.test(path)) continue;
    out.found += 1;
    const there = dst.get(add + path);
    if (!there) { todo.push([key, add + path, file]); bytes += file.size; }
    // File names are never reused, so a difference means damage on one side: both are left alone.
    else if (there.size !== file.size || there.etag !== file.etag) out.changed += 1;
  }
  if (bytes > limit) throw new Error('Stopped before copying images: the two buckets would pass R2’s free 10 GB');
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job; (job = todo.pop());) {
      const [key, target, file] = job;
      try {
        const { bytes: body, type } = await from.read(key);
        if (body.length !== file.size || md5(body) !== file.etag) throw new Error('arrived damaged');
        await to.putIfAbsent(target, body, { type, md5: file.etag, cacheControl: 'public, max-age=31536000, immutable' });
        out.copied += 1;
      } catch { out.failed += 1; }
    }
  }));
  return out;
}
