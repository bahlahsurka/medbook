// Attached images are copied into memory when added and uploaded with a
// retry on dropped connections (lib/imageUpload.js).
const mockUpload = jest.fn();
jest.mock('../lib/supabase', () => ({
  supabase: { storage: { from: () => ({
    upload: (...a) => mockUpload(...a),
    getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn.example/${path}` } }),
  }) } },
}));
jest.mock('../lib/imageCompress', () => ({ compressImage: async (f) => f }));

const { snapshotImage, uploadEntryImage } = require('../lib/imageUpload');
const NO_WAIT = { retryDelays: [0, 0] };
const img = () => new File(['abc'], 'shot.png', { type: 'image/png' });

beforeEach(() => mockUpload.mockReset());

test('snapshotImage keeps the bytes in a new in-memory File plus a preview', async () => {
  const original = img();
  const { file, preview } = await snapshotImage(original);
  expect(file).not.toBe(original);
  expect(file.name).toBe('shot.png');
  expect(file.type).toBe('image/png');
  expect(file.size).toBe(3);
  expect(preview).toMatch(/^data:image\/png;base64,/);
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

test('three dropped connections end with a clear message', async () => {
  mockUpload.mockResolvedValue({ error: { message: 'Failed to fetch' } });
  await expect(uploadEntryImage('u1', img(), NO_WAIT)).rejects.toThrow(/no connection to the server/);
  expect(mockUpload).toHaveBeenCalledTimes(3);
});
