// POST /api/entry-image-upload — the fallback route for an entry image.
//
// The app uploads entry images straight to Supabase Storage. On the
// student's Android tablet that direct upload sometimes dies in the browser
// (CORS preflight arrives, the POST never does) while the app's ordinary
// JSON requests keep working. This endpoint takes the same image as base64
// inside a plain same-origin JSON request and stores it server-side, so a
// save never depends on that one browser path. lib/imageUpload.js only
// calls it after the direct upload has failed with a network error.
//
// Body: { path, contentType, data (base64), directError? }
// `path` must sit in the caller's own folder (`<user id>/<file>`), exactly
// like the bucket's own RLS policy requires for direct uploads.
import { createClient } from '@supabase/supabase-js';

const BUCKET = 'entry-images';
const MAX_BYTES = 3 * 1024 * 1024; // compressed screenshots are ~30–300 KB
const NAME_RE = /^[A-Za-z0-9._-]{1,120}$/;

export function validatePath(path, userId) {
  const parts = String(path || '').split('/');
  return parts.length === 2 && parts[0] === userId && NAME_RE.test(parts[1]) && !parts[1].startsWith('.');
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

  const { path, contentType, data, directError } = req.body || {};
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
