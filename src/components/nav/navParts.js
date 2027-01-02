// components/nav/navParts.js
//
// Small pieces shared by the navigation rail, the expanded panel and the
// Systems Explorer: enter/exit presence, a focus trap for overlays, the
// rail's tooltip, the account menu, a few presentational atoms, and the
// one stylesheet for hover/focus/active states (inline styles can't
// express those).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RADIUS, FONT, MOTION, Z } from '../../lib/theme';
import { IconSun, IconMoon, IconCheck, IconDownload, IconUpload, IconSettings, IconLogout, IconPause, IconUser, IconShare } from '../../lib/icons';
import { useProfile, displayName, initials } from '../../lib/profile';
import { useReduceAnimations, setReduceAnimations } from '../../lib/motionPrefs';
import { softBarFill } from '../../lib/colorContrast';

export const NAV_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
export const NAV_MS = 260;

/**
 * Keeps an element mounted through its exit transition.
 * mounted: render it at all. shown: apply the "open" styles (one frame after
 * mounting, so the enter transition actually runs).
 */
export function usePresence(open, ms = NAV_MS) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      let r2 = 0;
      const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setShown(true)); });
      return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
    }
    setShown(false);
    const id = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(id);
  }, [open, ms]);
  return { mounted, shown };
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusablesIn(el) {
  if (!el) return [];
  return Array.from(el.querySelectorAll(FOCUSABLE)).filter(x => x.getClientRects().length > 0);
}

/** Keeps Tab / Shift+Tab inside `ref` while `active` (overlay panels). */
export function useFocusTrap(ref, active) {
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Tab' || !ref.current) return;
      const f = focusablesIn(ref.current);
      if (!f.length) return;
      const first = f[0]; const last = f[f.length - 1];
      const inside = ref.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ref, active]);
}

/**
 * Remembers what had focus when something opened, and puts focus back when
 * it closes, but only if focus was inside what closed (or already lost), so
 * a click elsewhere keeps its own focus.
 */
export function useReturnFocus(open, containerRef) {
  const back = useRef(null);
  useLayoutEffect(() => {
    if (open) { if (!back.current) back.current = document.activeElement; return undefined; }
    const el = back.current;
    back.current = null;
    const active = document.activeElement;
    const lost = !active || active === document.body || (containerRef?.current && containerRef.current.contains(active));
    if (lost && el && typeof el.focus === 'function' && document.contains(el)) el.focus({ preventScroll: true });
    return undefined;
  }, [open, containerRef]);
}

// ── Rail tooltip ────────────────────────────────────────────────────────────
// One fixed-position tooltip for the whole rail (the rail scrolls on short
// screens, which would clip a CSS ::after tooltip). Mouse hover shows it
// after a short delay; keyboard focus shows it at once; touch never does.
export function useRailTooltip() {
  const [tip, setTip] = useState(null);
  const timer = useRef(null);
  const show = (el, text, delay) => {
    clearTimeout(timer.current);
    const place = () => {
      const r = el.getBoundingClientRect();
      setTip({ text, top: r.top + r.height / 2, left: r.right + 10 });
    };
    if (delay) timer.current = setTimeout(place, delay); else place();
  };
  const hide = () => { clearTimeout(timer.current); setTip(null); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const bind = (text) => ({
    onPointerEnter: (e) => { if (e.pointerType === 'mouse') show(e.currentTarget, text, 380); },
    onPointerLeave: hide,
    onPointerDown: hide,
    onFocus: (e) => { if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget, text, 0); },
    onBlur: hide,
  });
  return { tip, bind, hide };
}

// Floating nav layers (tooltips, the account menu) are rendered at the end
// of <body>, outside the rail. Inside it they shared the rail's own layer
// (z-index 50), so the expanded side panel (51) and the Systems Explorer
// (53) painted over them.
const toBody = (node) => (typeof document !== 'undefined' ? createPortal(node, document.body) : node);

