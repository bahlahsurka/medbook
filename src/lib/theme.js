import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { flushSync } from 'react-dom';

const STORAGE_KEY = 'medbook_theme';

// Every colour the app's "chrome" uses is expressed as a token here.
// System accent colours (per-system, difficulty) intentionally stay literal —
// they carry meaning and read fine on either background.
export const LIGHT = {
  name:'light',
  // A deliberately dimmer, greyer light palette — a pure-white surface
  // against near-black text was simply too much contrast/glare for long
  // study sessions. Every neutral below is ~5-10% darker than before; text
  // colours are untouched, so legibility/contrast ratios aren't weakened,
  // only the raw brightness of the large background areas is.
  bg:'#e8eaed',            // app shell
  appBg:'#eef0f3',         // scroll/content area + body
  surface:'#f7f8fa',       // cards, header, sidebar, modals — soft off-white, not pure #fff
  surface2:'#eef0f3',      // insets, subtle inputs, hover
  surface3:'#e4e7eb',      // muted buttons
  border:'#d8dbe0',
  borderStrong:'#c3c7ce',
  text:'#111827',
  text2:'#374151',
  text3:'#6b7280',
  text4:'#9ca3af',
  accent:'#2563eb',
  navActiveBg:'#eff6ff',
  navActiveText:'#2563eb',
  navActiveBorder:'#bfdbfe',
  dangerBg:'#fef2f2',
  dangerBorder:'#fecaca',
  danger:'#dc2626',
  okBg:'#f0fdf4',
  okBorder:'#bbf7d0',
  ok:'#16a34a',
  warnBg:'#fffbeb',
  warnBorder:'#fde68a',
  warn:'#d97706',
  hlBtnBg:'#fef9c3',
  hlBtnBorder:'#fde68a',
  hlBtnText:'#92400e',
  overlay:'rgba(0,0,0,0.4)',
  shadow:'rgba(0,0,0,.06)',
  shadowStrong:'rgba(0,0,0,.18)',
  spinnerTrack:'#e5e7eb',
};

export const DARK = {
  name:'dark',
  bg:'#0d0f13',
  appBg:'#0d0f13',
  surface:'#181b21',
  surface2:'#22262e',
  surface3:'#2a2f38',
  border:'#2c313a',
  borderStrong:'#3a404b',
  text:'#f1f3f5',
  text2:'#c7ccd4',
  text3:'#9aa2ad',
  text4:'#6b7280',
  accent:'#3b82f6',
  navActiveBg:'rgba(59,130,246,0.16)',
  navActiveText:'#60a5fa',
  navActiveBorder:'rgba(59,130,246,0.4)',
  dangerBg:'rgba(220,38,38,0.14)',
  dangerBorder:'rgba(220,38,38,0.38)',
  danger:'#f87171',
  okBg:'rgba(22,163,74,0.14)',
  okBorder:'rgba(22,163,74,0.38)',
  ok:'#4ade80',
  warnBg:'rgba(217,119,6,0.14)',
  warnBorder:'rgba(217,119,6,0.4)',
  warn:'#fbbf24',
  hlBtnBg:'rgba(217,119,6,0.18)',
  hlBtnBorder:'rgba(217,119,6,0.4)',
  hlBtnText:'#fbbf24',
  overlay:'rgba(0,0,0,0.62)',
  shadow:'rgba(0,0,0,.5)',
  shadowStrong:'rgba(0,0,0,.6)',
  spinnerTrack:'#2c313a',
};

// ---------------------------------------------------------------------------
// Design foundation — spacing, radii, type, elevation, motion, z-index.
//
// Colour already had a proper token system (LIGHT/DARK above); everything
// else was ad-hoc numeric literals repeated per-component (12+ distinct
// border-radius values, 8+ bespoke transition strings, z-index picked per
// file with no scale). These tokens are additive only — nothing that
// consumes LIGHT/DARK needs to change, and no visual output changes just by
// this file existing. Components opt in incrementally.
//
// Kept as plain JS objects (not CSS custom properties) to match the existing
// architecture: every component already reads `t` from useTheme() and builds
// inline style objects from it. Introducing a second, parallel CSS-variable
// system alongside that would be more to keep in sync, not less.

// 4px base scale — covers everything from icon gaps to page padding.
export const SPACE = { xs:4, sm:8, md:12, lg:16, xl:20, xl2:24, xl3:32, xl4:40, xl5:48, xl6:64 };

