// With R2 on, an image goes straight to the Cloudflare Worker; MedBook's own
// server is only the backup, and Supabase storage is never written to.
const mockRemove = jest.fn(async () => ({}));
jest.mock('../lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
    storage: { from: () => ({ remove: mockRemove, upload: () => { throw new Error('Supabase storage must not be used'); } }) } },
}));
const { storeImage, deleteEntryImages } = require('../lib/imageUpload');

const W = 'https://img.example.workers.dev', A = '11111111-1111-4111-8111-111111111111';
const image = { bytes: new Uint8Array([1, 2, 3]), type: 'image/jpeg', ext: 'jpg' };
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
const FAST = { retryDelays: [0], serverDelays: [0] };
beforeEach(() => { process.env.REACT_APP_IMAGE_BASE_URL = W; global.fetch = jest.fn(); });
afterEach(() => { delete process.env.REACT_APP_IMAGE_BASE_URL; });

test('one request: the raw image to the Worker, with the session', async () => {
  fetch.mockResolvedValue(reply(200, { publicUrl: `${W}/${A}/1.jpg` }));
  expect(await storeImage(A, image, FAST)).toBe(`${W}/${A}/1.jpg`);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, opts] = fetch.mock.calls[0];
  expect(url).toBe(`${W}/`);
  expect(opts.body).toBe(image.bytes);
  expect(opts.headers.Authorization).toBe('Bearer tok');
});

test.each([['unreachable', () => Promise.reject(new TypeError('Failed to fetch'))], ['an older version', async () => reply(405, null)], ['over its limit', async () => reply(429, null)]])(
  'the Worker is %s: saved through the server instead', async (_, worker) => {
    fetch.mockImplementationOnce(worker).mockResolvedValueOnce(reply(200, { publicUrl: `${W}/${A}/2.jpg` }));
    expect(await storeImage(A, image, FAST)).toBe(`${W}/${A}/2.jpg`);
    expect(fetch.mock.calls[1][0]).toBe('/api/entry-image-upload');
  });

test('an image the Worker refuses is not sent again', async () => {
  fetch.mockResolvedValue(reply(413, { error: 'This image is too large' }));
  await expect(storeImage(A, image, FAST)).rejects.toThrow('Image upload failed: This image is too large');
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('deleting carries on if the app is closed', async () => {
  fetch.mockResolvedValue(reply(200, { removed: [`${A}/1.jpg`] }));
  await deleteEntryImages([`${W}/${A}/1.jpg`]);
  expect(fetch.mock.calls[0][1].keepalive).toBe(true);
  expect(mockRemove).toHaveBeenCalledWith([`${A}/1.jpg`]);
});
