// components/landing/InstallShowcase.js
//
// "Use MedBook wherever you study." — how to install MedBook, acted out.
// MedBook is a PWA (public/manifest.json), so these are the browsers' own
// real install flows, never implied as an app-store app:
//   - iPhone & iPad (Safari): Share (under ••• on newer iOS) → Add to Home
//     Screen → Add;
//   - Android (Chrome): menu ⋮ → Install app / Add to home screen → Install;
//   - Mac (Safari 17+): File → Add to Dock… → Add;
//   - Chrome & Edge on a computer: the install icon in the address bar →
//     Install.
// Pick a device (the visitor's own is preselected) and a small device mock
// plays the steps while the step list fills in; click any step to jump to
// it, or pause. It plays only while on screen, pauses on hover, and with
// reduced motion it doesn't auto-play at all (every step is still one click
// away). Where the browser has offered an install (Chrome, Edge, Android),
// a real "Install MedBook" button appears too (lib/installPrompt.js).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTheme } from '../../lib/theme';
import { IconDownload, IconShareIos, IconMoreVertical, IconInstallApp, IconCheck, IconChevronLeft,
  IconPlus } from '../../lib/icons';
import { installState, promptInstall, subscribeInstall } from '../../lib/installPrompt';
import { gsap, ScrollTrigger, useGSAP, MOTION_OK } from './gsap';
import { DISPLAY_FONT, landingPalette } from './landingTheme';

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const PLATFORMS = [
  { key: 'ios', label: 'iPhone & iPad', device: 'phone', steps: [
    'Open MedBook in Safari.',
    'Tap Share (under ••• on newer iPhones).',
    'Tap “Add to Home Screen”, then Add.',
  ], done: 'Open it from your Home Screen, like any other app.' },
  { key: 'android', label: 'Android', device: 'phone', steps: [
    'Open MedBook in Chrome.',
    'Open the menu ⋮.',
    'Tap “Install app” (or “Add to home screen”), then Install.',
  ], done: 'Open it from your home screen, like any other app.' },
  { key: 'mac', label: 'Mac · Safari', device: 'laptop', steps: [
    'Open MedBook in Safari.',
    'Choose File › Add to Dock…',
    'Click Add.',
  ], done: 'Open it from the Dock, like any other app.' },
  { key: 'desktop', label: 'Chrome & Edge', device: 'laptop', steps: [
    'Open MedBook in Chrome or Edge.',
    'Click the install icon at the right of the address bar.',
    'Click Install.',
  ], done: 'It opens in its own window, like any other app.' },
];

// The address shown in the mock browsers is this site's own.
const HOST = (typeof window !== 'undefined' && window.location.host) || 'medbook';

const STEP_MS = 2800;
const DONE_MS = 3400;

export function detectPlatform(nav = typeof navigator !== 'undefined' ? navigator : {}) {
  const ua = nav.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua)) return 'mac';
  return 'desktop';
}

// ── shared bits of the mock screens ────────────────────────────────────────
function AppIcon({ size = 44, radius = 0.23 }) {
  return <img src="/icon-192.png" alt="" width={size} height={size}
    style={{ width: size, height: size, borderRadius: size * radius, display: 'block', flexShrink: 0 }} />;
}

// A tap: a soft ring that pulses over whatever it sits in.
function Tap({ x = '50%', y = '50%', delay = 0 }) {
  return <span className="mb-tap" aria-hidden="true" style={{ left: x, top: y, animationDelay: `${delay}ms` }} />;
}

// The MedBook landing page, in miniature, as it looks inside each browser.
function MiniPage({ P, scale = 1 }) {
  const s = (n) => n * scale;
  return (
    <div style={{ padding: `${s(14)}px ${s(14)}px`, display: 'flex', flexDirection: 'column', gap: s(8) }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: s(6) }}>
        <AppIcon size={s(16)} radius={0.28} />
        <span style={{ fontFamily: DISPLAY_FONT, fontWeight: 800, fontSize: s(10), color: P.ink }}>MedBook</span>
      </div>
      <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 800, fontSize: s(19), lineHeight: 1.02, letterSpacing: '-0.04em',
        color: P.ink, marginTop: s(6) }}>
        Learn medicine.<br /><span style={{ background: '#FDE68A', color: '#713F12', borderRadius: s(4), padding: `0 ${s(2)}px` }}>
        Remember more.</span><br />Study better.
      </div>
      <div style={{ height: s(5), width: '86%', borderRadius: 9, background: P.lineSoft, marginTop: s(4) }} />
      <div style={{ height: s(5), width: '64%', borderRadius: 9, background: P.lineSoft }} />
      <div style={{ alignSelf: 'flex-start', marginTop: s(4), background: P.accent, color: '#fff', borderRadius: s(6),
        fontSize: s(8), fontWeight: 600, padding: `${s(5)}px ${s(9)}px` }}>Get Started</div>
    </div>
  );
}

