import { useState } from 'react';
import { useTheme, RADIUS, FONT, MOTION, elevation, fs } from '../lib/theme';
import { IconChevronRight } from '../lib/icons';
import { LEGACY_SECTIONS, legacyToSections } from '../lib/keyPoints';
import KeyPointsContent from './KeyPointsContent';

// Legacy fallback: a SUBSET of the old six-section AI Analysis output
// (Key Learning Points, High Yield, Clinical Pearls, Red Flags —
// relatedTopics and flashcards aren't "key points to glance at while
// studying"). Only used when an entry has no saved Phase 5 Key Points, and
// rendered through the same KeyPointsContent as the new format.

const COLLAPSE_PREF_KEY = 'medbook.review.keyPointsCollapsed';

function readCollapsedPref() {
  try { return window.localStorage.getItem(COLLAPSE_PREF_KEY) === '1'; } catch { return false; }
}
function writeCollapsedPref(collapsed) {
  try { window.localStorage.setItem(COLLAPSE_PREF_KEY, collapsed ? '1' : '0'); } catch { /* storage unavailable */ }
}

/**
 * True if there's anything for this panel to show. `sections` is the
 * normalized legacy analysis; `keyPoints` (optional) is getSavedKeyPoints()'s
 * output for the new format.
 */
export function hasKeyPoints(sections, keyPoints) {
  if (keyPoints?.sections?.length > 0) return true;
  return LEGACY_SECTIONS.some(s => Array.isArray(sections?.[s.key]) && sections[s.key].length > 0);
}

/** Smooth height collapse (CSS grid rows), no JS measurement. */
function Collapse({ open, children }) {
  return (
    <div style={{ display:'grid', gridTemplateRows: open ? '1fr' : '0fr', transition:`grid-template-rows ${MOTION.normal} ${MOTION.ease}` }}>
      <div aria-hidden={!open} style={{ overflow:'hidden', minHeight:0, visibility: open ? 'visible' : 'hidden', transition:`visibility 0s linear ${open ? '0s' : MOTION.normal}` }}>{children}</div>
    </div>
  );
}

/**
 * ReviewKeyPoints — read-only Key Points for the review screens' revealed
 * answer. Prefers the saved Phase 5 Key Points; otherwise falls back to the
 * legacy four sections. Never calls the AI service, and renders nothing
 * when neither format has content. One collapsible panel, collapse
 * preference remembered per browser so it sticks across cards. When
 * collapsed, the header still says how much is hidden — including any red
 * flags, so safety-critical points are never silently out of sight.
 */
export default function ReviewKeyPoints({ sections, keyPoints, isStale = false }) {
  const { t } = useTheme();
  const [collapsed, setCollapsed] = useState(readCollapsedPref);

  const useNew = keyPoints?.sections?.length > 0;
  const shown = useNew ? keyPoints.sections : legacyToSections(sections);

  if (shown.length === 0) return null;

  const pointCount = shown.reduce((n, s) => n + s.bullets.length, 0);
  const redFlagCount = shown.reduce((n, s) => n + s.bullets.filter(b => b.emphasis === 'red_flag').length, 0);

  const toggle = () => setCollapsed(c => { writeCollapsedPref(!c); return !c; });

  return (
    <div style={{ fontFamily:'Inter,sans-serif', background:t.surface, border:`1px solid ${t.border}`,
      borderRadius:RADIUS.xl2, boxShadow:elevation(t,'sm'), padding:'4px 20px',
      paddingBottom: collapsed ? 4 : 18, transition:`padding-bottom ${MOTION.normal} ${MOTION.ease}` }}>
      <button onClick={toggle} aria-expanded={!collapsed}
        style={{ width:'100%', display:'flex', alignItems:'center', gap:8, background:'none', border:'none',
          padding:'10px 0', minHeight:40, cursor:'pointer', fontFamily:'Inter,sans-serif', textAlign:'left' }}>
        <span style={{ fontSize:fs(11), color:t.text4, letterSpacing:.8, fontWeight:700, textTransform:'uppercase', flex:1 }}>
          Key Points
          {collapsed && <span style={{ marginLeft:6, textTransform:'none', letterSpacing:0, fontWeight:FONT.weight.medium }}>· {pointCount}</span>}
        </span>
        {collapsed && redFlagCount > 0 && (
          <span style={{ fontSize:FONT.size.micro, fontWeight:FONT.weight.semibold, color:t.danger,
            display:'inline-flex', alignItems:'center', gap:5 }}>
            <span aria-hidden style={{ width:6, height:6, borderRadius:3, background:t.danger }} />
            {redFlagCount} red flag{redFlagCount !== 1 ? 's' : ''}
          </span>
        )}
        {isStale && !collapsed && (
          <span style={{ fontSize:FONT.size.micro, color:t.warn, fontWeight:FONT.weight.semibold }}>Review edited since</span>
        )}
        <IconChevronRight size={13} style={{ color:t.text4, flexShrink:0, transform: collapsed ? 'none' : 'rotate(90deg)',
          transition:`transform ${MOTION.fast} ${MOTION.ease}` }} />
      </button>

      <Collapse open={!collapsed}>
        <div style={{ paddingTop:4 }}>
          <KeyPointsContent sections={shown} compact idPrefix="mb-kp-review" />
        </div>
      </Collapse>
    </div>
  );
}
