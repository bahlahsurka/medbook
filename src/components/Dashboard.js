import { useMemo, useState, useEffect } from 'react';
import PillSlider from './PillSlider';
import { useTheme, SPACE, RADIUS, FONT, MOTION, elevation, fs } from '../lib/theme';
import { computeOverallProgress, fetchDailyActivity, formatTimeSpent, formatCoveragePct } from '../lib/syllabusProgress';
import { buildForecast, oldestDueDays, buildSystemRows, filterSystemRows, sortSystemRows, countByFilter,
  addedSince, recentEntries, SYSTEM_FILTERS } from '../lib/dashboardModel';
import { ensureDarkContrastFloor, softBarFill } from '../lib/colorContrast';
import { SYS_COLOR } from '../lib/constants';
import { IconPlus, IconChart, IconChevronDown, IconChevronRight } from '../lib/icons';
import { CountUp } from '../lib/motion';
import { mutedText } from './profile/fields';
import Greeting from './profile/Greeting';
import TodayPlan from './TodayPlan';
import { useStudyPlan } from '../lib/studyPlan';

// ─── Dashboard ───────────────────────────────────────────────────────────
//
// A study home in three bands, most urgent first:
//   1. Today: what's due now with the one primary action (Start review),
//      beside a 7-day forecast of what's scheduled next, so the student
//      sees today's load in the context of the week.
//   2. Four figures: syllabus coverage (with its bar), reviews and study
//      time today, and entries added this week.
//   3. Systems: ONE sortable, filterable table holding both what's due and
//      how covered each system is (these used to be two separate lists of
//      the same systems), beside the most recently added entries.
//
// With an exam ahead, bands 1 and 2 give way to the study plan (TodayPlan.js):
// today's number there is the same one My Profile shows, and the figures move
// into the headings they belong to.
//
// The chrome stays neutral; colour is used where it means something: the
// accent marks what's due (today's bar, the due counts, Start review) and
// each system keeps its own colour on its dot and coverage bar.
// All data comes from lib/dashboardModel.js (pure, unit tested).

const CARD_RADIUS = 14;
const SYSTEMS_PREVIEW = 8;
const SORTS = { name: 'name', due: 'due', coverage: 'coverage', entries: 'entries' };

/** today, yesterday, Friday, then 8 Aug */
function addedOn(iso) {
  const d = new Date(iso), start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const ago = Math.round((start(new Date()) - start(d)) / 86400e3);
  return ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : ago < 7 ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : shortDate(d);
}

function shortDate(d) {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// ── Today: due figure + actions ─────────────────────────────────────────
function DueNow({ t, forecast, dueSystems, oldestDays, nextDue, onStartReview, onAddEntry }) {
  const due = forecast.dueNow;
  const meta = [];
  if (due > 0) {
    meta.push(`${dueSystems} system${dueSystems === 1 ? '' : 's'}`);
    if (oldestDays > 0) meta.push(`oldest waiting ${oldestDays} day${oldestDays === 1 ? '' : 's'}`);
  }
  if (forecast.laterToday > 0) meta.push(`${forecast.laterToday} more later today`);
  return (
    <div className="mb-db-due">
      <div style={{ fontSize: FONT.size.base, color: t.text3, fontWeight: FONT.weight.medium }}>
        {due > 0 ? 'Due now' : 'All caught up'}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: SPACE.sm, marginTop: SPACE.sm }}>
        <span style={{ fontSize: fs(56), lineHeight: 1, fontWeight: FONT.weight.semibold, color: t.text,
          letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }} aria-label={due.toLocaleString()}><CountUp value={due} duration={1300} /></span>
        <span style={{ fontSize: FONT.size.md, color: t.text3 }}>{due === 1 ? 'review' : 'reviews'}</span>
      </div>
      <div style={{ fontSize: FONT.size.sm, color: t.text3, marginTop: SPACE.sm, minHeight: 18 }}>
        {due > 0 || forecast.laterToday > 0
          ? meta.join(' · ')
          : nextDue ? `Next review ${shortDate(nextDue)}` : 'Rate entries in the review queue to start scheduling'}
      </div>
      <div className="mb-db-actions" style={{ display: 'flex', gap: SPACE.sm, marginTop: SPACE.xl, flexWrap: 'wrap' }}>
        <button type="button" className={due > 0 ? 'mb-db-primary' : 'mb-db-secondary'} onClick={onStartReview}>
          {due > 0 ? 'Start review' : 'Open review queue'}
          <IconChevronRight size={16} />
        </button>
        <button type="button" className="mb-db-secondary" onClick={onAddEntry}>
          <IconPlus size={16} /> Add entry
        </button>
      </div>
    </div>
  );
}