function Row({ P, children, on, icon }) {
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', fontSize: 10.5,
      color: on ? P.accent : P.body, fontWeight: on ? 600 : 400, background: on ? P.accentSoft : 'transparent', borderRadius: 7 }}>
      <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{children}</span>
      {icon}
      {on && <Tap x="80%" />}
    </div>
  );
}

function HomeScreen({ P, label = 'MedBook' }) {
  const tiles = ['#F59E0B', '#10B981', '#6366F1', '#EF4444', '#0EA5E9', '#A855F7', '#14B8A6'];
  return (
    <div className="mb-scene-in" style={{ position: 'absolute', inset: 0,
      background: `linear-gradient(160deg, ${P.accent}55, #A855F755 55%, #F59E0B44)`, padding: '44px 16px 16px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px 10px', justifyItems: 'center' }}>
        {tiles.map((c, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 40, height: 40, borderRadius: 10, background: c, opacity: 0.85 }} />
            <span style={{ width: 26, height: 4, borderRadius: 9, background: 'rgba(255,255,255,.7)' }} />
          </div>
        ))}
        <div className="mb-pop" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <AppIcon size={40} />
          <span style={{ fontSize: 8.5, fontWeight: 600, color: '#fff', textShadow: '0 1px 2px rgba(0,0,0,.4)' }}>{label}</span>
        </div>
      </div>
      <div style={{ position: 'absolute', left: 10, right: 10, bottom: 12, display: 'flex', justifyContent: 'space-around',
        padding: 9, borderRadius: 22, background: 'rgba(255,255,255,.32)', backdropFilter: 'blur(8px)' }}>
        {['#22C55E', '#3B82F6', '#F97316', '#0EA5E9'].map(c => <span key={c} style={{ width: 36, height: 36, borderRadius: 10, background: c, opacity: 0.85 }} />)}
      </div>
    </div>
  );
}

