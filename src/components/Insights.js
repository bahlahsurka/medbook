import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAllRows } from '../lib/fetchAllRows';
import { useTheme, SPACE, RADIUS, FONT, MOTION, fs } from '../lib/theme';
import { CountUp } from '../lib/motion';
import { computeSystemStats } from '../lib/systemStats';
import { timeAgo } from '../lib/timeAgo';
import { IconChevronRight } from '../lib/icons';

// ============================================================================
// MOCK / PLACEHOLDER DATA — fallback only, used when the tables below don't
// exist yet (SUPABASE_MIGRATION_INSIGHTS.sql not run) or a Supabase query
// errors for any other reason. Once real rows exist, everything on this page
// is computed from them instead — see fetchInsightsData() and the useMemo
// blocks in the component. Clearly isolated from the real path so it's never
// ambiguous which one produced what's on screen (also tagged in the UI
// itself via <SampleTag/>, not just in this comment).
// ============================================================================
const MOCK_STUDY_MINUTES_BY_DAY = [95, 130, 60, 145, 120, 88, 130]; // sums to 768min = 12h 48m
const MOCK_STUDY_WOW_PCT = 18;
const MOCK_RETENTION_PCT = 87;
const MOCK_RETENTION_WOW_PCT = 4;

// Deterministic (not random) per-system placeholder — seeded off the system
// name so it's at least stable across renders. Only used when review_log
// isn't available at all; once it exists, a system simply not reviewed in
// the window shows "-" rather than a mixed-in fake number (see Needs
// Attention below) — real and placeholder data are never blended silently
// in the same list.
function mockSystemRetention(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return 68 + (h % 20); // 68–87%, deliberately in "could use attention" range
}

function SampleTag({ t }) {
  return (
    <span style={{ fontSize:FONT.size.sm, color:t.text4, fontWeight:FONT.weight.regular }}>
      Sample data
    </span>
  );
}

// ============================================================================
// Data fetching — study_sessions (Study Time) and review_log (Retention).
// Both are additive tables (see SUPABASE_MIGRATION_INSIGHTS.sql) written by
// useStudySession.js and ReviewQueue.js's rate(); nothing else in the app
// reads them. `null` (as opposed to `[]`) specifically means "query failed/
// table missing" — the signal this component uses to fall back to mock data,
// distinct from a real empty result (migration run, just no rows logged yet).
// ============================================================================
// Supabase/PostgREST caps how many rows a single request can return (a
// project-level "max rows" setting — 1000 by default, and NOT something an
// API caller can override by just asking for more). A query with no
// explicit pagination doesn't error past that ceiling, it silently
// truncates — so a genuinely regular user, whose study_sessions window can
// easily hold more than 1000 rows (a 60-second heartbeat adds up fast over
// weeks of real daily use), would quietly lose their MOST RECENT activity
// off the end of an ascending-ordered fetch. That's exactly the "I've been
// using the app regularly but it's not reflected" bug this fixes: Study
// Time and its 7-day chart only ever saw however much of the 30-day window
// fit in the first 1000 rows, which — for a heavy user — can be entirely
// used up by OLDER sessions, leaving nothing for the days that actually
// matter to the chart.
//
// `buildQuery(from, to)` must build and return a FRESH PostgrestFilterBuilder
// each call (a builder can't be re-awaited/re-ranged after use) with every
// filter/order already applied except `.range()`, which this appends itself.
// Pages through with `.range()` until a page comes back shorter than
// requested, accumulating every row regardless of how many there turn out
// to be — never silently dropping the tail of a large result again.
// Exported (like DetailView.js's RenderedNotes/rawOffsetAt) purely so a
// test can exercise this exact pagination logic directly against a mocked
// paginated response, without a parallel reimplementation of it.
export { fetchAllRows };

// Today/yesterday are just minutesByDay's own last two buckets —
// `last7Days` (built by the component, below) runs oldest-to-newest ending
// on today, so reading them off the SAME per-day array the chart renders
// means there's no second day-boundary computation that could ever drift
// from what the chart itself shows. Shared by both real and mock data so
// "Today" never needs a separate sample-mode case.
function todayAndDowPct(minutesByDay) {
  const todayMinutes = minutesByDay[minutesByDay.length - 1] ?? 0;
  const yesterdayMinutes = minutesByDay[minutesByDay.length - 2] ?? 0;
  const dowPct = yesterdayMinutes > 0
    ? Math.round(((todayMinutes - yesterdayMinutes) / yesterdayMinutes) * 100) : null;
  return { todayMinutes, dowPct };
}