// ── Today: 7-day forecast chart ─────────────────────────────────────────
// One series, so one accent: today's bar (solid for what's due now, a
// lighter step for what becomes due later today); the rest of the week in
// neutral ink. Counts sit on the bars; days on a hairline baseline.
function Forecast({ t, isDark, forecast }) {
  const max = Math.max(1, ...forecast.days.map(d => d.count));
  const H = 132;
  const ink = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(17,24,39,0.16)';
  const later = isDark ? 'rgba(75,130,240,0.45)' : 'rgba(37,99,235,0.35)';
  return (
    <div className="mb-db-forecast" role="img"
      aria-label={`Reviews scheduled for the next 7 days: ${forecast.days.map(d => `${d.isToday ? 'today' : d.date.toLocaleDateString('en-GB', { weekday: 'long' })} ${d.count}`).join(', ')}`}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: SPACE.sm }}>
        <div style={{ fontSize: FONT.size.base, color: t.text2, fontWeight: FONT.weight.medium }}>Next 7 days</div>
        <div style={{ fontSize: FONT.size.sm, color: t.text3, fontVariantNumeric: 'tabular-nums' }}>
          {forecast.total.toLocaleString()} scheduled
        </div>
      </div>
      <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: SPACE.sm,
        marginTop: SPACE.lg, alignItems: 'end', height: H + 22, borderBottom: `1px solid ${t.border}` }}>
        {forecast.days.map((d, i) => {
          const h = d.count > 0 ? Math.max(4, Math.round((d.count / max) * H)) : 0;
          const nowH = d.isToday && d.count > 0 ? Math.round(h * (forecast.dueNow / d.count)) : h;
          return (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', minWidth: 0 }}>
              <div className="mb-fade" style={{ '--d': `${420 + i * 70}ms`, fontSize: FONT.size.sm, marginBottom: 6, fontVariantNumeric: 'tabular-nums',
                color: d.count === 0 ? t.text4 : d.isToday ? t.text : t.text2,
                fontWeight: d.isToday ? FONT.weight.semibold : FONT.weight.regular }}>
                {d.count === 0 ? '–' : d.count.toLocaleString()}
              </div>
              <div className="mb-grow-y" style={{ width: '100%', maxWidth: 44, height: h, display: 'flex', flexDirection: 'column',
                borderRadius: '6px 6px 0 0', overflow: 'hidden', transition: `height ${MOTION.slow} ${MOTION.ease}`, '--d': `${180 + i * 70}ms` }}>
                {d.isToday ? (
                  <>
                    <div style={{ height: h - nowH, background: later }} />
                    <div style={{ height: nowH, background: t.accent }} />
                  </>
                ) : <div style={{ height: h, background: ink }} />}
              </div>
            </div>
          );
        })}
      </div>
      <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: SPACE.sm, marginTop: SPACE.sm }}>
        {forecast.days.map((d, i) => (
          <div key={i} style={{ textAlign: 'center', fontSize: FONT.size.sm, whiteSpace: 'nowrap', display: 'flex', justifyContent: 'center',
            color: d.isToday ? t.text : t.text3, fontWeight: d.isToday ? FONT.weight.medium : FONT.weight.regular }}>
            {d.isToday ? 'Today' : <>{d.date.toLocaleDateString('en-GB', { weekday: 'short' })}<span className="mb-db-daynum" style={{ marginLeft: 4 }}>{d.date.getDate()}</span></>}
          </div>
        ))}
      </div>
      {forecast.laterToday > 0 && (
        <div style={{ display: 'flex', gap: SPACE.lg, marginTop: SPACE.md, fontSize: FONT.size.sm, color: t.text3 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: t.accent }} />Due now</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: later }} />Later today</span>
        </div>
      )}
    </div>
  );
}