// ── iPhone (Safari) ────────────────────────────────────────────────────────
function IosScreen({ P, step }) {
  if (step === 3) return <HomeScreen P={P} />;
  return (
    <div style={{ position: 'absolute', inset: 0, background: P.page, display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1, paddingTop: 30, overflow: 'hidden' }}><MiniPage P={P} scale={1.3} /></div>
      {/* Safari's bottom bar: back, the address pill, ••• */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 10px 16px', background: P.cardAlt,
        borderTop: `1px solid ${P.lineSoft}` }}>
        <span style={{ width: 26, height: 26, borderRadius: 999, background: P.chip, display: 'flex', alignItems: 'center',
          justifyContent: 'center', color: P.muted }}><IconChevronLeft size={13} /></span>
        <span style={{ flex: 1, height: 26, borderRadius: 999, background: P.chip, display: 'flex', alignItems: 'center',
          justifyContent: 'center', fontSize: 9.5, color: P.body }}>{HOST}</span>
        <span style={{ position: 'relative', width: 26, height: 26, borderRadius: 999, background: step === 1 ? P.accentSoft : P.chip,
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: step === 1 ? P.accent : P.muted,
          fontSize: 11, fontWeight: 700, letterSpacing: 1 }}>
          •••{step === 1 && <Tap delay={0} />}
        </span>
      </div>
      {step === 1 && (
        <div className="mb-pop-up" style={{ position: 'absolute', right: 10, bottom: 62, width: 150, background: P.card,
          border: `1px solid ${P.line}`, borderRadius: 12, boxShadow: P.shadowSm, padding: 4, animationDelay: '450ms' }}>
          <Row P={P} on icon={<IconShareIos size={12} />}>Share</Row>
          <Row P={P}>Add to Bookmarks</Row>
          <Row P={P}>Find on Page</Row>
        </div>
      )}
      {step === 2 && (
        <>
          <div className="mb-sheet-up" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: P.card,
            borderTopLeftRadius: 16, borderTopRightRadius: 16, boxShadow: '0 -10px 30px rgba(0,0,0,.18)', padding: '10px 8px 18px' }}>
            <div style={{ width: 30, height: 4, borderRadius: 9, background: P.line, margin: '0 auto 10px' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 8px 10px', borderBottom: `1px solid ${P.lineSoft}`,
              marginBottom: 6 }}>
              <AppIcon size={26} />
              <div style={{ fontSize: 10, color: P.ink, fontWeight: 600 }}>MedBook<div style={{ fontWeight: 400, color: P.faint, fontSize: 8.5 }}>{HOST}</div></div>
            </div>
            <Row P={P}>Copy</Row>
            <Row P={P}>Add to Reading List</Row>
            <Row P={P} on icon={<IconPlus size={12} />}>Add to Home Screen</Row>
          </div>
          <div className="mb-pop-up" style={{ position: 'absolute', left: 12, right: 12, top: 70, background: P.card,
            borderRadius: 14, boxShadow: '0 20px 50px rgba(0,0,0,.3)', padding: 12, animationDelay: '1500ms' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10, marginBottom: 10 }}>
              <span style={{ color: P.accent }}>Cancel</span>
              <span style={{ fontWeight: 700, color: P.ink }}>Add to Home Screen</span>
              <span style={{ position: 'relative', color: P.accent, fontWeight: 700 }}>Add<Tap delay={1900} /></span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <AppIcon size={34} />
              <div style={{ flex: 1, fontSize: 11, color: P.ink, borderBottom: `1px solid ${P.line}`, paddingBottom: 4 }}>MedBook</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ── Android (Chrome) ───────────────────────────────────────────────────────
function AndroidScreen({ P, step }) {
  if (step === 3) return <HomeScreen P={P} />;
  return (
    <div style={{ position: 'absolute', inset: 0, background: P.page, display: 'flex', flexDirection: 'column' }}>
      {/* Chrome's top bar: the address and the ⋮ menu */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '30px 8px 8px', background: P.cardAlt,
        borderBottom: `1px solid ${P.lineSoft}` }}>
        <span style={{ flex: 1, height: 26, borderRadius: 999, background: P.chip, display: 'flex', alignItems: 'center',
          padding: '0 10px', fontSize: 9.5, color: P.body }}>{HOST}</span>
        <span style={{ position: 'relative', width: 24, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: step === 1 ? P.accent : P.muted, borderRadius: 999, background: step === 1 ? P.accentSoft : 'transparent' }}>
          <IconMoreVertical size={15} />{step === 1 && <Tap />}
        </span>
      </div>
      <div style={{ flex: 1, overflow: 'hidden' }}><MiniPage P={P} scale={1.3} /></div>
      {step >= 1 && (
        <div className={step === 1 ? 'mb-pop-down' : ''} style={{ position: 'absolute', right: 6, top: 30, width: 160,
          background: P.card, borderRadius: 10, boxShadow: P.shadowSm, border: `1px solid ${P.line}`, padding: 4,
          animationDelay: '450ms' }}>
          <Row P={P}>New tab</Row>
          <Row P={P}>History</Row>
          <Row P={P}>Downloads</Row>
          <Row P={P} on={step === 2} icon={<IconInstallApp size={12} />}>Install app</Row>
          <Row P={P}>Settings</Row>
        </div>
      )}
      {step === 2 && (
        <div className="mb-scrim-in" style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.35)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, animationDelay: '1400ms' }}>
          <div className="mb-pop-up" style={{ width: '100%', background: P.card, borderRadius: 18, padding: 16,
            boxShadow: '0 20px 50px rgba(0,0,0,.3)', animationDelay: '1400ms' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: P.ink, marginBottom: 12 }}>Install app</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <AppIcon size={30} />
              <div style={{ fontSize: 10.5, color: P.ink, fontWeight: 600 }}>MedBook<div style={{ fontWeight: 400, color: P.faint, fontSize: 9 }}>{HOST}</div></div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, fontSize: 10.5, fontWeight: 600 }}>
              <span style={{ color: P.accent }}>Cancel</span>
              <span style={{ position: 'relative', color: P.accent }}>Install<Tap delay={1900} /></span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Mac (Safari) ───────────────────────────────────────────────────────────
