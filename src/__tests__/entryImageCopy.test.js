// Copying entry images to R2: same path, never overwritten, provably equal,
// and only ever started by the owner.
import { createHash } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { backupBatch, copyBatch, verifyBatch, sampleEntries } from '../lib/media/entryImageCopy';
import { pathFromSavedUrl } from '../lib/imageUrl';
import handler from '../../api/owner-images.mjs';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const BASE = 'https://p.supabase.co/storage/v1/object/public/entry-images/';
const md5 = (b) => createHash('md5').update(b).digest('hex');

function world() {
  const supa = new Map([[`${A}/1.png`, 'one'], [`${A}/2.png`, 'two'], [`${B}/1.png`, 'theirs']].map(([k, v]) => [k, Buffer.from(v)]));
  const stored = new Map();
  const storage = {
    list: async (folder) => ({ data: folder
      ? [...supa].filter(([k]) => k.startsWith(`${folder}/`)).map(([k, b]) => ({ id: k, name: k.split('/')[1], metadata: { eTag: `"${md5(b)}"`, size: b.length, mimetype: 'image/png' } }))
      : [{ id: null, name: A }, { id: null, name: B }] }),
    upload: jest.fn(async (p, b, { upsert }) => { if (supa.has(p) && !upsert) return { error: { message: 'The resource already exists' } }; supa.set(p, b); return {}; }),
    download: jest.fn(async (p) => ({ data: { arrayBuffer: async () => supa.get(p) } })),
  };
  const r2 = {
    list: async () => new Map([...stored].map(([k, b]) => [k, { etag: md5(b), size: b.length }])),
    head: async (k) => (await r2.list()).get(k) || null,
    read: async (k) => ({ bytes: stored.get(k), type: 'image/png' }),
    getUrl: async (k) => `https://r2/${k}?sig`,
    putIfAbsent: jest.fn(async (k, b) => { if (stored.has(k)) return 'exists'; stored.set(k, b); return 'stored'; }),
  };
  return { supa, stored, storage, r2 };
}

test('copies each file to the same path, then has nothing left to do', async () => {
  const w = world();
  expect(await copyBatch(w)).toMatchObject({ total: 3, done: 3, copied: 3, finished: true, conflicts: [], problems: [] });
  expect(w.stored).toEqual(w.supa);
  expect(await copyBatch(w)).toMatchObject({ copied: 0, done: 3, finished: true });
  expect(w.storage.download).toHaveBeenCalledTimes(3);
  expect(await verifyBatch({ ...w, ownerId: A })).toMatchObject({ checked: 3, matched: { yours: 2, others: 1 }, missing: [], different: [], next: null });
});

test('a different file at the same path stops everything and is not overwritten', async () => {
  const w = world();
  w.stored.set(`${A}/2.png`, Buffer.from('TWO'));
  expect(await copyBatch(w)).toMatchObject({ copied: 0, finished: false, conflicts: [`${A}/2.png`] });
  expect(w.r2.putIfAbsent).not.toHaveBeenCalled();
  expect(await verifyBatch({ ...w, ownerId: A })).toMatchObject({ different: [`${A}/2.png`], missing: [`${A}/1.png`, `${B}/1.png`] });
});

test('bytes that don’t match Supabase’s checksum are never stored', async () => {
  const w = world();
  w.storage.download.mockImplementation(async (p) => ({ data: { arrayBuffer: async () => (p === `${A}/1.png` ? Buffer.from('onX') : w.supa.get(p)) } }));
  const r = await copyBatch(w);
  expect(r.problems.map(p => p.path)).toEqual([`${A}/1.png`]);
  expect(w.stored.has(`${A}/1.png`)).toBe(false);
});

test('gives up when nothing gets through, instead of downloading everything', async () => {
  const w = world();
  for (let i = 0; i < 50; i++) w.supa.set(`${A}/x${i}.png`, Buffer.from(`x${i}`));
  w.r2.putIfAbsent.mockRejectedValue(new Error('refused'));
  const r = await copyBatch(w);
  expect(r).toMatchObject({ copied: 0, halted: true, finished: false });
  expect(w.storage.download.mock.calls.length).toBeLessThan(10);
});

