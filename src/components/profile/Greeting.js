// components/profile/Greeting.js — the top of the Dashboard: the user's name,
// their exam countdown and today's study time against their daily goal, plus
// the one-time "Complete your profile" card for people who joined before
// profiles existed.
import React, { useEffect, useState } from 'react';
import { useTheme, FONT, fs } from '../../lib/theme';
import { useProfile, displayName, countdownText, goalLabel, saveProfile } from '../../lib/profile';
import { fetchStudySecondsToday } from '../../lib/profileStats';
import { formatTimeSpent } from '../../lib/syllabusProgress';
import { mutedText, PROFILE_CSS } from './fields';

export const greetingFor = (h) => (h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening');

/** `action`: a button at the right; the exam and the goal then share one quiet line. */
export default function Greeting({ user, onCompleteProfile, action }) {
  const { t, isDark } = useTheme();
  const { status, profile } = useProfile();
  const [seconds, setSeconds] = useState(null);
  const [hiding, setHiding] = useState(false);
  useEffect(() => {
    if (!user?.id) return undefined;
    let gone = false;
    fetchStudySecondsToday(user.id).then(s => { if (!gone) setSeconds(s); }).catch(() => {});
    return () => { gone = true; };
  }, [user?.id]);
  if (status !== 'ready' && !action) return null; // profiles not set up, loading or offline: the Dashboard stands on its own

  const first = displayName(profile, user).trim().split(/\s+/)[0];
  const countdown = countdownText(profile);
  const goal = profile?.daily_goal_minutes;
  const pct = goal && seconds !== null ? Math.min(100, (seconds / 60 / goal) * 100) : 0;
  const muted = mutedText(t);
  const dismiss = () => { setHiding(true); saveProfile(user.id, { onboarded_at: new Date().toISOString() }).catch(() => setHiding(false)); };

  return (
    <>
      <style>{PROFILE_CSS(t)}{`.mb-gr-goal { flex: 0 1 280px; } @media (max-width: 639px) { .mb-gr-goal { flex: 1 1 100%; } }`}</style>
      <header style={{ display: 'flex', alignItems: action ? 'center' : 'flex-end', justifyContent: 'space-between', flexWrap: action ? 'nowrap' : 'wrap', gap: '16px 32px', padding: '4px 0', fontFamily: 'Inter,sans-serif' }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: fs(24), lineHeight: 1.2, fontWeight: FONT.weight.semibold, letterSpacing: '-0.02em', color: t.text, overflowWrap: 'anywhere' }}>
            {greetingFor(new Date().getHours())}{first ? `, ${first}` : ''}</h1>
          {action ? <p style={{ margin: '4px 0 0', minHeight: '1.4em', fontSize: fs(15), color: muted, fontVariantNumeric: 'tabular-nums' }}>
            {seconds !== null && `${formatTimeSpent(seconds)}${goal ? ` of ${goalLabel(goal)}` : ''} studied today`}</p>
            : countdown && <p style={{ margin: '4px 0 0', fontSize: FONT.size.md, color: muted, fontVariantNumeric: 'tabular-nums' }}>{countdown}</p>}
        </div>
        {action || (seconds !== null && (
          <div className={goal ? 'mb-gr-goal' : undefined}>
            <div style={{ display: 'flex', justifyContent: goal ? 'space-between' : 'flex-end', gap: 12, fontSize: FONT.size.base, color: t.text, fontVariantNumeric: 'tabular-nums' }}>
              <span style={{ fontWeight: FONT.weight.medium }}>{formatTimeSpent(seconds)} studied today</span>
              {goal && <span style={{ color: muted }}>{pct >= 100 ? `${goalLabel(goal)} goal reached` : `goal ${goalLabel(goal)}`}</span>}
            </div>
            {goal && (
              <div role="progressbar" aria-label="Today’s study goal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
                style={{ height: 6, marginTop: 8, borderRadius: 3, overflow: 'hidden', background: isDark ? 'rgba(255,255,255,0.08)' : t.border }}>
                <div className="mb-grow-x" style={{ height: '100%', width: `${pct}%`, borderRadius: 3, background: t.accent }} />
              </div>
            )}
          </div>
        ))}
      </header>
      {status === 'ready' && !profile?.onboarded_at && !hiding && (
        <section aria-label="Complete your profile" className="mb-db-card" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px 24px', background: t.surface,
          border: `1px solid ${t.border}`, borderRadius: 14, padding: '16px 20px', fontFamily: 'Inter,sans-serif' }}>
          <div style={{ flex: '1 1 260px' }}>
            <div style={{ fontSize: FONT.size.md, fontWeight: FONT.weight.semibold, color: t.text }}>Complete your profile</div>
            <div style={{ fontSize: FONT.size.base, color: t.text3, marginTop: 2, lineHeight: 1.5 }}>Add your exam and date to see a countdown and a daily goal here. Only you can see it.</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="mb-pf-btn mb-pf-btn--quiet" onClick={dismiss}>Not now</button>
            <button type="button" className="mb-pf-btn" onClick={onCompleteProfile}>Answer a few questions</button>
          </div>
        </section>
      )}
    </>
  );
}