export function RailTooltip({ tip, t }) {
  if (!tip) return null;
  return toBody(
    <div role="tooltip" style={{ position: 'fixed', top: tip.top, left: tip.left, transform: 'translateY(-50%)',
      zIndex: Z.dropdown + 5, pointerEvents: 'none', background: t.text, color: t.surface, fontFamily: 'Inter,sans-serif',
      fontSize: 12.5, fontWeight: 600, padding: '6px 10px', borderRadius: 14, whiteSpace: 'nowrap',
      boxShadow: '0 6px 20px rgba(0,0,0,.18)', animation: `mb-nav-tip-in ${MOTION.fast} ${MOTION.ease}` }}>
      {tip.text}
    </div>
  );
}

// ── Atoms ───────────────────────────────────────────────────────────────────
// A due count as quiet accent text (not a bordered pill): it repeats down
// every row of the systems list, so it should read, not shout.
export function DuePill({ t, count, strong, size = FONT.size.xs }) {
  if (!count) return null;
  return (
    <span style={{ fontSize: size, fontWeight: strong ? FONT.weight.semibold : FONT.weight.medium, lineHeight: 1.5,
      color: t.navActiveText, flexShrink: 0, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
      {count} due
    </span>
  );
}

// Thin coverage line. The fill is the system's colour drawn softly
// (softBarFill), so a whole list of them reads as identity, not a rainbow.
export function ProgressBar({ t, pct, color, height = 3, isDark = false }) {
  return (
    <div aria-hidden style={{ height, background: t.surface3, borderRadius: height, overflow: 'hidden' }}>
      <div className="mb-grow-x" style={{ height: '100%', width: `${pct > 0 ? Math.max(3, pct) : 0}%`, background: softBarFill(color, isDark), borderRadius: height,
        transition: `width ${MOTION.slow} ${MOTION.ease}`, '--d': '260ms' }} />
    </div>
  );
}

export function CompletedMark({ t, size = 14 }) {
  return (
    <span title="Every entry reviewed" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size, height: size, borderRadius: size, background: t.okBg, color: t.ok, flexShrink: 0 }}>
      <IconCheck size={size - 5} />
      <span className="mb-sr-only">Completed</span>
    </span>
  );
}

/** Sun/moon that cross-fade, as in the old sidebar's toggle. */
export function ThemeGlyph({ isDark, size = 17 }) {
  return (
    <span aria-hidden style={{ position: 'relative', width: size, height: size, display: 'inline-block' }}>
      <IconSun size={size} className="mb-nav-theme-icon" style={{ position: 'absolute', inset: 0,
        opacity: isDark ? 0 : 1, transform: isDark ? 'rotate(-90deg) scale(.6)' : 'none' }} />
      <IconMoon size={size} className="mb-nav-theme-icon" style={{ position: 'absolute', inset: 0,
        opacity: isDark ? 1 : 0, transform: isDark ? 'none' : 'rotate(90deg) scale(.6)' }} />
    </span>
  );
}

// The user's photo, or their initials.
export function Avatar({ t, user, size = 32, tinted = false }) {
  const { profile, avatarUrl } = useProfile();
  const box = { width: size, height: size, borderRadius: size, flexShrink: 0 };
  if (avatarUrl) return <img src={avatarUrl} alt="" aria-hidden style={{ ...box, objectFit: 'cover', display: 'inline-block' }} />;
  return (
    <span aria-hidden style={{ ...box, display: 'inline-flex',
      alignItems: 'center', justifyContent: 'center', background: tinted ? t.navActiveBg : t.surface3, color: tinted ? t.navActiveText : t.text2,
      fontSize: Math.round(size * 0.38), fontWeight: 600, fontFamily: 'Inter,sans-serif' }}>
      {initials(displayName(profile, user), user?.email)}
    </span>
  );
}

