// components/StudySizePicker.js
//
// "How many cards?" — shown before a Study due / Study / Study Favorites
// session (Cards → Study settings → "Ask before each session"). Choices:
// 10 / 20 / 50 / 100 / All, or a custom number. Pre-selects the last size
// used (saved to Study settings), and shows what's ready to study.
import { useState } from 'react';
import PillSlider from './PillSlider';
import { fs, RADIUS } from '../lib/theme';
import { IconSettings, IconPlay } from '../lib/icons';
import { useCardStudy, updateCardStudy, SESSION_SIZE_CHOICES, SESSION_SIZE_ALL, ALL_CARDS_CAP,
  normalizeSessionSize, sessionLimit } from '../lib/cardStudySettings';

export default function StudySizePicker({ t, title = 'Study due', scopeLabel, available, onStart, onClose, onOpenSettings }) {
  const study = useCardStudy();
  const initial = study.sessionSize;
  const isPreset = initial === SESSION_SIZE_ALL || SESSION_SIZE_CHOICES.includes(initial);
  const [choice, setChoice] = useState(isPreset ? initial : 'custom');
  const [custom, setCustom] = useState(isPreset ? '' : String(initial));

  const customN = Number(custom);
  const customOk = Number.isInteger(customN) && customN >= 1 && customN <= ALL_CARDS_CAP;
  const size = choice === 'custom' ? (customOk ? customN : null) : choice;

  // What's ready: { due, new } (My Cards, Imported Decks) or { total }
  // (Favorites). Unknown numbers are left out.
  const total = available
    ? (available.total ?? ((available.due ?? 0) + (available.new ?? 0)))
    : null;
  const willStudy = size == null ? null
    : total == null ? sessionLimit(size) : Math.min(total, sessionLimit(size));
  const limits = [
    study.newPerDay != null && `${study.newPerDay} new`,
    study.reviewsPerDay != null && `${study.reviewsPerDay} reviews`,
  ].filter(Boolean);

  const start = () => {
    if (size == null) return;
    updateCardStudy({ sessionSize: normalizeSessionSize(size) });
    onStart(sessionLimit(size));
  };

  const chip = (value, label) => {
    const on = choice === value;
    return (
      <button key={label} type="button" aria-pressed={on} onClick={() => setChoice(value)} style={{
        minHeight: 44, padding: '0 14px', borderRadius: 14, cursor: 'pointer', fontFamily: 'Inter,sans-serif',
        fontSize: fs(14), fontWeight: on ? 700 : 600, fontVariantNumeric: 'tabular-nums',
        background: 'transparent', color: on ? t.navActiveText : t.text2,
        border: '1.5px solid transparent' }}>
        {label}
      </button>
    );
  };

  return (
    <div className="mb-scrim" onClick={onClose} style={{ position: 'fixed', inset: 0, background: t.overlay, zIndex: 300,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="mb-dialog" role="dialog" aria-modal="true" aria-label="How many cards?" onClick={e => e.stopPropagation()}
        style={{ background: t.surface, borderRadius: 20, padding: 20, maxWidth: 400, width: '100%',
          boxShadow: `0 8px 32px ${t.shadowStrong}`, fontFamily: 'Inter,sans-serif' }}>
        <div style={{ fontSize: fs(15), fontWeight: 700, color: t.text }}>{title}</div>
        {scopeLabel && <div style={{ fontSize: fs(12.5), color: t.text4, marginTop: 2 }}>{scopeLabel}</div>}
        {available && (
          <div style={{ fontSize: fs(13), color: t.text3, marginTop: 10, fontVariantNumeric: 'tabular-nums' }}>
            {available.total != null
              ? `${available.total} card${available.total !== 1 ? 's' : ''}`
              : [available.due != null && `${available.due} due`, available.new != null && `${available.new} new`].filter(Boolean).join(' · ')}
            {' ready'}
          </div>
        )}

        <div style={{ fontSize: fs(13), fontWeight: 600, color: t.text2, margin: '16px 0 8px' }}>Cards this session</div>
        <div role="group" aria-label="Cards this session" className="mb-pill-track" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4,
          padding: 4, background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 18 }}>
          <PillSlider style={{ background: t.navActiveBg, border: `1.5px solid ${t.navActiveBorder}`, borderRadius: 14 }} />
          {SESSION_SIZE_CHOICES.map(n => chip(n, String(n)))}
          {chip(SESSION_SIZE_ALL, 'All')}
          {chip('custom', 'Custom')}
        </div>
        {choice === 'custom' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, fontSize: fs(13), color: t.text3 }}>
            <input type="number" inputMode="numeric" min={1} max={ALL_CARDS_CAP} autoFocus value={custom}
              onChange={e => setCustom(e.target.value.replace(/[^0-9]/g, ''))}
              onKeyDown={e => { if (e.key === 'Enter') start(); }}
              aria-label="Number of cards" placeholder="e.g. 75"
              style={{ width: 110, height: 44, padding: '0 12px', borderRadius: RADIUS.md, border: `1px solid ${t.borderStrong}`,
                background: t.surface2, color: t.text, fontSize: 16, fontFamily: 'Inter,sans-serif', outline: 'none' }} />
            cards (1–{ALL_CARDS_CAP})
          </label>
        )}

        <div style={{ fontSize: fs(12.5), color: t.text4, marginTop: 12, lineHeight: 1.5 }}>
          {size === SESSION_SIZE_ALL && total != null && total > ALL_CARDS_CAP
            ? `The first ${ALL_CARDS_CAP} cards (the most a session can hold).`
            : 'Due cards first, then new cards.'}
          {limits.length > 0 && <> Daily limits: {limits.join(' · ')}.</>}
        </div>

        <button type="button" onClick={start} disabled={size == null || willStudy === 0} style={{
          marginTop: 16, width: '100%', minHeight: 48, borderRadius: 16, border: 'none', cursor: size == null || willStudy === 0 ? 'default' : 'pointer',
          background: t.accent, color: '#fff', fontSize: fs(14.5), fontWeight: 700, fontFamily: 'Inter,sans-serif',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          opacity: size == null || willStudy === 0 ? 0.5 : 1 }}>
          <IconPlay size={12} />
          {willStudy == null ? 'Start' : willStudy === 0 ? 'Nothing to study' : `Start · ${willStudy} card${willStudy !== 1 ? 's' : ''}`}
        </button>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
          {onOpenSettings ? (
            <button type="button" onClick={onOpenSettings} style={{ display: 'inline-flex', alignItems: 'center', gap: 6,
              minHeight: 40, background: 'none', border: 'none', color: t.text3, fontSize: fs(13), cursor: 'pointer',
              fontFamily: 'Inter,sans-serif', padding: '0 4px' }}>
              <IconSettings size={15} /> Study settings
            </button>
          ) : <span />}
          <button type="button" onClick={onClose} style={{ minHeight: 40, background: 'none', border: 'none', color: t.text3,
            fontSize: fs(13), cursor: 'pointer', fontFamily: 'Inter,sans-serif', padding: '0 4px' }}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
