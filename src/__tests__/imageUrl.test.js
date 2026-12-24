// Which address an entry image is loaded from: always worked out from its own
// saved address, with one try at Supabase if R2 fails.
const A = '11111111-1111-4111-8111-111111111111';
const SUPA = 'https://p.supabase.co', R2 = 'https://img.example.workers.dev';
const saved = (p) => `${SUPA}/storage/v1/object/public/entry-images/${p}`;

let I;
const load = (base) => {
  jest.resetModules();
  process.env.REACT_APP_SUPABASE_URL = SUPA;
  if (base === undefined) delete process.env.REACT_APP_IMAGE_BASE_URL; else process.env.REACT_APP_IMAGE_BASE_URL = base;
  I = require('../lib/imageUrl');
};
afterAll(() => { delete process.env.REACT_APP_IMAGE_BASE_URL; });

test('a saved address becomes the R2 address with the same path', () => {
  load(`${R2}/`);
  expect(I.imageSrc(saved(`${A}/1_a.png`))).toBe(`${R2}/${A}/1_a.png`);
  expect(I.imageSrc(`${R2}/${A}/new.png`)).toBe(`${R2}/${A}/new.png`);
  load('img.example.workers.dev'); // typed without https://
  expect(I.imageSrc(saved(`${A}/1_a.png`))).toBe(`${R2}/${A}/1_a.png`);
});

test('anything that isn’t one of our images is left alone', () => {
  load(R2);
  for (const u of ['data:image/png;base64,AA', 'blob:x', 'https://evil.example/a.png', saved(`${A}/../b/1.png`), saved(`${A}/x/1.png`),
    `${SUPA}/storage/v1/object/public/other/${A}/1.png`, '', undefined]) expect(I.imageSrc(u)).toBe(u);
});

test('without the setting everything loads from its saved address', () => {
  load(undefined);
  expect(I.imageSrc(saved(`${A}/1.png`))).toBe(saved(`${A}/1.png`));
  expect(I.fallbackFor(`${R2}/${A}/1.png`)).toBe(null);
});

test('an R2 failure falls back to that image’s own Supabase address, once', () => {
  load(R2);
  document.body.innerHTML = '';
  const stop = require('../lib/brokenImages').installBrokenImageFallback(document);
  const img = document.body.appendChild(document.createElement('img'));
  img.src = I.imageSrc(saved(`${A}/1.png`));
  img.dispatchEvent(new Event('error'));
  expect(img.src).toBe(saved(`${A}/1.png`));
  expect(I.imageSrc(saved(`${A}/1.png`))).toBe(saved(`${A}/1.png`)); // stays there until a reload
  expect(I.imageSrc(saved(`${A}/2.png`))).toBe(`${R2}/${A}/2.png`);   // others are unaffected
  img.dispatchEvent(new Event('error'));
  expect(img.src).toMatch(/^data:image\/svg/);                        // then the placeholder, no loop
  const fresh = document.body.appendChild(document.createElement('img'));
  fresh.src = `${R2}/${A}/new.png`;                                   // saved in R2 only: nothing to fall back to
  fresh.dispatchEvent(new Event('error'));
  expect(fresh.src).toMatch(/^data:image\/svg/);
  stop();
});