// Pure aggregation over real study_sessions rows — exported (like
// fetchAllRows above) so a test can verify the day-bucketing and today/
// week/trend math directly against known input, without rendering the
// full Insights component.
export function computeStudyTime(studySessions, last7Days) {
  const minutesByDay = last7Days.map(day => {
    const dayEnd = new Date(day); dayEnd.setDate(dayEnd.getDate() + 1);
    const secs = studySessions
      .filter(s => { const d = new Date(s.started_at); return d >= day && d < dayEnd; })
      .reduce((sum, s) => sum + s.duration_seconds, 0);
    return Math.round(secs / 60);
  });
  const { todayMinutes, dowPct } = todayAndDowPct(minutesByDay);

  const thisWeekStart = last7Days[0];
  const prevWeekStart = new Date(thisWeekStart); prevWeekStart.setDate(prevWeekStart.getDate() - 7);
  const thisWeekTotal = studySessions.filter(s => new Date(s.started_at) >= thisWeekStart)
    .reduce((sum, s) => sum + s.duration_seconds, 0);
  const prevWeekTotal = studySessions.filter(s => { const d = new Date(s.started_at); return d >= prevWeekStart && d < thisWeekStart; })
    .reduce((sum, s) => sum + s.duration_seconds, 0);
  const wowPct = prevWeekTotal > 0 ? Math.round(((thisWeekTotal - prevWeekTotal) / prevWeekTotal) * 100) : null;

  // Most studious hour — real signal, needs actual session timestamps (not
  // just daily totals), so it's only ever computed for real data.
  const byHour = new Array(24).fill(0);
  studySessions.forEach(s => { byHour[new Date(s.started_at).getHours()] += s.duration_seconds; });
  let studiousHour = null, bestSecs = 0;
  byHour.forEach((secs, h) => { if (secs > bestSecs) { bestSecs = secs; studiousHour = h; } });

  return { minutesByDay, wowPct, studiousHour, todayMinutes, dowPct };
}

function useInsightsData(userId) {
  const [studySessions, setStudySessions] = useState(undefined); // undefined=loading, null=unavailable, []=real
  const [reviewLogs, setReviewLogs] = useState(undefined);
  const [reviewSessions, setReviewSessions] = useState(undefined);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;

    const sinceStudy = new Date(Date.now() - 30 * 86400000).toISOString();
    fetchAllRows((from, to) =>
      supabase.from('study_sessions').select('started_at,duration_seconds')
        .eq('user_id', userId).gte('started_at', sinceStudy)
        .order('started_at', { ascending: true }).range(from, to)
    ).then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          if (process.env.NODE_ENV !== 'production') {
            // eslint-disable-next-line no-console
            console.warn('[Insights] study_sessions unavailable, showing sample data — has SUPABASE_MIGRATION_INSIGHTS.sql been run?', error.message);
          }
          setStudySessions(null);
          return;
        }
        setStudySessions(data || []);
      });

    const sinceReview = new Date(Date.now() - 14 * 86400000).toISOString();
    fetchAllRows((from, to) =>
      supabase.from('review_log').select('rating,system,reviewed_at')
        .eq('user_id', userId).gte('reviewed_at', sinceReview).is('undone_at', null)
        .order('reviewed_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
    ).then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          if (process.env.NODE_ENV !== 'production') {
            // eslint-disable-next-line no-console
            console.warn('[Insights] review_log unavailable, showing sample data — has SUPABASE_MIGRATION_INSIGHTS.sql been run?', error.message);
          }
          setReviewLogs(null);
          return;
        }
        setReviewLogs(data || []);
      });

    // Recent Study Sessions — one row per Review Queue session (see
    // SUPABASE_MIGRATION_REVIEW_SESSIONS.sql), written by ReviewQueue.js
    // when a session ends. A handful is plenty for "recent"; no date
    // window needed since it's already ordered newest-first and capped.
    supabase.from('review_sessions').select('system,card_count,target_count,duration_seconds,started_at')
      .eq('user_id', userId).order('started_at', { ascending: false }).limit(5)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          if (process.env.NODE_ENV !== 'production') {
            // eslint-disable-next-line no-console
            console.warn('[Insights] review_sessions unavailable — has SUPABASE_MIGRATION_REVIEW_SESSIONS.sql been run?', error.message);
          }
          setReviewSessions(null);
          return;
        }
        setReviewSessions(data || []);
      });

    return () => { cancelled = true; };
  }, [userId]);

  return { studySessions, reviewLogs, reviewSessions };
}

function formatHourRange(hour) {
  const fmt = (h) => {
    const period = h < 12 ? 'AM' : 'PM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}${period}`;
  };
  return `${fmt(hour)}-${fmt((hour + 1) % 24)}`;
}

