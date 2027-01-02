// components/WeakSpotsPanel.js
//
// Engram Stage 3 item 9 — "Weak spots... systems ranked by retention
// (only systems with enough graded reviews to be meaningful — pick a
// threshold, e.g. >= 20, and state it)." Threshold lives in
// lib/ownCards/settings.js (weakSpotMinReviews), not a magic number here.
// Renders nothing at all until there's something meaningful to show —
// no empty state, since "no system has 20+ reviews yet" is the normal
// state for a while and isn't worth a permanent placeholder.
//
// "Designed so it can later go down to topic level once topic grouping
// exists — don't build topic level now": this panel is deliberately
// system-only (the one grouping My Cards already has) with no topic
// concept anywhere in it, so adding a topic drill-down later is additive
// to this component, not a rewrite of it.

import { useEffect, useState } from 'react';
import * as ownCardsApi from '../lib/ownCards/api';
import { OWN_CARDS_DEFAULTS } from '../lib/ownCards/settings';
import { SPACE, RADIUS, FONT, TYPE } from '../lib/theme';

const MAX_ROWS = 5;

export default function WeakSpotsPanel({ t, userId, onStudySystem }) {
  const [spots, setSpots] = useState(undefined); // undefined = loading

  useEffect(() => {
    let cancelled = false;
    ownCardsApi.getWeakSpots(userId, OWN_CARDS_DEFAULTS.weakSpotMinReviews).then(s => { if (!cancelled) setSpots(s); });
    return () => { cancelled = true; };
  }, [userId]);

  if (!spots || spots.length === 0) return null;

  return (
    <div style={{ background:t.surface, border:`1px solid ${t.border}`, borderRadius:RADIUS.xl, padding:`${SPACE.lg}px 0`, marginBottom:SPACE.lg, overflow:'hidden', fontFamily:'Inter,sans-serif' }}>
      <div style={{ fontSize:TYPE.sm, color:t.text2, fontWeight:FONT.weight.semibold, padding:`0 ${SPACE.lg}px`, marginBottom:SPACE.xs }}>
        Weak spots
      </div>
      <div style={{ display:'flex', flexDirection:'column' }}>
        {spots.slice(0, MAX_ROWS).map(s => (
          <button key={s.system} className="mb-fc-folder" onClick={() => onStudySystem(s.system)} style={{
            display:'flex', justifyContent:'space-between', alignItems:'center', width:'100%',
            gap:SPACE.md, minHeight:44, border:'none', borderRadius:0, padding:`${SPACE.sm}px ${SPACE.lg}px`,
            cursor:'pointer', fontFamily:'Inter,sans-serif', textAlign:'left' }}>
            <span style={{ fontSize:TYPE.sm, fontWeight:FONT.weight.medium, color:t.text, minWidth:0, overflowWrap:'anywhere' }}>{s.system}</span>
            <span style={{ fontSize:TYPE.sm, color: s.retentionPct < 70 ? t.danger : t.text3, fontVariantNumeric:'tabular-nums', whiteSpace:'nowrap' }}>
              {s.retentionPct}% · {s.total} review{s.total!==1?'s':''}
            </span>
          </button>
        ))}
      </div>
      <div style={{ fontSize:TYPE.xs, color:t.text3, padding:`0 ${SPACE.lg}px`, marginTop:SPACE.xs, lineHeight:1.5 }}>
        Systems with {OWN_CARDS_DEFAULTS.weakSpotMinReviews}+ graded reviews, weakest first. Tap one to study it.
      </div>
    </div>
  );
}
