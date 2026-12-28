// Imported deck images: the Worker's owner-only route, and the card loader.
const fs = require('fs');
const path = require('path');
const { TextEncoder } = require('util');

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const KEY = `${ME}/33333333-3333-4333-8333-333333333333/${'a'.repeat(64)}`;

describe('Worker', () => {
  class Res {
    constructor(body, init = {}) { this.body = body; this.status = init.status || 200; this.headers = init.headers || {}; }
    static json(b, i) { return new Res(JSON.stringify(b), i); }
  }
  const src = fs.readFileSync(path.join(__dirname, '../../cloudflare/entry-images-worker.js'), 'utf8').replace('export default', 'return');
  const make = (user, type = 'image/png') => {
    const auth = jest.fn(async () => ({ ok: !!user, json: async () => ({ id: user }) }));
    const get = jest.fn(async () => ({ body: 'bytes', size: 5, httpEtag: 'e', httpMetadata: { contentType: type } }));
    // eslint-disable-next-line no-new-func
    const worker = new Function('Response', 'fetch', src)(Res, auth);
    const call = (p, { method = 'GET', token } = {}) => worker.fetch({ url: `https://w.dev/${p}`, method,
      headers: { get: (k) => (k === 'Authorization' ? token : 'k') } }, { MEDIA: { get, head: get } });
    return { call, auth, get };
  };
  test('sends a deck image to its owner, asking who they are once', async () => {
    const w = make(ME);
    expect((await w.call(KEY, { token: 'Bearer a' })).body).toBe('bytes');
    expect((await w.call(KEY, { token: 'Bearer a' })).status).toBe(200);
    expect(w.auth).toHaveBeenCalledTimes(1);
  });
  test('never to anyone else, or without a session', async () => {
    for (const [w, token] of [[make(OTHER), 'Bearer b'], [make(null), 'Bearer c'], [make(ME), undefined]]) {
      // eslint-disable-next-line no-await-in-loop
      expect((await w.call(KEY, { token })).status).toBe(404);
      expect(w.get).not.toHaveBeenCalled();
    }
  });
  test('images only, and other depths are not served', async () => {
    expect((await make(ME, 'text/html').call(KEY, { token: 'Bearer a' })).status).toBe(404);
    expect((await make(ME).call(`${KEY}/x`, { token: 'Bearer a' })).status).toBe(404);
    expect((await make(ME).call(KEY, { method: 'POST', token: 'Bearer a' })).status).toBe(405);
  });
  test('the browser may ask first; entry images still need no session', async () => {
    expect((await make(ME).call(KEY, { method: 'OPTIONS' })).status).toBe(204);
    const w = make(ME, 'image/jpeg');
    expect((await w.call(`${ME}/1_a.jpg`)).status).toBe(200);
    expect(w.auth).not.toHaveBeenCalled();
  });
});

describe('loadMedia', () => {
  const ROW = { anki_filename: 'a.png', storage_key: KEY, content_type: 'image/png' };
  let store; let loadMedia; let resolveMedia;
  beforeEach(() => {
    jest.resetModules();
    process.env.REACT_APP_IMAGE_BASE_URL = 'https://w.dev';
    store = new Map();
    const cache = { match: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); }, keys: async () => [...store.keys()], delete: async (k) => store.delete(k) };
    window.caches = { open: async () => cache };
    resolveMedia = jest.fn(async (_, names) => Object.fromEntries(names.map(n => [n, `signed:${n}`])));
    jest.doMock('../lib/importedDecks/api', () => ({ MOCK_MODE: false, getNoteAndModel: jest.fn(), resolveMedia }));
    jest.doMock('../lib/supabase', () => ({ supabase: {
      from: () => ({ select: () => ({ eq: () => ({ in: async () => ({ data: [ROW] }) }) }) }),
      auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } } }));
    ({ loadMedia } = require('../lib/importedDecks/cardContent'));
  });
  afterEach(() => { delete process.env.REACT_APP_IMAGE_BASE_URL; delete window.caches; });
  const png = () => { const r = { status: 200, blob: async () => new Blob([new TextEncoder().encode('hi')], { type: 'image/png' }) }; r.clone = () => r; return r; };

  test('downloads an image once, then uses the saved copy', async () => {
    global.fetch = jest.fn(async () => png());
    expect(await loadMedia('d', ['a.png'])).toEqual({ 'a.png': 'data:image/png;base64,aGk=' });
    expect(await loadMedia('d', ['a.png'])).toEqual({ 'a.png': 'data:image/png;base64,aGk=' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(resolveMedia).not.toHaveBeenCalled();
  });
  test('an older Worker or no Worker falls back to the signed link; audio always uses it', async () => {
    global.fetch = jest.fn(async () => ({ status: 404 }));
    expect(await loadMedia('d', ['a.png', 's.mp3'])).toEqual({ 'a.png': 'signed:a.png', 's.mp3': 'signed:s.mp3' });
    global.fetch = jest.fn(async () => { throw new TypeError('blocked'); });
    await loadMedia('d', ['a.png']);
    expect(await loadMedia('d', ['a.png'])).toEqual({ 'a.png': 'signed:a.png' });
    expect(global.fetch).toHaveBeenCalledTimes(1); // not tried again for a minute
    expect(store.size).toBe(0);
  });
  test('when nothing can be reached the image is missing, not an error', async () => {
    global.fetch = jest.fn(async () => { throw new TypeError(); });
    resolveMedia.mockRejectedValue(new Error('offline'));
    expect(await loadMedia('d', ['a.png'])).toEqual({ 'a.png': null });
  });
});
