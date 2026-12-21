// components/StudySettingsSheet.js
//
// Cards → Study settings, like Anki's deck options: session size and
// whether to ask each time, optional daily limits, and the Again / Hard /
// Good / Easy timings. Applies to My Cards, Imported Decks and Favorites;
// an Imported Deck's own Deck Options limit wins for that deck. Saved to
// the account (lib/cardStudySettings.js).
import { useState } from 'react';
import PillSlider from './PillSlider';
import { fs, RADIUS } from '../lib/theme';
import { useCardStudy, updateCardStudy, normalizeCardStudy, timingsProblem, DEFAULT_CARD_STUDY,
  SESSION_SIZE_CHOICES, SESSION_SIZE_ALL, ALL_CARDS_CAP } from '../lib/cardStudySettings';

export default function StudySettingsSheet({ t, onClose }) {
  const saved = useCardStudy();
  const [d, setD] = useState(() => ({
    ...saved,
    // Inputs hold strings while typing; normalized on save.
    newPerDay: saved.newPerDay == null ? '' : String(saved.newPerDay),
    reviewsPerDay: saved.reviewsPerDay == null ? '' : String(saved.reviewsPerDay),
    newLimitOn: saved.newPerDay != null,
    reviewLimitOn: saved.reviewsPerDay != null,
    sizeChoice: saved.sessionSize === SESSION_SIZE_ALL || SESSION_SIZE_CHOICES.includes(saved.sessionSize) ? saved.sessionSize : 'custom',
    customSize: SESSION_SIZE_CHOICES.includes(saved.sessionSize) || saved.sessionSize === SESSION_SIZE_ALL ? '' : String(saved.sessionSize),
    againMinutes: String(saved.againMinutes), hardDays: String(saved.hardDays),
    goodDays: String(saved.goodDays), easyDays: String(saved.easyDays),
  }));
  const set = (patch) => setD(p => ({ ...p, ...patch }));
  const digits = (v) => v.replace(/[^0-9]/g, '');

  const whole = (v, min, max) => { const n = Number(v); return v !== '' && Number.isInteger(n) && n >= min && n <= max; };
  const problems = [];
  if (d.sizeChoice === 'custom' && !whole(d.customSize, 1, ALL_CARDS_CAP)) problems.push(`Cards per session: enter 1–${ALL_CARDS_CAP}.`);
  if (d.newLimitOn && !whole(d.newPerDay, 0, 9999)) problems.push('New cards per day: enter a number, or turn the limit off.');
  if (d.reviewLimitOn && !whole(d.reviewsPerDay, 0, 9999)) problems.push('Reviews per day: enter a number, or turn the limit off.');
  if (!whole(d.againMinutes, 1, 1440)) problems.push('Again: enter 1–1440 minutes.');
  for (const [k, label] of [['hardDays', 'Hard'], ['goodDays', 'Good'], ['easyDays', 'Easy']]) {
    if (!whole(d[k], 1, 365)) problems.push(`${label}: enter 1–365 days.`);
  }
  const next = normalizeCardStudy({
    sessionSize: d.sizeChoice === 'custom' ? Number(d.customSize) : d.sizeChoice,
    alwaysAsk: d.alwaysAsk,
    newPerDay: d.newLimitOn ? d.newPerDay : null,
    reviewsPerDay: d.reviewLimitOn ? d.reviewsPerDay : null,
    againMinutes: d.againMinutes, hardDays: d.hardDays, goodDays: d.goodDays, easyDays: d.easyDays,
  });
  if (!problems.length) { const p = timingsProblem(next); if (p) problems.push(p); }

  const save = () => { if (problems.length) return; updateCardStudy(next); onClose(); };
  const resetTimings = () => set({
    againMinutes: String(DEFAULT_CARD_STUDY.againMinutes), hardDays: String(DEFAULT_CARD_STUDY.hardDays),
    goodDays: String(DEFAULT_CARD_STUDY.goodDays), easyDays: String(DEFAULT_CARD_STUDY.easyDays),
  });

  const section = { marginTop: 22 };
  const h = { fontSize: fs(12), fontWeight: 700, color: t.text3, letterSpacing: .6, textTransform: 'uppercase', marginBottom: 10 };
  const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48 };
  const lbl = { fontSize: fs(14), color: t.text, fontWeight: 600 };
  const sub = { fontSize: fs(12), color: t.text4, marginTop: 2, lineHeight: 1.45 };
  const num = { width: 88, height: 42, padding: '0 10px', borderRadius: RADIUS.md, border: `1px solid ${t.borderStrong}`,
    background: t.surface2, color: t.text, fontSize: 16, fontFamily: 'Inter,sans-serif', outline: 'none', textAlign: 'right',
    fontVariantNumeric: 'tabular-nums' };
  const unit = { fontSize: fs(12.5), color: t.text3, minWidth: 34 };

  const Toggle = ({ on, onChange, label }) => (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} style={{
      width: 50, height: 30, borderRadius: 15, border: 'none', cursor: 'pointer', flexShrink: 0, position: 'relative',
      background: on ? t.accent : t.surface3, transition: 'background 160ms ease' }}>
      <span style={{ position: 'absolute', top: 3, left: on ? 23 : 3, width: 24, height: 24, borderRadius: 12,
        background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.25)', transition: 'left 160ms ease' }} />
    </button>
  );

  const sizeChip = (value, label) => {
    const on = d.sizeChoice === value;
    return (
      <button key={label} type="button" aria-pressed={on} onClick={() => set({ sizeChoice: value })} style={{
        minHeight: 40, padding: '0 12px', borderRadius: 12, cursor: 'pointer', fontFamily: 'Inter,sans-serif',
        fontSize: fs(13.5), fontWeight: on ? 700 : 600, background: 'transparent',
        color: on ? t.navActiveText : t.text2, border: '1.5px solid transparent' }}>
        {label}
      </button>
    );
  };

  const limitRow = (key, onKey, title, help) => (
    <div style={{ padding: '6px 0' }}>
      <div style={row}>
        <div style={{ minWidth: 0 }}>
          <div style={lbl}>{title}</div>
          <div style={sub}>{d[onKey] ? help : 'No limit'}</div>
        </div>
        <Toggle on={d[onKey]} label={`Limit ${title.toLowerCase()}`} onChange={(v) => set({ [onKey]: v, ...(v && d[key] === '' ? { [key]: '20' } : {}) })} />
      </div>
      {d[onKey] && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
          <input type="number" inputMode="numeric" min={0} value={d[key]} aria-label={title}
            onChange={e => set({ [key]: digits(e.target.value) })} style={num} />
          <span style={unit}>a day</span>
        </div>
      )}
    </div>
  );

  const timing = (key, title, help, u) => (
    <div style={row}>
      <div style={{ minWidth: 0 }}>
        <div style={lbl}>{title}</div>
        <div style={sub}>{help}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <input type="number" inputMode="numeric" min={1} value={d[key]} aria-label={`${title} (${u})`}
          onChange={e => set({ [key]: digits(e.target.value) })} style={num} />
        <span style={unit}>{u}</span>
      </div>
    </div>
  );

  return (
    <div className="mb-scrim" onClick={onClose} style={{ position: 'fixed', inset: 0, background: t.overlay, zIndex: 310,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="mb-dialog" role="dialog" aria-modal="true" aria-label="Study settings" onClick={e => e.stopPropagation()}
        style={{ background: t.surface, borderRadius: 20, maxWidth: 460, width: '100%', maxHeight: 'calc(100dvh - 32px)',
          display: 'flex', flexDirection: 'column', boxShadow: `0 8px 32px ${t.shadowStrong}`, fontFamily: 'Inter,sans-serif' }}>
        <div style={{ padding: '20px 20px 0' }}>
          <div style={{ fontSize: fs(16), fontWeight: 700, color: t.text }}>Study settings</div>
          <div style={{ fontSize: fs(12.5), color: t.text4, marginTop: 2 }}>My Cards, Imported Decks and Favorites · saved to your account</div>
        </div>

        <div style={{ overflowY: 'auto', padding: '0 20px 4px' }}>
          <div style={section}>
            <div style={h}>Session</div>
            <div style={lbl}>Cards per session</div>
            <div role="group" aria-label="Cards per session" className="mb-pill-track" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4, marginTop: 8,
              padding: 4, background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 16 }}>
              <PillSlider style={{ background: t.navActiveBg, border: `1.5px solid ${t.navActiveBorder}`, borderRadius: 12 }} />
              {SESSION_SIZE_CHOICES.map(n => sizeChip(n, String(n)))}
              {sizeChip(SESSION_SIZE_ALL, 'All')}
              {sizeChip('custom', 'Custom')}
            </div>
            {d.sizeChoice === 'custom' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                <input type="number" inputMode="numeric" min={1} max={ALL_CARDS_CAP} value={d.customSize} aria-label="Cards per session"
                  onChange={e => set({ customSize: digits(e.target.value) })} style={{ ...num, textAlign: 'left' }} />
                <span style={unit}>cards</span>
              </div>
            )}
            <div style={{ ...row, marginTop: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={lbl}>Ask before each session</div>
                <div style={sub}>{d.alwaysAsk ? 'Choose the number of cards every time you tap Study.' : 'Study starts straight away with the number above.'}</div>
              </div>
              <Toggle on={d.alwaysAsk} label="Ask before each session" onChange={(v) => set({ alwaysAsk: v })} />
            </div>
          </div>

          <div style={section}>
            <div style={h}>Daily limits</div>
            {limitRow('newPerDay', 'newLimitOn', 'New cards per day', 'Cards you have never studied, counted from midnight.')}
            {limitRow('reviewsPerDay', 'reviewLimitOn', 'Reviews per day', 'Cards you have studied before, counted from midnight.')}
            <div style={{ ...sub, marginTop: 4 }}>An Imported Deck’s own Deck Options limits win for that deck. Study by time ignores the new-card limit.</div>
          </div>

          <div style={section}>
            <div style={{ ...h, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              Scheduling
              <button type="button" onClick={resetTimings} style={{ background: 'none', border: 'none', color: t.accent, cursor: 'pointer',
                fontSize: fs(12.5), fontWeight: 600, fontFamily: 'Inter,sans-serif', textTransform: 'none', letterSpacing: 0, padding: 0 }}>
                Reset to 6m · 1d · 3d · 7d
              </button>
            </div>
            {timing('againMinutes', 'Again', 'Shown again after this long when you forget a card.', 'min')}
            {timing('hardDays', 'Hard', 'First answer on a new card.', 'days')}
            {timing('goodDays', 'Good', 'First answer on a new card.', 'days')}
            {timing('easyDays', 'Easy', 'First answer on a new card.', 'days')}
            <div style={{ ...sub, marginTop: 6 }}>Cards you have reviewed before keep growing from their current interval. Changes apply to your next answers; nothing already scheduled moves.</div>
          </div>
        </div>

        <div style={{ padding: '12px 20px 18px', borderTop: `1px solid ${t.border}` }}>
          {problems.length > 0 && (
            <div role="alert" style={{ fontSize: fs(12.5), color: t.danger, marginBottom: 10, lineHeight: 1.5 }}>{problems[0]}</div>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" onClick={onClose} style={{ flex: 1, minHeight: 46, borderRadius: 14, border: `1px solid ${t.border}`,
              background: t.surface2, color: t.text2, fontSize: fs(14), fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter,sans-serif' }}>
              Cancel
            </button>
            <button type="button" onClick={save} disabled={problems.length > 0} style={{ flex: 1, minHeight: 46, borderRadius: 14, border: 'none',
              background: t.accent, color: '#fff', fontSize: fs(14), fontWeight: 700, cursor: problems.length ? 'default' : 'pointer',
              opacity: problems.length ? .5 : 1, fontFamily: 'Inter,sans-serif' }}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
