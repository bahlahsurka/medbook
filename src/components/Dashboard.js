import { useMemo, useState, useEffect, useRef } from 'react';
import { useTheme, SPACE, RADIUS, FONT, MOTION, elevation } from '../lib/theme';
import { computeSystemStats } from '../lib/systemStats';
import { SYS_COLOR } from '../lib/constants';
import { computeOverallProgress, buildSystemRegister, fetchDailyActivity, formatTimeSpent } from '../lib/syllabusProgress';
import { OverallSyllabusProgress, SystemProgressRegister } from './SyllabusProgress';
import { IconPlus, IconChart, IconChevronDown } from '../lib/icons';

const RECENT_EXPANDED_KEY = 'medbook_dash_recent_expanded';

// The one card surface every Dashboard card shares: the theme surface, a
// hairline border, 12px corners and 20px padding all round. Depth on light
// comes from a small neutral shadow; on dark from the surface step and
// hairline alone (no sheen, no brighter top edge). No card carries a
// colour of its own: the accent lives in the content (the coverage bar,
// the due figure and Start Review).
const CARD_RADIUS = 12;
function neutralCardSurface(t, isDark) {
  return {
    background: t.surface,
    border: `1px solid ${t.border}`,
    borderRadius: CARD_RADIUS,
    padding: SPACE.xl,
    boxShadow: isDark ? 'none' : elevation(t, 'sm'),
  };
}