// ── Account menu ────────────────────────────────────────────────────────────
// The secondary utilities: Manage systems, Export, Import, Sign out.
// `anchor` is the trigger's DOMRect; placement 'right' (from the rail) or
// 'up' (from the panel's footer).
export function AccountMenu({ t, open, anchor, placement = 'right', user, entryCount, onClose,
  onProfile, onManageSystems, onSharedLinks, onExport, onImport, onLogout, themeItem }) {
  const ref = useRef(null);
  const reduceAnim = useReduceAnimations();
  const { profile } = useProfile();
  useEffect(() => {
    if (!open) return undefined;
    const first = ref.current?.querySelector('[role="menuitem"]');
    first?.focus({ preventScroll: true });
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true); return; }
      if (e.key === 'Tab') { onClose(false); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
      const items = Array.from(ref.current?.querySelectorAll('[role="menuitem"],[role="menuitemcheckbox"]') || []);
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
        : e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next].focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); };
  }, [open, onClose]);

  if (!open || !anchor) return null;
  const width = 248;
  const vw = window.innerWidth; const vh = window.innerHeight;
  const pos = placement === 'right'
    ? { left: Math.min(anchor.right + 10, vw - width - 8), bottom: Math.max(8, vh - anchor.bottom) }
    : { left: Math.max(8, Math.min(anchor.left, vw - width - 8)), bottom: Math.max(8, vh - anchor.top + 8) };
  const name = displayName(profile, user) || user?.email?.split('@')[0] || 'Account';
  const run = (fn) => () => { onClose(false); fn?.(); };
  const item = (Icon, label, fn, danger) => (
    <button type="button" role="menuitem" className={`mb-nav-menuitem${danger ? ' mb-nav-menuitem--danger' : ''}`} onClick={run(fn)}
      style={{ display: 'flex', alignItems: 'center', gap: 11, width: '100%', minHeight: 40, padding: '0 12px', border: 'none',
        background: 'none', borderRadius: 14, cursor: 'pointer', fontFamily: 'Inter,sans-serif', fontSize: FONT.size.base,
        fontWeight: FONT.weight.medium, color: danger ? t.danger : t.text2, textAlign: 'left' }}>
      <Icon size={16} style={{ flexShrink: 0, opacity: danger ? 1 : 0.85 }} />{label}
    </button>
  );
  return toBody(
    <div ref={ref} role="menu" aria-label="Account and data" style={{ position: 'fixed', ...pos, width, zIndex: Z.dropdown + 2,
      background: t.surface, border: `1px solid ${t.border}`, borderRadius: 20, padding: 6,
      boxShadow: `0 18px 48px -12px ${t.shadowStrong}, 0 2px 6px ${t.shadow}`,
      animation: `mb-nav-pop-${placement} ${MOTION.normal} ${NAV_EASE}`, fontFamily: 'Inter,sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px 10px' }}>
        <Avatar t={t} user={user} size={34} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: FONT.size.base, fontWeight: FONT.weight.semibold, color: t.text, overflow: 'hidden',
            textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
          <div style={{ fontSize: FONT.size.xs, color: t.text4 }}>{entryCount.toLocaleString()} entries</div>
        </div>
      </div>
      <div style={{ height: 1, background: t.border, margin: '0 6px 4px' }} />
      {item(IconUser, 'Profile', onProfile)}
      {item(IconSettings, 'Manage systems', onManageSystems)}
      {item(IconShare, 'My shared links', onSharedLinks)}
      {item(IconDownload, 'Export data', onExport)}
      {item(IconUpload, 'Import data', onImport)}
      {themeItem && item(themeItem.isDark ? IconSun : IconMoon, themeItem.isDark ? 'Light mode' : 'Dark mode', themeItem.onToggle)}
      <button type="button" role="menuitemcheckbox" aria-checked={reduceAnim} className="mb-nav-menuitem"
        onClick={() => setReduceAnimations(!reduceAnim)}
        style={{ display: 'flex', alignItems: 'center', gap: 11, width: '100%', minHeight: 40, padding: '0 12px', border: 'none',
          background: 'none', borderRadius: 14, cursor: 'pointer', fontFamily: 'Inter,sans-serif', fontSize: FONT.size.base,
          fontWeight: FONT.weight.medium, color: t.text2, textAlign: 'left' }}>
        <IconPause size={16} style={{ flexShrink: 0, opacity: 0.85 }} />
        <span style={{ flex: 1 }}>Reduce animations</span>
        <span aria-hidden style={{ width: 32, height: 20, borderRadius: 10, position: 'relative', flexShrink: 0,
          background: reduceAnim ? t.accent : t.surface3, transition: `background ${MOTION.fast} ${MOTION.ease}` }}>
          <span style={{ position: 'absolute', top: 2, left: reduceAnim ? 14 : 2, width: 16, height: 16, borderRadius: '50%',
            background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,.25)', transition: 'left 160ms cubic-bezier(0.23, 1, 0.32, 1)' }} />
        </span>
      </button>
      <div style={{ height: 1, background: t.border, margin: '4px 6px' }} />
      {item(IconLogout, 'Sign out', onLogout, true)}
    </div>
  );
}

