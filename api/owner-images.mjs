// POST /api/owner-images  { action: 'open' | 'health' | 'copy' | 'verify' | 'sample', ... }
//
// The owner's page for copying entry images from Supabase to R2. Only the
// signed-in user whose id is OWNER_USER_ID gets in; with that setting missing,
// nobody does. See src/lib/media/entryImageCopy.js for what each action does.
import { createClient } from '@supabase/supabase-js';
import { r2FromEnv } from '../src/lib/media/MediaService.js';
import { shareHandler } from '../src/lib/sharing/server.js';
import { BUCKET, imageHealth, copyBatch, verifyBatch, sampleEntries } from '../src/lib/media/entryImageCopy.js';

const strings = (v, max) => (Array.isArray(v) ? v.filter(s => typeof s === 'string').slice(0, max) : []);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  // POST /api/share arrives here too (vercel.json): the free hosting plan allows
  // 12 endpoints and all 12 are taken. It does its own sign-in check.
  if (typeof req.body?.share === 'string') return shareHandler(req, res);
  const header = req.headers?.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Sign in again, then retry.' });

  const url = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const { data: { user } = {}, error } = await createClient(url, process.env.REACT_APP_SUPABASE_ANON_KEY).auth.getUser(token);
  if (error || !user?.id) return res.status(401).json({ error: 'Sign in again, then retry.' });
  const owner = (process.env.OWNER_USER_ID || '').trim();
  if (!owner || user.id !== owner) return res.status(403).json({ error: 'This page is only for the owner of the app.' });

  const { action, skip, after } = req.body || {};
  if (action === 'open') return res.status(200).json({ ok: true });

  const r2 = r2FromEnv();
  if (!r2) return res.status(503).json({ error: 'R2 is not set up on this deployment.' });
  const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const storage = db.storage.from(BUCKET);
  try {
    if (action === 'health') return res.status(200).json(await imageHealth({ db, storage, r2 }));
    if (action === 'copy') return res.status(200).json(await copyBatch({ storage, r2, skip: strings(skip, 5000) }));
    if (action === 'verify') return res.status(200).json(await verifyBatch({ storage, r2, ownerId: owner, after: typeof after === 'string' ? after : '' }));
    if (action === 'sample') return res.status(200).json({ entries: await sampleEntries({ db, storage, r2, userId: owner, supabaseUrl: url }) });
    return res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[owner-images] failed', { action, name: e?.name, message: e?.message });
    return res.status(502).json({ error: 'Supabase or R2 did not answer. Nothing was changed.' });
  }
}
