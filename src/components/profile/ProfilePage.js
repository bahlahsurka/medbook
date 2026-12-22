// components/profile/ProfilePage.js
//
// The user's private page, organised around the road to their exam: who they
// are, how far away it is with the work behind it, their progress, and their
// data. One quiet column on the page itself, no cards; the one rich thing is
// the road, where each past week's bar is its real study hours and the weeks
// still ahead are empty slots up to exam day.
//
// Motion: the road's bars grow once on arrival (the app's own mb-grow-y),
// 18ms apart. Nothing loops.
import React, { useEffect, useMemo, useState } from 'react';
import { useTheme, FONT, fs } from '../../lib/theme';
import { ensureDarkContrastFloor } from '../../lib/colorContrast';
import { SYS_COLOR } from '../../lib/constants';
import { IconEdit, IconChevronRight, IconCheck, IconDownload } from '../../lib/icons';
import { computeOverallProgress, formatCoveragePct, formatTimeSpent } from '../../lib/syllabusProgress';
import { fetchRatings, retentionPct, retentionBySystem, bestAndWorst } from '../../lib/retention';
import { useProfile, displayName, examLabel, examPhrase, daysUntilExam, parseDay, goalLabel, loadProfile } from '../../lib/profile';
import { fetchActivity, activityTotals, buildMilestones, buildRoad } from '../../lib/profileStats';
import { downloadMyData } from '../../lib/exportData';
import { Avatar } from '../nav/navParts';
import { EditProfile, DeleteAccount } from './ProfileDialogs';
import { PROFILE_CSS, mutedText } from './fields';

const longDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

function Road({ t, isDark, road, examDate }) {
  const n = road.weeks.length;
  const nowAt = road.weeks.findIndex(w => w.current);
  const idle = isDark ? '#4a515d' : '#aab0ba'; // past weeks: 3:1 not needed, but clearly above the empty slots
  const total = road.weeks.reduce((s, w) => s + w.seconds, 0);
  return (
    <div>
      <div role="img" aria-label={`Study time by week: ${formatTimeSpent(total)} in the last ${nowAt + 1} weeks, ${formatTimeSpent(road.weeks[nowAt].seconds)} this week`}
        style={{ display: 'grid', gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gap: n > 40 ? 2 : 'clamp(2px, 0.5vw, 4px)', alignItems: 'end', height: road.max ? 120 : 24 }}>
        {road.weeks.map((w, i) => (
          <span key={i} title={w.future ? undefined : `Week of ${shortDate(w.start)}: ${formatTimeSpent(w.seconds)}`} className={w.seconds ? 'mb-grow-y' : undefined}
            style={{ '--d': `${i * 18}ms`, borderRadius: '4px 4px 1px 1px',
              height: w.exam ? 16 : w.seconds && road.max ? `${Math.max(6, (w.seconds / road.max) * 100)}%` : 4,
              background: w.exam ? t.text : w.current && w.seconds ? t.accent : w.seconds ? idle : t.borderStrong }} />
        ))}
      </div>
      <div style={{ position: 'relative', height: 20, marginTop: 8, fontSize: FONT.size.base, color: t.text, fontWeight: FONT.weight.medium }}>
        <span style={{ color: mutedText(t), fontWeight: FONT.weight.regular }}>{road.weeks[0].start.toLocaleDateString('en-GB', { month: 'short' })}</span>
        {examDate
          ? <><span style={{ position: 'absolute', left: `${((nowAt + 0.5) / n) * 100}%`, transform: n - nowAt < 5 ? 'translateX(-100%)' : 'translateX(-50%)', whiteSpace: 'nowrap' }}>This week</span>
            {n - nowAt > 1 && <span style={{ position: 'absolute', right: 0 }}>{road.beyond ? shortDate(examDate) : 'Exam'}</span>}</>
          : <span style={{ position: 'absolute', right: 0 }}>This week</span>}
      </div>
    </div>
  );
}

function Row({ label, note, value, muted }) {
  return (
    <div className="mb-pp-row">
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: FONT.weight.medium }}>{label}</span>
        <span style={{ display: 'block', fontSize: FONT.size.base, color: muted, marginTop: 2 }}>{note}</span>
      </span>
      <span style={{ marginLeft: 'auto', fontSize: fs(18), fontWeight: FONT.weight.semibold, whiteSpace: 'nowrap' }}>{value}</span>
    </div>
  );
}