// Corner radii. `circle`/`pill` are the two special-cased shapes (avatars,
// dots, badges) that don't belong on the linear scale.
// Softly rounded throughout (controls are pills — see the global rule in
// public/index.html — and cards/panels use the larger steps here).
export const RADIUS = { sm:12, md:16, lg:20, xl:24, xl2:28, pill:999, circle:'50%' };

// Type scale + weight/line-height ramp. Replaces one-off sizes like 10.5,
// 12.5, 13.5 that crept in from ad hoc tweaks.
// App-wide text scale: every inline font size is emitted as
// calc(Npx * var(--mb-fs, 1)). --mb-fs = a per-screen default (slightly
// larger on laptops, public/index.html) × the user's zoom from the top-bar
// magnifier (lib/uiZoom.js), so one setting resizes the text of every component.
// FONT_PX keeps the raw numbers for the rare place that needs arithmetic.
export const fs = (px) => `calc(${px}px * var(--mb-fs, 1))`;
export const FONT_PX = { micro:10, xs:11, sm:12, base:13, md:14, lg:16, xl:18, xl2:22, xl3:28, display:40 };
export const FONT = {
  size: Object.fromEntries(Object.entries(FONT_PX).map(([k, v]) => [k, fs(v)])),
  weight: { regular:400, medium:500, semibold:600, bold:700 },
  leading: { tight:1.2, normal:1.4, relaxed:1.6 },
};

// Elevation scale. Pair with the theme's own `shadow`/`shadowStrong` colour
// via the `elevation()` helper below so shadows stay theme-aware.
export const ELEVATION = { sm:'0 1px 2px', md:'0 2px 8px', lg:'0 4px 16px', xl:'0 8px 32px' };

export function elevation(t, level = 'md') {
  const tint = (level === 'lg' || level === 'xl') ? t.shadowStrong : t.shadow;
  return `${ELEVATION[level]} ${tint}`;
}

// Motion — per the animation philosophy: subtle, functional, transform/
// opacity-first, 120–250ms. `ease` is a standard "ease-out"-ish curve that
// reads as calm rather than bouncy, matching the "premium, calm" direction.
export const MOTION = {
  fast: '160ms', normal: '300ms', slow: '480ms',
  // Decelerating "out" curve: quick start, long soft settle. Shared with
  // src/styles/motion.css (--mb-out); --mb-spring there adds the overshoot.
  ease: 'cubic-bezier(0.22, 1, 0.36, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
};

// Stacking order, consolidated from what components were already doing
// ad hoc (mobile sidebar scrim at 40, sidebar at 50, dialog overlays
// scattered across 200/300/400, toast/lightbox near 900-1000). Values match
// current call sites so adopting this doesn't change any existing stacking —
// it just gives future components a scale to pick from instead of guessing.
// `fab` (the phone's floating add button) sits below the navigation's scrim
// (sidebar - 2), so an open drawer or Systems Explorer covers and dims it
// like the rest of the page instead of the button floating over the drawer.
export const Z = { mobileScrim:40, fab:45, sidebar:50, dropdown:60, overlay:200, modal:300, modalStack:400, toast:900, lightbox:1000 };

// Responsive breakpoints. Previously a single 768px cutoff did double duty
// for "phone vs. everything else", so a tablet in portrait got the exact
// same layout as a wide desktop monitor. `tablet` marks the range where the
// sidebar is still inline (not an overlay drawer) but can afford to be
// narrower, giving content more room without switching interaction model.
export const BREAKPOINT = { mobile: 768, tablet: 1024 };

const ThemeContext = createContext({ t: LIGHT, theme:'light', toggle:()=>{}, isDark:false });

function readInitial() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {}
  // No explicit choice saved yet (first visit, or storage unavailable) —
  // follow the OS/browser preference rather than hard-defaulting to light.
  // This matters beyond just politeness: it's what makes the public landing
  // page (which reads colours from this same useTheme() hook, same as every
  // authenticated screen) actually follow prefers-color-scheme for a
  // first-time visitor — nobody reaches that page having ever set an
  // in-app preference, so without this fallback it would always render
  // light regardless of the visitor's OS setting.
  try {
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {}
  return 'light';
}

