// components/nav/NavRail.js
//
// The collapsed navigation: a slim, always-present rail (windows 640px and
// wider). Not a squeezed copy of the expanded panel. It holds:
//   - the menu button (opens the full navigation),
//   - the main destinations, each an icon with a short label,
//   - Systems (opens the Systems Explorer) and the up-to-three recently
//     studied systems as colour monograms, one tap from their notes,
//   - theme and account controls at the foot.
// Labels drop on short windows (e.g. a phone in landscape), leaving icons
// with tooltips, and the middle scrolls if it still doesn't fit.
import { useEffect, useRef, useState } from 'react';
import { IconMenu, IconX, IconLayers } from '../../lib/icons';
import { MOTION } from '../../lib/theme';
import { ensureDarkContrastFloor } from '../../lib/colorContrast';
import { monogram, compactCount } from '../../lib/navSystems';
import { NAV_ITEMS } from './navItems';
import { useRailTooltip, RailTooltip, ThemeGlyph, Avatar, AccountMenu } from './navParts';

export default function NavRail({ t, isDark, toggleTheme, width, compact, tiny, view, activeSystem, inSystem,
  recent, dueTotal, menuOpen, onToggleMenu, explorerOpen, onOpenExplorer, onNavigate, onOpenSystem,
  user, entryCount, onManageSystems, onSharedLinks, onExport, onImport, onLogout }) {
  const { tip, bind, hide } = useRailTooltip();
  const [account, setAccount] = useState(null); // trigger rect while the menu is open
  const accountBtn = useRef(null);

  const itemH = compact ? 42 : 54;
  // Scroll hint: a soft fade at the bottom edge while more items sit below.
  const scroller = useRef(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    check();
    el.addEventListener('scroll', check, { passive: true });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => { el.removeEventListener('scroll', check); ro?.disconnect(); };
  }, [compact, tiny, recent.length]);
  const railBtn = (active) => ({
    width: compact ? 44 : 60, height: itemH, borderRadius: 14, border: 'none', cursor: 'pointer', flexShrink: 0,
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, position: 'relative',
    background: active ? t.navActiveBg : 'transparent', color: active ? t.navActiveText : t.text3,
    fontFamily: 'Inter,sans-serif', padding: 0,
  });
  const label = (text, active) => !compact && (
    // Fixed pixel size: the rail's width is fixed, so its labels don't follow
    // the app text-size setting (the expanded panel's labels do).
    <span style={{ fontSize: 11, lineHeight: 1, fontWeight: active ? 600 : 500, whiteSpace: 'nowrap' }}>{text}</span>
  );

  return (
    <div style={{ width, height: '100%', flexShrink: 0, background: t.surface, borderRight: `1px solid ${t.border}`,
      display: 'flex', flexDirection: 'column', alignItems: 'center', boxSizing: 'border-box', position: 'relative', zIndex: 2 }}>

      {/* Menu */}
      <div style={{ padding: compact ? '8px 0 6px' : '14px 0 10px', flexShrink: 0 }}>
        <button type="button" className="mb-nav-btn" onClick={() => { hide(); onToggleMenu(); }}
          aria-expanded={menuOpen} aria-controls="mb-nav-panel" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          {...bind(menuOpen ? 'Close navigation' : 'Open navigation')}
          style={{ ...railBtn(false), width: 44, height: 44, color: t.text2 }}>
          <IconMenu size={20} style={{ position: 'absolute', transition: `opacity ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.normal} ${MOTION.ease}`,
            opacity: menuOpen ? 0 : 1, transform: menuOpen ? 'rotate(90deg) scale(.8)' : 'none' }} />
          <IconX size={20} style={{ position: 'absolute', transition: `opacity ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.normal} ${MOTION.ease}`,
            opacity: menuOpen ? 1 : 0, transform: menuOpen ? 'none' : 'rotate(-90deg) scale(.8)' }} />
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, width: '100%', position: 'relative', display: 'flex', flexDirection: 'column' }}>
      <div ref={scroller} className="mb-nav-rail-scroll" style={{ flex: 1, minHeight: 0, width: '100%', overflowY: 'auto', overflowX: 'hidden',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: compact ? 2 : 4, paddingBottom: 8 }}>
        {NAV_ITEMS.map(item => {
          const active = view === item.id;
          const Icon = item.Icon;
          const due = item.id === 'review' && dueTotal > 0;
          return (
            <button key={item.id} type="button" className="mb-nav-btn mb-keep-shape" onClick={() => { hide(); onNavigate(item.id); }}
              aria-current={active ? 'page' : undefined}
              aria-label={due ? `${item.label}, ${dueTotal} due` : item.label}
              {...bind(due ? `${item.label} · ${dueTotal.toLocaleString()} due` : item.label)}
              style={railBtn(active)}>
              <span style={{ position: 'relative', display: 'inline-flex' }}>
                <Icon size={20} />
                {due && (
                  <span aria-hidden style={{ position: 'absolute', top: -6, left: 13, minWidth: 16, height: 16, padding: '0 4px',
                    boxSizing: 'border-box', borderRadius: 14, background: t.accent, color: '#fff', fontSize: 10, fontWeight: 600,
                    lineHeight: '16px', textAlign: 'center', boxShadow: `0 0 0 2px ${t.surface}`, fontVariantNumeric: 'tabular-nums' }}>
                    {compactCount(dueTotal)}
                  </span>
                )}
              </span>
              {label(item.short, active)}
            </button>
          );
        })}

        <div aria-hidden style={{ width: 28, height: 1, background: t.border, margin: compact ? '4px 0' : '8px 0', flexShrink: 0 }} />

        <button type="button" className={`mb-nav-btn mb-keep-shape${explorerOpen ? ' mb-nav-btn--on' : ''}`} onClick={() => { hide(); onOpenExplorer(); }}
          aria-label="Browse systems" aria-expanded={explorerOpen} {...bind('Browse systems')}
          style={railBtn(explorerOpen || (inSystem && !recent.some(r => r.name === activeSystem)))}>
          <IconLayers size={20} />
          {label('Systems', explorerOpen)}
        </button>

        {/* Recently studied systems, as colour monograms (not on very short
            windows, where the rail keeps just the essentials). */}
        {recent.length > 0 && !tiny && (
          <div role="group" aria-label="Recently studied" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center',
            gap: compact ? 6 : 8, marginTop: compact ? 4 : 6 }}>
            {recent.map(s => {
              const active = inSystem && activeSystem === s.name;
              return (
                <button key={s.name} type="button" className="mb-nav-btn mb-nav-btn--on" onClick={() => { hide(); onOpenSystem(s.name); }}
                  aria-label={`${s.name}${s.dueCount ? `, ${s.dueCount} due` : ''}`} aria-current={active ? 'page' : undefined}
                  {...bind(s.dueCount ? `${s.name} · ${s.dueCount} due` : s.name)}
                  style={{ width: 36, height: 36, borderRadius: 16, cursor: 'pointer', flexShrink: 0, padding: 0, boxSizing: 'border-box',
                    border: `1px solid ${active ? s.color : t.border}`,
                    background: active ? s.color : t.surface2,
                    color: active ? '#fff' : ensureDarkContrastFloor(s.color, isDark), fontFamily: 'Inter,sans-serif', fontSize: 12, fontWeight: 600,
                    position: 'relative' }}>
                  {monogram(s.name)}
                  {s.dueCount > 0 && !active && (
                    <span aria-hidden style={{ position: 'absolute', top: -3, right: -3, width: 8, height: 8, borderRadius: 4,
                      background: t.accent, boxShadow: `0 0 0 2px ${t.surface}` }} />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 28, pointerEvents: 'none',
        background: `linear-gradient(to bottom, ${t.surface}00, ${t.surface})`, opacity: more ? 1 : 0,
        transition: `opacity ${MOTION.normal} ${MOTION.ease}` }} />
      </div>

      {/* Theme + account (on very short windows the theme switch moves into
          the account menu). */}
      <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
        padding: compact ? '6px 0 8px' : '10px 0 14px', borderTop: `1px solid ${t.border}`, width: '100%' }}>
        {!tiny && (
          <button type="button" className="mb-nav-btn" onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} {...bind(isDark ? 'Light mode' : 'Dark mode')}
            style={{ ...railBtn(false), width: 40, height: 40 }}>
            <ThemeGlyph isDark={isDark} size={18} />
          </button>
        )}
        <button ref={accountBtn} type="button" className="mb-nav-btn"
          onClick={() => { hide(); setAccount(a => (a ? null : accountBtn.current.getBoundingClientRect())); }}
          aria-haspopup="menu" aria-expanded={!!account} aria-label="Account, data and settings" {...bind('Account & data')}
          style={{ ...railBtn(!!account), width: 44, height: 44 }}>
          <Avatar t={t} user={user} size={30} />
        </button>
      </div>

      <RailTooltip tip={tip} t={t} />
      <AccountMenu t={t} open={!!account} anchor={account} placement="right" user={user} entryCount={entryCount}
        themeItem={tiny ? { isDark, onToggle: toggleTheme } : null}
        onClose={(refocus) => { setAccount(null); if (refocus) accountBtn.current?.focus(); }}
        onProfile={() => onNavigate('profile')} onManageSystems={onManageSystems} onSharedLinks={onSharedLinks} onExport={onExport} onImport={onImport} onLogout={onLogout} />
    </div>
  );
}