test('the R2 path comes only from the saved address', () => {
  expect(pathFromSavedUrl(`${BASE}${A}/1_a.b.png`, 'https://p.supabase.co/')).toBe(`${A}/1_a.b.png`);
  for (const bad of [`https://evil.co/storage/v1/object/public/entry-images/${A}/1.png`, `${BASE}${A}/../${B}/1.png`, `${BASE}${A}/1.png?x`,
    `${BASE}${A}/%2e%2e`, `${BASE}${A}/x/1.png`, `${BASE}1.png`, '', null]) expect(pathFromSavedUrl(bad, 'https://p.supabase.co')).toBe(null);
});

test('the side-by-side sample never shows an image from another folder', async () => {
  const w = world();
  await copyBatch(w);
  const eq = jest.fn(() => ({ order: () => ({ range: async () => ({ data: [{ id: 'e', images: [`${BASE}${A}/1.png`, `${BASE}${B}/1.png`] }, { id: 'none', images: [] }] }) }) }));
  const out = await sampleEntries({ ...w, db: { from: () => ({ select: () => ({ eq }) }) }, userId: A, supabaseUrl: 'https://p.supabase.co' });
  expect(eq).toHaveBeenCalledWith('user_id', A);
  expect(out).toHaveLength(1);
  expect(out[0].images).toEqual([{ path: `${A}/1.png`, supabaseUrl: `${BASE}${A}/1.png`, r2Url: `https://r2/${A}/1.png?sig`, status: 'same' }, { path: null, status: 'unknown address' }]);
});

test('only the owner gets in, and nobody does when the setting is missing', async () => {
  const call = async (id) => {
    createClient.mockReturnValue({ auth: { getUser: async () => ({ data: { user: { id } }, error: null }) } });
    const res = { setHeader() {}, status: jest.fn().mockReturnThis(), json: jest.fn() };
    await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { action: 'open', userId: A } }, res);
    return res.status.mock.calls[0][0];
  };
  delete process.env.OWNER_USER_ID;
  expect(await call(A)).toBe(403);
  process.env.OWNER_USER_ID = A;
  expect(await call(B)).toBe(403);
  expect(await call(A)).toBe(200);
  delete process.env.OWNER_USER_ID;
});

test('the backup adds R2-only images to Supabase, and touches nothing else', async () => {
  const w = world();
  w.stored.set(`${A}/2.png`, Buffer.from('different'));
  w.stored.set(`${A}/new.png`, Buffer.from('new'));
  w.stored.set(`${A}/deck/hash`, Buffer.from('deck media'));
  const before = new Map(w.supa);
  expect(await backupBatch(w)).toEqual({ copied: 1, left: 0, problems: [], full: false });
  expect(w.supa).toEqual(new Map([...before, [`${A}/new.png`, Buffer.from('new')]]));
  expect(w.storage.upload.mock.calls.map(c => [c[0], c[2].upsert])).toEqual([[`${A}/new.png`, false]]);
  expect(await backupBatch(w)).toMatchObject({ copied: 0, left: 0 });
});

test('the backup stops before Supabase is full, and skips damaged bytes', async () => {
  const w = world();
  w.stored.set(`${A}/new.png`, Buffer.from('new'));
  expect(await backupBatch({ ...w, limit: 14 })).toMatchObject({ copied: 0, left: 1, full: true });
  w.r2.read = async () => ({ bytes: Buffer.from('neX'), type: 'image/png' });
  expect((await backupBatch(w)).problems.map(p => p.path)).toEqual([`${A}/new.png`]);
  expect(w.storage.upload).not.toHaveBeenCalled();
});

test('the nightly run needs the scheduler’s secret', async () => {
  const call = async (authorization) => {
    const res = { setHeader() {}, status: jest.fn().mockReturnThis(), json: jest.fn() };
    await handler({ method: 'GET', headers: { authorization } }, res);
    return res.status.mock.calls[0][0];
  };
  delete process.env.CRON_SECRET;
  expect([await call('Bearer '), await call('Bearer undefined'), await call(undefined)]).toEqual([401, 401, 401]);
  process.env.CRON_SECRET = 'night';
  expect([await call('Bearer nope'), await call('Bearer night')]).toEqual([401, 503]); // 503: let in, no R2 in tests
  delete process.env.CRON_SECRET;
});
