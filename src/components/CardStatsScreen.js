// components/CardStatsScreen.js
//
// The study-stats screen for flashcards, in the same language as Insights:
// the page name and the period it covers, a strip of four numbers, one main
// chart (reviews per day; tap a day to see how it was rated) and a side
// panel of rating rows. Shared by My Cards (OwnCardsStats.js) and Imported
// Decks (ImportedDecks/ImportedStats.js), which only fetch their own data.

import { useMemo, useState } from 'react';
import { useTheme, SPACE, RADIUS, FONT, MOTION, fs } from '../lib/theme';
import { CountUp } from '../lib/motion';
import { IconChevronLeft, IconChart } from '../lib/icons';
import { deriveCardStats, RATINGS } from './StatsCharts';

const TNUM = { fontVariantNumeric: 'tabular-nums' };
const LABEL = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };
// The rating buttons' own colours, so a rating reads the same everywhere.
const TONE = { again: 'danger', hard: 'warn', good: 'ok', easy: 'accent' };
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const fmtDay = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function Stat({ t, label, value, sub }) {
  return (
    <div className="mb-cs-stat">
      <div style={{ fontSize: FONT.size.md, color: t.text3 }}>{label}</div>
      <div style={{ fontSize: fs(28), fontWeight: FONT.weight.semibold, color: t.text, lineHeight: 1.15, marginTop: 6, ...TNUM }}>
        {value}
      </div>
      <div style={{ fontSize: FONT.size.base, color: t.text3, marginTop: 4, minHeight: 18, ...TNUM }}>{sub}</div>
    </div>
  );
}

// Reviews per day: seven tappable columns, the selected one in the accent.
function ReviewBars({ t, byDay, days, selected, onSelect }) {
  const max = Math.max(...byDay.map(d => d.total), 1);
  const last = byDay.length - 1;
  const onKey = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = Math.max(0, Math.min(last, selected + (e.key === 'ArrowRight' ? 1 : -1)));
    onSelect(next);
    e.currentTarget.querySelectorAll('button')[next]?.focus();
  };
  return (
    <div role="group" aria-label="Reviews, last 7 days. Choose a day to see how it was rated." onKeyDown={onKey} className="mb-cs-bars">
      {max === 1 && byDay.every(d => d.total === 0) && (
        <div className="mb-cs-none" style={{ color: t.text3 }}>No reviews in the last 7 days</div>
      )}
      {byDay.map((d, i) => {
        const on = i === selected;
        const name = i === last ? 'Today' : days[i].toLocaleDateString('en-GB', { weekday: 'short' });
        return (
          <button type="button" key={i} className="mb-cs-col mb-keep-shape" aria-pressed={on} tabIndex={on ? 0 : -1}
            aria-label={`${name}: ${plural(d.total, 'review')}`} onClick={() => onSelect(i)}>
            <div className="mb-cs-val" style={{ ...TNUM, color: on ? t.text : t.text3, fontWeight: on ? FONT.weight.semibold : FONT.weight.regular }}>
              {d.total > 0 ? d.total.toLocaleString() : ''}
            </div>
            <div className="mb-cs-track">
              <div className="mb-grow-y mb-cs-bar" style={{ '--d': `${160 + i * 60}ms`, height: `${Math.max(d.total > 0 ? 3 : 0, (d.total / max) * 100)}%`,
                background: on ? t.accent : t.surface3, borderRadius: '6px 6px 2px 2px' }} />
            </div>
            <div style={{ fontSize: FONT.size.sm, color: on ? t.text : t.text3, fontWeight: on ? FONT.weight.semibold : FONT.weight.regular, marginTop: 8 }}>
              {name}
            </div>
          </button>
        );
      })}
    </div>
  );
}

