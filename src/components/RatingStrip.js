import { useTheme, fs } from '../lib/theme';

// The one rating control used by every study surface (Review Queue, system
// review, and the flashcard StudySession for own cards, Favorites and
// imported decks): a single rounded strip of four solid colour segments —
// Again red, Hard amber, Good green, Easy blue — with a hairline divider
// between them, the name in bold white and the next interval underneath.
export const RATING_SEGMENTS = [
  { key: 'again', label: 'Again', token: 'danger', hint: 'A' },
  { key: 'hard',  label: 'Hard',  token: 'warn',   hint: 'H' },
  { key: 'good',  label: 'Good',  token: 'ok',     hint: 'G' },
  { key: 'easy',  label: 'Easy',  token: 'accent', hint: '↵' },
];

const css = `
  .mb-rate-strip { display: flex; border-radius: 18px; overflow: hidden; }
  .mb-rate-seg { flex: 1; min-width: 0; min-height: 54px; padding: 10px 6px; border: none; cursor: pointer;
    color: #fff; font-family: Inter, sans-serif; display: flex; flex-direction: column; align-items: center;
    justify-content: center; gap: 3px; transition: filter .15s ease; }
  .mb-rate-seg:not(:last-child) { border-right: 1px solid rgba(255,255,255,0.22); }
  html body .mb-rate-seg:active:not(:disabled) { scale: 1; filter: brightness(0.9); }
  .mb-rate-seg:disabled { cursor: default; opacity: 0.6; }
  .mb-rate-seg:focus-visible { outline: 2px solid #fff; outline-offset: -4px; }
  @media (hover: hover) and (pointer: fine) { .mb-rate-seg:hover:not(:disabled) { filter: brightness(1.07); } }
  .mb-rate-hints { display: none; }
  @media (hover: hover) and (pointer: fine) { .mb-rate-hints { display: block; } }
`;

/**
 * intervals: { again, hard, good, easy } → text shown under each name.
 * showHints: a quiet keyboard-shortcut line under the strip (desktop only).
 */
export default function RatingStrip({ intervals = {}, onRate, disabled = false, showHints = false, className = '' }) {
  const { t } = useTheme();
  return (
    <div>
      <style>{css}</style>
      <div className={`mb-rate-strip mb-pop ${className}`} role="group" aria-label="Rate this card"
        style={{ boxShadow: `0 1px 3px ${t.shadow}` }}>
        {RATING_SEGMENTS.map(r => (
          <button key={r.key} type="button" className="mb-rate-seg" onClick={() => onRate(r.key)} disabled={disabled}
            aria-label={intervals[r.key] ? `${r.label}, next review in ${intervals[r.key]}` : r.label}
            style={{ background: `color-mix(in srgb, ${t[r.token]} 90%, ${t.surface})` }}>
            <span style={{ fontSize: fs(13), fontWeight: 700 }}>{r.label}</span>
            {intervals[r.key] != null && (
              <span style={{ fontSize: fs(10.5), fontWeight: 500, opacity: 0.78 }}>{intervals[r.key]}</span>
            )}
          </button>
        ))}
      </div>
      {showHints && (
        <div className="mb-rate-hints" aria-hidden
          style={{ fontSize: fs(11), color: t.text4, textAlign: 'center', marginTop: 8, letterSpacing: 0.2 }}>
          {RATING_SEGMENTS.map(r => r.hint).join(' · ')}
        </div>
      )}
    </div>
  );
}
