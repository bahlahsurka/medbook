// components/nav/SystemsExplorer.js
//
// A dedicated, roomy place to browse every system: search, status filters
// (same definitions as the Dashboard's System Progress), a sort, a
// Recently-studied strip, and a grid of system cards showing the existing
// counts, due numbers and review progress. Opens beside the rail on wider
// windows and full screen on phones. Choosing a system opens its notes.
import { useEffect, useMemo, useRef, useState } from 'react';
import { FONT, MOTION } from '../../lib/theme';
import { timeAgo } from '../../lib/timeAgo';
import { IconSearch, IconX, IconChevronLeft, IconChevronDown, IconSettings } from '../../lib/icons';
import { EXPLORER_FILTERS, EXPLORER_SORTS, matchesFilter, systemMatches, sortSystems, recentSystems,
  systemStatus, progressPct, totalDue } from '../../lib/navSystems';
import { DuePill, ProgressBar, CompletedMark } from './navParts';
import ClearInputButton from '../ClearInputButton';

const SORT_KEY = 'mb.nav.explorerSort';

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
        .mb-sx .mb-sx-row:hover:not(.mb-nav-card--active) { transform: none; box-shadow: none; background: ${t.surface2} !important; }
        .mb-sx .mb-sx-row { translate: none !important; }
        @media (max-width: 420px) { .mb-sx .mb-sx-progress { width: 84px !important; } }`}</style>
      {/* Header */}
      <div style={{ padding: `${full ? 14 : 24}px ${pad}px 14px`, flexShrink: 0, background: t.bg }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          {full && (
            <button type="button" className="mb-nav-btn" onClick={onClose} aria-label="Back"
              style={{ width: 38, height: 38, borderRadius: 16, border: 'none', background: 'transparent', color: t.text2,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', marginLeft: -8 }}>
              <IconChevronLeft size={20} />
            </button>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id="mb-explorer-title" style={{ margin: 0, fontSize: full ? FONT.size.xl : FONT.size.xl2, fontWeight: FONT.weight.bold,
              color: t.text, letterSpacing: -0.3, lineHeight: 1.2 }}>Systems</h2>
            <div style={{ fontSize: FONT.size.sm, color: t.text4, marginTop: 3 }}>
              {stats.length} systems · {entries.toLocaleString()} entries{due > 0 ? ` · ${due.toLocaleString()} due` : ''}
            </div>
          </div>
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

        <div role="group" aria-label="Filter systems" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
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
      <div className="mb-nav-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: `6px ${pad}px ${pad}px` }}>
        <div ref={gridRef} onKeyDown={onGridKey}>
          {browsing && recent.length > 0 && (
            <section aria-label="Recently studied" style={{ marginBottom: 22 }}>
              <SectionLabel t={t}>Recently studied</SectionLabel>
              <div className="mb-stagger" style={{ ...gridStyle(full), '--d': '80ms' }}>
                {recent.map(s => (
                  <SystemCard key={`recent-${s.name}`} t={t} isDark={isDark} s={s} active={inSystem && s.name === activeSystem}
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
              // One list panel (like the Dashboard's systems table), not a
              // grid of tiles: name, history, progress and due line up.
              <div className="mb-stagger" style={{ '--d': '40ms', background: t.surface, border: `1px solid ${t.border}`,
                borderRadius: 20, overflow: 'hidden' }}>
                {shown.map((s, i) => (
                  <SystemRow key={s.name} t={t} isDark={isDark} s={s} active={inSystem && s.name === activeSystem}
                    first={i === 0} onClick={() => onOpenSystem(s.name)} />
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
  return { display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${full ? 150 : 200}px), 1fr))`, gap: full ? 10 : 12 };
}

function SectionLabel({ t, children }) {
  return (
    <div style={{ fontSize: FONT.size.sm, color: t.text3, fontWeight: FONT.weight.medium, margin: '8px 2px 8px' }}>{children}</div>
  );
}