// The selected day: its total and how those reviews were rated.
function DayDetail({ t, day, counts, isToday }) {
  const label = isToday ? 'Today' : day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
  return (
    <div className="mb-cs-day">
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ fontSize: FONT.size.md, fontWeight: FONT.weight.medium, color: t.text }}>{label}</span>
        <span style={{ fontSize: FONT.size.base, color: t.text3, ...TNUM }}>{counts.total ? plural(counts.total, 'review') : 'No reviews'}</span>
      </div>
      {counts.total > 0 && (
        <>
          <div aria-hidden="true" className="mb-cs-split">
            {RATINGS.filter(k => counts[k] > 0).map(k => (
              <span key={k} style={{ flexGrow: counts[k], background: t[TONE[k]] }} />
            ))}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 16, rowGap: 6, marginTop: 10 }}>
            {RATINGS.map(k => (
              <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: FONT.size.sm, color: t.text3, ...TNUM }}>
                <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: t[TONE[k]] }} />
                {LABEL[k]} <span style={{ color: t.text2 }}>{counts[k]}</span>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// Cards coming due on each of the next 7 days (My Cards only). Smaller and
// quieter than the main chart: neutral bars with the count above.
function DueNext({ t, values }) {
  const max = Math.max(...values, 1);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return (
    <div className="mb-cs-due">
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: FONT.size.md, fontWeight: FONT.weight.medium, color: t.text }}>Due next 7 days</span>
        <span style={{ fontSize: FONT.size.base, color: t.text3, ...TNUM }}>{plural(values.reduce((a, b) => a + b, 0), 'card')}</span>
      </div>
      <div className="mb-cs-due-bars" role="img"
        aria-label={values.map((v, i) => `${i === 0 ? 'Today' : `In ${i} day${i === 1 ? '' : 's'}`}: ${v}`).join(', ')}>
        {values.map((v, i) => {
          const d = new Date(today); d.setDate(d.getDate() + i);
          return (
            <div key={i} className="mb-cs-due-col">
              <span style={{ fontSize: fs(11), color: v ? t.text2 : t.text4, ...TNUM }}>{v}</span>
              <span className="mb-cs-due-track">
                <span style={{ height: `${Math.max(v > 0 ? 8 : 0, (v / max) * 100)}%`, background: i === 0 ? t.text2 : t.text4 }} />
              </span>
              <span style={{ fontSize: fs(11), color: t.text4 }}>{i === 0 ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'short' })}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * stats: undefined while loading, null when unavailable, else
 *   { rows: [{ rating, reviewed_at }], totalAllTime }.
 * forecast: optional 7-number array (cards due today..+6), or null while loading.
 */
export default function CardStatsScreen({ title, stats, forecast, onExit, emptyHint, unavailable }) {
  const { t, isDark } = useTheme();
  const s = useMemo(() => (stats ? deriveCardStats(stats.rows || [], stats.totalAllTime || 0) : null), [stats]);
  const [sel, setSel] = useState(6);

  const panel = { background: t.surface, border: `1px solid ${t.border}`, borderRadius: RADIUS.lg };
  const panelHead = { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: SPACE.md, flexWrap: 'wrap', padding: '18px 20px 0' };
  const h2 = { fontSize: FONT.size.lg, fontWeight: FONT.weight.semibold, color: t.text, margin: 0 };
  const muted = { fontSize: FONT.size.base, color: t.text3 };
  const change = (n, unit, vs) => (n == null ? null : n === 0 ? 'Same as last week' : (
    <span><span style={{ color: n >= 0 ? t.ok : t.danger, fontWeight: FONT.weight.medium }}>
      {n >= 0 ? '+' : '−'}{Math.abs(n)}{unit}</span> {vs}</span>
  ));
  const days = s?.days;
  const ratedTotal = s ? RATINGS.reduce((a, k) => a + s.breakdown[k], 0) : 0;

  const message = (text, sub) => (
    <div style={{ ...panel, textAlign: 'center', padding: '40px 20px' }}>
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10, color: t.text4 }}><IconChart size={28} /></div>
      <div style={{ fontSize: FONT.size.md, color: t.text2 }}>{text}</div>
      {sub && <div style={{ ...muted, marginTop: 6 }}>{sub}</div>}
    </div>
  );

  return (
    <div className="mb-cs mb-stagger">
      <style>{`
        @media (min-width:768px) { .mb-cs { max-width:1120px; margin:0 auto; } }
        .mb-cs-stats { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:1px; background:${t.border};
          border:1px solid ${t.border}; border-radius:${RADIUS.lg}px; overflow:hidden; margin-bottom:${SPACE.lg}px; }
        .mb-cs-stat { background:${t.surface}; padding:16px 20px 18px; min-width:0; }
        @media (min-width:768px) { .mb-cs-stats { grid-template-columns:repeat(4,minmax(0,1fr)); } }
        .mb-cs-main { display:grid; grid-template-columns:minmax(0,1fr); gap:${SPACE.lg}px; }
        @media (min-width:1024px) { .mb-cs-main { grid-template-columns:minmax(0,1.7fr) minmax(0,1fr); align-items:start; } }
        .mb-cs-bars { position:relative; display:flex; gap:8px; align-items:stretch; padding:20px 20px 18px; }
        .mb-cs-none { position:absolute; left:20px; right:20px; top:20px; bottom:56px; display:flex; align-items:center; justify-content:center;
          font-size:${FONT.size.base}; pointer-events:none; text-align:center; }
        .mb-cs-col { flex:1; min-width:0; display:flex; flex-direction:column; align-items:center; background:none; border:0;
          padding:6px 0 4px; margin:-6px 0 -4px; border-radius:${RADIUS.md}px; cursor:pointer; font:inherit; color:inherit;
          -webkit-tap-highlight-color:transparent; transition:background-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-cs-col:focus-visible { outline:2px solid ${t.accent}; outline-offset:2px; }
        @media (hover:hover) { .mb-cs-col[aria-pressed="false"]:hover { background:${t.surface2}; }
          .mb-cs-col[aria-pressed="false"]:hover .mb-cs-bar { filter:brightness(${isDark ? 1.25 : 0.92}); } }
        .mb-cs-col:active .mb-cs-bar { transform:scaleY(.97); transform-origin:bottom; }
        .mb-cs-track { position:relative; width:100%; height:168px; display:flex; flex-direction:column; justify-content:flex-end;
          align-items:center; margin-top:6px; border-bottom:1px solid ${t.border}; }
        .mb-cs-bar { width:100%; max-width:56px; transition:background-color ${MOTION.normal} ${MOTION.ease}, filter ${MOTION.fast} ${MOTION.ease}; }
        .mb-cs-val { font-size:${FONT.size.sm}; height:18px; white-space:nowrap; }
        @media (max-width:480px) { .mb-cs-track { height:132px; } .mb-cs-bars { gap:4px; padding:16px 16px 14px; } .mb-cs-val { font-size:${fs(11)}; } }
        .mb-cs-day { padding:16px 20px 20px; border-top:1px solid ${t.border}; animation:medbook-fade-in ${MOTION.normal} ${MOTION.ease}; }
        .mb-cs-split { display:flex; gap:2px; height:8px; border-radius:4px; overflow:hidden; margin-top:12px; }
        .mb-cs-split span { min-width:4px; transition:flex-grow ${MOTION.normal} ${MOTION.ease}; }
        .mb-cs-due { padding:16px 20px 20px; border-top:1px solid ${t.border}; }
        .mb-cs-due-bars { display:flex; gap:8px; margin-top:12px; }
        .mb-cs-due-col { flex:1; min-width:0; display:flex; flex-direction:column; align-items:center; gap:4px; }
        .mb-cs-due-track { width:100%; max-width:40px; height:40px; display:flex; flex-direction:column; justify-content:flex-end; border-bottom:1px solid ${t.border}; }
        .mb-cs-due-track span { display:block; width:100%; border-radius:3px 3px 1px 1px; }
        .mb-cs-row { display:flex; align-items:center; gap:12px; min-height:52px; padding:8px 20px; border-top:1px solid ${t.border}; }
      `}</style>

      <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: SPACE.md, marginBottom: SPACE.xl }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontSize: fs(28), fontWeight: FONT.weight.semibold, color: t.text, lineHeight: FONT.leading.tight, margin: 0 }}>{title}</h1>
          <div style={{ ...muted, fontSize: FONT.size.md, marginTop: 4 }}>
            Study stats{days ? ` · ${fmtDay(days[0])} – ${fmtDay(days[6])}` : ''}
          </div>
        </div>
        <button type="button" onClick={onExit} className="mb-keep-shape" style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 4,
          minHeight: 40, padding: '0 14px 0 10px', background: t.surface, border: `1px solid ${t.border}`, borderRadius: RADIUS.md,
          color: t.text2, fontSize: FONT.size.base, fontWeight: FONT.weight.medium, cursor: 'pointer', fontFamily: 'inherit' }}>
          <IconChevronLeft size={16} /> Back
        </button>
      </header>

      {stats === undefined && <div style={{ ...muted, textAlign: 'center', padding: '60px 0' }}>Loading stats…</div>}
      {stats === null && message(unavailable?.text || "Stats aren't available right now", unavailable?.sub)}
      {s && !s.hasAnyData && message('No reviews yet', emptyHint)}

      {s && s.hasAnyData && (
        <>
          <div className="mb-cs-stats">
            <Stat t={t} label="Streak"
              value={<><CountUp value={s.streak} /><span style={{ color: t.text3, fontWeight: FONT.weight.regular }}> {s.streak === 1 ? 'day' : 'days'}</span></>}
              sub={s.studiedToday ? 'Studied today' : s.streak > 0 ? 'Study today to keep it' : 'Study today to start one'} />
            <Stat t={t} label="This week" value={<CountUp value={s.weekCount} />}
              sub={change(s.weekChange, '', 'vs last week')} />
            <Stat t={t} label="Retention"
              value={s.retentionPct == null ? '–' : <CountUp value={s.retentionPct} suffix="%" />}
              sub={s.retentionPct == null ? 'No ratings this week' : (change(s.retentionChange, ' pts', 'vs last week') || 'No trend yet')} />
            <Stat t={t} label="Total reviews" value={<CountUp value={s.totalAllTime} />} sub="All time" />
          </div>

          <div className="mb-cs-main">
            <section style={panel} aria-label="Reviews">
              <div style={panelHead}>
                <h2 style={h2}>Reviews</h2>
                <span style={{ ...muted, color: t.text4 }}>Tap a day</span>
              </div>
              <ReviewBars t={t} byDay={s.byDay} days={days} selected={sel} onSelect={setSel} />
              <DayDetail key={sel} t={t} day={days[sel]} counts={s.byDay[sel]} isToday={sel === 6} />
              {forecast !== undefined && (forecast == null
                ? <div className="mb-cs-due" style={muted}>Loading what's due…</div>
                : <DueNext t={t} values={forecast} />)}
            </section>

            <section style={{ ...panel, overflow: 'hidden' }} aria-label="Ratings">
              <div style={{ ...panelHead, paddingBottom: 12, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                <h2 style={h2}>Ratings</h2>
                <span style={muted}>Last 90 days</span>
              </div>
              {RATINGS.map(k => {
                const n = s.breakdown[k];
                const pct = ratedTotal ? Math.round((n / ratedTotal) * 100) : 0;
                return (
                  <div key={k} className="mb-cs-row">
                    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: t[TONE[k]], flexShrink: 0 }} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: FONT.size.md, fontWeight: FONT.weight.medium, color: t.text }}>{LABEL[k]}</span>
                    <span aria-hidden="true" style={{ width: 72, height: 4, borderRadius: 2, background: t.surface3, overflow: 'hidden', flexShrink: 0 }}>
                      <span className="mb-grow-x" style={{ display: 'block', height: '100%', width: `${pct}%`, background: t.text3, '--d': '300ms' }} />
                    </span>
                    <span style={{ width: 44, textAlign: 'right', fontSize: FONT.size.md, color: t.text2, ...TNUM }}>{n.toLocaleString()}</span>
                    <span style={{ width: 40, textAlign: 'right', fontSize: FONT.size.base, color: t.text4, ...TNUM }}>{pct}%</span>
                  </div>
                );
              })}
              <div style={{ ...muted, fontSize: FONT.size.sm, padding: '12px 20px 16px', borderTop: `1px solid ${t.border}`, lineHeight: FONT.leading.normal }}>
                Retention is the share of ratings that were Good or Easy
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