function MacScreen({ P, step }) {
  return (
    <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(160deg, ${P.accent}40, #A855F738 60%, #F59E0B30)` }}>
      {/* macOS menu bar */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 12, height: 18, padding: '0 10px',
        background: 'rgba(255,255,255,.55)', backdropFilter: 'blur(8px)', fontSize: 9, color: '#111318', zIndex: 3 }}>
        <span style={{ fontWeight: 700 }}>Safari</span>
        <span style={{ position: 'relative', padding: '1px 5px', borderRadius: 4, background: step === 1 ? P.accent : 'transparent',
          color: step === 1 ? '#fff' : '#111318' }}>File</span>
        <span>Edit</span><span>View</span><span>History</span>
      </div>
      {step < 3 && (
        <div style={{ position: 'absolute', left: '7%', right: '7%', top: 30, bottom: 18, background: P.page, borderRadius: 8,
          boxShadow: '0 12px 40px rgba(0,0,0,.25)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 8px', background: P.cardAlt,
            borderBottom: `1px solid ${P.lineSoft}` }}>
            {['#ff5f57', '#febc2e', '#28c840'].map(c => <span key={c} style={{ width: 7, height: 7, borderRadius: 9, background: c }} />)}
            <span style={{ flex: 1, margin: '0 18%', height: 14, borderRadius: 5, background: P.chip, fontSize: 7.5, color: P.body,
              display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{HOST}</span>
          </div>
          <div style={{ flex: 1, overflow: 'hidden' }}><MiniPage P={P} scale={0.95} /></div>
        </div>
      )}
      {step === 1 && (
        <div className="mb-pop-down" style={{ position: 'absolute', left: 52, top: 18, width: 150, background: P.card,
          border: `1px solid ${P.line}`, borderRadius: 7, boxShadow: P.shadowSm, padding: 3, zIndex: 4, animationDelay: '300ms' }}>
          <Row P={P}>New Window</Row>
          <Row P={P}>Open File…</Row>
          <Row P={P}>Close Window</Row>
          <Row P={P} on>Add to Dock…</Row>
          <Row P={P}>Share</Row>
        </div>
      )}
      {step === 2 && (
        <div className="mb-pop-up" style={{ position: 'absolute', left: '50%', top: 40, width: 210, marginLeft: -105,
          background: P.card, borderRadius: 10, boxShadow: '0 20px 50px rgba(0,0,0,.3)', padding: 12, zIndex: 4 }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: P.ink, marginBottom: 10 }}>Add to Dock</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <AppIcon size={30} />
            <div style={{ flex: 1, fontSize: 10, color: P.ink, border: `1px solid ${P.line}`, borderRadius: 5, padding: '3px 6px' }}>MedBook</div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, fontSize: 9.5 }}>
            <span style={{ padding: '3px 10px', borderRadius: 5, background: P.chip, color: P.body }}>Cancel</span>
            <span style={{ position: 'relative', padding: '3px 14px', borderRadius: 5, background: P.accent, color: '#fff', fontWeight: 600 }}>
              Add<Tap delay={900} /></span>
          </div>
        </div>
      )}
      {/* The Dock */}
      <div style={{ position: 'absolute', left: '50%', bottom: 4, transform: 'translateX(-50%)', display: 'flex', gap: 5,
        padding: 4, borderRadius: 9, background: 'rgba(255,255,255,.45)', backdropFilter: 'blur(8px)', zIndex: 2 }}>
        {['#0EA5E9', '#10B981', '#F59E0B', '#EF4444'].map(c => <span key={c} style={{ width: 16, height: 16, borderRadius: 4, background: c, opacity: 0.85 }} />)}
        {step === 3 && <span className="mb-dock-bounce"><AppIcon size={16} /></span>}
      </div>
      {step === 3 && (
        <div className="mb-scene-in" style={{ position: 'absolute', left: '22%', right: '22%', top: 34, bottom: 34,
          background: P.page, borderRadius: 8, boxShadow: '0 12px 40px rgba(0,0,0,.25)', overflow: 'hidden', animationDelay: '700ms' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 8px', background: P.cardAlt,
            borderBottom: `1px solid ${P.lineSoft}`, fontSize: 8, fontWeight: 600, color: P.ink }}>
            {['#ff5f57', '#febc2e', '#28c840'].map(c => <span key={c} style={{ width: 6, height: 6, borderRadius: 9, background: c }} />)}
            <span style={{ marginLeft: 6 }}>MedBook</span>
          </div>
          <MiniPage P={P} scale={0.7} />
        </div>
      )}
    </div>
  );
}