function SystemRow({ t, isDark, s, active, first, onClick }) {
  const status = systemStatus(s);
  const pct = progressPct(s);
  const meta = s.count === 0 ? 'No entries yet'
    : s.lastStudied ? `${s.count} entries · ${timeAgo(s.lastStudied)}`
    : `${s.count} entries · not studied yet`;
  return (
    <button type="button" className={`mb-nav-card mb-sx-row${active ? ' mb-nav-card--active' : ''}`} onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={`${s.name}: ${s.count} entries, ${pct}% reviewed${s.dueCount ? `, ${s.dueCount} due` : ''}`}
      style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 60, padding: '10px 16px',
        textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', border: 'none', borderRadius: 0,
        borderTop: first ? 'none' : `1px solid ${t.border}`,
        background: active ? `${s.color}${isDark ? '1f' : '12'}` : 'transparent', opacity: s.count ? 1 : 0.7 }}>
      <span aria-hidden style={{ width: 10, height: 10, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: FONT.size.md, fontWeight: FONT.weight.semibold, color: t.text,
          lineHeight: 1.3 }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</span>
          {status === 'completed' && <CompletedMark t={t} size={16} />}
        </span>
        <span style={{ display: 'block', marginTop: 2, fontSize: FONT.size.xs, color: t.text4 }}>{meta}</span>
      </span>
      {s.count > 0 && (
        <span className="mb-sx-progress" style={{ display: 'flex', alignItems: 'center', gap: 8, width: 132, flexShrink: 0 }}>
          <span style={{ flex: 1 }}><ProgressBar t={t} pct={pct} color={s.color} height={4} isDark={isDark} /></span>
          <span style={{ fontSize: FONT.size.xs, color: t.text3, fontWeight: FONT.weight.semibold, fontVariantNumeric: 'tabular-nums',
            minWidth: 30, textAlign: 'right' }}>{pct}%</span>
        </span>
      )}
      <span style={{ minWidth: 48, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}><DuePill t={t} count={s.dueCount} strong /></span>
    </button>
  );
}

function SystemCard({ t, isDark, s, active, onClick }) {
  const status = systemStatus(s);
  const pct = progressPct(s);
  const meta = s.count === 0 ? 'No entries yet'
    : s.lastStudied ? `${s.count} entries · ${timeAgo(s.lastStudied)}`
    : `${s.count} entries · not studied yet`;
  return (
    <button type="button" className={`mb-nav-card${active ? ' mb-nav-card--active' : ''}`} onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={`${s.name}: ${s.count} entries, ${pct}% reviewed${s.dueCount ? `, ${s.dueCount} due` : ''}`}
      style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 10, minHeight: 112, padding: '14px 15px 14px',
        textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', borderRadius: 20, overflow: 'hidden',
        border: `1px solid ${active ? s.color : t.border}`,
        background: active ? `${s.color}${isDark ? '1f' : '12'}` : t.surface,
        opacity: s.count ? 1 : 0.78 }}>
      <span style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: s.color, flexShrink: 0, marginTop: 7,
          opacity: s.count ? 1 : 0.5 }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: FONT.size.md, fontWeight: FONT.weight.semibold, color: t.text, lineHeight: 1.3,
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>
          {s.name}
        </span>
        {status === 'completed' && <CompletedMark t={t} size={18} />}
      </span>
      <span style={{ fontSize: FONT.size.xs, color: t.text4, lineHeight: 1.4 }}>{meta}</span>
      <span style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
        {s.count > 0 ? (
          <>
            <span style={{ flex: 1 }}><ProgressBar t={t} pct={pct} color={s.color} height={4} isDark={isDark} /></span>
            <span style={{ fontSize: FONT.size.xs, color: t.text3, fontWeight: FONT.weight.semibold, fontVariantNumeric: 'tabular-nums',
              minWidth: 30, textAlign: 'right' }}>{pct}%</span>
          </>
        ) : <span style={{ flex: 1 }} />}
        <DuePill t={t} count={s.dueCount} strong />
      </span>
    </button>
  );
}