// Keeps the <body> (outside React's root) in sync so there are no white
// gutters behind the app in dark mode.
function applyBodyTheme(pal) {
  try {
    document.body.style.background = pal.appBg;
    document.body.style.color = pal.text;
    if (pal.name === 'dark') document.body.classList.add('medbook-dark');
    else document.body.classList.remove('medbook-dark');
  } catch {}
}

// ── Animated theme switch ────────────────────────────────────────────────
export const THEME_SWITCH_MS = 900;

function reducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

// Where the reveal starts: the centre of the control that was pressed (so
// keyboard activation works too), else the pointer, else the screen centre.
function themeSwitchOrigin(evt) {
  try {
    const el = evt && evt.currentTarget;
    if (el && el.getBoundingClientRect) {
      const r = el.getBoundingClientRect();
      if (r.width || r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    if (evt && typeof evt.clientX === 'number' && (evt.clientX || evt.clientY)) return { x: evt.clientX, y: evt.clientY };
  } catch {}
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

let fadeTimer = 0;
function animateThemeSwitch(flip, { x, y }) {
  if (typeof document === 'undefined' || reducedMotion()) { flip(); return; }
  const root = document.documentElement;
  if (typeof document.startViewTransition === 'function') {
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.classList.add('mb-theme-vt');
    let vt;
    try {
      vt = document.startViewTransition(() => { flushSync(flip); });
    } catch { root.classList.remove('mb-theme-vt'); flip(); return; }
    vt.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: THEME_SWITCH_MS, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => {});
    vt.finished.finally(() => root.classList.remove('mb-theme-vt'));
    return;
  }
  // Fallback: crossfade every colour.
  root.classList.add('mb-theme-fade');
  clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => root.classList.remove('mb-theme-fade'), THEME_SWITCH_MS + 100);
  flip();
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(readInitial);
  const t = theme === 'dark' ? DARK : LIGHT;

  useEffect(() => {
    applyBodyTheme(t);
  }, [t]);

  // Live-follow the OS/browser preference while the tab stays open, for a
  // visitor who's never made an explicit in-app choice. Without this, a
  // visitor who flips their system theme mid-session sees nothing change
  // until their next full page load — readInitial() only runs once, at
  // mount. This listener re-checks localStorage each time the OS setting
  // fires (rather than trusting a captured "has an explicit choice" flag),
  // so it correctly goes quiet the moment toggle() below writes one.
  useEffect(() => {
    let mql;
    try { mql = window.matchMedia?.('(prefers-color-scheme: dark)'); } catch { return; }
    if (!mql) return;
    const onChange = e => {
      let saved = null;
      try { saved = localStorage.getItem(STORAGE_KEY); } catch {}
      if (saved === 'dark' || saved === 'light') return; // explicit choice wins
      setTheme(e.matches ? 'dark' : 'light');
    };
    try { mql.addEventListener('change', onChange); } catch { mql.addListener?.(onChange); }
    return () => {
      try { mql.removeEventListener('change', onChange); } catch { mql.removeListener?.(onChange); }
    };
  }, []);

  // Only an EXPLICIT toggle gets written to storage — not the initial
  // render's value. readInitial()'s prefers-color-scheme fallback used to
  // get persisted here unconditionally on every mount, which silently
  // baked a visitor's system theme in as if they'd chosen it by hand: the
  // very first time anyone loaded the site under a dark OS, this effect
  // wrote 'dark' to localStorage, and every load after that short-circuited
  // straight to the saved value — so switching the OS/browser back to
  // light later did nothing, because readInitial() never got to its
  // matchMedia check again. Persisting only real toggles means a visitor
  // who's never explicitly chosen a theme keeps following the OS on every
  // fresh load, and an explicit choice (this toggle) is the only thing
  // that ever overrides that going forward.
  //
  // The switch itself is animated: where the browser supports View
  // Transitions, the new theme opens as a circle growing out of the button
  // that was pressed (THEME_SWITCH_MS); elsewhere every colour crossfades
  // over the same time via the .mb-theme-fade class (public/index.html).
  // Reduced-motion users get an instant switch.
  const toggle = useCallback((evt) => {
    const flip = () => setTheme(p => {
      const next = p === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(STORAGE_KEY, next); } catch {}
      applyBodyTheme(next === 'dark' ? DARK : LIGHT);
      return next;
    });
    animateThemeSwitch(flip, themeSwitchOrigin(evt));
  }, []);

  return (
    <ThemeContext.Provider value={{ t, theme, toggle, isDark: theme === 'dark' }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
