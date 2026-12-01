// Installed apps only pick up a new icon when its URL in the manifest
// changes, so the build stamps icon URLs with a hash of the file's contents.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(REPO, 'scripts', 'stamp-pwa-assets.js');

function fakeBuild(iconBytes = 'icon-v1') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.copyFileSync(SCRIPT, path.join(dir, 'scripts', 'stamp-pwa-assets.js'));
  const build = path.join(dir, 'build');
  fs.mkdirSync(build);
  fs.copyFileSync(path.join(REPO, 'public', 'manifest.json'), path.join(build, 'manifest.json'));
  fs.copyFileSync(path.join(REPO, 'public', 'sw.js'), path.join(build, 'sw.js'));
  fs.copyFileSync(path.join(REPO, 'public', 'index.html'), path.join(build, 'index.html'));
  for (const f of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) fs.writeFileSync(path.join(build, f), `${iconBytes}-${f}`);
  return { dir, build };
}
const run = (dir) => execFileSync('node', [path.join(dir, 'scripts', 'stamp-pwa-assets.js')], { encoding: 'utf8' });
const read = (build, f) => fs.readFileSync(path.join(build, f), 'utf8');

test('manifest, index.html and sw.js are stamped; a changed icon gets a new URL', () => {
  const a = fakeBuild('icon-v1');
  run(a.dir);
  const m1 = JSON.parse(read(a.build, 'manifest.json'));
  expect(m1.id).toBe('/');
  expect(m1.icons.map(i => i.purpose)).toEqual(['any', 'any', 'maskable', 'maskable']);
  for (const i of m1.icons) expect(i.src).toMatch(/^icon-(192|512)\.png\?v=[0-9a-f]{10}$/);
  const html = read(a.build, 'index.html');
  expect(html).toMatch(/rel="apple-touch-icon" href="\/apple-touch-icon\.png\?v=[0-9a-f]{10}"/);
  expect(html).toMatch(/rel="icon"[^>]*href="\/icon-192\.png\?v=[0-9a-f]{10}"/);
  const sw1 = read(a.build, 'sw.js');
  expect(sw1).not.toContain('__PWA_ASSET_VERSION__');
  expect(sw1).toMatch(/const CACHE = 'medbook-[0-9a-f]{10}';/);

  const b = fakeBuild('icon-v2');                          // a new icon
  run(b.dir);
  const m2 = JSON.parse(read(b.build, 'manifest.json'));
  expect(m2.icons[0].src).not.toBe(m1.icons[0].src);     // → Chrome sees a changed icon entry
  expect(read(b.build, 'sw.js')).not.toBe(sw1);          // → the service worker updates too

  const c = fakeBuild('icon-v1');                          // same icon, new deploy
  run(c.dir);
  expect(read(c.build, 'manifest.json')).toBe(read(a.build, 'manifest.json'));
  expect(read(c.build, 'sw.js')).toBe(sw1);              // no needless "new version" prompt
});

test('the service worker never serves the manifest or icons from its cache', () => {
  const sw = fs.readFileSync(path.join(REPO, 'public', 'sw.js'), 'utf8');
  expect(sw).not.toMatch(/SHELL = \[[^\]]*(manifest\.json|icon-)/);
  // load the worker with a fake `self` and check which requests it leaves alone
  const listeners = {};
  const self = { addEventListener: (t, fn) => { listeners[t] = fn; }, location: { origin: 'https://medbook.app' } };
  // eslint-disable-next-line no-new-func
  new Function('self', 'caches', 'fetch', sw)(self, { match: () => Promise.resolve(null), open: () => Promise.resolve({ put() {} }) }, () => Promise.resolve({}));
  const handled = (url) => {
    let responded = false;
    listeners.fetch({ request: { method: 'GET', url, mode: 'no-cors' }, respondWith: () => { responded = true; } });
    return responded;
  };
  expect(handled('https://medbook.app/manifest.json')).toBe(false);
  expect(handled('https://medbook.app/icon-192.png?v=abc')).toBe(false);
  expect(handled('https://medbook.app/apple-touch-icon.png?v=abc')).toBe(false);
  expect(handled('https://medbook.app/static/js/main.123.js')).toBe(true);
});
