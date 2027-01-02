// api/entry-image-upload.mjs with R2 turned on: saving and deleting only ever
// touch the signed-in user's own folder.
import { createClient } from '@supabase/supabase-js';
import { r2FromEnv } from '../lib/media/MediaService';
import handler from '../../api/entry-image-upload.mjs';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
jest.mock('../lib/media/MediaService', () => ({ r2FromEnv: jest.fn() }));

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const SUPA = 'https://p.supabase.co', R2 = 'https://img.example.workers.dev';
const saved = (p) => `${SUPA}/storage/v1/object/public/entry-images/${p}`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('pixels')]);

let r2, remove;
const call = async (body, user = { id: A }) => {
  createClient.mockReturnValue({
    auth: { getUser: async () => ({ data: { user }, error: user ? null : { message: 'x' } }) },
    storage: { from: () => ({ remove, upload: () => { throw new Error('nothing is uploaded to Supabase'); } }) },
  });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body }, res);
  return [res.status.mock.calls[0][0], res.json.mock.calls[0][0]];
};
beforeEach(() => {
  process.env.REACT_APP_SUPABASE_URL = SUPA; process.env.REACT_APP_IMAGE_BASE_URL = R2;
  remove = jest.fn(async () => ({ error: null }));
  r2 = { putIfAbsent: jest.fn(async () => 'stored'), delete: jest.fn(async () => {}) };
  r2FromEnv.mockReturnValue(r2);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { delete process.env.REACT_APP_IMAGE_BASE_URL; console.error.mockRestore(); }); // eslint-disable-line no-console

test('the folder comes from the session and the name from the server, whatever is sent', async () => {
  const send = () => call({ data: PNG.toString('base64'), path: `${B}/1_theirs.png`, userId: B, user_id: B });
  const [status, { publicUrl }] = await send();
  expect(status).toBe(200);
  expect(publicUrl).toMatch(new RegExp(`^${R2}/${A}/\\d+_[0-9a-f]{32}\\.png$`));
  const [key, bytes, opts] = r2.putIfAbsent.mock.calls[0];
  expect(publicUrl).toBe(`${R2}/${key}`);
  expect(bytes).toEqual(PNG);
  expect(opts).toMatchObject({ type: 'image/png', cacheControl: 'public, max-age=31536000, immutable' });
  expect((await send())[1].publicUrl).not.toBe(publicUrl);
});

test('refuses what isn’t really an image, too big, or not signed in', async () => {
  expect((await call({ data: Buffer.from('<svg onload=alert(1)>').toString('base64'), contentType: 'image/png' }))[0]).toBe(400);
  expect((await call({}))[0]).toBe(400);
  expect((await call({ data: Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]).toString('base64') }))[0]).toBe(413);
  expect((await call({ data: PNG.toString('base64') }, null))[0]).toBe(401);
  expect(r2.putIfAbsent).not.toHaveBeenCalled();
});

// The trash as the database would keep it: rows, and what is still in use.
const trashDb = ({ due = [], used = [], fail = {} } = {}) => {
  const log = { upsert: [], rowsGone: [], before: null };
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: A } } }) },
    storage: { from: () => ({ remove }) },
    rpc: async (_, { p_paths }) => (fail.used ? { error: { message: 'no function' } } : { data: used.filter(p => p_paths.includes(p)) }),
    from: () => ({
      upsert: async (r, o) => { log.upsert.push([r, o]); return { error: fail.table ? { message: 'no table' } : null }; },
      select: () => ({ eq: () => ({ lt: (_, before) => { log.before = before; return { order: () => ({ limit: async () => ({ data: due.map(path => ({ path })) }) }) }; } }) }),
      delete: () => ({ in: async (_, paths) => { log.rowsGone.push(paths); return {}; } }),
    }),
  };
  return [db, log];
};
const del = async (urls, opts) => {
  const [db, log] = trashDb(opts);
  createClient.mockReturnValue(db);
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { action: 'delete', urls } }, res);
  return [res.status.mock.calls[0][0], res.json.mock.calls[0][0], log];
};

test('deleting only marks the caller’s own images as trash', async () => {
  const [status, out, log] = await del([saved(`${A}/gone.png`), `${R2}/${A}/new.png`, saved(`${B}/theirs.png`), `${R2}/${B}/theirs.png`,
    saved(`${A}/../${B}/theirs.png`), 'https://evil.example/x.png', 7]);
  expect([status, out]).toEqual([200, { trashed: [`${A}/gone.png`, `${A}/new.png`] }]);
  expect(log.upsert[0]).toEqual([[{ path: `${A}/gone.png`, user_id: A }, { path: `${A}/new.png`, user_id: A }], { onConflict: 'path', ignoreDuplicates: true }]);
  expect(r2.delete).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

test('after 30 days only images nothing uses are removed', async () => {
  const [, , log] = await del([saved(`${A}/x.png`)], { due: [`${A}/old.png`, `${A}/shared.png`, `${B}/theirs.png`], used: [`${A}/shared.png`] });
  expect(Math.round((Date.now() - new Date(log.before)) / 86400000)).toBe(30);
  expect(r2.delete.mock.calls).toEqual([[[`${A}/old.png`]]]);
  expect(remove.mock.calls).toEqual([[[`${A}/old.png`]]]);
  expect(log.rowsGone).toEqual([[`${A}/old.png`, `${A}/shared.png`]]);
});

test.each([['the trash table is missing', { table: true }, 502], ['it can’t tell what is in use', { used: true }, 200]])('when %s, every file is kept', async (_, fail, code) => {
  const [status, , log] = await del([saved(`${A}/x.png`)], { due: [`${A}/old.png`], fail });
  expect(status).toBe(code);
  expect(r2.delete).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(log.rowsGone).toEqual([]);
});