// ── Shared stylesheet ───────────────────────────────────────────────────────
export function NavStyles({ t }) {
  return (
    <style>{`
      @keyframes mb-nav-tip-in { from { opacity: 0; transform: translate(-4px, -50%); } to { opacity: 1; transform: translate(0, -50%); } }
      @keyframes mb-nav-pop-right { from { opacity: 0; transform: translateX(-6px) scale(.98); } to { opacity: 1; transform: none; } }
      @keyframes mb-nav-pop-up { from { opacity: 0; transform: translateY(6px) scale(.98); } to { opacity: 1; transform: none; } }
      .mb-nav-btn { transition: background ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
      .mb-nav-btn:hover:not([aria-current="page"]):not(.mb-nav-btn--on) { background: ${t.surface2}; color: ${t.text}; }
      .mb-nav-btn:active { transform: scale(0.97); }
      .mb-nav-btn:focus-visible, .mb-nav-menuitem:focus-visible, .mb-nav-card:focus-visible, .mb-nav-input:focus-visible,
      .mb-nav-chip:focus-visible, .mb-nav-select:focus-visible {
        outline: 2px solid ${t.accent}; outline-offset: 2px;
      }
      .mb-nav-menuitem { transition: background ${MOTION.fast} ${MOTION.ease}; }
      .mb-nav-menuitem:hover, .mb-nav-menuitem:focus-visible { background: ${t.surface2}; }
      .mb-nav-menuitem--danger:hover, .mb-nav-menuitem--danger:focus-visible { background: ${t.dangerBg}; }
      .mb-nav-row { transition: background ${MOTION.fast} ${MOTION.ease}; }
      .mb-nav-row:hover:not(.mb-nav-row--active) { background: ${t.surface2}; }
      .mb-nav-row:focus-visible { outline: 2px solid ${t.accent}; outline-offset: -2px; }
      .mb-nav-card { transition: background ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}, box-shadow ${MOTION.normal} ${MOTION.ease}; }
      @media (hover: hover) { .mb-nav-card:hover:not(.mb-nav-card--active) { box-shadow: inset 0 0 0 1px ${t.borderStrong}; } }
      .mb-nav-chip { transition: background ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}; }
      .mb-nav-chip:hover:not([aria-pressed="true"]) { background: ${t.surface2}; color: ${t.text}; }
      .mb-nav-input::placeholder { color: ${t.text4}; }
      .mb-nav-input:focus { border-color: ${t.navActiveBorder} !important; background: ${t.surface} !important; }
      .mb-nav-theme-icon { transition: transform ${MOTION.slow} ${MOTION.ease}, opacity ${MOTION.slow} ${MOTION.ease}; }
      .mb-nav-scroll { scrollbar-width: thin; scrollbar-color: ${t.borderStrong} transparent; }
      .mb-nav-scroll::-webkit-scrollbar { width: 8px; }
      .mb-nav-scroll::-webkit-scrollbar-thumb { background: ${t.borderStrong}; border-radius: 14px; border: 2px solid ${t.surface}; }
      .mb-nav-rail-scroll { scrollbar-width: none; }
      .mb-nav-rail-scroll::-webkit-scrollbar { display: none; }
      .mb-sr-only { position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
    `}</style>
  );
}
