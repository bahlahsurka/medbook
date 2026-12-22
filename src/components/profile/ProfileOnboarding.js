// components/profile/ProfileOnboarding.js
//
// The first-run questions, one per screen. Every one can be skipped, and
// "Finish later" keeps whatever was answered and doesn't ask again (it's all
// on the Profile page). A NEW user also gets a suggested list of systems for
// their exam, which they can trim before it is saved; existing users never
// see that step, so nothing here can touch their systems.
//
// Motion: a screen change slides 16px in the direction of travel (240ms,
// ease-out) so forward and back read differently. Nothing else moves.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme, FONT, Z, fs } from '../../lib/theme';
import { IconCheck, IconChevronLeft } from '../../lib/icons';
import { FIELDS, saveProfile, displayName, getProfileState } from '../../lib/profile';
import { suggestedSystems, createFirstSystems } from '../../lib/starterSystems';
import FieldInput, { PROFILE_CSS, mutedText } from './fields';

const SYSTEMS_STEP = { key: 'systems', question: 'Here are some systems to start with', hint: 'Untick any you don’t need. You can add, rename or remove them later.' };

export default function ProfileOnboarding({ user, isNew, onSystems, onDone }) {
  const { t } = useTheme();
  const [draft, setDraft] = useState(() => ({ ...(getProfileState().profile || {}) }));
  const steps = useMemo(() => [
    ...FIELDS.filter(f => f.key !== 'display_name' || !displayName(getProfileState().profile, user)), // Google already gave a name
    ...(isNew ? [SYSTEMS_STEP] : []),
  ], [user, isNew]);
  const [at, setAt] = useState(0);
  const [dir, setDir] = useState(1);
  const [off, setOff] = useState(() => new Set()); // unticked systems
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const headingRef = useRef(null), inputRef = useRef(null), advancing = useRef(false);
  const step = steps[at];
  const last = at === steps.length - 1;
  const suggestions = useMemo(() => suggestedSystems(draft.exam), [draft.exam]);

  // Focus follows the question: the text box if there is one, else the heading.
  useEffect(() => { advancing.current = false; (inputRef.current || headingRef.current)?.focus({ preventScroll: true }); }, [at]);

  const finish = async (answers, withSystems) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const chosen = suggestions.filter(s => !off.has(s.name));
      if (withSystems && chosen.length) onSystems(await createFirstSystems(user.id, chosen));
      await saveProfile(user.id, { ...answers, onboarded_at: new Date().toISOString() });
      onDone();
    } catch (e) { setError(e.message); setBusy(false); }
  };
  const go = (n, answers = draft) => {
    if (n >= steps.length) { finish(answers, step === SYSTEMS_STEP); return; }
    setDir(n > at ? 1 : -1); setAt(n);
  };
  // A choice is an answer: show the tick for a beat, then move on.
  const pick = (patch) => {
    if (advancing.current) return;
    advancing.current = true;
    setTimeout(() => go(at + 1, { ...draft, ...patch }), 180);
  };
  const skip = () => {
    if (step === SYSTEMS_STEP) { finish(draft, false); return; }
    const next = { ...draft, [step.key]: null };
    setDraft(next); go(at + 1, next);
  };
  const answered = step === SYSTEMS_STEP ? off.size < suggestions.length
    : step.key === 'exam' && draft.exam === 'other' ? !!draft.exam_other?.trim() : !!draft[step.key];

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="mb-po-q" style={{ position: 'fixed', inset: 0, zIndex: Z.modal, background: t.surface, color: t.text,
      fontFamily: 'Inter,sans-serif', display: 'flex', justifyContent: 'center' }}>
      <style>{PROFILE_CSS(t)}{`
        @keyframes mb-po-in { from { opacity: 0; transform: translateX(var(--po-x)); } }
        .mb-po-step { animation: mb-po-in 240ms cubic-bezier(0.23, 1, 0.32, 1) backwards; }
        @media (prefers-reduced-motion: reduce) { .mb-po-step { --po-x: 0px !important; } }
      `}</style>
      <div style={{ width: '100%', maxWidth: 520, display: 'flex', flexDirection: 'column', boxSizing: 'border-box',
        padding: 'max(16px, env(safe-area-inset-top)) 20px max(20px, env(safe-area-inset-bottom))' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
          {at > 0 && (
            <button type="button" className="mb-pf-btn mb-pf-btn--quiet" aria-label="Previous question" onClick={() => go(at - 1)} style={{ marginLeft: -8 }}>
              <IconChevronLeft size={20} />
            </button>
          )}
          <div role="progressbar" aria-label="Progress" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={at + 1} style={{ flex: 1, display: 'flex', gap: 4 }}>
            {steps.map((s, i) => <span key={s.key} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= at ? t.accent : t.surface3, transition: 'background-color 240ms ease' }} />)}
          </div>
          <button type="button" className="mb-pf-btn mb-pf-btn--quiet" disabled={busy} onClick={() => finish(draft, false)} style={{ marginRight: -8 }}>Finish later</button>
        </div>

        <div key={at} className="mb-po-step" style={{ '--po-x': `${dir * 16}px`, flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: '20px 4px', margin: '0 -4px' }}>
          <div style={{ fontSize: FONT.size.base, color: mutedText(t), fontVariantNumeric: 'tabular-nums' }}>{at + 1} of {steps.length}</div>
          <h1 id="mb-po-q" ref={headingRef} tabIndex={-1} style={{ margin: '4px 0 0', fontSize: fs(24), lineHeight: 1.25, fontWeight: FONT.weight.semibold,
            letterSpacing: '-0.02em', outline: 'none' }}>{step.question}</h1>
          {step.hint && <p style={{ margin: '6px 0 0', fontSize: fs(15), lineHeight: 1.5, color: mutedText(t) }}>{step.hint}</p>}
          <div style={{ marginTop: 20 }}>
            {step === SYSTEMS_STEP ? (
              <div className="mb-pf-list" role="group" aria-labelledby="mb-po-q">
                {suggestions.map(s => {
                  const on = !off.has(s.name);
                  return (
                    <button key={s.name} type="button" className="mb-pf-opt mb-keep-shape" aria-pressed={on} style={{ fontWeight: FONT.weight.regular }}
                      onClick={() => setOff(prev => { const n = new Set(prev); if (on) n.add(s.name); else n.delete(s.name); return n; })}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 12, color: on ? t.text : mutedText(t) }}>
                        <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: on ? s.color : t.borderStrong }} />{s.name}
                      </span>
                      {on && <IconCheck size={18} style={{ color: t.navActiveText }} />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <FieldInput field={step} id="mb-po-q" draft={draft} variant="list" inputRef={inputRef} check={<IconCheck size={18} style={{ color: t.navActiveText }} />}
                onChange={p => setDraft(d => ({ ...d, ...p }))} onPick={pick} onEnter={() => (answered ? go(at + 1) : skip())} />
            )}
          </div>
        </div>

        {error && <div role="alert" style={{ color: t.danger, fontSize: FONT.size.base, paddingBottom: 8 }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, paddingTop: 12 }}>
          <button type="button" className="mb-pf-btn mb-pf-btn--quiet" disabled={busy} onClick={skip}>Skip</button>
          <button type="button" className="mb-pf-btn mb-pf-btn--primary" disabled={busy || !answered} style={{ minHeight: 48, padding: '0 24px' }}
            onClick={() => go(at + 1)}>{busy ? 'Saving…' : last ? 'Finish' : 'Continue'}</button>
        </div>
      </div>
    </div>
  );
}
