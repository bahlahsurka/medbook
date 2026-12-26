// lib/reviewQueueTheme.js
//
// A scoped visual-identity layer for the Review Queue redesign.
// Deliberately NOT added to lib/theme.js's LIGHT/DARK palettes: those are
// consumed by every other screen in the app (Dashboard, Insights, Sidebar,
// DetailView, FlashCards, ...), so changing their color values would
// redesign the whole product, not just this one page. This module is
// additive and import-only-from-ReviewQueue.js, so the blast radius of this
// redesign is exactly one file.
//
// Structural tokens (spacing scale, radius scale, motion timing, font
// SIZE/WEIGHT scale, breakpoints) are still read from lib/theme.js as
// normal — only the COLOR language here is bespoke. Reusing those keeps
// this redesign's rhythm consistent with the rest of the app's existing
// 4px spacing grid and motion curve, per "reuse existing tokens where
// appropriate."
//
// Palette direction:
//   - LIGHT mode now uses lib/theme.js LIGHT's graphite neutrals and blue
//     accent (it used to be a sage / cream / tan palette of its own), so the
//     whole app shares one light palette.
//   - DARK mode is deliberately NOT part of that bespoke identity — per
//     explicit user feedback asking for "the original blue and black best
//     color palette" back, DARK is instead derived directly from lib/
//     theme.js's own DARK export (the same near-black/blue-accent identity
//     every other screen already uses), so Review Queue's dark mode reads
//     as the rest of the app again rather than its own standalone brand.
//     Semantic states (due/fresh/success/warn) are likewise pulled from
//     lib/theme.js's existing danger/ok/warn tokens where one exists, so
//     a rating button here matches the same hue it would anywhere else.

export function getReviewQueueTheme(isDark) {
  return isDark ? DARK : LIGHT;
}

const DARK = {
  // Page / deep background — lib/theme.js DARK.bg, the same near-black
  // every other screen's dark mode sits on.
  page: '#101319',
  // Primary containers (the setup card, the active review card).
  surface: '#191d25',
  surfaceRaised: '#232834',   // the active card itself, one step up
  // Recessed — insets, the track behind a selected-chip fill, the progress
  // bar's own background.
  surfaceSunken: '#0b0d12',
  // Secondary elements (chips, pills) get a quieter fill than primary
  // containers.
  surfaceQuiet: '#151920',

  // Borders — two distinct weights, not one border color reused everywhere.
  border: '#2a303d',          // subtle, for secondary elements
  borderRich: '#3c4456',      // richer, for primary containers

  // Text tiers — lib/theme.js DARK's own text scale.
  text: '#eceff4',
  text2: '#c0c7d2',
  text3: '#99a2b0',
  text4: '#717b8b',

  // Brand / selected state — lib/theme.js DARK's own blue accent.
  accent: '#3570e6',
  accentText: '#8fb5fa',
  accentStrong: '#8fb5fa',    // lighter blue — hover/active text-on-accent
  accentDeep: '#1d4ed8',      // deep blue — small singular accents only
                               // (e.g. a hover shadow tint) — NOT a chip fill
  accentBg: 'rgba(75,130,240,0.16)',
  accentBorder: 'rgba(75,130,240,0.4)',

  // Semantic states — matching lib/theme.js DARK's own danger/ok/warn hues,
  // plus a sky-blue "fresh" that stays in the blue family while reading
  // distinct from the main accent.
  due: '#f0837c',             // lib/theme.js DARK.danger
  dueBg: 'rgba(220,38,38,0.14)',
  dueBorder: 'rgba(220,38,38,0.38)',

  fresh: '#38bdf8',
  freshBg: 'rgba(56,189,248,0.14)',
  freshBorder: 'rgba(56,189,248,0.36)',

  success: '#63c990',         // lib/theme.js DARK.ok
  successBg: 'rgba(22,163,74,0.14)',
  successBorder: 'rgba(22,163,74,0.38)',

  warn: '#dfb458',            // lib/theme.js DARK.warn
  warnBg: 'rgba(217,119,6,0.14)',
  warnBorder: 'rgba(217,119,6,0.4)',

  // Shadows — neutral black, matching lib/theme.js DARK's own shadow tokens.
  shadow: 'rgba(0,0,0,.5)',
  shadowRich: 'rgba(0,0,0,.6)',
};

const LIGHT = {
  // lib/theme.js LIGHT's own graphite neutrals and blue accent, so the
  // Review Queue reads as the rest of the app in light mode too.
  page: '#e8eaed',
  surface: '#f7f8fa',
  surfaceRaised: '#ffffff',
  surfaceSunken: '#e4e7eb',
  surfaceQuiet: '#eef0f3',

  border: '#d8dbe0',
  borderRich: '#c3c7ce',

  text: '#111827',
  text2: '#374151',
  text3: '#6b7280',
  text4: '#9ca3af',

  accent: '#2563eb',
  accentText: '#2563eb',
  accentStrong: '#1d4ed8',
  accentDeep: '#bfdbfe',      // small singular accents only — NOT a chip fill
  accentBg: 'rgba(37,99,235,0.08)',
  accentBorder: 'rgba(37,99,235,0.3)',

  // Semantic states, toned for a light page (text-contrast shades of
  // lib/theme.js LIGHT's danger/ok/warn).
  due: '#c2410c',
  dueBg: 'rgba(194,65,12,0.07)',
  dueBorder: 'rgba(194,65,12,0.26)',

  fresh: '#0369a1',
  freshBg: 'rgba(3,105,161,0.07)',
  freshBorder: 'rgba(3,105,161,0.26)',

  success: '#15803d',
  successBg: 'rgba(21,128,61,0.08)',
  successBorder: 'rgba(21,128,61,0.26)',

  warn: '#b45309',
  warnBg: 'rgba(180,83,9,0.08)',
  warnBorder: 'rgba(180,83,9,0.26)',

  shadow: 'rgba(0,0,0,0.06)',
  shadowRich: 'rgba(0,0,0,0.14)',
};