// ── Figures ─────────────────────────────────────────────────────────────
function Figure({ t, label, value, note, wide, children }) {
  return (
    <div className={`mb-db-card mb-db-fig${wide ? ' mb-db-fig--wide' : ''}`}>
      <div style={{ fontSize: FONT.size.sm, color: t.text3, fontWeight: FONT.weight.medium }}>{label}</div>
      <div className="mb-db-figval" style={{ fontSize: FONT.size.xl3, lineHeight: 1.1, fontWeight: FONT.weight.semibold, color: t.text,
        letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', marginTop: SPACE.sm }}>{value}</div>
      {note && <div className="mb-db-fignote" style={{ fontSize: FONT.size.sm, color: t.text3, marginTop: SPACE.xs }}>{note}</div>}
      {children}
    </div>
  );
}

// ── Systems table ───────────────────────────────────────────────────────
function SortHeader({ t, label, k, sort, onSort, align = 'left', className = '' }) {
  const active = sort.key === k;
  return (
    <button type="button" className={`mb-db-th ${className}`} onClick={() => onSort(k)}
      aria-label={`Sort by ${label.toLowerCase()}`} aria-pressed={active}
      style={{ justifyContent: align === 'right' ? 'flex-end' : 'flex-start', color: active ? t.text2 : t.text3 }}>
      {label}
      <IconChevronDown size={12} style={{ opacity: active ? 1 : 0, flexShrink: 0,
        transform: active && sort.dir === 'reverse' ? 'rotate(180deg)' : 'none', transition: `transform ${MOTION.fast} ${MOTION.ease}` }} />
    </button>
  );
}

function SystemRow({ t, isDark, row, onOpen, onReview }) {
  const color = row.color ? ensureDarkContrastFloor(row.color, isDark) : t.text4;
  const pct = formatCoveragePct(row.reviewed, row.total);
  const fill = row.total > 0 ? (row.reviewed / row.total) * 100 : 0;
  const track = isDark ? 'rgba(255,255,255,0.07)' : t.surface3;
  const done = row.reviewed === row.total;
  return (
    <div className="mb-db-row" onClick={onOpen || undefined} style={{ cursor: onOpen ? 'pointer' : 'default' }}>
      {onOpen ? (
        <button type="button" className="mb-db-name" onClick={(e) => { e.stopPropagation(); onOpen(); }}>
          <span className="mb-db-dot" style={{ background: color }} />
          <span className="mb-db-ellipsis">{row.name}</span>
        </button>
      ) : (
        <div className="mb-db-name">
          <span className="mb-db-dot" style={{ background: color }} />
          <span className="mb-db-ellipsis" style={{ color: t.text3 }}>{row.name}</span>
        </div>
      )}
      <div className="mb-db-col-due">
        {row.due > 0 && onReview ? (
          <button type="button" className="mb-db-duebtn" onClick={(e) => { e.stopPropagation(); onReview(); }}
            aria-label={`Review ${row.due} due in ${row.name}`}>
            {row.due.toLocaleString()}
          </button>
        ) : row.due > 0 ? (
          <span style={{ color: t.text2, fontVariantNumeric: 'tabular-nums' }}>{row.due}</span>
        ) : <span style={{ color: t.text4 }}>–</span>}
      </div>
      <div className="mb-db-col-cov">
        <div className="mb-db-bar" style={{ background: track }}>
          <div className="mb-grow-x" style={{ width: `${fill}%`, height: '100%', borderRadius: 'inherit', '--d': '260ms',
            background: done ? (row.color ? `${color}8c` : t.text4) : softBarFill(row.color || '#64748b', isDark),
            transition: `width ${MOTION.slow} ${MOTION.ease}` }} />
        </div>
        <span style={{ width: 52, textAlign: 'right', flexShrink: 0, color: done ? t.text3 : t.text2, fontVariantNumeric: 'tabular-nums' }}>{pct}</span>
      </div>
      <div className="mb-db-col-entries" style={{ color: t.text3, fontVariantNumeric: 'tabular-nums' }}>
        {row.reviewed}<span style={{ color: t.text4 }}> / {row.total}</span>
      </div>
    </div>
  );
}

function SystemsTable({ t, isDark, rows, note, onNavigateSystem, onReviewSystem }) {
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState({ key: SORTS.due, dir: 'natural' });
  const [expanded, setExpanded] = useState(false);
  const counts = useMemo(() => countByFilter(rows), [rows]);
  const shown = useMemo(() => sortSystemRows(filterSystemRows(rows, filter), sort.key, sort.dir), [rows, filter, sort]);
  const visible = expanded ? shown : shown.slice(0, SYSTEMS_PREVIEW);
  const onSort = (k) => setSort(s => (s.key === k ? { key: k, dir: s.dir === 'natural' ? 'reverse' : 'natural' } : { key: k, dir: 'natural' }));

  return (
    <section className="mb-db-card mb-db-systems" aria-label="Systems">
      <div className="mb-db-systems-head">
        {note ? <div><h2 className="mb-db-h2">Systems</h2><p className="mb-db-note">{note}</p></div>
          : <h2 className="mb-db-h2">Systems <span style={{ color: t.text4, fontWeight: FONT.weight.regular }}>{rows.length}</span></h2>}
        <div className="mb-db-seg mb-pill-track" role="group" aria-label="Filter systems">
          <PillSlider className="mb-db-segpill" />
          {SYSTEM_FILTERS.map(f => (
            <button key={f.key} type="button" className="mb-db-segbtn" aria-pressed={filter === f.key}
              onClick={() => { setFilter(f.key); setExpanded(false); }} disabled={f.key !== 'all' && counts[f.key] === 0}>
              {f.label}<span className="mb-db-segcount">{counts[f.key]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mb-db-thead">
        <SortHeader t={t} label="System" k={SORTS.name} sort={sort} onSort={onSort} />
        <SortHeader t={t} label="Due" k={SORTS.due} sort={sort} onSort={onSort} align="right" className="mb-db-col-due" />
        <SortHeader t={t} label="Coverage" k={SORTS.coverage} sort={sort} onSort={onSort} className="mb-db-col-cov" />
        <SortHeader t={t} label="Reviewed" k={SORTS.entries} sort={sort} onSort={onSort} align="right" className="mb-db-col-entries" />
      </div>

      <div className="mb-stagger-sm" style={{ '--d': '220ms' }}>
        {visible.map(r => (
          <SystemRow key={r.name} t={t} isDark={isDark} row={r}
            onOpen={r.uncategorized ? null : () => onNavigateSystem(r.name)}
            onReview={r.uncategorized || !onReviewSystem ? null : () => onReviewSystem(r.name)} />
        ))}
        {visible.length === 0 && (
          <div style={{ padding: `${SPACE.xl}px 0`, textAlign: 'center', fontSize: FONT.size.sm, color: t.text3 }}>No systems here</div>
        )}
      </div>

      {shown.length > SYSTEMS_PREVIEW && (
        <button type="button" className="mb-db-more" onClick={() => setExpanded(e => !e)} aria-expanded={expanded}>
          {expanded ? 'Show fewer' : `Show all ${shown.length} systems`}
          <IconChevronDown size={14} style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: `transform ${MOTION.fast} ${MOTION.ease}` }} />
        </button>
      )}
    </section>
  );
}

// ── Recently added ──────────────────────────────────────────────────────
// Collapsible: the header's chevron folds the list away (remembered on this
// device), leaving just the title and how many entries it holds.
const RECENT_COLLAPSED_KEY = 'medbook_dash_recent_collapsed';
function readRecentCollapsed() {
  try { return localStorage.getItem(RECENT_COLLAPSED_KEY) === '1'; } catch { return false; }
}

function RecentList({ t, isDark, list, note, colorOf, onOpenEntry }) {
  const [collapsed, setCollapsed] = useState(readRecentCollapsed);
  const toggle = () => setCollapsed(c => {
    const next = !c;
    try { localStorage.setItem(RECENT_COLLAPSED_KEY, next ? '1' : '0'); } catch {}
    return next;
  });
  return (
    <section className={`mb-db-card mb-db-recent${collapsed ? ' mb-db-recent--collapsed' : ''}`} aria-label="Recently added">
      <div className="mb-db-recent-head">
        <h2 className="mb-db-h2">
          Recently added
        </h2>
        <span className="mb-db-note">{note}</span>
        <button type="button" className="mb-db-collapse" onClick={toggle} aria-expanded={!collapsed}
          aria-controls="mb-db-recent-body" aria-label={collapsed ? 'Show recently added' : 'Hide recently added'}
          title={collapsed ? 'Show' : 'Hide'}>
          <IconChevronDown size={16} />
        </button>
      </div>
      <div id="mb-db-recent-body" className="mb-db-recent-body" aria-hidden={collapsed || undefined} inert={collapsed ? '' : undefined}>
      <div className="mb-db-recent-inner">
      <div className="mb-db-recent-list mb-stagger-sm" style={{ '--d': '320ms' }}>
        {list.map(e => {
          const color = ensureDarkContrastFloor(colorOf(e.system), isDark);
          return (
            <button key={e.id} type="button" className="mb-db-entry mb-keep-shape" onClick={() => onOpenEntry(e)}>
              <b className="mb-db-ellipsis">{e.title}</b>
              <span><i className="mb-db-dot" style={{ background: color }} /><span className="mb-db-ellipsis">{e.system}, {addedOn(e.created_at)}</span></span>
            </button>
          );
        })}
      </div>
      </div>
      </div>
    </section>
  );
}

export default function Dashboard({ entries, userSystems, userId, onOpenEntry, onNavigateSystem,
  onReviewSystem, onStartReview, onAddEntry, user, onCompleteProfile, onStartPlanned, onOpenProfile, onNotify }) {
  const { t, isDark } = useTheme();
  const study = useStudyPlan({ userId, entries, onNotify, examOnly: true });

  // Today's reviews and study time, from review_log (lib/syllabusProgress.js
  // fetchDailyActivity). undefined = loading (figures show "–"), null = the
  // table isn't available (those two figures are left out, never guessed).
  const [dailyActivity, setDailyActivity] = useState(undefined);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchDailyActivity(userId).then(result => {
      if (cancelled) return;
      if (result.reviewedActionsToday === null) {
        if (process.env.NODE_ENV !== 'production') {
          // eslint-disable-next-line no-console
          console.warn('[Dashboard] review_log unavailable, hiding today\'s activity — has SUPABASE_MIGRATION_INSIGHTS.sql been run?');
        }
        setDailyActivity(null);
        return;
      }
      setDailyActivity(result);
    });
    return () => { cancelled = true; };
  }, [userId]);

  const model = useMemo(() => {
    const now = new Date();
    const forecast = buildForecast(entries, now, 7);
    const rows = buildSystemRows(entries, userSystems, t.accent, now);
    let nextDue = null;
    for (const list of Object.values(entries || {})) for (const e of list) {
      if (!e.next_review) continue;
      const d = new Date(e.next_review);
      if (d > now && (!nextDue || d < nextDue)) nextDue = d;
    }
    return {
      forecast, rows, nextDue,
      oldestDays: oldestDueDays(entries, now) || 0,
      dueSystems: rows.filter(r => r.due > 0).length,
      added: addedSince(entries, now, 7),
      recent: recentEntries(entries, 6),
      overall: computeOverallProgress(entries),
    };
  }, [entries, userSystems, t.accent]);

  const colorOf = (name) => userSystems?.find(s => s.name === name)?.color || SYS_COLOR[name] || t.accent;

  // Brand-new account: nothing to summarise yet.
  if (model.overall.total === 0) {
    return (
      <>
      <div style={{ maxWidth: 1200, margin: '0 auto', display: 'grid', gap: SPACE.lg }}><Greeting user={user} onCompleteProfile={onCompleteProfile} /></div>
      <div style={{ maxWidth: 520, margin: '0 auto', textAlign: 'center', paddingTop: '10vh' }}>
        <style>{`
          .mb-dash-cta { transition: filter ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
          .mb-dash-cta:hover { filter: brightness(1.06); }
          .mb-dash-cta:active { transform: scale(0.97); }
        `}</style>
        <div style={{ width: 56, height: 56, borderRadius: RADIUS.xl, background: t.navActiveBg,
          display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
          <IconChart size={24} style={{ color: t.accent }} />
        </div>
        <div style={{ fontSize: FONT.size.xl2, fontWeight: FONT.weight.semibold, color: t.text, marginBottom: 8 }}>
          Your study home
        </div>
        <div style={{ fontSize: FONT.size.base, color: t.text3, marginBottom: 24, lineHeight: FONT.leading.relaxed }}>
          Add what you're learning and this page shows what's due, the week ahead
          and how much of each system you've covered.
        </div>
        <button className="mb-dash-cta" onClick={onAddEntry} style={{ background: t.accent, color: '#fff',
          border: 'none', borderRadius: RADIUS.md, padding: '0 24px', minHeight: 44, fontSize: FONT.size.base,
          fontWeight: FONT.weight.semibold, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <IconPlus size={16} /> Add your first entry
        </button>
      </div>
      </>
    );
  }

  const { forecast, overall } = model;
  // The plan needs an exam ahead. Until it's known whether there is one, hold its
  // place rather than show one page and swap it for another.
  const { plan } = study, deciding = !plan && (study.upcoming ? study.status === 'loading' : study.profileStatus === 'loading' || study.profileStatus === 'idle');
  const planned = !!plan || deciding;
  const showToday = dailyActivity !== null;
  const smallFigs = showToday ? 3 : 1;
  const loading = dailyActivity === undefined;
  const coverPct = formatCoveragePct(overall.reviewed, overall.total) || '0.0%';
  const coverFill = overall.total > 0 ? (overall.reviewed / overall.total) * 100 : 0;
  const shadow = isDark ? 'none' : elevation(t, 'sm');

  return (
    <div className={`mb-db${planned ? ' mb-db--plan' : ''}`}>
      <style>{`
        .mb-db { max-width: 1200px; margin: 0 auto; display: flex; flex-direction: column; gap: ${SPACE.lg}px;
        }
        .mb-db-card { background: ${t.surface}; border: 1px solid ${t.border}; border-radius: ${CARD_RADIUS}px;
          box-shadow: ${shadow}; padding: ${SPACE.xl}px; min-width: 0; }
        .mb-db--plan { container-type: inline-size; }
        .mb-db--plan .mb-db-card { border: 0; border-radius: 22px; box-shadow: none; }
        .mb-db-hold { min-height: 270px; }
        .mb-db-new { display: inline-flex; align-items: center; gap: 8px; flex: none; min-height: 44px; padding: 0 18px 0 14px; border: 1px solid ${t.border}; background: ${t.surface};
          color: ${t.text}; font-size: ${fs(15)}; font-weight: ${FONT.weight.medium}; cursor: pointer; transition: transform 160ms cubic-bezier(.23,1,.32,1); }
        .mb-db-new:active { transform: scale(.97); } .mb-db-new svg { color: ${t.text3}; }
        .mb-db-note { margin: 2px 0 0; font-size: ${FONT.size.base}; font-weight: ${FONT.weight.regular}; color: ${mutedText(t)}; font-variant-numeric: tabular-nums; }
        .mb-db-h2 { margin: 0; font-size: ${FONT.size.md}; font-weight: ${FONT.weight.semibold}; color: ${t.text};
          display: flex; align-items: baseline; gap: 6px; }
        .mb-db-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
        .mb-db-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; display: inline-block; }
        .mb-db button { font-family: inherit; }
        .mb-db button:focus-visible { outline: 2px solid ${t.accent}; outline-offset: 2px; }

        /* Today */
        .mb-db-today { display: grid; grid-template-columns: minmax(0, 1fr); gap: ${SPACE.xl2}px; padding: ${SPACE.xl2}px; }
        .mb-db-forecast { padding-top: ${SPACE.xl}px; border-top: 1px solid ${t.border}; }
        @media (min-width: 768px) {
          .mb-db-today { grid-template-columns: minmax(240px, 5fr) minmax(0, 7fr); gap: 0; }
          .mb-db-due { padding-right: ${SPACE.xl2}px; display: flex; flex-direction: column; justify-content: center; }
          .mb-db-forecast { padding: 0 0 0 ${SPACE.xl2}px; border-top: none; border-left: 1px solid ${t.border}; }
        }
        .mb-db-primary, .mb-db-secondary { display: inline-flex; align-items: center; justify-content: center; gap: 6px;
          min-height: 44px; padding: 0 18px; border-radius: 16px; cursor: pointer; font-size: ${FONT.size.base};
          font-weight: ${FONT.weight.semibold};
          transition: filter ${MOTION.fast} ${MOTION.ease}, background-color ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
        .mb-db-primary { background: ${t.accent}; color: #fff; border: 1px solid transparent; }
        .mb-db-primary:hover { filter: brightness(1.07); }
        .mb-db-secondary { background: transparent; color: ${t.text2}; border: 1px solid ${t.borderStrong}; }
        .mb-db-secondary:hover { background: ${t.surface2}; }
        .mb-db-primary:active, .mb-db-secondary:active { transform: scale(0.97); }
        @media (max-width: 479px) { .mb-db-actions > * { flex: 1; } .mb-db-daynum { display: none; } }

        /* Figures */
        /* Coverage on its own row, the small figures in one even row below
           it; from 1024px all in one row with coverage twice as wide. */
        .mb-db-figs { display: grid; gap: ${SPACE.lg}px; grid-template-columns: repeat(${smallFigs}, minmax(0, 1fr)); }
        .mb-db-fig--wide { grid-column: 1 / -1; }
        @media (min-width: 1024px) {
          .mb-db-figs { grid-template-columns: 2fr repeat(${smallFigs}, minmax(0, 1fr)); }
          .mb-db-fig--wide { grid-column: auto; }
        }
        .mb-db-fig { padding: ${SPACE.lg}px ${SPACE.xl}px; }
        @media (max-width: 559px) {
          .mb-db-figs { gap: ${SPACE.sm}px; }
          .mb-db-fig:not(.mb-db-fig--wide) { padding: ${SPACE.md}px; }
          .mb-db-fig:not(.mb-db-fig--wide) .mb-db-fignote { display: none; }
          .mb-db-fig:not(.mb-db-fig--wide) .mb-db-figval { font-size: ${FONT.size.xl2} !important; }
        }

        /* Systems + recent */
        .mb-db-split { display: grid; gap: ${SPACE.lg}px; grid-template-columns: minmax(0, 1fr); align-items: start; }
        @media (min-width: 1024px) { .mb-db-split { grid-template-columns: minmax(0, 1fr) 320px; } }
        .mb-db-systems { padding: ${SPACE.xl}px ${SPACE.xl}px ${SPACE.sm}px; }
        .mb-db-systems-head { display: flex; align-items: center; justify-content: space-between; gap: ${SPACE.md}px;
          flex-wrap: wrap; margin-bottom: ${SPACE.lg}px; }
        .mb-db-seg { display: flex; align-items: center; gap: 2px; padding: 4px; border-radius: 999px; background: ${isDark ? 'rgba(255,255,255,0.05)' : t.surface3};
          overflow-x: auto; overflow-y: hidden; max-width: 100%; scrollbar-width: none; }
        .mb-db-seg::-webkit-scrollbar { display: none; }
        .mb-db-segbtn { position: relative; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
          height: 32px; padding: 0 14px; border-radius: 999px; border: none; flex-shrink: 0; justify-content: center; background: transparent; cursor: pointer;
          font-size: ${FONT.size.sm}; font-weight: ${FONT.weight.medium}; color: ${t.text3};
          transition: background-color ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}; }
        .mb-db-segbtn::before { content: ''; position: absolute; inset: -4px 0; } /* the track's padding: any more would make the row scroll vertically */
        .mb-db-segbtn:hover:not(:disabled) { color: ${t.text}; }
        .mb-db-segbtn[aria-pressed="true"] { background: ${t.surface}; color: ${t.text};
          box-shadow: ${isDark ? `0 0 0 1px ${t.borderStrong}` : `0 1px 2px rgba(0,0,0,.08), 0 0 0 1px ${t.border}`}; }
        .mb-db-segpill { background: ${t.surface}; border-radius: 999px;
          box-shadow: ${isDark ? `0 0 0 1px ${t.borderStrong}` : `0 1px 2px rgba(0,0,0,.08), 0 0 0 1px ${t.border}`}; }
        .mb-db-segbtn:disabled { opacity: .45; cursor: default; }
        .mb-db-segcount { color: ${t.text4}; font-variant-numeric: tabular-nums; }
        .mb-db-segbtn[aria-pressed="true"] .mb-db-segcount { color: ${t.text3}; }

        .mb-db-thead, .mb-db-row { display: grid; align-items: center; column-gap: ${SPACE.lg}px;
          grid-template-columns: minmax(0, 1fr) 56px minmax(140px, 240px) 72px; }
        .mb-db-thead { padding: 0 ${SPACE.sm}px ${SPACE.sm}px; border-bottom: 1px solid ${t.border}; }
        .mb-db-th { display: inline-flex; align-items: center; gap: 4px; background: none; border: none; padding: 0;
          min-height: 28px; cursor: pointer; font-size: ${FONT.size.sm}; font-weight: ${FONT.weight.medium}; }
        .mb-db-th:hover { color: ${t.text} !important; }
        .mb-db-row { position: relative; min-height: 48px; padding: 0 ${SPACE.sm}px; border-radius: 14px;
          font-size: ${FONT.size.sm}; transition: background-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-db-row + .mb-db-row { box-shadow: inset 0 1px 0 ${isDark ? 'rgba(255,255,255,0.05)' : 'rgba(17,24,39,0.06)'}; }
        .mb-db-row:hover { background: ${t.surface2}; box-shadow: none; }
        .mb-db-row:hover + .mb-db-row { box-shadow: none; }
        .mb-db-name { display: flex; align-items: center; gap: 10px; min-width: 0; min-height: 44px; padding: 0;
          background: none; border: none; text-align: left; cursor: pointer; color: ${t.text};
          font-size: ${FONT.size.base}; font-weight: ${FONT.weight.medium}; }
        div.mb-db-name { cursor: default; }
        .mb-db-col-due { display: flex; justify-content: flex-end; }
        .mb-db-duebtn { min-width: 44px; min-height: 32px; padding: 0 10px; border-radius: 14px; border: none; cursor: pointer;
          background: transparent; color: ${t.navActiveText}; font-size: ${FONT.size.base}; font-weight: ${FONT.weight.semibold};
          font-variant-numeric: tabular-nums; text-align: right; position: relative;
          transition: background-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-db-duebtn::before { content: ''; position: absolute; inset: -6px 0; }
        .mb-db-duebtn:hover { background: ${t.navActiveBg}; }
        .mb-db-col-cov { display: flex; align-items: center; gap: ${SPACE.md}px; min-width: 0; }
        .mb-db-bar { flex: 1; height: 6px; border-radius: 3px; overflow: hidden; min-width: 40px; }
        .mb-db-col-entries { text-align: right; }
        .mb-db-more { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; min-height: 44px;
          margin-top: ${SPACE.xs}px; background: none; border: none; border-top: 1px solid ${t.border}; cursor: pointer;
          color: ${t.text2}; font-size: ${FONT.size.sm}; font-weight: ${FONT.weight.medium}; }
        .mb-db-more:hover { color: ${t.text}; }
        @media (max-width: 639px) {
          .mb-db-systems { padding: ${SPACE.lg}px ${SPACE.md}px ${SPACE.xs}px; }
          .mb-db-thead, .mb-db-row { grid-template-columns: minmax(0, 1fr) 48px 104px; column-gap: ${SPACE.md}px; }
          .mb-db-col-entries { display: none; }
          .mb-db-col-cov { gap: ${SPACE.sm}px; }
        }

        .mb-db-recent { padding-bottom: ${SPACE.sm}px; }
        @media (min-width: 640px) and (max-width: 1023px) {
          .mb-db-recent-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: ${SPACE.xl2}px; }
        }
        .mb-db-recent-head { display: flex; align-items: center; justify-content: space-between; gap: ${SPACE.sm}px;
          margin: -10px -12px ${SPACE.sm}px 0; } .mb-db-recent-head .mb-db-h2 { flex: 1; } .mb-db-recent-head .mb-db-note { margin: 0; }
        .mb-db-collapse { width: 44px; height: 44px; flex-shrink: 0; padding: 0; border: none; border-radius: 50%;
          background: none; color: ${t.text3}; cursor: pointer; display: flex; align-items: center; justify-content: center; }
        .mb-db-collapse:hover { color: ${t.text}; }
        .mb-db-collapse svg { transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1); }
        .mb-db-recent--collapsed .mb-db-collapse svg { transform: rotate(-90deg); }
        .mb-db-recent-body { display: grid; grid-template-rows: 1fr; opacity: 1;
          transition: grid-template-rows 460ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease; }
        .mb-db-recent-inner { min-height: 0; overflow: hidden; }
        .mb-db-recent--collapsed .mb-db-recent-body { grid-template-rows: 0fr; opacity: 0; }
        .mb-db-recent--collapsed { padding-bottom: ${SPACE.md}px; } .mb-db-recent--collapsed .mb-db-recent-head { margin-bottom: -10px; }
        @media (prefers-reduced-motion: reduce) { .mb-db-recent-body, .mb-db-collapse svg { transition: none; } }
        .mb-db-entry { display: block; width: 100%; padding: 10px 0; border: none; border-top: 1px solid ${t.border}; background: none; cursor: pointer; text-align: left; line-height: 1.35; }
        .mb-db-entry b { display: block; font-size: ${fs(15)}; font-weight: ${FONT.weight.medium}; color: ${t.text}; }
        .mb-db-entry > span { display: flex; align-items: center; gap: 8px; margin-top: 2px; font-size: ${fs(14)}; color: ${t.text2}; } .mb-db-entry .mb-db-dot { width: 7px; height: 7px; }
        @media (hover: hover) and (pointer: fine) { .mb-db-entry:hover b { text-decoration: underline; text-underline-offset: 3px; } }
        .mb-db-entry:active { opacity: .7; }
      `}</style>

      <Greeting user={user} onCompleteProfile={onCompleteProfile}
        action={planned && <button type="button" className="mb-db-new" onClick={onAddEntry}><IconPlus size={18} />Add entry</button>} />

      {deciding && <div className="mb-db-card mb-db-hold" aria-busy="true" />}
      {plan && <TodayPlan userId={userId} study={study} due={forecast.dueNow} onStart={onStartPlanned} onReview={onStartReview}
        onOpenProfile={onOpenProfile} onNotify={onNotify} />}

      {/* 1. Today */}
      {!planned && <>
      <section className="mb-db-card mb-db-today mb-rise" aria-label="Today">
        <DueNow t={t} forecast={forecast} dueSystems={model.dueSystems} oldestDays={model.oldestDays}
          nextDue={model.nextDue} onStartReview={onStartReview} onAddEntry={onAddEntry} />
        <Forecast t={t} isDark={isDark} forecast={forecast} />
      </section>

      {/* 2. Figures */}
      <div className="mb-db-figs mb-stagger" style={{ '--d': '110ms' }}>
        <Figure t={t} wide label="Syllabus coverage"
          value={<CountUp value={parseFloat(coverPct) || 0} decimals={((coverPct.split('.')[1] || '').replace('%', '')).length} suffix="%" delay={150} />}
          note={`${overall.reviewed.toLocaleString()} of ${overall.total.toLocaleString()} entries reviewed · ${overall.unreviewed.toLocaleString()} to go`}>
          <div style={{ height: 6, borderRadius: 3, background: isDark ? 'rgba(255,255,255,0.07)' : t.surface3, marginTop: SPACE.md, overflow: 'hidden' }}>
            <div className="mb-grow-x" style={{ width: `${coverFill}%`, height: '100%', borderRadius: 3, background: t.accent, '--d': '240ms',
              transition: `width ${MOTION.slow} ${MOTION.ease}` }} />
          </div>
        </Figure>
        {showToday && (
          <Figure t={t} label="Reviewed today"
            value={loading ? '–' : <CountUp value={dailyActivity.reviewedActionsToday} delay={200} />}
            note={loading ? 'Loading' : dailyActivity.reviewedActionsToday === 1 ? 'rating recorded' : 'ratings recorded'} />
        )}
        {showToday && (
          <Figure t={t} label="Review time today"
            value={loading ? '–' : formatTimeSpent(dailyActivity.timeSpentTodaySeconds)}
            note="rating entries" />
        )}
        <Figure t={t} label="Added this week" value={<CountUp value={model.added} delay={260} />}
          note={model.added === 1 ? 'new entry' : 'new entries'} />
      </div>

      </>}

      {/* 3. Systems + recently added */}
      <div className="mb-db-split mb-stagger" style={{ '--d': '300ms' }}>
        <SystemsTable t={t} isDark={isDark} rows={model.rows} note={planned && `${overall.reviewed.toLocaleString()} of ${overall.total.toLocaleString()} notes reviewed`}
          onNavigateSystem={onNavigateSystem} onReviewSystem={onReviewSystem} />
        {model.recent.length > 0 && (
          <RecentList t={t} isDark={isDark} list={model.recent} note={`${model.added.toLocaleString()} this week`} colorOf={colorOf} onOpenEntry={onOpenEntry} />
        )}
      </div>
    </div>
  );
}
