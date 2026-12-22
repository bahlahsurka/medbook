// api/entry-image-upload.mjs — the server fallback for entry images.
import { createClient } from '@supabase/supabase-js';
import handler, { validatePath } from '../../api/entry-image-upload.mjs';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));

const upload = jest.fn();
function mockClients({ user = { id: 'u1' } } = {}) {
  createClient.mockImplementation((url, key) => key === 'service-key'
    ? { storage: { from: () => ({ upload, getPublicUrl: (p) => ({ data: { publicUrl: `https://cdn.example/${p}` } }) }) } }
    : { auth: { getUser: async () => ({ data: { user }, error: user ? null : { message: 'bad' } }) } });
}
function call(body, auth = 'Bearer t') {
  const req = { method: 'POST', headers: auth ? { authorization: auth } : {}, body };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  return handler(req, res).then(() => res);
}
const good = { path: 'u1/1_abc.jpg', contentType: 'image/jpeg', data: 'YWJj' };

beforeEach(() => {
  jest.clearAllMocks(); jest.spyOn(console, 'log').mockImplementation(() => {});
  process.env.REACT_APP_SUPABASE_URL = 'https://example.supabase.co';
  process.env.REACT_APP_SUPABASE_ANON_KEY = 'anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  upload.mockResolvedValue({ error: null });
  mockClients();
});

test('validatePath keeps uploads in the caller\'s own folder', () => {
  expect(validatePath('u1/1_abc.jpg', 'u1')).toBe(true);
  expect(validatePath('u2/1_abc.jpg', 'u1')).toBe(false);
  expect(validatePath('u1/../u2/x.jpg', 'u1')).toBe(false);
  expect(validatePath('u1/.hidden', 'u1')).toBe(false);
  expect(validatePath('u1/a/b.jpg', 'u1')).toBe(false);
});

test('needs a signed-in user', async () => {
  expect((await call(good, null)).status).toHaveBeenCalledWith(401);
  mockClients({ user: null });
  expect((await call(good)).status).toHaveBeenCalledWith(401);
});

test('rejects another user\'s folder and non-images', async () => {
  expect((await call({ ...good, path: 'u2/x.jpg' })).status).toHaveBeenCalledWith(400);
  expect((await call({ ...good, contentType: 'image/svg+xml' })).status).toHaveBeenCalledWith(400);
  expect((await call({ ...good, contentType: 'text/html' })).status).toHaveBeenCalledWith(400);
  expect(upload).not.toHaveBeenCalled();
});

test('stores the decoded bytes with the service client and returns the public URL', async () => {
  const res = await call(good);
  expect(upload).toHaveBeenCalledWith('u1/1_abc.jpg', Buffer.from('abc'), { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith({ publicUrl: 'https://cdn.example/u1/1_abc.jpg' });
});

test('an object that already exists (a lost earlier response) counts as success', async () => {
  upload.mockResolvedValue({ error: { message: 'The resource already exists' } });
  expect((await call(good)).status).toHaveBeenCalledWith(200);
});
