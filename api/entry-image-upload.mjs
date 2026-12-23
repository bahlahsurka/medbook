// POST /api/entry-image-upload — saves or deletes the caller's entry images.
//
//   { data (base64), contentType }   → { publicUrl }
//   { action: 'delete', urls }       → { removed: [paths] }
//
// Who the caller is comes only from their verified session, so an image can
// only ever go into, or be removed from, their own folder.
//
// With R2 turned on (REACT_APP_IMAGE_BASE_URL, see src/lib/imageUrl.js) this is
// how every image is saved: the server looks at the bytes to see what they
// are, picks an unguessable name, and R2 refuses to overwrite.
//
// Without it, this is the fallback for the app's direct Supabase upload, which
// on the student's Android tablet sometimes died in the browser (CORS
// preflight arrives, the POST never does) while ordinary JSON requests kept
// working. Then `path` must sit in the caller's own folder, exactly like the
// bucket's own RLS policy requires.
import { createHash, randomUUID } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { imageBase, imagePath } from '../src/lib/imageUrl.js';
import { r2FromEnv } from '../src/lib/media/MediaService.js';

const BUCKET = 'entry-images';
const MAX_BYTES = 3 * 1024 * 1024; // compressed screenshots are ~30–300 KB
const NAME_RE = /^[A-Za-z0-9._-]{1,120}$/;

export function validatePath(path, userId) {
  const parts = String(path || '').split('/');
  return parts.length === 2 && parts[0] === userId && NAME_RE.test(parts[1]) && !parts[1].startsWith('.');
}

/** What the bytes really are, whatever the browser called them. */
export function sniffImage(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['image/jpeg', 'jpg'];
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ['image/png', 'png'];
  if (/^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return ['image/gif', 'gif'];
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return ['image/webp', 'webp'];
  return null;
}

/** Of the caller's own images in `urls`, those no entry or system cover shows any more. */
async function unusedPaths(admin, userId, urls) {
  const paths = new Set((Array.isArray(urls) ? urls : []).map(imagePath).filter(p => p?.startsWith(`${userId}/`)));
  if (!paths.size) return [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('entries').select('id,images').eq('user_id', userId).order('id').range(from, from + 999);
    if (error) throw error;
    for (const e of data) for (const u of e.images || []) paths.delete(imagePath(u));
    if (data.length < 1000) break;
  }
  const { data, error } = await admin.from('user_systems').select('systems').eq('user_id', userId);
  if (error) throw error;
  for (const row of data) for (const s of Array.isArray(row.systems) ? row.systems : []) paths.delete(imagePath(s?.coverImage));
  return [...paths];
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authHeader = req.headers?.authorization || '';
  const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!accessToken) return res.status(401).json({ error: 'Missing Authorization bearer token' });

  const url = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonClient = createClient(url, process.env.REACT_APP_SUPABASE_ANON_KEY);
  const { data: { user }, error: authErr } = await anonClient.auth.getUser(accessToken);
  if (authErr || !user) return res.status(401).json({ error: 'Invalid or expired session' });

  const { action, urls, path, contentType, data, directError } = req.body || {};
  const r2 = imageBase() ? r2FromEnv() : null;
  if (action === 'delete') {
    try {
      const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY);
      const removed = await unusedPaths(admin, user.id, urls);
      // Also with R2 turned off: the copy made earlier shouldn't outlive the image.
      // Both copies, here on the server, so it finishes even if the app is closed.
      if (removed.length) {
        await r2FromEnv()?.delete(removed);
        const { error } = await admin.storage.from(BUCKET).remove(removed);
        if (error) throw error;
      }
      return res.status(200).json({ removed });
    } catch (e) {
      console.error(`[entry-image-upload] delete failed user=${user.id}: ${e?.message}`);
      return res.status(502).json({ error: 'The images could not be removed.' });
    }
  }
  if (action !== undefined) return res.status(400).json({ error: 'Unknown action' });

  if (r2) {
    const bytes = Buffer.from(typeof data === 'string' ? data : '', 'base64');
    const [type, ext] = sniffImage(bytes) || [];
    if (!type) return res.status(400).json({ error: 'Use a JPG, PNG, WebP or GIF image' });
    if (bytes.length > MAX_BYTES) return res.status(413).json({ error: 'This image is too large. The limit is 3 MB' });
    const key = `${user.id}/${Date.now()}_${randomUUID().replace(/-/g, '')}.${ext}`;
    try {
      const result = await r2.putIfAbsent(key, bytes, { type, md5: createHash('md5').update(bytes).digest('hex'), cacheControl: 'public, max-age=31536000, immutable' });
      if (result !== 'stored') throw new Error('name already taken');
    } catch (e) {
      console.error(`[entry-image-upload] R2 error user=${user.id}: ${e?.message}`);
      return res.status(502).json({ error: 'The image could not be saved. Try again' });
    }
    return res.status(200).json({ publicUrl: `${imageBase()}/${key}` });
  }

  if (!validatePath(path, user.id)) return res.status(400).json({ error: 'Invalid image path' });
  const type = String(contentType || '');
  if (!/^image\/[a-z0-9.+-]+$/i.test(type) || /svg/i.test(type)) return res.status(400).json({ error: 'Not an image' });
  if (typeof data !== 'string' || !data) return res.status(400).json({ error: 'No image data' });
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length) return res.status(400).json({ error: 'No image data' });
  if (bytes.length > MAX_BYTES) return res.status(413).json({ error: 'Image too large' });

  // Shows up in Vercel's runtime logs: which device needed the fallback and why.
  console.log(`[entry-image-upload] fallback used user=${user.id} bytes=${bytes.length} directError=${JSON.stringify(String(directError || '').slice(0, 200))}`);

  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: type, cacheControl: '31536000', upsert: false });
  if (error && !/already exists|duplicate/i.test(error.message || '')) {
    console.error(`[entry-image-upload] storage error user=${user.id}: ${error.message}`);
    return res.status(502).json({ error: `Storage error: ${error.message}` });
  }
  const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(path);
  return res.status(200).json({ publicUrl: pub.publicUrl });
}
