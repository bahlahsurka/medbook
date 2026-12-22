// components/nav/SystemsExplorer.js
//
// A dedicated, roomy place to browse every system: search, status filters
// (same definitions as the Dashboard's System Progress), a sort, a
// Recently-studied strip, and a grid of system cards showing the existing
// counts, due numbers and review progress. Each tile carries the system's
// monogram inside a ring that fills with review progress. Opens beside the rail on wider
// windows and full screen on phones. Choosing a system opens its notes.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import PillSlider from '../PillSlider';
import { FONT, MOTION } from '../../lib/theme';
import { timeAgo } from '../../lib/timeAgo';
import { IconSearch, IconX, IconChevronLeft, IconChevronDown, IconSettings } from '../../lib/icons';
import { EXPLORER_FILTERS, EXPLORER_SORTS, matchesFilter, systemMatches, sortSystems, recentSystems,
  systemStatus, progressPct, totalDue, monogram } from '../../lib/navSystems';
import { DuePill, ProgressBar, CompletedMark } from './navParts';
import { ensureDarkContrastFloor } from '../../lib/colorContrast';
import ClearInputButton from '../ClearInputButton';

const SORT_KEY = 'mb.nav.explorerSort';

// The search, sort and filters are the top of the list, so scrolling down
// carries them away with the content: attached to the finger, no gap.
// Further down, scrolling up slides them in over the cards ("shown") and
// scrolling down slides them out again ("leaving"), after which they're back
// in their own place ("flow"). They only ever slide where there are cards
// behind them; closer to the top than their own height, they'd uncover the
// empty space they came from.
const TRAVEL_DOWN = 24, TRAVEL_UP = 32;
function useCollapsingControls(scrollRef, controlsRef) {
  const [mode, setMode] = useState('flow');
  const [past, setPast] = useState(false); // scrolled beyond the search field
  const mark = useRef({ last: 0, turn: 0, down: false });
  const collapsed = mode === 'leaving' || (mode === 'flow' && past);

  // Transforms are set here, not in render, so a change of direction mid-slide
  // turns around from wherever the block is.
  const prev = useRef('flow');
  useLayoutEffect(() => {
    const el = controlsRef.current, from = prev.current;
    prev.current = mode;
    if (mode === from) return;
    if (mode === 'leaving') { el.style.transform = 'translateY(-100%)'; return; }
    if (mode === 'flow' || from === 'flow') {
      el.style.transition = 'none';
      el.style.transform = mode === 'flow' ? '' : `translateY(${-Math.min(mark.current.last, el.offsetHeight)}px)`;
      el.getBoundingClientRect(); // commit the starting point
      el.style.transition = '';
    }
    if (mode === 'shown') el.style.transform = 'translateY(0)';
  }, [mode, controlsRef]);

  const onScroll = () => {
    const el = scrollRef.current, h = controlsRef.current.offsetHeight;
    const y = Math.max(0, Math.min(el.scrollTop, el.scrollHeight - el.clientHeight)); // ignores iOS's bounce
    const m = mark.current;
    if (y === m.last) return;
    const down = y > m.last;
    if (down !== m.down) { m.down = down; m.turn = m.last; } // a wobble shouldn't toggle it
    m.last = y;
    setPast(y > h / 2);
    if (y === 0 || (mode === 'leaving' && y < h)) setMode('flow');
    else if (y >= h && down && mode === 'shown' && y - m.turn > TRAVEL_DOWN) {
      setMode(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'flow' : 'leaving');
    } else if (y >= h && !down && mode !== 'shown' && m.turn - y > TRAVEL_UP) setMode('shown');
    // Scrolling the results also puts the phone's keyboard away.
    if (down && y >= h && controlsRef.current.contains(document.activeElement) && y - m.turn > TRAVEL_DOWN) document.activeElement.blur();
  };
  const reset = () => { // a new search, filter or sort starts from the top
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    mark.current = { last: 0, turn: 0, down: false };
    setPast(false);
    setMode('flow');
  };
  const expand = () => { mark.current.turn = mark.current.last; mark.current.down = false; setMode('shown'); };
  const onTransitionEnd = (e) => { if (e.target === controlsRef.current && mode === 'leaving') setMode('flow'); };
  return { mode, collapsed, onScroll, onTransitionEnd, reset, expand };
}

