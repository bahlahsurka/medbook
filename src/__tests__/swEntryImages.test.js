// public/sw.js: entry images are saved on the device and never re-downloaded,
// nothing else on Supabase is touched, and a failure never breaks an image.
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'sw.js'), 'utf8');
const IMG = 'https://p.supabase.co/storage/v1/object/public/entry-images/u1/a.jpg';

const R2 = 'https://img.example.workers.dev';
const BUILT = SRC.replace('__IMAGE_BASE_URL__', R2).replace('__SUPABASE_URL__', 'https://p.supabase.co'); // as the build does

function load(fetchImpl, src = BUILT) {
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async (k) => m.get(k), put: async (k, v) => { m.delete(k); m.set(k, v); },
      keys: async () => [...m.keys()], delete: async (k) => m.delete(k), addAll: async () => {},
    };
  };
  const caches = { open, match: async () => undefined, keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) };
  const on = {};
  const self = { addEventListener: (t, f) => { on[t] = f; }, location: { origin: 'https://medbook.app' }, clients: { claim: async () => {} }, skipWaiting: async () => {} };
  const fetch = jest.fn(fetchImpl);
  // eslint-disable-next-line no-new-func
  new Function('self', 'caches', 'fetch', src)(self, caches, fetch);
  const get = async (url, method = 'GET') => {
    let answer; const waits = [];
    on.fetch({ request: { method, url, mode: 'no-cors' }, respondWith: (p) => { answer = p; }, waitUntil: (p) => waits.push(p) });
    const res = await answer; await Promise.all(waits); return answer && res;
  };
  return { caches, stores, on, fetch, get };
}
const res = (status) => ({ status, clone() { return this; } });

test('downloaded once, then served from the device', async () => {
  const sw = load(async () => res(200));
  await sw.get(IMG); await sw.get(IMG); await sw.get(IMG);
  expect(sw.fetch).toHaveBeenCalledTimes(1);
  expect(sw.fetch).toHaveBeenCalledWith(IMG, { mode: 'cors', credentials: 'omit' });
});

test('the same path in R2 and in Supabase is one saved image; other paths never are', async () => {
  const sw = load(async (url) => ({ ...res(200), from: url, clone() { return this; } }));
  await sw.get(IMG);
  expect((await sw.get(`${R2}/u1/a.jpg`)).from).toBe(IMG);
  expect(sw.fetch).toHaveBeenCalledTimes(1);
  expect((await sw.get(`${R2}/u2/a.jpg`)).from).toBe(`${R2}/u2/a.jpg`);
  expect((await sw.get(`${R2}/u1/b.jpg`)).from).toBe(`${R2}/u1/b.jpg`);
  expect([...sw.stores.get('medbook-entry-images').keys()]).toHaveLength(3);
});

test('with R2 turned off, only Supabase images are handled', async () => {
  const sw = load(async () => res(200), SRC.replace('__IMAGE_BASE_URL__', '').replace('__SUPABASE_URL__', 'https://p.supabase.co'));
  await sw.get(IMG); await sw.get(IMG);
  expect(sw.fetch).toHaveBeenCalledTimes(1);
});

test('only a real 200 is saved', async () => {
  const sw = load(async () => res(404));
  expect((await sw.get(IMG)).status).toBe(404);
  await sw.get(IMG);
  expect(sw.fetch).toHaveBeenCalledTimes(2);
});

test('falls back to the normal request when CORS or the cache fails', async () => {
  const cors = load(async (_, opts) => { if (opts) throw new TypeError('CORS'); return res(0); });
  expect((await cors.get(IMG)).status).toBe(0);
  const noCache = load(async () => res(200));
  noCache.caches.open = async () => { throw new Error('blocked'); };
  expect((await noCache.get(IMG)).status).toBe(200);
  const full = load(async () => res(200));
  const open = full.caches.open;
  full.caches.open = async (n) => ({ ...(await open(n)), put: async () => { throw new Error('QuotaExceededError'); } });
  expect((await full.get(IMG)).status).toBe(200);
});

test('keeps 500, dropping the oldest', async () => {
  const sw = load(async () => res(200));
  for (let i = 0; i < 503; i++) await sw.get(`${IMG}?${i}`);
  const kept = [...sw.stores.get('medbook-entry-images').keys()];
  expect(kept).toHaveLength(500);
  expect(kept[0]).toBe(`${IMG}?3`);
});

test('an app update keeps the images and drops the old app cache', async () => {
  const sw = load(async () => res(200));
  await sw.get(IMG); await sw.caches.open('medbook-old');
  let done; sw.on.activate({ waitUntil: (p) => { done = p; } }); await done;
  expect([...sw.stores.keys()]).toEqual(['medbook-entry-images']);
});

test('never touches data, sign-in, uploads or private files', async () => {
  const sw = load(async () => res(200));
  for (const p of ['/rest/v1/entries', '/auth/v1/user', '/storage/v1/object/list/entry-images', '/storage/v1/object/sign/avatars/u1/a.jpg', '/storage/v1/object/public/other/a.jpg']) {
    expect(await sw.get(`https://p.supabase.co${p}`)).toBeUndefined();
  }
  expect(await sw.get(IMG, 'POST')).toBeUndefined();
  expect(sw.fetch).not.toHaveBeenCalled();
});

test('imported deck images are left to the page, which sends the session', async () => {
  const sw = load(async () => res(200));
  expect(await sw.get(`${R2}/u1/d1/abc`)).toBeUndefined();
  expect(sw.fetch).not.toHaveBeenCalled();
});
