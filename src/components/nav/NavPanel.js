// components/nav/NavPanel.js
//
// The expanded navigation: labelled destinations, a quick, scannable systems
// list (Recently studied + All systems, with a find-as-you-type filter), and
// an account footer. The Systems Explorer is one step away for richer
// browsing. Placement (drawer, overlay or docked) is decided by the parent;
// this only renders the content at a fixed width.
import { useMemo, useRef, useState } from 'react';
import { FONT, MOTION } from '../../lib/theme';
import { timeAgo } from '../../lib/timeAgo';
import { IconPulse, IconX, IconPin, IconSearch, IconLayers, IconSettings, IconChevronDown, IconMoreVertical } from '../../lib/icons';
import { systemMatches, systemStatus, progressPct, recentSystems } from '../../lib/navSystems';
import { NAV_ITEMS } from './navItems';
import { DuePill, ProgressBar, CompletedMark, ThemeGlyph, Avatar, AccountMenu } from './navParts';

export default function NavPanel({ t, isDark, toggleTheme, width, mode, pinned, onTogglePin, onClose,
  view, onNavigate, stats, activeSystem, inSystem, dueTotal, onOpenSystem, onOpenExplorer,
  user, entryCount, onManageSystems, onExport, onImport, onLogout, panelRef }) {
  const [query, setQuery] = useState('');
  const [showEmpty, setShowEmpty] = useState(false);
  const [account, setAccount] = useState(null);
  const accountBtn = useRef(null);
  const listRef = useRef(null);

  const withEntries = useMemo(() => stats.filter(s => s.count > 0), [stats]);
  const empty = useMemo(() => stats.filter(s => s.count === 0), [stats]);
  const recent = useMemo(() => recentSystems(stats, 3), [stats]);
  const matches = useMemo(() => (query.trim() ? stats.filter(s => systemMatches(s.name, query)) : null), [stats, query]);
  const collapseEmpty = withEntries.length > 0 && empty.length > 2;
  const username = user?.email?.split('@')[0] || 'Account';

  const focusFirstRow = () => listRef.current?.querySelector('.mb-nav-row')?.focus();
  const onSearchKey = (e) => {
    if (e.key === 'Enter' && matches && matches.length) { e.preventDefault(); onOpenSystem(matches[0].name); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); focusFirstRow(); }
    else if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery(''); }
  };
  // Up/Down move between system rows, like a list.
  const onListKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = Array.from(listRef.current?.querySelectorAll('.mb-nav-row') || []);
    const i = rows.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i === 0) { listRef.current.closest('[data-nav-panel]')?.querySelector('.mb-nav-input')?.focus(); return; }
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  };

  const row = (s, opts = {}) => (
    <SystemRow key={`${opts.keyPrefix || ''}${s.name}`} t={t} s={s} active={inSystem && activeSystem === s.name}
      onClick={() => onOpenSystem(s.name)} caption={opts.caption} showProgress={opts.showProgress} isDark={isDark} />
  );

  return (
    <div ref={panelRef} id="mb-nav-panel" data-nav-panel role={mode === 'push' ? undefined : 'dialog'}
      aria-modal={mode === 'push' ? undefined : true} aria-label="Navigation" tabIndex={-1}
      style={{ width, height: '100%', display: 'flex', flexDirection: 'column', background: t.surface,
        fontFamily: 'Inter,sans-serif', outline: 'none', boxSizing: 'border-box' }}>

      {/* Brand */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 12px 12px 16px', flexShrink: 0 }}>
        <span aria-hidden style={{ width: 36, height: 36, borderRadius: 16, background: t.accent, color: '#fff', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <IconPulse size={18} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: FONT.size.lg, fontWeight: FONT.weight.semibold, color: t.text, lineHeight: 1.25 }}>MedBook</div>
          <div style={{ fontSize: FONT.size.xs, color: t.text4, fontVariantNumeric: 'tabular-nums', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {entryCount.toLocaleString()} entries
          </div>
        </div>
        {mode === 'push' && (
          <button type="button" className={`mb-nav-btn${pinned ? ' mb-nav-btn--on' : ''}`} onClick={onTogglePin}
            aria-pressed={pinned} title={pinned ? 'Unpin navigation' : 'Keep navigation open'}
            aria-label={pinned ? 'Unpin navigation' : 'Keep navigation open'}
            style={iconBtn(t, pinned)}>
            <IconPin size={15} style={{ transform: pinned ? 'none' : 'rotate(35deg)', transition: `transform ${MOTION.normal} ${MOTION.ease}` }} />
          </button>
        )}
        {/* Docked beside the rail, the rail's own button closes it; as an
            overlay or drawer (focus stays inside), it needs its own. */}
        {mode !== 'push' && (
          <button type="button" className="mb-nav-btn" onClick={onClose} aria-label="Close navigation" title="Close"
            style={iconBtn(t, false)}>
            <IconX size={16} />
          </button>
        )}
      </div>

      <div className="mb-nav-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: '0 12px 12px' }}>
        {/* Main destinations */}
        <nav aria-label="Main" style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingTop: 2 }}>
          {NAV_ITEMS.map(item => {
            const active = view === item.id;
            const Icon = item.Icon;
            return (
              <button key={item.id} type="button" className="mb-nav-btn" onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 40, padding: '0 12px',
                  border: 'none', borderRadius: 16, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                  background: active ? t.navActiveBg : 'transparent', color: active ? t.navActiveText : t.text2,
                  fontSize: FONT.size.md, fontWeight: active ? FONT.weight.semibold : FONT.weight.medium }}>
                <Icon size={18} style={{ flexShrink: 0, opacity: active ? 1 : 0.85 }} />
                <span style={{ flex: 1, minWidth: 0 }}>{item.label}</span>
                {item.id === 'review' && dueTotal > 0 && (
                  <span style={{ fontSize: FONT.size.xs, fontWeight: FONT.weight.semibold, color: active ? t.navActiveText : t.text4,
                    fontVariantNumeric: 'tabular-nums' }}>{dueTotal.toLocaleString()} due</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Systems */}
        <div style={{ height: 1, background: t.border, margin: '12px 0 16px' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0 0 8px 12px' }}>
          <div style={{ flex: 1, fontSize: FONT.size.base, color: t.text2, fontWeight: FONT.weight.semibold }}>
            Systems <span style={{ marginLeft: 4, fontSize: FONT.size.xs, color: t.text4, fontWeight: FONT.weight.medium,
              fontVariantNumeric: 'tabular-nums' }}>{stats.length}</span>
          </div>
          <button type="button" className="mb-nav-btn" onClick={() => onOpenExplorer(query)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 32, padding: '0 10px', border: 'none',
              borderRadius: 14, background: 'transparent', color: t.navActiveText, cursor: 'pointer', fontFamily: 'inherit',
              fontSize: FONT.size.sm, fontWeight: FONT.weight.semibold }}>
            <IconLayers size={14} /> Explore
          </button>
          <button type="button" className="mb-nav-btn" onClick={onManageSystems} aria-label="Manage systems" title="Manage systems"
            style={{ ...iconBtn(t, false), width: 32, height: 32 }}>
            <IconSettings size={14} />
          </button>
        </div>

        <label style={{ position: 'relative', display: 'block', margin: '0 0 12px' }}>
          <span className="mb-sr-only">Find a system</span>
          <IconSearch size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: t.text4, pointerEvents: 'none' }} />
          <input className="mb-nav-input" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onSearchKey}
            placeholder="Find a system" type="search" enterKeyHint="go" autoComplete="off" spellCheck={false}
            style={{ width: '100%', boxSizing: 'border-box', height: 36, padding: '0 32px 0 34px', borderRadius: 16,
              border: `1px solid ${t.border}`, background: t.surface2, color: t.text, fontFamily: 'inherit',
              fontSize: FONT.size.base, outline: 'none', transition: `border-color ${MOTION.fast} ${MOTION.ease}, background ${MOTION.fast} ${MOTION.ease}` }} />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search"
              style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)', width: 28, height: 28,
                border: 'none', background: 'none', color: t.text4, cursor: 'pointer', borderRadius: 14,
                display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <IconX size={13} />
            </button>
          )}
        </label>

        <div ref={listRef} onKeyDown={onListKey}>
          {matches ? (
            matches.length ? (
              <>
                <GroupLabel t={t}>{matches.length} match{matches.length === 1 ? '' : 'es'}</GroupLabel>
                {matches.map(s => row(s, { showProgress: s.count > 0 }))}
              </>
            ) : (
              <div style={{ padding: '12px', fontSize: FONT.size.sm, color: t.text4, lineHeight: 1.5 }}>
                No system matches “{query.trim()}”
              </div>
            )
          ) : (
            <>
              {recent.length > 0 && (
                <>
                  <GroupLabel t={t}>Recently studied</GroupLabel>
                  {recent.map(s => row(s, { keyPrefix: 'recent-', caption: `Studied ${timeAgo(s.lastStudied)}` }))}
                  <div style={{ height: 8 }} />
                </>
              )}
              <GroupLabel t={t}>All systems</GroupLabel>
              {withEntries.map(s => row(s, { showProgress: true }))}
              {empty.length > 0 && (collapseEmpty && !showEmpty ? (
                <button type="button" className="mb-nav-row" onClick={() => setShowEmpty(true)}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 36, padding: '0 12px',
                    border: 'none', background: 'none', borderRadius: 16, cursor: 'pointer', color: t.text4, fontFamily: 'inherit',
                    fontSize: FONT.size.sm, fontWeight: FONT.weight.medium, textAlign: 'left' }}>
                  <IconChevronDown size={13} /> {empty.length} more with no entries yet
                </button>
              ) : empty.map(s => row(s)))}
            </>
          )}
        </div>
      </div>

      {/* Account footer — phones only; with a rail, the rail's own theme and
          account buttons sit right beside this panel. */}
      {mode === 'phone' && (
      <div style={{ flexShrink: 0, borderTop: `1px solid ${t.border}`, padding: '8px 12px 12px', display: 'flex',
        alignItems: 'center', gap: 8 }}>
        <button ref={accountBtn} type="button" className="mb-nav-btn"
          onClick={() => setAccount(a => (a ? null : accountBtn.current.getBoundingClientRect()))}
          aria-haspopup="menu" aria-expanded={!!account} aria-label="Account, data and settings"
          style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, height: 44, padding: '0 8px',
            border: 'none', borderRadius: 16, background: account ? t.surface2 : 'transparent', cursor: 'pointer',
            fontFamily: 'inherit', textAlign: 'left', color: t.text2 }}>
          <Avatar t={t} user={user} size={30} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: FONT.size.base, fontWeight: FONT.weight.semibold, color: t.text,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{username}</span>
            <span style={{ display: 'block', fontSize: FONT.size.xs, color: t.text4 }}>Account &amp; data</span>
          </span>
          <IconMoreVertical size={16} style={{ color: t.text4, flexShrink: 0 }} />
        </button>
        <button type="button" className="mb-nav-btn" onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} title={isDark ? 'Light mode' : 'Dark mode'}
          style={{ ...iconBtn(t, false), width: 44, height: 44 }}>
          <ThemeGlyph isDark={isDark} size={18} />
        </button>
      </div>
      )}

      <AccountMenu t={t} open={!!account} anchor={account} placement="up" user={user} entryCount={entryCount}
        onClose={(refocus) => { setAccount(null); if (refocus) accountBtn.current?.focus(); }}
        onManageSystems={onManageSystems} onExport={onExport} onImport={onImport} onLogout={onLogout} />
    </div>
  );
}