function formatMinutes(mins) {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// Same shape as formatMinutes but takes raw seconds (review_sessions'
// duration_seconds) and handles the sub-minute case — a quick 10-card
// block can finish in well under a minute.
function formatDuration(totalSeconds) {
  if (totalSeconds < 60) return `${totalSeconds}s`;
  return formatMinutes(Math.round(totalSeconds / 60));
}

const TNUM = { fontVariantNumeric:'tabular-nums' };

// Study time by day: seven columns, each a bar of that day's minutes with
// its value on top, the weekday below and a dot when entries were reviewed
// that day. Like Screen Time, every bar is a button: the selected day is the
// one bar in the accent (today by default) and the panel below shows that
// day. Arrow keys move the selection. A dashed line marks the daily average.
function StudyBars({ t, values, days, reviewedSet, selected, onSelect }) {
  const max = Math.max(...values, 1);
  const last = values.length - 1;
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const onKey = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = Math.max(0, Math.min(last, selected + (e.key === 'ArrowRight' ? 1 : -1)));
    onSelect(next);
    e.currentTarget.querySelectorAll('button')[next]?.focus();
  };
  return (
    <div role="group" aria-label="Study time, last 7 days. Choose a day to see it in detail." onKeyDown={onKey}
      className="mb-ins-bars">
      {values.map((v, i) => {
        const today = i === last;
        const on = i === selected;
        const reviewed = reviewedSet.has(days[i].getTime());
        const dayName = today ? 'Today' : days[i].toLocaleDateString('en-GB', { weekday:'short' });
        return (
          <button type="button" key={i} className="mb-ins-col mb-keep-shape" aria-pressed={on}
            aria-label={`${dayName}: ${formatMinutes(v)}${reviewed ? ', entries reviewed' : ''}`}
            onClick={() => onSelect(i)} tabIndex={on ? 0 : -1}>
            <div className="mb-ins-val" style={{ ...TNUM, color: on ? t.text : t.text3,
              fontWeight: on ? FONT.weight.semibold : FONT.weight.regular }}>
              {v > 0 ? formatMinutes(v) : ''}
            </div>
            <div className="mb-ins-track">
              {avg > 0 && i === 0 && (
                <span aria-hidden className="mb-ins-avg" style={{ bottom:`${(avg / max) * 100}%` }} />
              )}
              <div className="mb-grow-y mb-ins-bar" style={{ '--d':`${160 + i * 60}ms`, height:`${Math.max(v > 0 ? 3 : 0, (v / max) * 100)}%`,
                background: on ? t.accent : t.surface3, borderRadius:'6px 6px 2px 2px' }} />
            </div>
            <div style={{ fontSize:FONT.size.sm, color: on ? t.text : t.text3,
              fontWeight: on ? FONT.weight.semibold : FONT.weight.regular, marginTop:8 }}>
              {dayName}
            </div>
            <span title={reviewed ? 'Reviewed' : 'Not reviewed'} aria-hidden="true" style={{ width:6, height:6, borderRadius:'50%', marginTop:6,
              background: reviewed ? t.text2 : 'transparent', boxShadow: reviewed ? 'none' : `inset 0 0 0 1px ${t.borderStrong}` }} />
          </button>
        );
      })}
    </div>
  );
}