export default function SystemsExplorer({ t, isDark, full, width, initialQuery = '', stats, activeSystem, inSystem,
  onOpenSystem, onClose, onManage, autoFocusSearch, sheetRef }) {
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState('all');
  const [sort, setSortState] = useState(() => {
    try { return localStorage.getItem(SORT_KEY) || 'yours'; } catch { return 'yours'; }
  });
  const setSort = (v) => { setSortState(v); try { localStorage.setItem(SORT_KEY, v); } catch { /* unavailable */ } };
  const searchRef = useRef(null);
  const gridRef = useRef(null);
  const scrollRef = useRef(null);
  const controlsRef = useRef(null);
  const [controlsH, setControlsH] = useState(0);
  const { mode, collapsed, onScroll, onTransitionEnd, reset, expand } = useCollapsingControls(scrollRef, controlsRef);
  useLayoutEffect(() => {
    const el = controlsRef.current;
    const read = () => setControlsH(el.offsetHeight);
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Any change to what's listed: back to the top with the controls open.
  const listed = useRef(null);
  useEffect(() => {
    const key = `${query}|${filter}|${sort}`;
    if (listed.current !== null && listed.current !== key) reset();
    listed.current = key;
  });
  // Flushed, so the field is on screen when focused, and focused inside the
  // tap itself, which is the only time a phone opens its keyboard.
  const openSearch = () => { flushSync(expand); searchRef.current?.focus({ preventScroll: true }); };

  useEffect(() => {
    if (autoFocusSearch) searchRef.current?.focus({ preventScroll: true });
    else sheetRef?.current?.focus({ preventScroll: true });
  }, [autoFocusSearch, sheetRef]);

  const searched = useMemo(() => stats.filter(s => systemMatches(s.name, query)), [stats, query]);
  const counts = useMemo(() => {
    const c = {};
    for (const f of EXPLORER_FILTERS) c[f.key] = searched.filter(s => matchesFilter(s, f.key)).length;
    return c;
  }, [searched]);
  const shown = useMemo(() => sortSystems(searched.filter(s => matchesFilter(s, filter)), sort), [searched, filter, sort]);
  const recent = useMemo(() => recentSystems(stats, 3), [stats]);
  const browsing = !query.trim() && filter === 'all';
  const entries = stats.reduce((n, s) => n + s.count, 0);
  const due = totalDue(stats);

  // Arrow keys move between cards by position (the grid reflows with width).
  const onGridKey = (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const cards = Array.from(gridRef.current?.querySelectorAll('.mb-nav-card') || []);
    const i = cards.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    if (e.key === 'Home') { cards[0].focus(); return; }
    if (e.key === 'End') { cards[cards.length - 1].focus(); return; }
    if (e.key === 'ArrowRight') { cards[Math.min(cards.length - 1, i + 1)].focus(); return; }
    if (e.key === 'ArrowLeft') { cards[Math.max(0, i - 1)].focus(); return; }
    const r = cards[i].getBoundingClientRect();
    const down = e.key === 'ArrowDown';
    let best = null; let bestScore = Infinity;
    for (const c of cards) {
      const q = c.getBoundingClientRect();
      if (down ? q.top <= r.top + 4 : q.top >= r.top - 4) continue;
      const score = Math.abs(q.top - r.top) * 4 + Math.abs(q.left - r.left);
      if (score < bestScore) { bestScore = score; best = c; }
    }
    if (best) best.focus();
    else if (!down) searchRef.current?.focus();
  };

  const pad = full ? 18 : 28;
  return (
    <div ref={sheetRef} role="dialog" aria-modal="true" aria-labelledby="mb-explorer-title" tabIndex={-1}
      className="mb-sx"
      style={{ width: full ? '100%' : width, height: '100%', display: 'flex', flexDirection: 'column', background: t.bg,
        fontFamily: 'Inter,sans-serif', outline: 'none', boxSizing: 'border-box' }}>
      {/* Touch screens: filters, sort and header buttons are 44px targets. */}
      <style>{`@media (pointer: coarse) { .mb-sx .mb-nav-chip, .mb-sx .mb-nav-select, .mb-sx .mb-nav-btn { min-height: 44px; min-width: 44px; } }
        .mb-sx-ring circle:last-child { transition: stroke-dashoffset 700ms cubic-bezier(0.22, 1, 0.36, 1); }
        /* Transform only, so the list never re-lays out. */
        .mb-sx-controls { transition: transform 300ms cubic-bezier(0.32, 0.72, 0, 1); }
        .mb-sx-find, .mb-sx-now { opacity: 0; transition: opacity 160ms ease, transform 200ms cubic-bezier(0.23, 1, 0.32, 1); }
        .mb-sx-find { transform: scale(0.9); pointer-events: none; }
        .mb-sx-find--on, .mb-sx-now--on { opacity: 1; transform: none; pointer-events: auto; }
        @media (prefers-reduced-motion: reduce) {
          .mb-sx-ring circle:last-child, .mb-sx-controls { transition: none; }
          .mb-sx-find, .mb-sx-now { transition: opacity 160ms ease; transform: none; }
        }`}</style>
      {/* Title bar: always visible. When the controls are away it also says
          what's being listed and offers the search back. */}
      <div style={{ padding: `${full ? 10 : 20}px ${pad}px 6px`, flexShrink: 0, background: t.bg, position: 'relative', zIndex: 2,
        boxShadow: `0 1px 0 ${collapsed ? t.border : 'transparent'}`, transition: 'box-shadow 200ms ease' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}>
          {full && (
            <button type="button" className="mb-nav-btn" onClick={onClose} aria-label="Back"
              style={{ width: 38, height: 38, borderRadius: 16, border: 'none', background: 'transparent', color: t.text2,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', marginLeft: -8 }}>
              <IconChevronLeft size={20} />
            </button>
          )}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <h2 id="mb-explorer-title" style={{ margin: 0, fontSize: full ? FONT.size.xl : FONT.size.xl2, fontWeight: FONT.weight.bold,
              color: t.text, letterSpacing: -0.3, lineHeight: 1.2 }}>Systems</h2>
            {!browsing && (
              <span className={`mb-sx-now${collapsed ? ' mb-sx-now--on' : ''}`} aria-hidden={!collapsed} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
                whiteSpace: 'nowrap', fontSize: FONT.size.sm, color: t.text3 }}>
                {[query.trim() && `“${query.trim()}”`, filter !== 'all' && EXPLORER_FILTERS.find(f => f.key === filter)?.label].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
          <button type="button" className={`mb-nav-btn mb-sx-find${collapsed ? ' mb-sx-find--on' : ''}`} onClick={openSearch} aria-label="Search and filter systems"
            aria-hidden={!collapsed} tabIndex={collapsed ? 0 : -1}
            style={{ width: 40, height: 40, borderRadius: 16, border: 'none', background: 'transparent', color: t.text2, cursor: 'pointer', flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <IconSearch size={18} />
          </button>
          {onManage && (
            <button type="button" className="mb-nav-btn" onClick={onManage} title="Add, rename, recolour, reorder or remove systems"
              style={{ minHeight: 40, padding: '0 14px', border: `1px solid ${t.borderStrong}`, background: t.surface, color: t.text2,
                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, fontSize: FONT.size.md, fontWeight: FONT.weight.medium,
                flexShrink: 0, fontFamily: 'inherit' }}>
              <IconSettings size={16} /> {full ? 'Manage' : 'Manage systems'}
            </button>
          )}
          {!full && (
            <button type="button" className="mb-nav-btn" onClick={onClose} aria-label="Close systems explorer" title="Close (Esc)"
              style={{ width: 38, height: 38, borderRadius: 16, border: 'none', background: 'transparent', color: t.text3,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <IconX size={18} />
            </button>
          )}
        </div>
      </div>

      <div ref={scrollRef} onScroll={onScroll} className="mb-nav-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch',
        padding: `0 ${pad}px ${pad}px`, scrollPaddingTop: controlsH + 6 }}>
      <div ref={controlsRef} className="mb-sx-controls" onTransitionEnd={onTransitionEnd}
        style={{ position: mode === 'flow' ? 'relative' : 'sticky', top: 0, zIndex: 1, background: t.bg, margin: `0 -${pad}px 6px`, padding: `0 ${pad}px 14px` }}>
        <div style={{ fontSize: FONT.size.sm, color: t.text3, marginBottom: 12, paddingLeft: full ? 40 : 0 }}>
          {stats.length} systems · {entries.toLocaleString()} entries{due > 0 ? ` · ${due.toLocaleString()} due` : ''}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <label style={{ position: 'relative', flex: '1 1 240px', minWidth: 0 }}>
            <span className="mb-sr-only">Search systems</span>
            <IconSearch size={16} style={{ position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)', color: t.text4, pointerEvents: 'none' }} />
            <input ref={searchRef} className="mb-nav-input" type="search" value={query} onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && shown.length) { e.preventDefault(); onOpenSystem(shown[0].name); }
                else if (e.key === 'ArrowDown') { e.preventDefault(); gridRef.current?.querySelector('.mb-nav-card')?.focus(); }
                else if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery(''); }
              }}
              placeholder="Search systems" autoComplete="off" spellCheck={false} enterKeyHint="go"
              style={{ width: '100%', boxSizing: 'border-box', height: 44, padding: '0 36px 0 40px', borderRadius: 18,
                border: `1px solid ${t.border}`, background: t.surface, color: t.text, fontFamily: 'inherit',
                fontSize: FONT.size.md, outline: 'none', transition: `border-color ${MOTION.fast} ${MOTION.ease}` }} />
            <ClearInputButton value={query} onClear={() => setQuery('')} right={9} />
          </label>
          <label style={{ position: 'relative', flex: '0 0 auto' }}>
            <span className="mb-sr-only">Sort systems</span>
            <select className="mb-nav-select" value={sort} onChange={e => setSort(e.target.value)}
              style={{ appearance: 'none', WebkitAppearance: 'none', height: 44, padding: '0 36px 0 14px', borderRadius: 18,
                border: `1px solid ${t.border}`, background: t.surface, color: t.text2, fontFamily: 'inherit',
                fontSize: FONT.size.sm, fontWeight: FONT.weight.medium, cursor: 'pointer', outline: 'none' }}>
              {EXPLORER_SORTS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
            <IconChevronDown size={14} style={{ position: 'absolute', right: 13, top: '50%', transform: 'translateY(-50%)',
              color: t.text4, pointerEvents: 'none' }} />
          </label>
        </div>

        <div role="group" aria-label="Filter systems" className="mb-pill-track" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
          <PillSlider style={{ background: t.navActiveBg, border: `1px solid ${t.navActiveBorder}`, borderRadius: 999 }} />
          {EXPLORER_FILTERS.filter(f => f.key === 'all' || counts[f.key] > 0 || filter === f.key).map(f => {
            const on = filter === f.key;
            return (
              <button key={f.key} type="button" className="mb-nav-chip" aria-pressed={on} onClick={() => setFilter(f.key)}
                style={{ height: 32, padding: '0 12px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: FONT.size.sm, fontWeight: on ? FONT.weight.semibold : FONT.weight.medium,
                  border: `1px solid ${on ? t.navActiveBorder : t.border}`, background: on ? t.navActiveBg : 'transparent',
                  color: on ? t.navActiveText : t.text3, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {f.label}
                <span style={{ fontVariantNumeric: 'tabular-nums', opacity: on ? 0.9 : 0.75 }}>{counts[f.key]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Results */}
        <div ref={gridRef} onKeyDown={onGridKey}>
          {browsing && recent.length > 0 && (
            <section aria-label="Recently studied" style={{ marginBottom: 22 }}>
              <SectionLabel t={t}>Recently studied</SectionLabel>
              <div className="mb-stagger" style={{ display: 'grid', gap: full ? 10 : 14, '--d': '80ms',
                gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${full ? 260 : 300}px), 1fr))` }}>
                {recent.map(s => (
                  <SystemTile key={`recent-${s.name}`} featured t={t} isDark={isDark} s={s} active={inSystem && s.name === activeSystem}
                    onClick={() => onOpenSystem(s.name)} />
                ))}
              </div>
            </section>
          )}
          <section aria-label={browsing ? 'All systems' : 'Results'}>
            <SectionLabel t={t}>
              {browsing ? 'All systems' : (EXPLORER_FILTERS.find(f => f.key === filter)?.label || 'Results')}
              <span style={{ fontWeight: FONT.weight.medium, letterSpacing: 0 }}> · {shown.length}</span>
            </SectionLabel>
            {shown.length ? (
              <div className="mb-stagger" style={{ ...gridStyle(full), '--d': '40ms' }}>
                {shown.map(s => (
                  <SystemTile key={s.name} t={t} isDark={isDark} s={s} active={inSystem && s.name === activeSystem}
                    onClick={() => onOpenSystem(s.name)} />
                ))}
              </div>
            ) : (
              <div style={{ padding: '36px 12px', textAlign: 'center', color: t.text4, fontSize: FONT.size.base, lineHeight: 1.6 }}>
                No systems match{query.trim() ? <> “{query.trim()}”</> : ' this filter'}.
                <div>
                  <button type="button" className="mb-nav-btn" onClick={() => { setQuery(''); setFilter('all'); }}
                    style={{ marginTop: 10, height: 34, padding: '0 14px', borderRadius: 14, border: `1px solid ${t.border}`,
                      background: t.surface, color: t.text2, cursor: 'pointer', fontFamily: 'inherit', fontSize: FONT.size.sm,
                      fontWeight: FONT.weight.semibold }}>
                    Show all systems
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function gridStyle(full) {
  return { display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${full ? 156 : 196}px), 1fr))`, gap: full ? 10 : 14 };
}

function SectionLabel({ t, children }) {
  return (
    <div style={{ fontSize: FONT.size.sm, color: t.text3, fontWeight: FONT.weight.medium, margin: '8px 2px 8px' }}>{children}</div>
  );
}

// The system's monogram inside a ring that fills with review progress.
function ProgressRing({ t, isDark, s, pct, size }) {
  const stroke = size >= 52 ? 4 : 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const ink = ensureDarkContrastFloor(s.color, isDark);
  return (
    <span style={{ position: 'relative', width: size, height: size, flexShrink: 0, display: 'inline-flex',
      alignItems: 'center', justifyContent: 'center' }}>
      <svg className="mb-sx-ring" width={size} height={size} aria-hidden style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={t.surface3} strokeWidth={stroke} />
        {s.count > 0 && pct > 0 && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={ink} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, pct) / 100)} />
        )}
      </svg>
      <span aria-hidden style={{ width: size - stroke * 2 - 6, height: size - stroke * 2 - 6, borderRadius: '50%',
        background: `${s.color}${isDark ? '26' : '1a'}`, color: ink, display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: size >= 52 ? 15 : 13, fontWeight: FONT.weight.semibold, letterSpacing: 0.2 }}>
        {monogram(s.name)}
      </span>
    </span>
  );
}

// One system. Grid tile: ring + due on top, name, history, then progress.
// `featured` (Recently studied): a wider card, ring beside the text, with a
// progress line under it.
function SystemTile({ t, isDark, s, active, onClick, featured = false }) {
  const status = systemStatus(s);
  const pct = progressPct(s);
  const meta = s.count === 0 ? 'No entries yet'
    : s.lastStudied ? `${s.count} entries · ${timeAgo(s.lastStudied)}`
    : `${s.count} entries · not studied yet`;
  const name = (
    <span style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: featured ? FONT.size.lg : FONT.size.md,
      fontWeight: FONT.weight.semibold, color: t.text, lineHeight: 1.3 }}>
      <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>
        {s.name}
      </span>
      {status === 'completed' && <span style={{ marginTop: 2 }}><CompletedMark t={t} size={featured ? 18 : 16} /></span>}
    </span>
  );
  return (
    <button type="button" className={`mb-nav-card${active ? ' mb-nav-card--active' : ''}`} onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={`${s.name}: ${s.count} entries, ${pct}% reviewed${s.dueCount ? `, ${s.dueCount} due` : ''}`}
      style={{ position: 'relative', display: 'flex', flexDirection: featured ? 'row' : 'column', alignItems: featured ? 'center' : 'stretch',
        gap: featured ? 16 : 12, minHeight: featured ? 108 : 148, padding: featured ? '18px 20px' : '16px 16px 15px',
        textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', borderRadius: 22, overflow: 'hidden', boxSizing: 'border-box',
        border: `1px solid ${active ? s.color : t.border}`,
        background: active ? `${s.color}${isDark ? '1f' : '12'}` : t.surface,
        opacity: s.count ? 1 : 0.72 }}>
      {featured ? (
        <>
          <ProgressRing t={t} isDark={isDark} s={s} pct={pct} size={58} />
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {name}
            <span style={{ fontSize: FONT.size.xs, color: t.text4 }}>{meta}</span>
            {s.count > 0 && (
              <span style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
                <span style={{ flex: 1 }}><ProgressBar t={t} pct={pct} color={s.color} height={4} isDark={isDark} /></span>
                <span style={{ fontSize: FONT.size.xs, color: t.text3, fontWeight: FONT.weight.semibold, fontVariantNumeric: 'tabular-nums' }}>{pct}%</span>
                <DuePill t={t} count={s.dueCount} strong />
              </span>
            )}
          </span>
        </>
      ) : (
        <>
          <span style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
            <ProgressRing t={t} isDark={isDark} s={s} pct={pct} size={46} />
            {s.dueCount > 0 && (
              <span style={{ padding: '3px 9px', borderRadius: 999, background: t.navActiveBg, lineHeight: 1 }}>
                <DuePill t={t} count={s.dueCount} strong />
              </span>
            )}
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            {name}
            <span style={{ fontSize: FONT.size.xs, color: t.text4, lineHeight: 1.4 }}>{meta}</span>
          </span>
          <span style={{ marginTop: 'auto', fontSize: FONT.size.xs, color: t.text3, fontWeight: FONT.weight.medium,
            fontVariantNumeric: 'tabular-nums' }}>
            {s.count > 0 ? <><span style={{ color: t.text, fontWeight: FONT.weight.semibold }}>{pct}%</span> reviewed</> : 'Add notes to start'}
          </span>
        </>
      )}
    </button>
  );
}