function iconBtn(t, on) {
  return { width: 36, height: 36, borderRadius: 14, border: 'none', cursor: 'pointer', flexShrink: 0, padding: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: on ? t.navActiveBg : 'transparent', color: on ? t.navActiveText : t.text3 };
}

function GroupLabel({ t, children }) {
  return (
    <div style={{ padding: '4px 12px', fontSize: FONT.size.xs, color: t.text4, fontWeight: FONT.weight.medium }}>{children}</div>
  );
}

// One system in the panel's list: colour dot, name, due, entry count, and
// (in All systems) a thin progress line; Recently studied shows when instead.
function SystemRow({ t, s, active, onClick, caption, showProgress, isDark }) {
  const status = systemStatus(s);
  const pct = progressPct(s);
  return (
    <button type="button" className={`mb-nav-row${active ? ' mb-nav-row--active' : ''}`} onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={`${s.name}: ${s.count} entries${s.dueCount ? `, ${s.dueCount} due` : ''}${status === 'completed' ? ', all reviewed' : ''}`}
      style={{ display: 'block', width: '100%', padding: '8px 12px', border: 'none', borderRadius: 16, cursor: 'pointer',
        textAlign: 'left', fontFamily: 'inherit', background: active ? `${s.color}1c` : 'transparent', marginBottom: 2,
        boxShadow: active ? `inset 3px 0 0 ${s.color}` : 'none' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: s.color, flexShrink: 0,
          opacity: s.count ? 1 : 0.45 }} />
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontSize: FONT.size.base, fontWeight: active ? FONT.weight.semibold : FONT.weight.medium,
          color: active ? t.text : s.count ? t.text2 : t.text4 }}>{s.name}</span>
        {status === 'completed' && <CompletedMark t={t} />}
        <DuePill t={t} count={s.dueCount} strong={active} />
        {s.count > 0 && (
          <span style={{ fontSize: FONT.size.xs, color: t.text4, fontVariantNumeric: 'tabular-nums', minWidth: 18, textAlign: 'right',
            flexShrink: 0 }}>{s.count}</span>
        )}
      </span>
      {caption && <span style={{ display: 'block', marginTop: 2, paddingLeft: 16, fontSize: FONT.size.xs, color: t.text4 }}>{caption}</span>}
      {showProgress && s.count > 0 && (
        <span style={{ display: 'block', marginTop: 8, paddingLeft: 16 }}><ProgressBar t={t} pct={pct} color={s.color} isDark={isDark} /></span>
      )}
    </button>
  );
}

