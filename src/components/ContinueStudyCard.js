// components/ContinueStudyCard.js
//
// "Continue session" at the top of the Flashcards screens: the last study
// session that was left part way through (its place is kept for 24 hours,
// see lib/importedDecks/studySessionStore.js), with its progress and a
// Continue button. Dismiss forgets that saved place.

import { useState } from 'react';
import { SPACE, RADIUS, FONT, TYPE, MOTION } from '../lib/theme';
import { IconPlay } from '../lib/icons';
import { timeAgo } from '../lib/timeAgo';
import { loadResumableStudy, dismissResumableStudy } from '../lib/importedDecks/studySessionStore';

export default function ContinueStudyCard({ t, userId, onContinue }) {
  const [session, setSession] = useState(() => loadResumableStudy(userId));
  if (!session) return null;
  const pct = Math.round((session.idx / session.total) * 100);
  const when = session.lastActiveAt ? timeAgo(new Date(session.lastActiveAt)) : '';

  return (
    <section aria-label="Unfinished study session" className="mb-continue"
      style={{ background: t.surface, border: `1px solid ${t.border}`, borderRadius: RADIUS.xl,
        padding: SPACE.lg, marginBottom: SPACE.xl2, fontFamily: 'Inter,sans-serif' }}>
      <style>{`
        .mb-continue-row { display:flex; align-items:center; gap:${SPACE.lg}px; flex-wrap:wrap; }
        .mb-continue-btn { transition: filter ${MOTION.fast} ${MOTION.ease}, background-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-continue-btn:active { transform: scale(.98); }
        @media (hover:hover) { .mb-continue-quiet:hover { background:${t.surface2} !important; color:${t.text} !important; } }
      `}</style>
      <div className="mb-continue-row">
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <div style={{ fontSize: TYPE.sm, color: t.text3 }}>Unfinished session</div>
          <div style={{ fontSize: TYPE.md, fontWeight: FONT.weight.semibold, color: t.text, marginTop: 2,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{session.name}</div>
          <div style={{ fontSize: TYPE.sm, color: t.text3, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
            Card {session.idx + 1} of {session.total}{when ? ` · ${when}` : ''}
          </div>
          <div aria-hidden="true" style={{ height: 4, borderRadius: 2, background: t.surface3, overflow: 'hidden', marginTop: SPACE.sm, maxWidth: 320 }}>
            <div style={{ width: `${pct}%`, height: '100%', background: t.accent, borderRadius: 2 }} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: SPACE.sm, marginLeft: 'auto' }}>
          <button type="button" className="mb-continue-btn mb-continue-quiet"
            onClick={() => { dismissResumableStudy(userId); setSession(null); }}
            style={{ minHeight: 40, padding: `0 ${SPACE.lg}px`, borderRadius: RADIUS.md, border: 'none', background: 'transparent',
              color: t.text3, fontSize: TYPE.sm, fontWeight: FONT.weight.medium, cursor: 'pointer', fontFamily: 'inherit' }}>
            Dismiss
          </button>
          <button type="button" className="mb-continue-btn" onClick={() => onContinue(session.pointer, session.name)}
            style={{ minHeight: 40, padding: `0 ${SPACE.lg}px`, borderRadius: RADIUS.md, border: `1px solid ${t.navActiveBorder}`, background: t.navActiveBg,
              color: t.navActiveText, fontSize: TYPE.sm, fontWeight: FONT.weight.semibold, cursor: 'pointer', fontFamily: 'inherit',
              display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <IconPlay size={13} /> Continue
          </button>
        </div>
      </div>
    </section>
  );
}
