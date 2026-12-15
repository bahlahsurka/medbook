#!/usr/bin/env node
// scripts/prerender-landing.js — runs after `react-scripts build`.
//
// The landing page is client-rendered, so a crawler that doesn't run JS saw an
// empty <div id="root">. This renders the real LandingPage component to HTML
// with react-dom/server (no browser needed, so it also runs on Vercel) and
// writes:
//   build/index.html  served for "/": landing HTML + SEO tags + JSON-LD
//   build/app.html    served for every other route: the plain shell + noindex
//   build/robots.txt, build/sitemap.xml
// With JS on, the static copy stays hidden (html.mb-js) and React replaces it
// exactly as before, so visitors see no change; it exists for crawlers and
// link previews. Name and domain come from src/lib/site.js.
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const SRC = path.join(ROOT, 'src');

// --- load src/ (JSX + ESM) in Node: Babel with CRA's own preset ------------
process.env.BABEL_ENV = 'test';           // CRA preset: CommonJS + current Node
process.env.NODE_ENV = 'test';            // matches BABEL_ENV (dev JSX runtime); render-only
const babel = require('@babel/core');
const origJs = Module._extensions['.js'];
Module._extensions['.js'] = function (mod, file) {
  if (!file.startsWith(SRC)) return origJs(mod, file);
  const { code } = babel.transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file, babelrc: false, configFile: false, presets: [[require.resolve('babel-preset-react-app'), { runtime: 'automatic' }]],
  });
  mod._compile(code, file);
};
for (const ext of ['.css', '.png', '.jpg', '.jpeg', '.svg', '.webp']) Module._extensions[ext] = () => {};

// --- a minimal browser for module-level code (jsdom ships with CRA's Jest) --
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://localhost/' });
const g = global;
for (const k of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'Element', 'Node', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  if (dom.window[k] !== undefined && g[k] === undefined) {
    try { g[k] = typeof dom.window[k] === 'function' && /^[a-z]/.test(k) ? dom.window[k].bind(dom.window) : dom.window[k]; } catch { /* read-only global */ }
  }
}
g.window.matchMedia = g.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
if (!g.requestAnimationFrame) g.requestAnimationFrame = (cb) => setTimeout(cb, 0);
if (!g.cancelAnimationFrame) g.cancelAnimationFrame = (id) => clearTimeout(id);

const React = require('react');
React.useLayoutEffect = React.useEffect; // server render: skip the no-op layout-effect warning
const { renderToStaticMarkup } = require('react-dom/server');
const { ThemeProvider } = require(path.join(SRC, 'lib/theme.js'));
const site = require(path.join(SRC, 'lib/site.js'));
const LandingPage = require(path.join(SRC, 'components/LandingPage.js')).default;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function main() {
  const shell = fs.readFileSync(path.join(BUILD, 'index.html'), 'utf8');
  if (!shell.includes('<div id="root"></div>')) throw new Error('build/index.html has no empty #root to fill');

  // Shared: name/description tags come from site.js (replacing the template's).
  const withSiteMeta = (html) => html
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(site.SITE_TITLE)}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(site.SITE_DESCRIPTION)}" />`)
    .replace(/<meta name="apple-mobile-web-app-title"[^>]*>/, `<meta name="apple-mobile-web-app-title" content="${esc(site.APP_NAME)}" />`)
    .replace(/\s*<meta (?:property="og:|name="twitter:)[^>]*>/g, '');

  // app.html — every signed-in / private route.
  const app = withSiteMeta(shell).replace('</head>', '  <meta name="robots" content="noindex, nofollow" />\n  </head>');
  fs.writeFileSync(path.join(BUILD, 'app.html'), app);

  // index.html — the landing page, pre-rendered.
  const body = renderToStaticMarkup(
    React.createElement(ThemeProvider, null, React.createElement(LandingPage, { onGetStarted: () => {} })));
  if (body.length < 2000) throw new Error(`landing prerender looks empty (${body.length} chars)`);
  const url = `${site.SITE_URL}/`;
  const image = `${site.SITE_URL}/icon-512.png`;
  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'WebSite', name: site.APP_NAME, url, description: site.SITE_DESCRIPTION },
    { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: site.APP_NAME, url, description: site.SITE_DESCRIPTION,
      applicationCategory: 'EducationalApplication', operatingSystem: 'Web, Android, iOS, Windows, macOS',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, image },
  ];
  const head = [
    `<link rel="canonical" href="${url}" />`,
    `<meta name="robots" content="index, follow" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(site.APP_NAME)}" />`,
    `<meta property="og:title" content="${esc(site.SITE_TITLE)}" />`,
    `<meta property="og:description" content="${esc(site.SITE_DESCRIPTION)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${esc(site.SITE_TITLE)}" />`,
    `<meta name="twitter:description" content="${esc(site.SITE_DESCRIPTION)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
    // JS visitors never see the static copy: React replaces it as before.
    `<script>document.documentElement.classList.add('mb-js')</script>`,
    `<style>html.mb-js #mb-prerender{visibility:hidden}</style>`,
  ].join('\n    ');
  const landing = withSiteMeta(shell)
    .replace('</head>', `    ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root"><div id="mb-prerender">${body}</div></div>`);
  fs.writeFileSync(path.join(BUILD, 'index.html'), landing);

  fs.writeFileSync(path.join(BUILD, 'robots.txt'), [
    'User-agent: *',
    'Allow: /$',
    ...['/app', '/dashboard', '/search', '/review', '/insights', '/systems', '/system/', '/entry/', '/flashcards', '/s/', '/api/']
      .map(p => `Disallow: ${p}`),
    '', `Sitemap: ${site.SITE_URL}/sitemap.xml`, '',
  ].join('\n'));
  fs.writeFileSync(path.join(BUILD, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${url}</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>\n</urlset>\n`);

  console.log(`[prerender-landing] index.html landing ${Math.round(body.length / 1024)} kB; app.html (noindex), robots.txt, sitemap.xml`);
}

// exit explicitly: GSAP's ticker would otherwise keep Node alive.
try { main(); process.exit(0); } catch (e) { console.error('[prerender-landing] FAILED:', e.stack || e); process.exit(1); }
