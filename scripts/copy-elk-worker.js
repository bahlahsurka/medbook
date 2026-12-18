// Copies elkjs's Web Worker build into public/vendor so diagram layouts
// run off the main thread (components/visualization/elkLayout.js). The
// file name carries the elkjs version, so the service worker's cache-first
// asset cache can never serve an old copy after an upgrade.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const { version } = require('elkjs/package.json');
const src = require.resolve('elkjs/lib/elk-worker.min.js');
const dir = path.join(root, 'public', 'vendor');
fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) if (/^elk-worker-.*\.js$/.test(f)) fs.rmSync(path.join(dir, f));
fs.copyFileSync(src, path.join(dir, `elk-worker-${version}.min.js`));
console.log(`elk worker ${version} copied to public/vendor`);
