#!/usr/bin/env node
// scripts/stamp-pwa-assets.js — runs right after `react-scripts build`.
//
// Installed copies of MedBook (desktop/Android "Install app") only pick up a
// new icon when the icon's URL in manifest.json changes: Chrome compares the
// manifest's icon entries, and never re-downloads an entry whose URL is the
// same, even if the file behind it changed. MedBook's icons always lived at
// the same URLs, so installed apps kept the old icon forever.
//
// This stamps every icon URL with a hash of the file's contents
// (icon-192.png → icon-192.png?v=1a2b3c4d5e) in build/manifest.json and
// build/index.html, so any future icon change gets new URLs automatically,
// and stamps the same version into build/sw.js so the service worker updates
// (and drops its old cache) whenever an icon or the manifest changes.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BUILD = path.resolve(__dirname, '..', 'build');
const ICONS = ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
const read = (f) => fs.readFileSync(path.join(BUILD, f));
const write = (f, s) => fs.writeFileSync(path.join(BUILD, f), s);

function main() {
  if (!fs.existsSync(path.join(BUILD, 'index.html'))) {
    console.error('[stamp-pwa-assets] build/index.html not found — run react-scripts build first.');
    process.exit(1);
  }
  const versions = {};
  for (const icon of ICONS) versions[icon] = hash(read(icon));
  const stamp = (url) => {
    const m = /^(\/?)([\w.-]+\.png)$/.exec(url);
    return m && versions[m[2]] ? `${m[1]}${m[2]}?v=${versions[m[2]]}` : url;
  };

  // manifest.json: icon src entries
  const manifest = JSON.parse(read('manifest.json').toString('utf8'));
  manifest.icons = (manifest.icons || []).map(i => ({ ...i, src: stamp(i.src) }));
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  write('manifest.json', manifestText);

  // index.html: <link rel="icon"/"apple-touch-icon">, og:image
  let html = read('index.html').toString('utf8');
  html = html.replace(/((?:href|content)=")(\/(?:icon-192|icon-512|apple-touch-icon)\.png)(")/g,
    (_, pre, url, post) => `${pre}${stamp(url)}${post}`);

  // Where entry images live (src/lib/imageUrl.js). An origin, or '' when unset.
  // The app connects to it early, so the first image doesn't wait for that.
  const origin = (v) => { try { return new URL(/^https?:/.test(v) ? v : `https://${v}`).origin; } catch { return ''; } };
  const imageOrigin = origin((process.env.REACT_APP_IMAGE_BASE_URL || '').trim());
  if (imageOrigin) html = html.replace('</head>', `<link rel="preconnect" href="${imageOrigin}" crossorigin /></head>`);
  write('index.html', html);

  // sw.js: version = icons + manifest, so the worker (and its cache) only
  // changes when these do.
  const assetVersion = hash(Object.values(versions).join(',') + manifestText);
  const sw = read('sw.js').toString('utf8');
  if (!sw.includes('__PWA_ASSET_VERSION__')) {
    console.error('[stamp-pwa-assets] build/sw.js has no __PWA_ASSET_VERSION__ placeholder.');
    process.exit(1);
  }
  write('sw.js', sw.split('__PWA_ASSET_VERSION__').join(assetVersion)
    .replace('__IMAGE_BASE_URL__', imageOrigin)
    .replace('__SUPABASE_URL__', origin((process.env.REACT_APP_SUPABASE_URL || '').trim())));

  console.log(`[stamp-pwa-assets] icons ${JSON.stringify(versions)}; service worker ${assetVersion}`);
}

main();
