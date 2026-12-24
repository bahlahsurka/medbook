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

let r2, rows, systems, queried, remove;
const call = async (body, user = { id: A }) => {
  queried = [];
  createClient.mockReturnValue({
    auth: { getUser: async () => ({ data: { user }, error: user ? null : { message: 'x' } }) },
    storage: { from: () => ({ remove, upload: () => { throw new Error('nothing is uploaded to Supabase'); } }) },
    from: (t) => ({ select: () => ({ eq: (c, id) => { queried.push([t, c, id]); return t === 'entries' ? { order: () => ({ range: async () => ({ data: rows }) }) } : Promise.resolve({ data: systems }); } }) }),
  });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body }, res);
  return [res.status.mock.calls[0][0], res.json.mock.calls[0][0]];
};
beforeEach(() => {
  process.env.REACT_APP_SUPABASE_URL = SUPA; process.env.REACT_APP_IMAGE_BASE_URL = R2;
  rows = []; systems = []; remove = jest.fn(async () => ({ error: null }));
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

test('deletes only the caller’s own images that nothing else shows', async () => {
  rows = [{ id: 'other', images: [saved(`${A}/shared.png`)] }];
  systems = [{ systems: [{ name: 'X', coverImage: `${R2}/${A}/cover.png` }] }];
  const [status, out] = await call({ action: 'delete', urls: [saved(`${A}/gone.png`), `${R2}/${A}/new.png`, saved(`${A}/shared.png`), `${R2}/${A}/cover.png`,
    saved(`${B}/theirs.png`), `${R2}/${B}/theirs.png`, saved(`${A}/../${B}/theirs.png`), 'https://evil.example/x.png', 7] });
  expect([status, out]).toEqual([200, { removed: [`${A}/gone.png`, `${A}/new.png`] }]);
  expect(r2.delete.mock.calls).toEqual([[[`${A}/gone.png`, `${A}/new.png`]]]);
  expect(remove.mock.calls).toEqual([[[`${A}/gone.png`, `${A}/new.png`]]]);
  expect(queried).toEqual([['entries', 'user_id', A], ['user_systems', 'user_id', A]]);
  r2.delete.mockClear(); remove.mockClear();
  await call({ action: 'delete', urls: [saved(`${B}/theirs.png`)] });
  expect(r2.delete).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});
