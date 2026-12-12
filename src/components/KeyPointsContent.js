// Shared, read-only rendering of Key Points sections/bullets — used by the
// entry detail view (KeyPointsPanel) and the review screens (ReviewKeyPoints,
// for both saved Key Points and the legacy four-list analysis), so every
// Key Points set reads the same way whenever it was generated.
//
// Presentation only: bullet text is rendered exactly as stored (split into
// runs for emphasis, never reworded), sections keep their order, and nothing
// here reads or writes the saved data.
//
//  - Section headings are colour-coded with muted accents (by position, no
//    clinical meaning) and each section can be collapsed.
//  - Bullet text is regular weight; a "Term:" lead and numbers/ranges get
//    light emphasis for scanning.
//  - Markers are small dots: neutral by default; red flags in the danger
//    colour (plus a small "Red flag" label unless the whole section is red
//    flags); high-yield in amber only when high-yield is selective
//    (highYieldIsSelective) — never emoji. Marked points use the strongest
//    text colour; everything stays regular weight.
import { useState } from 'react';
import { useTheme, FONT, MOTION, fs } from '../lib/theme';
import { IconChevronDown } from '../lib/icons';
import { splitLeadTerm, numberSegments, highYieldIsSelective, sectionAccent } from '../lib/keyPoints';

const reducedMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/** Smooth height collapse (CSS grid rows), no JS measurement. */
function Collapse({ open, id, children }) {
  const duration = reducedMotion() ? '0s' : MOTION.normal;
  return (
    <div style={{ display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', transition: `grid-template-rows ${duration} ${MOTION.ease}` }}>
      <div id={id} aria-hidden={!open} style={{ overflow: 'hidden', minHeight: 0, visibility: open ? 'visible' : 'hidden',
        transition: `visibility 0s linear ${open ? '0s' : duration}` }}>{children}</div>
    </div>
  );
}

/** Bullet text with light emphasis on its lead term and numbers. Text is never altered. */
function BulletText({ text, strong }) {
  const { lead, rest } = splitLeadTerm(text);
  return (
    <>
      {lead && <span className="mb-kp-term" style={{ fontWeight: FONT.weight.semibold, color: strong }}>{lead}: </span>}
      {numberSegments(rest).map((p, i) => (p.number
        ? <span key={i} className="mb-kp-num" style={{ fontWeight: FONT.weight.semibold, color: strong }}>{p.text}</span>
        : <span key={i}>{p.text}</span>))}
    </>
  );
}

function markerFor(t, emphasis, showHighYield) {
  if (emphasis === 'red_flag') return { color: t.danger, size: 6, label: 'Red flag' };
  if (emphasis === 'high_yield' && showHighYield) return { color: t.warn, size: 6, label: 'High yield' };
  return { color: t.text4, size: 4.5, label: null };
}

/**
 * @param {{
 *   sections: Array<{heading:string, bullets:Array<{text:string, emphasis?:string}>}>,
 *   compact?: boolean,
 *   idPrefix?: string,
 * }} props
 */
export default function KeyPointsContent({ sections, compact = false, idPrefix = 'mb-kp' }) {
  const { t, isDark } = useTheme();
  const [closed, setClosed] = useState(() => new Set());
  const showHighYield = highYieldIsSelective(sections);
  const bodySize = fs(compact ? 13 : 13.5);
  const toggle = (i) => setClosed(prev => {
    const next = new Set(prev);
    if (next.has(i)) next.delete(i); else next.add(i);
    return next;
  });

  return (
    <div className="mb-kp" style={{ fontFamily: 'Inter,sans-serif' }}>
      {sections.map((s, i) => {
        const open = !closed.has(i);
        const accent = sectionAccent(i, isDark);
        const bodyId = `${idPrefix}-s${i}`;
        const redFlags = s.bullets.filter(b => b.emphasis === 'red_flag').length;
        const heading = s.heading || `Section ${i + 1}`;
        return (
          <section key={i} style={{
            borderTop: i > 0 ? `1px solid ${t.border}` : 'none',
            paddingTop: i > 0 ? (compact ? 10 : 12) : 0,
            marginTop: i > 0 ? (compact ? 10 : 12) : 0,
          }}>
            <button type="button" className="mb-kp-head" onClick={() => toggle(i)}
              aria-expanded={open} aria-controls={bodyId}
              style={{ width: 'calc(100% + 12px)', margin: '0 -6px', padding: '6px 6px', minHeight: 34, boxSizing: 'border-box',
                display: 'flex', alignItems: 'center', gap: 10, background: 'none', border: 'none', borderRadius: 14,
                cursor: 'pointer', fontFamily: 'Inter,sans-serif', textAlign: 'left' }}>
              <span aria-hidden style={{ width: 3, alignSelf: 'stretch', minHeight: 14, maxHeight: 18, margin: 'auto 0',
                borderRadius: 2, background: accent, flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0, fontSize: fs(compact ? 13 : 13.5), fontWeight: FONT.weight.semibold,
                color: accent, lineHeight: 1.35, letterSpacing: 0.1, overflowWrap: 'anywhere' }}>
                {heading}
              </span>
              {!open && (
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: FONT.size.xs, color: t.text4,
                  fontWeight: FONT.weight.medium, flexShrink: 0 }}>
                  {redFlags > 0 && <span aria-hidden style={{ width: 6, height: 6, borderRadius: 3, background: t.danger }} />}
                  {s.bullets.length}
                  <span className="mb-sr-only">{` point${s.bullets.length !== 1 ? 's' : ''}${redFlags ? `, ${redFlags} red flag${redFlags !== 1 ? 's' : ''}` : ''}`}</span>
                </span>
              )}
              <IconChevronDown size={14} style={{ color: t.text4, flexShrink: 0, transform: open ? 'none' : 'rotate(-90deg)',
                transition: reducedMotion() ? 'none' : `transform ${MOTION.fast} ${MOTION.ease}` }} />
            </button>

            <Collapse open={open} id={bodyId}>
              <ul style={{ listStyle: 'none', margin: 0, padding: compact ? '4px 0 2px' : '6px 0 2px' }}>
                {s.bullets.map((b, j) => {
                  const marker = markerFor(t, b.emphasis, showHighYield);
                  const isRed = b.emphasis === 'red_flag';
                  const marked = !!marker.label;
                  // A red flag says so in words, unless its whole section is red flags.
                  const redLabel = isRed && redFlags < s.bullets.length;
                  const lineHeight = 1.65;
                  return (
                    <li key={j} style={{ display: 'flex', gap: 10, alignItems: 'flex-start',
                      marginTop: j > 0 ? (compact ? 6 : 8) : 0 }}>
                      {/* Marker centred on the first line of text, however the text wraps. */}
                      <span aria-hidden title={marker.label || undefined} style={{ flex: '0 0 auto', width: 9, display: 'flex', justifyContent: 'center',
                        height: `calc(${bodySize} * ${lineHeight})`, alignItems: 'center', marginLeft: 1 }}>
                        <span style={{ width: marker.size, height: marker.size, borderRadius: marker.size, background: marker.color,
                          opacity: marked ? 1 : 0.9 }} />
                      </span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: bodySize, lineHeight,
                        color: marked ? t.text : t.text2,
                        fontWeight: FONT.weight.regular,
                        overflowWrap: 'break-word', hyphens: 'manual' }}>
                        {redLabel ? (
                          <span style={{ fontSize: fs(compact ? 10.5 : 11), fontWeight: FONT.weight.semibold, color: t.danger,
                            letterSpacing: 0.4, textTransform: 'uppercase', marginRight: 7, whiteSpace: 'nowrap' }}>Red flag</span>
                        ) : marked && <span className="mb-sr-only">{`${marker.label}: `}</span>}
                        <BulletText text={b.text} strong={t.text} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Collapse>
          </section>
        );
      })}
    </div>
  );
}
