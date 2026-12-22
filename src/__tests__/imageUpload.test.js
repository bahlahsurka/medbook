// Attached images are copied into memory when added and uploaded with a
// retry on dropped connections (lib/imageUpload.js).
const mockUpload = jest.fn();
jest.mock('../lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) }, storage: { from: () => ({
    upload: (...a) => mockUpload(...a),
    getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn.example/${path}` } }),
  }) } },
}));
jest.mock('../lib/imageCompress', () => ({ compressImage: async (f) => f }));

const { snapshotImage, uploadEntryImage, dataUrlToFile } = require('../lib/imageUpload');
const { loadDraftImages, saveDraftImages } = require('../lib/draftImages');
const NO_WAIT = { retryDelays: [0, 0], serverDelays: [0, 0] };
// An attachment as the screens hold it: the image as a data: URL ("abc").
const img = () => ({ preview: 'data:image/png;base64,YWJj', name: 'shot.png', type: 'image/png' });
const readText = (blob) => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsText(blob); });

beforeEach(() => { mockUpload.mockReset(); global.fetch = jest.fn(); });

test('snapshotImage reads the picked file once into a data: URL attachment', async () => {
  const a = await snapshotImage(new File(['abc'], 'shot.png', { type: 'image/png' }));
  expect(a).toEqual({ preview: 'data:image/png;base64,YWJj', name: 'shot.png', type: 'image/png' });
});

test('dataUrlToFile rebuilds the same bytes and type', async () => {
  const f = dataUrlToFile('data:image/png;base64,YWJj', 'shot.png');
  expect(f.type).toBe('image/png');
  expect(f.name).toBe('shot.png');
  expect(await readText(f)).toBe('abc');
});

test('every attempt uploads a freshly built File with the image bytes', async () => {
  mockUpload.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } }).mockResolvedValueOnce({ error: null });
  await uploadEntryImage('u1', img(), NO_WAIT);
  const [first, second] = mockUpload.mock.calls.map(c => c[1]);
  expect(first).not.toBe(second);
  expect(await readText(first)).toBe('abc');
  expect(await readText(second)).toBe('abc');
  expect(mockUpload.mock.calls[0][2]).toEqual({ contentType: 'image/png', cacheControl: '31536000' });
});

test('draft images degrade to a no-op without IndexedDB', async () => {
  await expect(saveDraftImages('Cardiology', [img()])).resolves.toBeUndefined();
  await expect(loadDraftImages('Cardiology')).resolves.toEqual([]);
});

test('a dropped connection is retried, then the public URL is returned', async () => {
  mockUpload.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } }).mockResolvedValueOnce({ error: null });
  const url = await uploadEntryImage('u1', img(), NO_WAIT);
  expect(mockUpload).toHaveBeenCalledTimes(2);
  expect(mockUpload.mock.calls[0][0]).toBe(mockUpload.mock.calls[1][0]);   // same path both times
  expect(url).toMatch(/^https:\/\/cdn\.example\/u1\/\d+_\w+\.png$/);
});

test('a thrown network error is retried too', async () => {
  mockUpload.mockRejectedValueOnce(new TypeError('Load failed')).mockResolvedValueOnce({ error: null });
  await expect(uploadEntryImage('u1', img(), NO_WAIT)).resolves.toMatch(/cdn\.example/);
});

test('if the lost first attempt was stored, the retry counts as success', async () => {
  mockUpload.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } })
    .mockResolvedValueOnce({ error: { message: 'The resource already exists' } });
  await expect(uploadEntryImage('u1', img(), NO_WAIT)).resolves.toMatch(/cdn\.example/);
});

test('a server error is not retried', async () => {
  mockUpload.mockResolvedValue({ error: { message: 'new row violates row-level security policy' } });
  await expect(uploadEntryImage('u1', img(), NO_WAIT)).rejects.toThrow('Image upload failed: new row violates row-level security policy');
  expect(mockUpload).toHaveBeenCalledTimes(1);
});

test('when the direct upload keeps failing, the image goes through the server as base64 JSON', async () => {
  mockUpload.mockResolvedValue({ error: { message: 'Failed to fetch' } });
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ publicUrl: 'https://cdn.example/via-server.png' }) });
  await expect(uploadEntryImage('u1', img(), NO_WAIT)).resolves.toBe('https://cdn.example/via-server.png');
  expect(mockUpload).toHaveBeenCalledTimes(3);
  const [url, init] = global.fetch.mock.calls[0];
  expect(url).toBe('/api/entry-image-upload');
  expect(init.headers.Authorization).toBe('Bearer tok');
  const body = JSON.parse(init.body);
  expect(body).toMatchObject({ contentType: 'image/png', data: 'YWJj', directError: 'Failed to fetch' });
  expect(body.path).toBe(mockUpload.mock.calls[0][0]);   // same path as the direct attempts
});

test('if the server route fails too, the message is clear', async () => {
  mockUpload.mockResolvedValue({ error: { message: 'Failed to fetch' } });
  global.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(uploadEntryImage('u1', img(), NO_WAIT)).rejects.toThrow(/no connection to the server/);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});