// The selected day in detail: its total against the weekly average, when
// in the day the time went (24 hourly bars, from real session timestamps),
// and which systems were rated that day (from review_log).
function DayDetail({ t, day, minutes, avg, isToday, hourly, systems, colorOf }) {
  const label = isToday ? 'Today' : day.toLocaleDateString('en-GB', { weekday:'long', day:'numeric', month:'short' });
  const diff = Math.round(minutes - avg);
  const hMax = hourly ? Math.max(...hourly, 1) : 1;
  const totalRatings = systems ? systems.reduce((n, s) => n + s.count, 0) : 0;
  return (
    <div className="mb-ins-day" key={day.getTime()}>
      <div className="mb-ins-day-sum">
        <div style={{ fontSize:FONT.size.base, color:t.text3 }}>{label}</div>
        <div style={{ fontSize:fs(26), fontWeight:FONT.weight.semibold, color:t.text, lineHeight:1.2, marginTop:2, ...TNUM }}>
          {formatMinutes(minutes)}
        </div>
        <div style={{ fontSize:FONT.size.sm, color:t.text3, marginTop:2, ...TNUM }}>
          {avg > 0 ? (Math.abs(diff) < 1 ? 'Right on your daily average'
            : <><span style={{ color: diff > 0 ? t.ok : t.text2, fontWeight:FONT.weight.medium }}>
                {formatMinutes(Math.abs(diff))} {diff > 0 ? 'above' : 'below'}</span> daily average</>) : null}
        </div>
      </div>

      {hourly && (
        <div className="mb-ins-day-hours" aria-label={`${label}, study time by hour`} role="img">
          <div className="mb-ins-hours">
            {hourly.map((m, h) => (
              <span key={h} title={`${formatHourRange(h)} · ${formatMinutes(m)}`} className="mb-ins-hour"
                style={{ height:`${m > 0 ? Math.max(6, (m / hMax) * 100) : 0}%`, background: m > 0 ? t.accent : 'transparent',
                  opacity: m > 0 ? 0.35 + 0.65 * (m / hMax) : 1 }} />
            ))}
          </div>
          <div className="mb-ins-hours-axis" style={{ color:t.text4 }}>
            <span>12AM</span><span>6AM</span><span>12PM</span><span>6PM</span>
          </div>
        </div>
      )}

      {systems && (
        <div className="mb-ins-day-sys">
          <div style={{ fontSize:FONT.size.sm, color:t.text3, marginBottom:8, ...TNUM }}>
            {totalRatings ? `${totalRatings} rating${totalRatings === 1 ? '' : 's'}` : 'No ratings this day'}
          </div>
          {systems.slice(0, 4).map(sy => (
            <div key={sy.name} style={{ display:'flex', alignItems:'center', gap:10, minHeight:28 }}>
              <span aria-hidden="true" style={{ width:8, height:8, borderRadius:'50%', flexShrink:0, background: colorOf[sy.name] || t.text4 }} />
              <span style={{ flex:1, minWidth:0, fontSize:FONT.size.base, color:t.text2, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                {sy.name || 'Other'}
              </span>
              <span aria-hidden="true" style={{ width:44, height:4, borderRadius:2, background:t.surface3, overflow:'hidden', flexShrink:0 }}>
                <span style={{ display:'block', height:'100%', width:`${(sy.count / systems[0].count) * 100}%`, background:t.text3,
                  transition:`width ${MOTION.normal} ${MOTION.ease}` }} />
              </span>
              <span style={{ width:28, textAlign:'right', fontSize:FONT.size.sm, color:t.text3, ...TNUM }}>{sy.count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ t, label, value, sub, tag }) {
  return (
    <div className="mb-ins-stat">
      <div style={{ fontSize:FONT.size.md, color:t.text3, display:'flex', alignItems:'center', gap:8 }}>
        {label}{tag}
      </div>
      <div style={{ fontSize:fs(28), fontWeight:FONT.weight.semibold, color:t.text, lineHeight:1.15, marginTop:6, ...TNUM }}>
        {value}
      </div>
      <div style={{ fontSize:FONT.size.base, color:t.text3, marginTop:4, minHeight:18, ...TNUM }}>{sub}</div>
    </div>
  );
}

export default function Insights({ entries, userSystems, userId, onNavigateSystem, onReviewSystem }) {
  const { t, isDark } = useTheme();
  const { studySessions, reviewLogs, reviewSessions } = useInsightsData(userId);

  // Shared by both the Study Time chart and Review Consistency's dots —
  // one real definition of "the last 7 days", oldest to newest.
  const last7Days = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today); d.setDate(d.getDate() - i);
      days.push(d);
    }
    return days;
  }, []);

  // ── Study time ──────────────────────────────────────────────────────────
  const studyTime = useMemo(() => {
    if (studySessions == null) {
      const minutesByDay = MOCK_STUDY_MINUTES_BY_DAY;
      const { todayMinutes, dowPct } = todayAndDowPct(minutesByDay);
      return { real:false, minutesByDay, wowPct:MOCK_STUDY_WOW_PCT, studiousHour:null, todayMinutes, dowPct };
    }
    return { real:true, hasAnyData: studySessions.length > 0, ...computeStudyTime(studySessions, last7Days) };
  }, [studySessions, last7Days]);

  const totalMinutes = studyTime.minutesByDay.reduce((a, b) => a + b, 0);

  // The day picked on the chart (Screen Time style); today by default.
  const [selDay, setSelDay] = useState(6);
  const selDate = last7Days[selDay];
  const selHourly = useMemo(() => {
    if (!Array.isArray(studySessions)) return null;
    const end = new Date(selDate); end.setDate(end.getDate() + 1);
    const secs = new Array(24).fill(0);
    studySessions.forEach(x => {
      const d = new Date(x.started_at);
      if (d >= selDate && d < end) secs[d.getHours()] += x.duration_seconds || 0;
    });
    return secs.map(v => Math.round(v / 60));
  }, [studySessions, selDate]);
  const selSystems = useMemo(() => {
    if (!Array.isArray(reviewLogs)) return null;
    const end = new Date(selDate); end.setDate(end.getDate() + 1);
    const m = {};
    reviewLogs.forEach(r => {
      const d = new Date(r.reviewed_at);
      if (d >= selDate && d < end) m[r.system || ''] = (m[r.system || ''] || 0) + 1;
    });
    return Object.entries(m).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }, [reviewLogs, selDate]);

  // ── Retention ───────────────────────────────────────────────────────────
  const retention = useMemo(() => {
    if (reviewLogs == null) {
      return { real:false, pct:MOCK_RETENTION_PCT, wowPct:MOCK_RETENTION_WOW_PCT, bySystem:null };
    }
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 86400000);
    const twoWeeksAgo = new Date(now.getTime() - 14 * 86400000);
    const scoreOf = (rows) => {
      if (rows.length === 0) return null;
      const good = rows.filter(r => r.rating === 'good' || r.rating === 'easy').length;
      return Math.round((good / rows.length) * 100);
    };
    const thisWeek = reviewLogs.filter(r => new Date(r.reviewed_at) >= weekAgo);
    const lastWeek = reviewLogs.filter(r => { const d = new Date(r.reviewed_at); return d >= twoWeeksAgo && d < weekAgo; });
    const pct = scoreOf(thisWeek);
    const lastPct = scoreOf(lastWeek);
    const wowPct = (pct != null && lastPct != null) ? pct - lastPct : null;

    // Per-system retention over the same window, real — used by Needs
    // Attention below and for the best/worst caption. A system with no
    // logged ratings in the window shows no number rather than a guess.
    const bySystem = {};
    thisWeek.forEach(r => {
      if (!bySystem[r.system]) bySystem[r.system] = [];
      bySystem[r.system].push(r);
    });
    Object.keys(bySystem).forEach(sys => { bySystem[sys] = scoreOf(bySystem[sys]); });

    return { real:true, pct, wowPct, bySystem, hasAnyData: thisWeek.length > 0 };
  }, [reviewLogs]);

  // Best/worst retained systems — real, only shown once there's enough
  // logged data to say something meaningful: at least two distinct systems
  // with a score this week, AND an actual difference between them. Early on
  // (few ratings, all Good/Easy) every system legitimately ties at 100% —
  // showing "Best: X (100%) · Worst: Y (100%)" then is technically correct
  // but reads like a bug, so a tie is treated as "nothing to compare yet"
  // rather than displayed.
  const retentionSpread = useMemo(() => {
    if (!retention.real || !retention.bySystem) return null;
    const scored = Object.entries(retention.bySystem).filter(([, v]) => v != null);
    if (scored.length < 2) return null;
    scored.sort((a, b) => b[1] - a[1]);
    const best = scored[0], worst = scored[scored.length - 1];
    if (best[1] === worst[1]) return null;
    return { best, worst };
  }, [retention]);

  // ── Review consistency — real, derived from last_reviewed across entries ──
  const consistency = useMemo(() => {
    const all = Object.values(entries).flat();
    const activeDaySet = new Set();
    all.forEach(e => {
      if (!e.last_reviewed) return;
      const d = new Date(e.last_reviewed); d.setHours(0, 0, 0, 0);
      activeDaySet.add(d.getTime());
    });
    const activeDays = last7Days.filter(d => activeDaySet.has(d.getTime())).length;

    const now = new Date();
    const reviewedThisMonth = all.filter(e => {
      if (!e.last_reviewed) return false;
      const d = new Date(e.last_reviewed);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    }).length;

    return { activeDaySet, activeDays, reviewedThisMonth };
  }, [entries, last7Days]);

  // ── Needs attention — real ranking (due count + a real "struggling"
  // signal); retention % shown is real where available, mock-with-tag if not ──
  const attention = useMemo(() => {
    const stats = computeSystemStats(entries, userSystems, t.accent).filter(s => s.dueCount > 0);
    const scored = stats.map(s => ({ ...s, score: s.dueCount * 2 + s.strugglingCount }));
    return scored.sort((a, b) => b.score - a.score).slice(0, 3);
  }, [entries, userSystems, t.accent]);

  const colorOf = useMemo(() => {
    const m = {};
    computeSystemStats(entries, userSystems, t.accent).forEach(s => { m[s.name] = s.color; });
    return m;
  }, [entries, userSystems, t.accent]);

  const panel = { background:t.surface, border:`1px solid ${t.border}`, borderRadius:RADIUS.lg };
  const panelHead = { display:'flex', alignItems:'baseline', justifyContent:'space-between', gap:SPACE.md,
    flexWrap:'wrap', padding:'18px 20px 0' };
  const h2 = { fontSize:FONT.size.lg, fontWeight:FONT.weight.semibold, color:t.text, margin:0 };
  const muted = { fontSize:FONT.size.base, color:t.text3 };
  const change = (n, unit, vs) => n == null ? null : (
    <span><span style={{ color: n >= 0 ? t.ok : t.danger, fontWeight:FONT.weight.medium }}>
      {n >= 0 ? '+' : '−'}{Math.abs(n)}{unit}</span> {vs}</span>
  );
  const noStudy = studyTime.real && !studyTime.hasAnyData;
  const noRetention = retention.real && !retention.hasAnyData;
  const sample = <SampleTag t={t} />;
  const fmtDay = (d) => d.toLocaleDateString('en-GB', { day:'numeric', month:'short' });

  return (
    <div className="mb-ins mb-stagger">
      <style>{`
        @media (min-width:768px) { .mb-ins { max-width:1120px; margin:0 auto; } }
        .mb-ins-stats { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:1px; background:${t.border};
          border:1px solid ${t.border}; border-radius:${RADIUS.lg}px; overflow:hidden; margin-bottom:${SPACE.lg}px; }
        .mb-ins-stat { background:${t.surface}; padding:16px 20px 18px; min-width:0; }
        @media (min-width:768px) { .mb-ins-stats { grid-template-columns:repeat(4,minmax(0,1fr)); } }
        .mb-ins-main { display:grid; grid-template-columns:minmax(0,1fr); gap:${SPACE.lg}px; margin-bottom:${SPACE.lg}px; }
        @media (min-width:1024px) { .mb-ins-main { grid-template-columns:minmax(0,1.7fr) minmax(0,1fr); align-items:start; } }
        .mb-ins-bars { display:flex; gap:8px; align-items:stretch; padding:20px 20px 18px; }
        .mb-ins-bars { position:relative; }
        .mb-ins-col { flex:1; min-width:0; display:flex; flex-direction:column; align-items:center; background:none; border:0;
          padding:6px 0 4px; margin:-6px 0 -4px; border-radius:${RADIUS.md}px; cursor:pointer; font:inherit; color:inherit;
          -webkit-tap-highlight-color:transparent; transition:background-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-ins-col:focus-visible { outline:2px solid ${t.accent}; outline-offset:2px; }
        @media (hover:hover) { .mb-ins-col[aria-pressed="false"]:hover { background:${t.surface2}; }
          .mb-ins-col[aria-pressed="false"]:hover .mb-ins-bar { filter:brightness(${isDark ? 1.25 : 0.92}); } }
        .mb-ins-col:active .mb-ins-bar { transform:scaleY(.97); transform-origin:bottom; }
        .mb-ins-track { position:relative; width:100%; height:168px; display:flex; flex-direction:column; justify-content:flex-end;
          align-items:center; margin-top:6px; border-bottom:1px solid ${t.border}; }
        .mb-ins-bar { width:100%; max-width:56px; transition:background-color ${MOTION.normal} ${MOTION.ease}, filter ${MOTION.fast} ${MOTION.ease}; }
        .mb-ins-avg { position:absolute; left:0; width:calc(700% + 48px); border-top:1.5px dashed ${t.text4}; opacity:.7;
          pointer-events:none; z-index:1; }
        .mb-ins-day { display:grid; grid-template-columns:minmax(0,1fr); gap:18px; padding:16px 20px 20px;
          border-top:1px solid ${t.border}; animation:medbook-fade-in ${MOTION.normal} ${MOTION.ease}; }
        @media (min-width:640px) { .mb-ins-day { grid-template-columns:minmax(130px,auto) minmax(0,1fr) minmax(210px,1fr); align-items:start; gap:24px; } }
        .mb-ins-hours { display:flex; align-items:flex-end; gap:2px; height:64px; border-bottom:1px solid ${t.border}; }
        .mb-ins-hour { flex:1; min-width:0; border-radius:2px 2px 0 0; transition:height ${MOTION.normal} ${MOTION.ease}; }
        .mb-ins-hours-axis { display:flex; justify-content:space-between; font-size:${fs(11)}; margin-top:4px; }
        .mb-ins-hours-axis span { width:25%; }
        .mb-ins-val { font-size:${FONT.size.sm}; height:18px; white-space:nowrap; }
        @media (max-width:480px) { .mb-ins-track { height:132px; } .mb-ins-bars { gap:4px; padding:16px 16px 14px; } .mb-ins-avg { width:calc(700% + 24px); } .mb-ins-val { font-size:${fs(11)}; } }
        .mb-ins-row { width:100%; display:flex; align-items:center; gap:12px; min-height:56px; padding:8px 20px;
          background:transparent; border:0; border-top:1px solid ${t.border}; color:inherit; text-align:left; cursor:pointer;
          font:inherit; transition:background-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-ins-row:hover { background:${t.surface2}; }
        .mb-ins-row:focus-visible { outline:2px solid ${t.accent}; outline-offset:-2px; }
        .mb-ins-sess { display:grid; grid-template-columns:minmax(0,1fr) auto; column-gap:16px; align-items:center;
          padding:12px 20px; border-top:1px solid ${t.border}; }
        @media (min-width:640px) { .mb-ins-sess { grid-template-columns:minmax(0,1fr) 120px 110px 70px; } }
        .mb-ins-sess-when { grid-row:2; grid-column:1; }
        .mb-ins-sess-cards { grid-row:1; grid-column:2; }
        .mb-ins-sess-dur { grid-row:2; grid-column:2; }
        @media (min-width:640px) { .mb-ins-sess-when, .mb-ins-sess-cards, .mb-ins-sess-dur { grid-row:auto; grid-column:auto; } }
      `}</style>

      {/* Page header: the page name and the period it covers */}
      <header style={{ marginBottom:SPACE.xl }}>
        <h1 style={{ fontSize:fs(28), fontWeight:FONT.weight.semibold, color:t.text, lineHeight:FONT.leading.tight, margin:0 }}>
          Insights
        </h1>
        <div style={{ ...muted, fontSize:FONT.size.md, marginTop:4 }}>
          Last 7 days · {fmtDay(last7Days[0])} – {fmtDay(last7Days[6])}
        </div>
      </header>

      {/* The four numbers */}
      <div className="mb-ins-stats">
        <Stat t={t} label="Today" tag={!studyTime.real && sample}
          value={noStudy ? '–' : formatMinutes(studyTime.todayMinutes)}
          sub={noStudy ? 'Nothing logged yet' : change(studyTime.dowPct, '%', 'vs yesterday')} />
        <Stat t={t} label="This week"
          value={noStudy ? '–' : formatMinutes(totalMinutes)}
          sub={noStudy ? null : change(studyTime.wowPct, '%', 'vs last week')} />
        <Stat t={t} label="Retention" tag={!retention.real && sample}
          value={noRetention ? '–' : <CountUp value={retention.pct} suffix="%" />}
          sub={noRetention ? 'No ratings this week' : (change(retention.wowPct, ' pts', 'vs last week') || 'No trend yet')} />
        <Stat t={t} label="Days reviewed"
          value={<><CountUp value={consistency.activeDays} /><span style={{ color:t.text3, fontWeight:FONT.weight.regular }}> of 7</span></>}
          sub={`${consistency.reviewedThisMonth} entries this month`} />
      </div>

      <div className="mb-ins-main">
        {/* Study time: the one chart */}
        <section style={panel} aria-label="Study time">
          <div style={panelHead}>
            <h2 style={h2}>Study time</h2>
            {studyTime.real && studyTime.studiousHour != null && !noStudy && (
              <span style={muted}>Most studious around {formatHourRange(studyTime.studiousHour)}</span>
            )}
          </div>
          {noStudy ? (
            <div style={{ ...muted, padding:'16px 20px 24px', lineHeight:FONT.leading.relaxed }}>
              No study sessions logged yet. This fills in as you use Review Queue, Flashcards and entries.
            </div>
          ) : (
            <>
              <StudyBars t={t} values={studyTime.minutesByDay} days={last7Days} reviewedSet={consistency.activeDaySet}
                selected={selDay} onSelect={setSelDay} />
              <div style={{ ...muted, fontSize:FONT.size.sm, padding:'0 20px 14px', display:'flex', alignItems:'center', gap:14, flexWrap:'wrap' }}>
                <span style={{ display:'inline-flex', alignItems:'center', gap:6 }}>
                  <span aria-hidden="true" style={{ width:6, height:6, borderRadius:'50%', background:t.text2 }} />
                  Entries reviewed that day
                </span>
                <span style={{ display:'inline-flex', alignItems:'center', gap:6 }}>
                  <span aria-hidden="true" style={{ width:14, borderTop:`1.5px dashed ${t.text4}` }} />
                  Daily average {formatMinutes(Math.round(totalMinutes / 7))}
                </span>
                <span style={{ marginLeft:'auto', color:t.text4 }}>Tap a day</span>
              </div>
              <DayDetail t={t} day={selDate} minutes={studyTime.minutesByDay[selDay]} avg={totalMinutes / 7}
                isToday={selDay === 6} hourly={studyTime.real ? selHourly : null} systems={selSystems} colorOf={colorOf} />
            </>
          )}
        </section>

        {/* Needs attention */}
        <section style={{ ...panel, overflow:'hidden' }} aria-label="Needs attention">
          <div style={{ ...panelHead, paddingBottom:12, flexDirection:'column', alignItems:'flex-start', gap:2 }}>
            <h2 style={h2}>Needs attention</h2>
            <span style={muted}>Most due, with this week's retention</span>
          </div>
          {attention.length === 0 ? (
            <div style={{ ...muted, padding:'14px 20px 20px', borderTop:`1px solid ${t.border}` }}>
              Nothing due right now. You're caught up.
            </div>
          ) : attention.map((s) => {
            // Real per-system retention where the migration has run AND
            // this system has logged ratings this week; otherwise the
            // same clearly-tagged estimate the global figure uses — never a
            // silent blend of the two within one row.
            const realPct = retention.real ? retention.bySystem?.[s.name] : undefined;
            const showPct = realPct != null ? realPct : (retention.real ? null : mockSystemRetention(s.name));
            return (
              <button type="button" key={s.name} className="mb-ins-row mb-keep-shape"
                onClick={() => (onReviewSystem ? onReviewSystem(s.name) : onNavigateSystem?.(s.name))}>
                <span aria-hidden="true" style={{ width:8, height:8, borderRadius:'50%', background:s.color, flexShrink:0 }} />
                <span style={{ flex:1, minWidth:0 }}>
                  <span style={{ display:'block', fontSize:FONT.size.md, fontWeight:FONT.weight.medium, color:t.text,
                    overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{s.name}</span>
                  <span style={{ display:'block', fontSize:FONT.size.base, color:t.text3, marginTop:2, ...TNUM }}>{s.dueCount} due</span>
                </span>
                <span style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0 }}>
                  {showPct != null && (
                    <span aria-hidden="true" style={{ width:56, height:4, borderRadius:2, background:t.surface3, overflow:'hidden' }}>
                      <span className="mb-grow-x" style={{ display:'block', height:'100%', width:`${showPct}%`, background:t.text3, '--d':'300ms' }} />
                    </span>
                  )}
                  <span style={{ width:36, textAlign:'right', fontSize:FONT.size.md, color: showPct != null ? t.text2 : t.text4, ...TNUM }}>
                    {showPct != null ? `${showPct}%` : '–'}
                  </span>
                  <IconChevronRight size={16} style={{ color:t.text4 }} />
                </span>
              </button>
            );
          })}
          <div style={{ ...muted, fontSize:FONT.size.sm, padding:'12px 20px 16px', borderTop:`1px solid ${t.border}`, lineHeight:FONT.leading.normal }}>
            {retentionSpread && (
              <div style={{ marginBottom:4 }}>
                Best: <span style={{ color:t.text2 }}>{retentionSpread.best[0]}</span> {retentionSpread.best[1]}%
                {' · '}
                Worst: <span style={{ color:t.text2 }}>{retentionSpread.worst[0]}</span> {retentionSpread.worst[1]}%
              </div>
            )}
            Retention is the share of ratings that were Good or Easy
            {!retention.real && <> · {sample}</>}
          </div>
        </section>
      </div>

      {/* Recent study sessions — one row per Review Queue session (see
          ReviewQueue.js's Card Count selector + session timer, and
          SUPABASE_MIGRATION_REVIEW_SESSIONS.sql). Omitted entirely rather
          than shown empty when there's nothing real to show yet. */}
      {Array.isArray(reviewSessions) && reviewSessions.length > 0 && (
        <section style={{ ...panel, overflow:'hidden' }} aria-label="Recent study sessions">
          <div style={{ ...panelHead, paddingBottom:12 }}>
            <h2 style={h2}>Recent study sessions</h2>
          </div>
          {reviewSessions.map((s, i) => (
            <div key={i} className="mb-ins-sess">
              <div style={{ display:'flex', alignItems:'center', gap:10, minWidth:0 }}>
                <span aria-hidden="true" style={{ width:8, height:8, borderRadius:'50%', flexShrink:0,
                  background: s.system ? (colorOf[s.system] || t.text4) : 'transparent',
                  boxShadow: s.system ? 'none' : `inset 0 0 0 1px ${t.text4}` }} />
                <span style={{ fontSize:FONT.size.md, fontWeight:FONT.weight.medium, color:t.text,
                  overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{s.system || 'All systems'}</span>
              </div>
              <div className="mb-ins-sess-when" style={muted}>{timeAgo(new Date(s.started_at))}</div>
              <div className="mb-ins-sess-cards" style={{ fontSize:FONT.size.md, color:t.text2, textAlign:'right', ...TNUM }}>
                {s.card_count}{s.target_count ? ` / ${s.target_count}` : ''} cards
              </div>
              <div className="mb-ins-sess-dur" style={{ ...muted, textAlign:'right', ...TNUM }}>{formatDuration(s.duration_seconds)}</div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