// A single system row inside Today's Focus — a real <button> (keyboard-
// accessible, comfortable touch height) rather than a clickable <div>.
// Clicking launches a due-review session filtered to that one system —
// see onReviewSystem's wiring in App.js (the same prop Insights.js already
// uses for its own "review this system" rows).
function FocusSystemRow({ t, system, count, onClick }) {
  return (
    <button type="button" className="mb-dash-focusrow" onClick={onClick} style={{
      display:'flex', alignItems:'center', gap:SPACE.sm, width:'100%', textAlign:'left',
      background:'none', border:'none', borderRadius:RADIUS.md, padding:'0 8px', cursor:'pointer',
      minHeight:44, position:'relative', overflow:'hidden' }}>
      <div style={{ width:8, height:8, borderRadius:RADIUS.circle, background:system.color, flexShrink:0 }} />
      <div style={{ flex:1, minWidth:0, fontSize:FONT.size.base, color:t.text2, fontWeight:FONT.weight.medium,
        overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{system.name}</div>
      <span style={{ fontSize:FONT.size.sm, color:t.text3, flexShrink:0, fontVariantNumeric:'tabular-nums' }}>
        {count} due
      </span>
    </button>
  );
}

// One Recent Review Entries row — Dashboard-local (not the shared
// EntryCard, which is also reused by SystemHome/Search/the marketing
// landing page and shouldn't change shape just for this one compact
// drawer). Title/meta always start at the same left edge regardless of
// whether the entry has an image; a small uniform thumbnail sits near the
// date on the right instead of shifting anything on the left. In dark
// mode, a bright white-background thumbnail (a textbook screenshot) gets a
// mild brightness/contrast pull-down plus a soft inner border so it sits
// comfortably in the card instead of glaring.
function RecentEntryRow({ t, isDark, entry, color, onClick }) {
  const hasImage = entry.images?.length > 0;
  return (
    <button type="button" className="mb-dash-row" onClick={onClick} style={{
      display:'flex', alignItems:'center', gap:SPACE.md, width:'100%', textAlign:'left',
      background:'none', border:'none', borderRadius:RADIUS.md, padding:'8px', cursor:'pointer',
      minHeight:44 }}>
      <span aria-hidden="true" style={{ width:4, alignSelf:'stretch', borderRadius:RADIUS.pill,
        background:color, flexShrink:0 }} />
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:FONT.size.base, fontWeight:FONT.weight.medium, color:t.text,
          overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{entry.title}</div>
        <div style={{ fontSize:FONT.size.sm, color:t.text3, marginTop:2 }}>
          {entry.system}{entry.review_count > 0 ? ` · reviewed ×${entry.review_count}` : ''}
        </div>
      </div>
      <div style={{ flexShrink:0, display:'flex', alignItems:'center', gap:8 }}>
        <span style={{ fontSize:FONT.size.sm, color:t.text3, fontVariantNumeric:'tabular-nums' }}>
          {new Date(entry.created_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}
        </span>
        {hasImage && (
          <img src={entry.images[0]} alt="" loading="lazy" decoding="async" style={{
            width:36, height:36, borderRadius:RADIUS.sm, objectFit:'cover', flexShrink:0,
            filter: isDark ? 'brightness(0.9) contrast(0.95)' : 'none',
            border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : t.border}` }} />
        )}
      </div>
    </button>
  );
}

export default function Dashboard({ entries, userSystems, userId, onOpenEntry, onNavigateSystem,
  onReviewSystem, onStartReview, onAddEntry }) {
  const { t, isDark } = useTheme();

  // Always-current entries for the daily-activity fetch below, without
  // making that effect re-run (and re-query review_log) on every entries
  // change — same pattern ReviewQueue.js uses for its own entriesRef.
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  // Daily activity — reviews today, active study time today, and a 7-day
  // consistency strip, all from review_log (see
  // SUPABASE_MIGRATION_INSIGHTS.sql), written by every review path
  // (ReviewQueue/SystemReview's rate(), DetailView's markReviewed). See
  // lib/syllabusProgress.js's fetchDailyActivity for the exact, schema-
  // constrained Time Spent formula. Deliberately NOT derived from
  // entries.last_reviewed (a single overwritten timestamp per entry that
  // can't distinguish "reviewed once today" from "reviewed three times
  // today").
  // undefined=loading (card renders with a neutral placeholder, no layout
  // shift), null=table unavailable (card omitted entirely rather than
  // showing a guessed number), object=real counts for the viewer's LOCAL day.
  const [dailyActivity, setDailyActivity] = useState(undefined);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchDailyActivity(userId).then(result => {
      if (cancelled) return;
      if (result.reviewedActionsToday === null) {
        if (process.env.NODE_ENV !== 'production') {
          // eslint-disable-next-line no-console
          console.warn('[Dashboard] review_log unavailable, hiding Daily Activity — has SUPABASE_MIGRATION_INSIGHTS.sql been run?');
        }
        setDailyActivity(null);
        return;
      }
      setDailyActivity(result);
    });
    return () => { cancelled = true; };
  }, [userId]);

  // Everything below is read straight off fields the rest of the app already
  // populates (next_review / review_count / created_at) — the same "due"
  // definition ReviewQueue uses, nothing new invented.
  const stats = useMemo(() => {
    const all = Object.values(entries).flat();
    const now = new Date();

    const due = all.filter(e => e.next_review && new Date(e.next_review) <= now);
    const upcoming = all
      .filter(e => e.next_review && new Date(e.next_review) > now)
      .map(e => new Date(e.next_review))
      .sort((a, b) => a - b);
    const recent = [...all].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 4);

    const bySystem = computeSystemStats(entries, userSystems, t.accent).filter(s => s.count > 0);

    // EVERY system with due work, most-due first — Today's Focus shows the
    // top 5 by default with an explicit expand toggle for the rest, rather
    // than silently dropping systems past a hardcoded slice.
    const dueSystemsAll = bySystem
      .filter(s => s.dueCount > 0)
      .sort((a, b) => b.dueCount - a.dueCount);

    return {
      total: all.length,
      dueCount: due.length,
      nextDue: upcoming[0] || null,
      recent,
      bySystem,
      dueSystemsAll,
    };
  }, [entries, userSystems, t.accent]);

  // Syllabus progress — Reviewed/Total/Coverage, overall and per system.
  // See lib/syllabusProgress.js for the shared definitions/ranking rules
  // (the exact same module Review Queue's compact version reads).
  const overallProgress = useMemo(() => computeOverallProgress(entries), [entries]);
  const register = useMemo(() => buildSystemRegister(entries, userSystems, t.accent), [entries, userSystems, t.accent]);
  const [registerExpanded, setRegisterExpanded] = useState(false);
  const [registerGroup, setRegisterGroup] = useState('all');

  const [focusExpanded, setFocusExpanded] = useState(false);

  // Recent Review Entries — collapsed by default, state persisted across
  // visits so a user who opens it once doesn't have to again every time.
  const [recentExpanded, setRecentExpanded] = useState(() => {
    try { return localStorage.getItem(RECENT_EXPANDED_KEY) === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem(RECENT_EXPANDED_KEY, recentExpanded ? '1' : '0'); } catch {}
  }, [recentExpanded]);

  // Maps this screen's global theme onto the small flat shape
  // SyllabusProgress.js's components expect — see that file's own header
  // comment for why (Dashboard's `t` and Review Queue's `rt` don't share
  // field names).
  const syllabusColors = useMemo(() => ({
    text:t.text, text2:t.text2, text3:t.text3, text4:t.text4,
    border:t.border, borderStrong:t.borderStrong,
    surface:t.surface, surfaceTrack:t.surface3, surfaceHover:t.surface2,
    accent:t.accent, accentBg:t.navActiveBg, accentBorder:t.navActiveBorder,
  }), [t]);

  const card = neutralCardSurface(t, isDark);
  // Card titles: sentence case, secondary text, no tracking, no icon.
  const capLabel = { fontSize:FONT.size.base, color:t.text2, fontWeight:FONT.weight.medium,
    marginBottom:SPACE.md, display:'flex', alignItems:'center', gap:6 };

  // Brand-new account — nothing to summarise yet. A stats/progress dashboard
  // with all-zero tiles would just be noise, so this is a distinct state
  // rather than the same layout with empty cards everywhere.
  if (stats.total === 0) {
    return (
      <div style={{ maxWidth:520, margin:'0 auto', textAlign:'center', paddingTop:'12vh' }}>
        <style>{`
          .mb-dash-cta { transition: background ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
          .mb-dash-cta:active { transform: scale(0.97); }
        `}</style>
        <div style={{ width:56, height:56, borderRadius:RADIUS.xl2, background:t.navActiveBg,
          display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 18px' }}>
          <IconChart size={24} style={{ color:t.accent }} />
        </div>
        <div style={{ fontSize:FONT.size.xl2, fontWeight:FONT.weight.semibold, color:t.text, marginBottom:8 }}>
          Welcome to MedBook
        </div>
        <div style={{ fontSize:FONT.size.base, color:t.text3, marginBottom:24, lineHeight:FONT.leading.relaxed }}>
          Your dashboard fills in once you start capturing what you're learning:
          due reviews, recent entries, and study progress will all show up here.
        </div>
        <button className="mb-dash-cta" onClick={onAddEntry} style={{ background:t.accent, color:'#fff',
          border:'none', borderRadius:RADIUS.md, padding:'12px 26px', fontSize:FONT.size.base,
          fontWeight:FONT.weight.semibold, cursor:'pointer', display:'inline-flex',
          alignItems:'center', gap:8 }}>
          <IconPlus size={15} /> Add your first entry
        </button>
      </div>
    );
  }

  const showDailyActivity = dailyActivity !== null;
  const visibleFocusSystems = stats.dueSystemsAll.slice(0, focusExpanded ? undefined : 5);

  return (
    <div className="mb-dash-shell">
      <style>{`
        .mb-dash-shell { animation: medbook-fade-in ${MOTION.normal} ${MOTION.ease}; }
        @media (min-width:768px) { .mb-dash-shell { max-width:1160px; margin:0 auto; } }

        .mb-dash-card:hover { border-color: ${t.borderStrong}; }
        .mb-dash-row:hover, .mb-dash-focusrow:hover { background: ${t.surface2}; }
        .mb-dash-row:active, .mb-dash-focusrow:active { transform: scale(0.99); }
        .mb-dash-row:focus-visible, .mb-dash-focusrow:focus-visible,
        .mb-dash-collapse:focus-visible, .mb-dash-expand:focus-visible {
          outline:2px solid ${t.accent}; outline-offset:2px;
        }
        /* The primary action: the solid accent, no gradient or inner glow. */
        .mb-hero-cta {
          background: ${t.accent};
          transition: filter ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease};
        }
        .mb-hero-cta:hover { filter: brightness(1.05); }
        .mb-hero-cta:active { transform: scale(0.97); }
        .mb-ghost-cta:hover { background: ${t.surface2}; border-color: ${t.borderStrong}; }
        .mb-ghost-cta:active { transform: scale(0.97); }

        .mb-dash-progress { background:${t.surface}; border:1px solid ${t.border};
          border-radius:${CARD_RADIUS}px; padding:${SPACE.xl}px; box-shadow:${isDark ? 'none' : elevation(t,'sm')};
          margin-bottom:${SPACE.xl}px; }

        /* Two-zone workspace: left (~65%) System Progress + Recent Entries,
           right (~35%) Today's Focus + Daily Activity, sticky on desktop
           scroll. DOM order is rail-then-main specifically so the single-
           column mobile layout (which just stacks this grid's children in
           source order) puts Today's Focus/Daily Activity near the top,
           per the brief — grid-area placement below re-positions them to
           the right column on wider viewports regardless of DOM order. */
        .mb-dash-grid {
          display:grid; grid-template-columns:minmax(0,1fr); gap:20px;
          grid-template-areas: "rail" "main";
        }
        @media (min-width:768px) {
          .mb-dash-grid {
            grid-template-columns:minmax(0,1fr) 360px; gap:20px; align-items:start;
            grid-template-areas: "main rail";
          }
          .mb-dash-rail { position:sticky; top:${SPACE.lg}px; }
        }
        .mb-dash-main { grid-area:main; display:flex; flex-direction:column; gap:20px; min-width:0; }
        .mb-dash-rail { grid-area:rail; display:flex; flex-direction:column; gap:20px; min-width:0; }
      `}</style>

      {/* Overall Syllabus Progress — one integrated composition (coverage %,
          reviewed/total, active-systems context, a quiet remaining label,
          one proportional bar), sitting immediately at the top of the
          page — not a statistic tile, and not buried under a hero block.
          See lib/syllabusProgress.js for the shared Reviewed/Total/
          Coverage definitions this reads. */}
      <div className="mb-dash-progress">
        <div style={capLabel}>Overall syllabus progress</div>
        <OverallSyllabusProgress colors={syllabusColors} isDark={isDark}
          total={overallProgress.total} reviewed={overallProgress.reviewed}
          unreviewed={overallProgress.unreviewed} systemCount={stats.bySystem.length} />
      </div>

      <div className="mb-dash-grid">

        {/* ── Right rail (sticky): Today's Focus, then Daily Activity ── */}
        <div className="mb-dash-rail">

          {/* Today's Focus — the true, uncapped due count across every
              system (no "50+" display cap here — see the brief's explicit
              call for exact math), the primary Start Review action, and
              the systems actually carrying that work, each one a real,
              keyboard-accessible button that launches a due session
              filtered to just that system. */}
          <div style={card}>
            <div style={capLabel}>Today's focus</div>

            {stats.dueCount > 0 ? (
              <>
                <div style={{ fontSize:FONT.size.xl3, fontWeight:FONT.weight.semibold, color:t.text, lineHeight:1.1,
                  letterSpacing:'-0.01em', fontVariantNumeric:'tabular-nums' }}>
                  {stats.dueCount.toLocaleString()} due
                </div>
                <div style={{ fontSize:FONT.size.sm, color:t.text3, marginTop:4, marginBottom:SPACE.lg }}>
                  {stats.dueSystemsAll.length > 0
                    ? `across ${stats.dueSystemsAll.length} system${stats.dueSystemsAll.length===1?'':'s'}`
                    : 'ready to review now'}
                </div>
                <button className="mb-hero-cta" onClick={onStartReview} style={{
                  width:'100%', color:'#fff', border:'none', minHeight:44,
                  borderRadius:RADIUS.md, padding:'0 16px', fontSize:FONT.size.base, fontWeight:FONT.weight.semibold,
                  cursor:'pointer', marginBottom: visibleFocusSystems.length>0 ? SPACE.md : 0 }}>
                  Start Review
                </button>
                {visibleFocusSystems.length > 0 && (
                  <>
                    <div style={{ display:'flex', flexDirection:'column', gap:2 }}>
                      {visibleFocusSystems.map(s => (
                        <FocusSystemRow key={s.name} t={t} system={s} count={s.dueCount}
                          onClick={() => onReviewSystem?.(s.name)} />
                      ))}
                    </div>
                    {stats.dueSystemsAll.length > 5 && (
                      <button type="button" className="mb-dash-expand" onClick={() => setFocusExpanded(e => !e)} style={{
                        display:'block', width:'100%', textAlign:'center', marginTop:SPACE.xs, background:'none',
                        border:'none', color:t.navActiveText, fontSize:FONT.size.sm, fontWeight:FONT.weight.medium,
                        cursor:'pointer', padding:'0', minHeight:40 }}>
                        {focusExpanded ? 'Show less' : `View all ${stats.dueSystemsAll.length} due systems`}
                      </button>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <div style={{ fontSize:FONT.size.xl, fontWeight:FONT.weight.semibold, color:t.text, marginBottom:4 }}>
                  All caught up
                </div>
                <div style={{ fontSize:FONT.size.sm, color:t.text3, marginBottom:SPACE.lg }}>
                  {stats.nextDue
                    ? `Next due ${stats.nextDue.toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}`
                    : 'Rate entries in Review Queue to start scheduling'}
                </div>
                <button className="mb-ghost-cta" onClick={onStartReview} style={{
                  width:'100%', background:t.surface3, color:t.text2, border:`1px solid ${t.border}`, minHeight:44,
                  borderRadius:RADIUS.md, padding:'0 16px', fontSize:FONT.size.base, fontWeight:FONT.weight.semibold,
                  cursor:'pointer', transition:`background ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}` }}>
                  Review Queue
                </button>
              </>
            )}
          </div>

          {/* Daily Activity — two balanced counts for TODAY only (reviews
              completed, active study time), plus a 7-day consistency
              strip. Deliberately separate from Overall Syllabus Progress
              above — that's cumulative coverage, this is just today.
              Omitted entirely (not rendered as 0) when review_log isn't
              reachable, so this card never shows a guess. */}
          {showDailyActivity && (
            <div style={card}>
              <div style={capLabel}>Daily activity</div>
              <div style={{ display:'flex', gap:SPACE.xl2 }}>
                <div>
                  <div style={{ fontSize:FONT.size.xl2, fontWeight:FONT.weight.semibold, color:t.text, lineHeight:1.1,
                    fontVariantNumeric:'tabular-nums' }}>
                    {dailyActivity === undefined ? '–' : dailyActivity.reviewedActionsToday.toLocaleString()}
                  </div>
                  <div style={{ fontSize:FONT.size.sm, color:t.text3, marginTop:4 }}>
                    {dailyActivity === undefined ? 'Loading…'
                      : dailyActivity.reviewedActionsToday === 1 ? 'review today' : 'reviews today'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize:FONT.size.xl2, fontWeight:FONT.weight.semibold, color:t.text, lineHeight:1.1,
                    fontVariantNumeric:'tabular-nums' }}>
                    {dailyActivity === undefined ? '–' : formatTimeSpent(dailyActivity.timeSpentTodaySeconds)}
                  </div>
                  <div style={{ fontSize:FONT.size.sm, color:t.text3, marginTop:4 }}>
                    {dailyActivity === undefined ? 'Loading…' : 'time spent'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── Main column: System Progress (primary), then Recent Review
            Entries as a collapsible drawer beneath it ── */}
        <div className="mb-dash-main">

          {/* System Progress — the ranked register (In Progress / Not
              Started / Completed), the primary thing this column exists
              to show. Whole rows navigate to that system. */}
          <div style={card}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between',
              flexWrap:'wrap', gap:SPACE.sm, marginBottom:SPACE.md }}>
              <div style={{ ...capLabel, marginBottom:0 }}>System progress</div>
            </div>
            <SystemProgressRegister colors={syllabusColors} register={register} isDark={isDark}
              onRowClick={onNavigateSystem} maxRows={10} expanded={registerExpanded}
              onToggleExpand={() => setRegisterExpanded(e => !e)}
              filterPills activeGroup={registerGroup} onActiveGroupChange={setRegisterGroup} />
          </div>

          {/* Recent Review Entries — collapsed by default (state persisted
              in localStorage), so this drawer doesn't compete with System
              Progress for the top of the column on a return visit. */}
          <div style={card}>
            <button type="button" className="mb-dash-collapse" onClick={() => setRecentExpanded(e => !e)}
              aria-expanded={recentExpanded} style={{
                display:'flex', alignItems:'center', width:'100%', background:'none', border:'none',
                cursor:'pointer', padding:0, minHeight:44, margin:'-12px 0', color:'inherit', textAlign:'left' }}>
              <div style={{ ...capLabel, marginBottom:0, flex:1 }}>
                Recent review entries
                <span style={{ fontVariantNumeric:'tabular-nums', color:t.text4, fontWeight:FONT.weight.regular }}>· {stats.recent.length}</span>
              </div>
              <IconChevronDown size={16} style={{ color:t.text4, flexShrink:0,
                transform: recentExpanded ? 'rotate(180deg)' : 'none',
                transition:`transform ${MOTION.fast} ${MOTION.ease}` }} />
            </button>
            {recentExpanded && (
              <div style={{ display:'flex', flexDirection:'column', gap:2, marginTop:SPACE.lg }}>
                {stats.recent.map(e => (
                  <RecentEntryRow key={e.id} t={t} isDark={isDark} entry={e}
                    color={userSystems?.find(s=>s.name===e.system)?.color || SYS_COLOR[e.system] || t.accent}
                    onClick={() => onOpenEntry(e)} />
                ))}
              </div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