// ── Chrome & Edge on a computer ────────────────────────────────────────────
function DesktopScreen({ P, step }) {
  return (
    <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(160deg, ${P.accent}40, #14B8A638 60%, #F59E0B30)` }}>
      <div style={{ position: 'absolute', left: '5%', right: '5%', top: 12, bottom: 14, background: P.page, borderRadius: 8,
        boxShadow: '0 12px 40px rgba(0,0,0,.25)', overflow: 'hidden', display: 'flex', flexDirection: 'column',
        opacity: step === 3 ? 0.6 : 1, transition: 'opacity .4s ease' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', background: P.cardAlt,
          borderBottom: `1px solid ${P.lineSoft}` }}>
          <span style={{ flex: 1, height: 16, borderRadius: 999, background: P.chip, fontSize: 7.5, color: P.body,
            display: 'flex', alignItems: 'center', padding: '0 8px', gap: 6 }}>
            <span style={{ flex: 1 }}>{HOST}</span>
            <span style={{ position: 'relative', display: 'flex', color: step >= 1 && step < 3 ? P.accent : P.muted }}>
              <IconInstallApp size={11} />{step === 1 && <Tap />}
            </span>
          </span>
        </div>
        <div style={{ flex: 1, overflow: 'hidden' }}><MiniPage P={P} scale={0.95} /></div>
      </div>
      {step === 2 && (
        <div className="mb-pop-down" style={{ position: 'absolute', right: '7%', top: 36, width: 190, background: P.card,
          border: `1px solid ${P.line}`, borderRadius: 10, boxShadow: '0 16px 40px rgba(0,0,0,.25)', padding: 12 }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: P.ink, marginBottom: 10 }}>Install app?</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <AppIcon size={26} />
            <div style={{ fontSize: 9.5, color: P.ink, fontWeight: 600 }}>MedBook<div style={{ fontWeight: 400, color: P.faint, fontSize: 8 }}>{HOST}</div></div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, fontSize: 9.5 }}>
            <span style={{ padding: '4px 10px', borderRadius: 999, border: `1px solid ${P.line}`, color: P.body }}>Cancel</span>
            <span style={{ position: 'relative', padding: '4px 12px', borderRadius: 999, background: P.accent, color: '#fff', fontWeight: 600 }}>
              Install<Tap delay={700} /></span>
          </div>
        </div>
      )}
      {step === 3 && (
        <div className="mb-scene-in" style={{ position: 'absolute', left: '20%', right: '20%', top: 24, bottom: 22,
          background: P.page, borderRadius: 8, boxShadow: '0 18px 50px rgba(0,0,0,.35)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', background: P.accent,
            fontSize: 8, fontWeight: 600, color: '#fff' }}>
            <AppIcon size={11} /> MedBook
          </div>
          <MiniPage P={P} scale={0.75} />
        </div>
      )}
    </div>
  );
}

const SCREENS = { ios: IosScreen, android: AndroidScreen, mac: MacScreen, desktop: DesktopScreen };

function DeviceStage({ P, platform, step }) {
  const Screen = SCREENS[platform.key];
  const phone = platform.device === 'phone';
  return (
    <div className="mb-inst-stage" aria-hidden="true">
      {phone ? (
        <div className="mb-inst-phone" style={{ background: '#111318', borderRadius: 42, padding: 9,
          boxShadow: `0 30px 70px -20px rgba(17,19,24,.45), 0 0 0 1px ${P.line}` }}>
          <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: 34, overflow: 'hidden', background: P.page }}>
            <div key={`${platform.key}-${step}`} style={{ position: 'absolute', inset: 0 }}>
              <Screen P={P} step={step} />
            </div>
            {/* status bar + island */}
            <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 26, display: 'flex', alignItems: 'center',
              justifyContent: 'space-between', padding: '0 20px', fontSize: 9, fontWeight: 700,
              color: step === 3 ? '#fff' : P.ink, zIndex: 5, pointerEvents: 'none' }}>
              <span>9:41</span>
              <span style={{ position: 'absolute', left: '50%', top: 6, width: 64, height: 16, marginLeft: -32, borderRadius: 999,
                background: '#111318' }} />
              <span style={{ letterSpacing: 1 }}>●●●</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="mb-inst-laptop">
          <div style={{ background: '#111318', borderRadius: '14px 14px 4px 4px', padding: 8,
            boxShadow: `0 30px 70px -24px rgba(17,19,24,.45), 0 0 0 1px ${P.line}` }}>
            <div style={{ position: 'relative', aspectRatio: '16 / 10', borderRadius: 6, overflow: 'hidden' }}>
              <div key={`${platform.key}-${step}`} style={{ position: 'absolute', inset: 0 }}>
                <Screen P={P} step={step} />
              </div>
            </div>
          </div>
          <div style={{ height: 10, margin: '0 -6%', borderRadius: '0 0 12px 12px',
            background: 'linear-gradient(#C9CDD6, #9AA0AC)' }} />
        </div>
      )}
    </div>
  );
}

