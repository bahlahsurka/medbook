import { DIFFICULTY, DIFF_COLOR } from '../lib/constants';
import PillSlider from './PillSlider';
import { FONT, RADIUS, MOTION } from '../lib/theme';
import { IconPin } from '../lib/icons';

// Difficulty + pinned filters, shared by the per-system System page and
// Global Search. Purely a client-side narrowing of whatever list the caller
// already computed — no data fetching, no navigation changes.
// `disabled` (bulk mode) greys the chips out and makes them inert in
// place — deliberately NOT unmounting this row when bulk mode toggles.
// An earlier version hid it entirely, which shifted the toolbar and list
// up by this row's height at the exact moment bulk mode activates —
// disorienting on its own, and it could shift a card into the spot a
// blank-space exit tap was aimed at, or vice versa. Same layout at every
// moment, only interactivity changes. With pointer-events:none while
// disabled, a tap here passes straight through to whatever's underneath,
// which is how it ends up triggering the Main pane's delegated exit
// handler like any other non-card, non-control area does.
//
// One line that scrolls sideways on a narrow phone rather than wrapping a
// lone chip onto a second row. Each difficulty keeps its colour as a small
// dot (it means something); the selected chip is a raised surface step.
export default function FilterChips({ t, difficultyFilter, setDifficultyFilter, pinnedOnly, setPinnedOnly, disabled }) {
  const chip = (active) => ({
    height:32, padding:'0 12px', flexShrink:0, cursor:'pointer', fontFamily:'inherit',
    display:'inline-flex', alignItems:'center', gap:6, borderRadius:RADIUS.md,
    fontSize:FONT.size.sm, fontWeight:active ? FONT.weight.semibold : FONT.weight.medium,
    background:active ? t.surface : 'transparent', color:active ? t.text : t.text3,
    border:`1px solid ${active ? t.borderStrong : t.border}`,
  });
  return (
    <div role="group" aria-label="Filter entries" className="mb-fchips mb-pill-track" style={{display:'flex',gap:6,alignItems:'center',
        flexWrap:'nowrap', overflowX:'auto', overflowY:'hidden', paddingBlock:6, marginBlock:-6,
        opacity:disabled?0.45:1, pointerEvents:disabled?'none':'auto',
        transition:`opacity ${MOTION.fast} ${MOTION.ease}`}}>
      <style>{`
        .mb-fchips { scrollbar-width: none; }
        .mb-fchips::-webkit-scrollbar { display: none; }
        .mb-fchip { position: relative; transition: background ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
        .mb-fchip::before { content: ''; position: absolute; inset: -6px -3px; }
        .mb-fchip:hover:not([aria-pressed="true"]) { background: ${t.surface2}; color: ${t.text}; }
        .mb-fchip:active { transform: scale(0.97); }
        .mb-fchip:focus-visible { outline: 2px solid ${t.accent}; outline-offset: 2px; }
      `}</style>
      <PillSlider style={{ background:t.surface, border:`1px solid ${t.borderStrong}`, borderRadius:RADIUS.md }} />
      {['All', ...DIFFICULTY].map(d => {
        const active = difficultyFilter===d;
        return (
          <button key={d} type="button" className="mb-fchip" aria-pressed={active} onClick={()=>setDifficultyFilter(d)}
            style={chip(active)}>
            {d !== 'All' && DIFF_COLOR[d] && (
              <span aria-hidden style={{width:6,height:6,borderRadius:RADIUS.circle,background:DIFF_COLOR[d],flexShrink:0}} />
            )}
            {d}
          </button>
        );
      })}
      <span aria-hidden style={{width:1,height:16,background:t.border,margin:'0 4px',flexShrink:0}} />
      <button type="button" className="mb-fchip" data-pill-skip aria-pressed={pinnedOnly} onClick={()=>setPinnedOnly(p=>!p)}
        style={chip(pinnedOnly)}>
        <IconPin size={13} /> Pinned
      </button>
    </div>
  );
}
