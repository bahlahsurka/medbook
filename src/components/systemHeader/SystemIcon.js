// components/systemHeader/SystemIcon.js
//
// The system's line icon (Health Icons, CC0; see lib/systemIcons). The icon
// paths live in their own lazily loaded chunk, so the header never waits for
// them: the pattern shows at once and the icon draws in when it's ready.
//
// Motion (one authored moment, then near-stillness):
//   - draw-in: the outline traces itself once, 1.3s on a strong ease-in-out
//     (it moves across the screen, so it eases at both ends), then the
//     filled shape settles in over 450ms as the trace fades;
//   - breathe: afterwards, an 8s sine loop of scale 1.000 → 1.025 with a 2px
//     float. Transform only, on its own compositor layer.
// Breathing pauses whenever the header's backdrop is not running (battery
// saver, off screen). The draw-in never does: paused at its start, the icon
// is invisible. Both are skipped entirely in still mode (reduced motion /
// Reduce animations): the icon is simply there.
import React, { useEffect, useState } from 'react';

let pathsPromise = null;
let pathsCache = null;
export function loadIconPaths() {
  if (!pathsPromise) pathsPromise = import('../../lib/systemIcons/iconPaths').then(m => { pathsCache = m.default; return pathsCache; })
    .catch(e => { pathsPromise = null; throw e; }); // a failed download is tried again next time
  return pathsPromise;
}

export const SYSTEM_ICON_CSS = `
  @keyframes mb-sic-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
  @keyframes mb-sic-trace-out { to { stroke-opacity: 0; } }
  @keyframes mb-sic-fill { from { fill-opacity: 0; } to { fill-opacity: 1; } }
  @keyframes mb-sic-breathe {
    0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
    50% { transform: translate3d(0, -2px, 0) scale(1.025); }
  }
  .mb-sic-trace { stroke-dasharray: 1 1; stroke-dashoffset: 1;
    animation: mb-sic-draw 1300ms cubic-bezier(0.77, 0, 0.175, 1) forwards,
               mb-sic-trace-out 450ms cubic-bezier(0.23, 1, 0.32, 1) 1150ms forwards; }
  .mb-sic-fill { fill-opacity: 0; animation: mb-sic-fill 450ms cubic-bezier(0.23, 1, 0.32, 1) 1050ms forwards; }
  .mb-sic-breathe { animation: mb-sic-breathe 8s ease-in-out 1500ms infinite; will-change: transform; }
  .mb-sic--paused .mb-sic-breathe { animation-play-state: paused; }
  .mb-sic--still .mb-sic-trace { display: none; }
  .mb-sic--still .mb-sic-fill { animation: none; fill-opacity: 1; }
  .mb-sic--still .mb-sic-breathe { animation: none; will-change: auto; }
`;

/** Just the shape (no motion): used by the icon picker. */
export function IconGlyph({ id, size = 28, color = 'currentColor' }) {
  const [paths, setPaths] = useState(pathsCache);
  useEffect(() => { if (!paths) loadIconPaths().then(setPaths).catch(() => {}); }, [paths]);
  const p = paths?.[id];
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ display: 'block' }}>
      {p?.map((d, i) => <path key={i} d={d.d} fill={color} fillRule={d.evenodd ? 'evenodd' : undefined} clipRule={d.evenodd ? 'evenodd' : undefined} />)}
    </svg>
  );
}

export default function SystemIcon({ id, color, size, still, running, label }) {
  const [paths, setPaths] = useState(pathsCache);
  useEffect(() => { if (!paths) loadIconPaths().then(setPaths).catch(() => {}); }, [paths]);
  const shape = paths?.[id];
  const cls = `mb-sic${still ? ' mb-sic--still' : ''}${!running && !still ? ' mb-sic--paused' : ''}`;
  return (
    <div className={cls} data-bd-focus="" role="img" aria-label={label}
      style={{ width: size, height: size, flexShrink: 0, pointerEvents: 'none' }}>
      {shape && (
        // key: a different icon draws in afresh.
        <div key={id} className="mb-sic-breathe" style={{ width: '100%', height: '100%' }}>
          <svg width="100%" height="100%" viewBox="0 0 48 48" aria-hidden="true" style={{ display: 'block', overflow: 'visible' }}>
            {shape.map((d, i) => (
              <g key={i}>
                <path className="mb-sic-fill" d={d.d} fill={color} fillRule={d.evenodd ? 'evenodd' : undefined} clipRule={d.evenodd ? 'evenodd' : undefined} />
                <path className="mb-sic-trace" d={d.d} pathLength="1" fill="none" stroke={color} strokeWidth="0.55" strokeLinejoin="round" />
              </g>
            ))}
          </svg>
        </div>
      )}
    </div>
  );
}