export default function InstallShowcase() {
  const { t, isDark } = useTheme();
  const P = landingPalette(t, isDark);
  const root = useRef(null);
  const tabs = useRef(null);
  const indicator = useRef(null);
  const [mine] = useState(() => detectPlatform());
  const [pi, setPi] = useState(() => Math.max(0, PLATFORMS.findIndex(p => p.key === mine)));
  const [step, setStep] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [playing, setPlaying] = useState(() => !reducedMotion());
  const [inView, setInView] = useState(false);
  const [hover, setHover] = useState(false);
  const [install, setInstall] = useState(() => installState());
  const [outcome, setOutcome] = useState(null);
  const platform = PLATFORMS[pi];
  const total = platform.steps.length + 1; // + the "done" step
  const running = playing && inView && !hover;

  useEffect(() => subscribeInstall(() => setInstall(installState())), []);

  // Play only while the section is on screen.
  useEffect(() => {
    if (!root.current) return undefined;
    const st = ScrollTrigger.create({ trigger: root.current, start: 'top 80%', end: 'bottom 20%',
      onToggle: (self) => setInView(self.isActive) });
    return () => st.kill();
  }, []);

  // The tab indicator glides to the chosen device.
  useLayoutEffect(() => {
    const box = tabs.current; const ind = indicator.current;
    if (!box || !ind) return undefined;
    const place = (animate) => {
      const btn = box.querySelector(`[data-tab="${pi}"]`);
      if (!btn) return;
      const b = box.getBoundingClientRect(); const r = btn.getBoundingClientRect();
      const to = { x: r.left - b.left, y: r.top - b.top, width: r.width, height: r.height };
      if (animate && !reducedMotion()) gsap.to(ind, { ...to, duration: 0.45, ease: 'power3.out' });
      else gsap.set(ind, to);
    };
    place(true);
    const ro = new ResizeObserver(() => place(false));
    ro.observe(box);
    return () => ro.disconnect();
  }, [pi]);

  const advance = () => {
    setStep(s => (s + 1) % total);
    setCycle(c => c + 1);
  };
  const choosePlatform = (i) => { setPi(i); setStep(0); setCycle(c => c + 1); };
  const chooseStep = (i) => { setStep(i); setPlaying(false); setCycle(c => c + 1); };
  const togglePlay = () => {
    if (!playing && step === total - 1) setStep(0);
    setPlaying(p => !p); setCycle(c => c + 1);
  };

  const install1 = async () => {
    const r = await promptInstall();
    setOutcome(r);
  };

  // Entrance: header, tabs, then the device rising with the steps.
  useGSAP(() => {
    const q = gsap.utils.selector(root);
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      const tl = gsap.timeline({ scrollTrigger: { trigger: root.current, start: 'top 75%', once: true } });
      tl.from(q('.mb-inst-head > *'), { y: 26, opacity: 0, duration: 0.7, ease: 'power3.out', stagger: 0.08 })
        .from(q('.mb-inst-tabs'), { y: 16, opacity: 0, duration: 0.5, ease: 'power2.out' }, 0.2)
        .from(q('.mb-inst-stage'), { y: 60, rotationX: 10, transformPerspective: 1200, opacity: 0, duration: 0.9, ease: 'power3.out' }, 0.3)
        .from(q('.mb-inst-step'), { x: -18, opacity: 0, duration: 0.5, ease: 'power2.out', stagger: 0.08 }, 0.45);
    });
  }, { scope: root });

  const stepText = (i) => (i < platform.steps.length ? platform.steps[i] : platform.done);

  return (
    <section id="mb-land-install" ref={root} className="mb-chapter mb-band"
      style={{ padding: 'clamp(80px, 9vw, 128px) 24px', overflow: 'hidden' }}>
      <style>{`
        .mb-inst-wrap { max-width:1120px; margin:0 auto; }
        .mb-inst-tabs { position:relative; display:inline-grid; grid-auto-flow:column; gap:4px; padding:5px; border-radius:999px;
          background:${P.card}; border:1px solid ${P.line}; box-shadow:${P.shadowSm}; }
        .mb-inst-tab { position:relative; z-index:1; border:none; background:transparent; cursor:pointer; font-family:inherit;
          font-size:14px; font-weight:600; padding:10px 16px; border-radius:999px; white-space:nowrap; transition:color .3s ease;
          display:flex; align-items:center; gap:6px; }
        .mb-inst-tab:focus-visible, .mb-inst-step:focus-visible, .mb-inst-ctl:focus-visible { outline:2px solid ${P.accent}; outline-offset:2px; }
        .mb-inst-ind { position:absolute; left:0; top:0; border-radius:999px; background:${P.accent}; z-index:0;
          box-shadow:0 8px 20px -8px ${P.accent}; }
        .mb-inst-grid { display:grid; grid-template-columns:minmax(0, 1fr); gap:36px; align-items:center; margin-top:44px; }
        @media (min-width: 900px) { .mb-inst-grid { grid-template-columns:minmax(0, 1fr) minmax(0, 1.1fr); gap:56px; } }
        .mb-inst-stage { display:flex; justify-content:center; }
        .mb-inst-stage-cell { order:-1; cursor:pointer; }
        @media (min-width: 900px) { .mb-inst-stage-cell { order:0; } }
        .mb-inst-phone { width:min(290px, 66vw); aspect-ratio: 9 / 18.6; }
        .mb-inst-laptop { width:min(560px, 100%); }
        .mb-inst-step { position:relative; display:flex; gap:14px; align-items:flex-start; width:100%; text-align:left;
          background:transparent; border:1px solid transparent; border-radius:16px; padding:14px 16px; cursor:pointer;
          font-family:inherit; transition:background-color .3s ease, border-color .3s ease, transform .3s ease; overflow:hidden; }
        .mb-inst-step[aria-current="step"] { background:${P.card}; border-color:${P.line}; box-shadow:${P.shadowSm}; }
        @media (hover:hover) { .mb-inst-step:not([aria-current="step"]):hover { background:${P.card}80; transform:translateX(3px); } }
        .mb-inst-bar { position:absolute; left:0; bottom:0; height:3px; background:${P.accent}; transform-origin:0 50%;
          animation-name:mb-inst-fill; animation-timing-function:linear; animation-fill-mode:forwards; }
        @keyframes mb-inst-fill { from { transform:scaleX(0); } to { transform:scaleX(1); } }
        .mb-tap { position:absolute; width:30px; height:30px; margin:-15px 0 0 -15px; border-radius:999px; pointer-events:none;
          border:2px solid ${P.accent}; background:${P.accent}22; animation:mb-tap 1.3s ease-out infinite both; z-index:6; }
        @keyframes mb-tap { 0% { transform:scale(.3); opacity:0; } 25% { opacity:1; } 100% { transform:scale(1.5); opacity:0; } }
        .mb-pop-up { animation:mb-pop-up .45s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes mb-pop-up { from { transform:translateY(14px) scale(.96); opacity:0; } to { transform:none; opacity:1; } }
        .mb-pop-down { transform-origin:top right; animation:mb-pop-down .35s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes mb-pop-down { from { transform:translateY(-6px) scale(.92); opacity:0; } to { transform:none; opacity:1; } }
        .mb-sheet-up { animation:mb-sheet-up .5s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes mb-sheet-up { from { transform:translateY(100%); } to { transform:none; } }
        .mb-scrim-in { animation:mb-scrim-in .3s ease both; }
        @keyframes mb-scrim-in { from { opacity:0; } to { opacity:1; } }
        .mb-scene-in { animation:mb-scene-in .55s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes mb-scene-in { from { transform:scale(1.06); opacity:0; } to { transform:none; opacity:1; } }
        .mb-pop { animation:mb-pop .6s cubic-bezier(.3,1.6,.5,1) .45s both; }
        @keyframes mb-pop { from { transform:scale(0); opacity:0; } to { transform:none; opacity:1; } }
        .mb-dock-bounce { display:flex; animation:mb-dock 1.4s cubic-bezier(.3,.7,.3,1) .2s both; }
        @keyframes mb-dock { 0% { transform:translateY(0) scale(0); } 20% { transform:translateY(0) scale(1); }
          40% { transform:translateY(-10px); } 60% { transform:none; } 75% { transform:translateY(-5px); } 100% { transform:none; } }
        @media (max-width: 640px) {
          .mb-inst-tabs { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); grid-auto-flow:row; border-radius:20px; width:100%; box-sizing:border-box; }
          .mb-inst-tab { justify-content:center; font-size:13px; padding:10px 8px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .mb-tap, .mb-pop-up, .mb-pop-down, .mb-sheet-up, .mb-scrim-in, .mb-scene-in, .mb-pop, .mb-dock-bounce
            { animation:none !important; }
          .mb-inst-step { transition:none !important; }
        }
      `}</style>
      <div className="mb-inst-wrap">
        <div className="mb-inst-head" style={{ textAlign: 'center', maxWidth: 620, margin: '0 auto' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44,
            borderRadius: 14, background: P.accentSoft, color: P.accent, marginBottom: 18 }}>
            <IconDownload size={18} />
          </div>
          <h2 style={{ fontFamily: DISPLAY_FONT, fontSize: 'clamp(32px, 4.4vw, 56px)', fontWeight: 700, letterSpacing: '-1.4px',
            color: P.ink, lineHeight: 1.06, margin: '0 0 14px' }}>
            Use MedBook wherever you study.
          </h2>
          <p style={{ fontSize: 'clamp(17px, 1.5vw, 19px)', color: P.muted, lineHeight: 1.6, margin: 0 }}>
            MedBook installs straight from your browser, no app store required.
          </p>
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 34 }}>
          <div ref={tabs} className="mb-inst-tabs" role="group" aria-label="Your device">
            <span ref={indicator} className="mb-inst-ind" aria-hidden="true" />
            {PLATFORMS.map((p, i) => (
              <button key={p.key} type="button" data-tab={i} className="mb-inst-tab" aria-pressed={i === pi}
                onClick={() => choosePlatform(i)} style={{ color: i === pi ? '#fff' : P.body }}>
                {p.label}
                {p.key === mine && <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 999,
                  background: i === pi ? 'rgba(255,255,255,.22)' : P.accentSoft, color: i === pi ? '#fff' : P.accent }}>You</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-inst-grid">
          <div onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(true); }} onPointerLeave={() => setHover(false)}>
            <ol aria-label={`Install steps for ${platform.label}`} style={{ listStyle: 'none', margin: 0, padding: 0,
              display: 'flex', flexDirection: 'column', gap: 6 }}>
              {Array.from({ length: total }, (_, i) => {
                const on = i === step;
                const doneRow = i === total - 1;
                const past = i < step;
                return (
                  <li key={`${platform.key}-${i}`}>
                    <button type="button" className="mb-inst-step" aria-current={on ? 'step' : undefined}
                      onClick={() => chooseStep(i)}>
                      <span style={{ width: 30, height: 30, borderRadius: 999, flexShrink: 0, display: 'flex', alignItems: 'center',
                        justifyContent: 'center', fontSize: 13, fontWeight: 700, transition: 'background-color .3s ease, color .3s ease',
                        background: on || past ? P.accent : P.chip, color: on || past ? '#fff' : P.muted }}>
                        {doneRow || past ? <IconCheck size={13} /> : i + 1}
                      </span>
                      <span style={{ flex: 1, paddingTop: 5, fontSize: 16, lineHeight: 1.45,
                        color: on ? P.ink : P.body, fontWeight: on ? 600 : 400 }}>{stepText(i)}</span>
                      {on && running && (
                        <span key={cycle} className="mb-inst-bar" aria-hidden="true" onAnimationEnd={advance}
                          style={{ width: '100%', animationDuration: `${doneRow ? DONE_MS : STEP_MS}ms` }} />
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 18, paddingLeft: 16 }}>
              <button type="button" className="mb-inst-ctl" onClick={togglePlay}
                style={{ fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: P.body, background: P.card,
                  border: `1px solid ${P.line}`, borderRadius: 999, padding: '8px 14px' }}>
                {playing ? 'Pause' : 'Play the steps'}
              </button>
              {install.canPrompt && outcome !== 'accepted' && (
                <button type="button" className="mb-inst-ctl mb-land-btn" onClick={install1}
                  style={{ fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#fff',
                    background: P.accent, border: 'none', borderRadius: 999, padding: '9px 16px',
                    display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <IconDownload size={13} /> Install MedBook
                </button>
              )}
              {(outcome === 'accepted' || install.installed) && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: t.ok }}>
                  <IconCheck size={13} /> Installed
                </span>
              )}
            </div>
          </div>

          <div onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(true); }} onPointerLeave={() => setHover(false)}
            onClick={() => { setStep(s => (s + 1) % total); setPlaying(false); setCycle(c => c + 1); }}
            className="mb-inst-stage-cell" title="Next step">
            <DeviceStage P={P} platform={platform} step={step} />
          </div>
        </div>
      </div>
    </section>
  );
}
