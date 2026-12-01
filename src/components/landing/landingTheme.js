// components/landing/landingTheme.js
//
// The landing page's palette, derived from the app's own theme tokens
// (useTheme) so it follows light/dark exactly like every other screen.
// Light mode is the approved design's clean white page with one soft grey
// band; dark mode reuses the app's own dark surfaces.
import { useEffect } from 'react';

export const DISPLAY_FONT = "'Inter Tight', Inter, sans-serif";
export const HAND_FONT = "Caveat, 'Bradley Hand', cursive";

export function landingPalette(t, isDark) {
  if (isDark) {
    return {
      page: t.appBg, band: t.surface, card: t.surface, cardAlt: t.surface2,
      ink: t.text, body: t.text2, muted: t.text3, faint: t.text4,
      line: t.border, lineSoft: t.border, chip: t.surface2, chipLine: t.border,
      accent: t.accent, accentSoft: `${t.accent}2e`,
      shadow: '0 2px 4px rgba(0,0,0,.3), 0 30px 60px rgba(0,0,0,.45)',
      shadowSm: '0 1px 2px rgba(0,0,0,.3), 0 12px 28px rgba(0,0,0,.35)',
    };
  }
  return {
    page: '#FFFFFF', band: '#F4F5F7', card: '#FFFFFF', cardAlt: '#FAFBFC',
    ink: '#111318', body: '#2B3140', muted: '#4A505E', faint: '#5A6070',
    line: '#E6E8EC', lineSoft: '#EEF0F3', chip: '#F4F5F7', chipLine: '#E6E8EC',
    accent: t.accent, accentSoft: `${t.accent}1a`,
    shadow: '0 2px 4px rgba(17,19,24,.04), 0 30px 60px rgba(17,19,24,.10)',
    shadowSm: '0 1px 2px rgba(17,19,24,.06), 0 12px 28px rgba(17,19,24,.08)',
  };
}

// The display and handwriting faces are only needed here, so they load when
// the landing page mounts instead of on every screen of the app.
export function useLandingFonts() {
  useEffect(() => {
    const id = 'mb-landing-fonts';
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Inter+Tight:wght@600;700;800&family=Caveat:wght@500;700&display=swap';
    document.head.appendChild(link);
  }, []);
}

// A highlighter mark that can be "drawn" across its words: the colour is a
// background image whose width animates from 0 to 100% (see the landing
// motion code). At rest (and with reduced motion) it is fully drawn.
export function markStyle(bg, color, { pad = '0 2px', radius = 3 } = {}) {
  return {
    backgroundImage: `linear-gradient(${bg}, ${bg})`, backgroundRepeat: 'no-repeat',
    backgroundSize: '100% 100%', backgroundPosition: '0 0',
    color, borderRadius: radius, padding: pad,
    boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone',
  };
}
