// POST /api/owner-images  { action: 'open' | 'copy' | 'verify' | 'sample', ... }
//
// The owner's page for copying entry images from Supabase to R2. Only the
// signed-in user whose id is OWNER_USER_ID gets in; with that setting missing,
// nobody does. See src/lib/media/entryImageCopy.js for what each action does.
//
// GET is the nightly backup (vercel.json "crons"): photos missing on one side
// are added from the other, so both hold every photo. Only Vercel's scheduler
// gets in, with CRON_SECRET; with that setting missing, nothing runs.
import { createClient } from '@supabase/supabase-js';
import { r2FromEnv } from '../src/lib/media/MediaService.js';
import { BUCKET, backupBatch, copyBatch, verifyBatch, sampleEntries } from '../src/lib/media/entryImageCopy.js';

const strings = (v, max) => (Array.isArray(v) ? v.filter(s => typeof s === 'string').slice(0, max) : []);

const adminClient = (url) => createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

async function nightly(req, res) {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret || req.headers?.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'Not allowed' });
  const r2 = r2FromEnv();
  if (!r2) return res.status(503).json({ error: 'R2 is not set up on this deployment.' });
  const storage = adminClient(process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL).storage.from(BUCKET);
  try {
    const toR2 = await copyBatch({ storage, r2 });
    const toSupabase = await backupBatch({ storage, r2 });
    const ok = !toR2.conflicts.length && !toR2.problems.length && !toSupabase.problems.length && !toSupabase.full;
    const summary = { toR2: toR2.copied, toSupabase: toSupabase.copied, left: toSupabase.left, supabaseFull: toSupabase.full,
      conflicts: toR2.conflicts, problems: [...toR2.problems, ...toSupabase.problems] };
    console[ok ? 'log' : 'error']('[nightly-backup]', JSON.stringify(summary)); // eslint-disable-line no-console
    return res.status(ok ? 200 : 500).json({ ok });
  } catch (e) {
    console.error('[nightly-backup] failed', e?.message); // eslint-disable-line no-console
    return res.status(502).json({ ok: false });
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return nightly(req, res);
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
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
  const db = adminClient(url);
  const storage = db.storage.from(BUCKET);
  try {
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