function Bar({ t, isDark, pct, color, label }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
      style={{ height: 6, borderRadius: 3, overflow: 'hidden', background: isDark ? 'rgba(255,255,255,0.08)' : t.border }}>
      <div className="mb-grow-x" style={{ width: `${pct}%`, height: '100%', borderRadius: 3, background: color }} />
    </div>
  );
}

export default function ProfilePage({ user, entries, userSystems, onInsights, onOpenSystem, onAddEntry, onNotify }) {
  const { t, isDark } = useTheme();
  const { status, profile } = useProfile();
  const [activity, setActivity] = useState(undefined); // undefined loading, null unavailable
  const [ratings, setRatings] = useState(undefined);
  const [dialog, setDialog] = useState('');
  const [exporting, setExporting] = useState(false);
  const muted = mutedText(t);

  useEffect(() => {
    let gone = false;
    fetchActivity(user.id).then(a => { if (!gone) setActivity(a); }).catch(() => { if (!gone) setActivity(null); });
    fetchRatings(user.id, 7).then(({ data }) => { if (!gone) setRatings(data || null); }).catch(() => { if (!gone) setRatings(null); });
    return () => { gone = true; };
  }, [user.id]);

  const coverage = useMemo(() => computeOverallProgress(entries), [entries]);
  const totals = useMemo(() => (activity ? activityTotals(activity, entries) : null), [activity, entries]);
  const milestones = useMemo(() => (totals ? buildMilestones(activity, totals) : null), [activity, totals]);
  const examDate = parseDay(profile?.exam_date);
  const days = daysUntilExam(profile);
  const road = useMemo(() => (activity ? buildRoad(activity, parseDay(profile?.exam_date)) : null), [activity, profile?.exam_date]);
  const spread = useMemo(() => (ratings ? bestAndWorst(retentionBySystem(ratings)) : null), [ratings]);

  const canEdit = status === 'ready';
  const name = displayName(profile, user) || user.email?.split('@')[0] || 'Your profile';
  const facts = [examLabel(profile), profile?.year_of_study, profile?.college].filter(Boolean).join(' · ');
  const goal = profile?.daily_goal_minutes;
  const colorOf = (n) => ensureDarkContrastFloor(userSystems?.find(s => s.name === n)?.color || SYS_COLOR[n] || t.accent, isDark);
  const wait = activity === undefined ? '–' : 'Unavailable';
  const fresh = totals && !totals.reviews && !totals.study30;
  const retention = ratings ? retentionPct(ratings) : null;

  const exportData = async () => {
    setExporting(true);
    try { await downloadMyData(user); onNotify('Your data was exported'); }
    catch (e) { onNotify(e.message, 'err'); }
    finally { setExporting(false); }
  };

  return (
    <div className="mb-pp" style={{ color: t.text }}>
      <style>{PROFILE_CSS(t)}{`
        .mb-pp { max-width: 880px; margin: 0 auto; padding: 8px 0 48px; display: flex; flex-direction: column; gap: 40px;
          font: ${FONT.weight.regular} ${FONT.size.md}/1.5 Inter, sans-serif; font-variant-numeric: tabular-nums; }
        .mb-pp h2 { margin: 0; font-size: ${FONT.size.lg}; font-weight: ${FONT.weight.semibold}; }
        .mb-pp-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 32px; margin-bottom: 8px; }
        .mb-pp-id { display: flex; align-items: center; gap: 20px; }
        .mb-pp-two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); column-gap: 48px; }
        .mb-pp-row { display: flex; align-items: baseline; gap: 16px; padding: 14px 0; border-top: 1px solid ${isDark ? t.border : t.borderStrong}; }
        .mb-pp-sys { display: block; width: 100%; padding: 12px 0; background: none; border: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
        .mb-pf-link { display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 0; background: none; border: none; cursor: pointer;
          color: ${t.navActiveText}; font: ${FONT.weight.medium} ${FONT.size.base} Inter, sans-serif; }
        .mb-pp-sys:focus-visible { outline: 2px solid ${t.accent}; outline-offset: 2px; border-radius: 8px; }
        @media (hover: hover) and (pointer: fine) { .mb-pf-link:hover, .mb-pp-sys:hover .mb-pp-sysname { text-decoration: underline; text-underline-offset: 3px; } }
        @media (pointer: coarse) { .mb-pf-link { min-height: 44px; } }
        @media (max-width: 639px) {
          .mb-pp { gap: 32px; padding-top: 0; } .mb-pp-id { gap: 14px; align-items: flex-start; }
          .mb-pp-two { grid-template-columns: minmax(0, 1fr); } .mb-pp-two--split { row-gap: 32px; }
          .mb-pp-edit { padding: 0 12px; }
        }
      `}</style>

      <section aria-label="About you">
        <div className="mb-pp-id">
          <Avatar t={t} user={user} size={72} tinted />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: fs(28), lineHeight: 1.2, fontWeight: FONT.weight.semibold, letterSpacing: '-0.02em', overflowWrap: 'anywhere' }}>{name}</h1>
            <p style={{ margin: '4px 0 0', color: muted }}>{facts || (canEdit ? 'Add your exam, year and college' : user.email)}</p>
          </div>
          {canEdit && <button type="button" className="mb-pf-btn mb-pp-edit" onClick={() => setDialog('edit')}><IconEdit size={16} /> Edit</button>}
        </div>
        {profile?.end_goal && <p style={{ margin: '20px 0 0', fontSize: fs(18), lineHeight: 1.45, maxWidth: '34em', overflowWrap: 'anywhere' }}>{profile.end_goal}</p>}
        {(status === 'unavailable' || status === 'error') && (
          <p role="status" style={{ margin: '16px 0 0', color: muted }}>
            {status === 'unavailable' ? 'Your exam, photo and goals can be added here soon. Your progress is below.' : 'Your profile couldn’t be loaded. '}
            {status === 'error' && <button type="button" className="mb-pf-link" onClick={() => loadProfile(user.id)}>Try again</button>}
          </p>
        )}
      </section>

      <section aria-label="Road to your exam">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '8px 24px', flexWrap: 'wrap', marginBottom: 20 }}>
          {days !== null && days >= 0 ? (
            <div>
              <div style={{ fontSize: fs(44), lineHeight: 1, fontWeight: FONT.weight.semibold, letterSpacing: '-0.03em' }}>{days === 0 ? 'Today' : plural(days, 'day')}</div>
              <p style={{ margin: '8px 0 0', color: muted }}>{days === 0 ? `is ${examPhrase(profile)}` : `to ${examPhrase(profile)} on ${longDate(examDate)}`}</p>
            </div>
          ) : (
            <div>
              <h2>{days === null ? 'Your study weeks' : `Your exam was on ${longDate(examDate)}`}</h2>
              {canEdit && <button type="button" className="mb-pf-link" onClick={() => setDialog('edit')}>{days === null ? 'Set your exam date for a countdown' : 'Set your next exam'}</button>}
            </div>
          )}
          <span style={{ fontSize: FONT.size.base, color: muted }}>Study time each week</span>
        </div>
        {road ? <Road t={t} isDark={isDark} road={road} examDate={days !== null && days >= 0 ? examDate : null} />
          : <div style={{ height: activity === null ? undefined : 148, color: muted }}>{activity === null ? 'Your study weeks couldn’t be loaded.' : ''}</div>}
        {fresh && <p style={{ margin: '12px 0 0', color: muted }}>Your first week starts now. Time you spend studying here fills in as you go.</p>}
      </section>

      <section aria-label="Progress">
        <div className="mb-pp-head"><h2>Progress</h2><button type="button" className="mb-pf-link" onClick={onInsights}>See Insights <IconChevronRight size={14} /></button></div>
        <div className="mb-pp-two">
          <Row muted={muted} label="Streak" value={totals ? plural(totals.streak, 'day') : wait} note={totals?.longest ? `longest ${totals.longest}` : 'days in a row with a review'} />
          <Row muted={muted} label="Study time" value={totals ? formatTimeSpent(totals.study30) : wait} note="last 30 days" />
          <Row muted={muted} label="Reviews done" value={totals ? totals.reviews.toLocaleString() : wait} note={totals ? `${totals.reviews7.toLocaleString()} in the last 7 days` : 'entries and flashcards'} />
          <Row muted={muted} label="Retention" value={ratings === undefined ? '–' : retention === null ? '–' : `${retention}%`} note={retention === null ? 'shows after your first reviews' : 'good or easy, last 7 days'} />
          <Row muted={muted} label="Syllabus coverage" value={formatCoveragePct(coverage.reviewed, coverage.total) || '–'} note={coverage.total ? `${coverage.reviewed.toLocaleString()} of ${plural(coverage.total, 'entry').replace(/entrys$/, 'entries')} reviewed` : 'add entries to start'} />
          <Row muted={muted} label="Today" value={totals ? formatTimeSpent(totals.studyToday) : wait} note={goal ? `of your ${goalLabel(goal)} goal` : 'study time'} />
        </div>
        {spread ? (
          <div className="mb-pp-two" style={{ marginTop: 12 }}>
            {[['Strongest', spread.best], ['Needs work', spread.worst]].map(([label, [sys, pct]]) => {
              const n = ratings.filter(r => r.system === sys).length;
              return (
                <button key={label} type="button" className="mb-pp-sys mb-keep-shape" onClick={() => onOpenSystem(sys)}>
                  <span style={{ display: 'block', fontSize: FONT.size.base, color: muted }}>{label}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '6px 0 8px', fontWeight: FONT.weight.medium }}>
                    <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, flexShrink: 0, background: colorOf(sys) }} />
                    <span className="mb-pp-sysname" style={{ flex: 1, minWidth: 0 }}>{sys}</span><span>{pct}%</span>
                  </span>
                  <Bar t={t} isDark={isDark} pct={pct} color={colorOf(sys)} label={`${sys} retention`} />
                  <span style={{ display: 'block', marginTop: 6, fontSize: FONT.size.base, color: muted }}>retention from {plural(n, 'rating')} this week</span>
                </button>
              );
            })}
          </div>
        ) : ratings && (
          <p style={{ margin: 0, padding: '14px 0', borderTop: `1px solid ${isDark ? t.border : t.borderStrong}`, color: muted }}>
            {coverage.total ? 'Review entries from two or more systems this week to see your strongest and weakest.' : 'Your strongest and weakest systems appear once you review some entries. '}
            {!coverage.total && <button type="button" className="mb-pf-link" onClick={onAddEntry}>Add your first entry</button>}
          </p>
        )}
      </section>

      <div className="mb-pp-two mb-pp-two--split">
        <section aria-label="Milestones">
          <div className="mb-pp-head"><h2>Milestones</h2></div>
          {milestones?.next && (
            <div className="mb-pp-row" style={{ display: 'block' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 8 }}>
                <span><span style={{ color: muted }}>Next: </span><span style={{ fontWeight: FONT.weight.medium }}>{milestones.next.label}</span></span>
                <span style={{ color: muted, whiteSpace: 'nowrap' }}>{milestones.next.now.toLocaleString()} of {milestones.next.target.toLocaleString()}</span>
              </div>
              <Bar t={t} isDark={isDark} pct={(milestones.next.now / milestones.next.target) * 100} color={t.accent} label={milestones.next.label} />
            </div>
          )}
          {milestones?.reached.map(m => (
            <div key={m.label} className="mb-pp-row">
              <IconCheck size={16} style={{ color: t.ok, alignSelf: 'center', flexShrink: 0 }} />
              <span>{m.label}</span>
              {m.date && <span style={{ marginLeft: 'auto', fontSize: FONT.size.base, color: muted }}>{shortDate(m.date)}</span>}
            </div>
          ))}
          {activity === null && <p style={{ margin: 0, color: muted }}>Milestones couldn’t be loaded.</p>}
        </section>

        <section aria-label="Your data">
          <div className="mb-pp-head"><h2>Your data</h2></div>
          <p style={{ margin: 0, color: muted }}>Your profile is private. No other user can see it.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
            <button type="button" className="mb-pf-btn" disabled={exporting} onClick={exportData}><IconDownload size={16} /> {exporting ? 'Preparing…' : 'Export my data'}</button>
            <button type="button" className="mb-pf-btn mb-pf-btn--danger" onClick={() => setDialog('delete')}>Delete my account</button>
          </div>
        </section>
      </div>

      {dialog === 'edit' && <EditProfile user={user} onClose={() => setDialog('')} onSaved={() => onNotify('Profile saved')} />}
      {dialog === 'delete' && <DeleteAccount user={user} entryCount={coverage.total} exporting={exporting} onExport={exportData} onClose={() => setDialog('')} />}
    </div>
  );
}
