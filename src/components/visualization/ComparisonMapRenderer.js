// components/visualization/ComparisonMapRenderer.js
//
// Comparison Map (no React Flow): each subject has its own colour, kept
// through every feature. With room it is a table, subjects across and
// features down, its header row and feature column staying in view. On a
// narrow frame each feature is read on its own, the subjects under it one
// after another, so nothing scrolls sideways. The answers that tell the
// subjects apart carry their subject's filled mark and a heavier weight; features
// the source doesn't address say so rather than inventing content.
import { useLayoutEffect, useRef, useState } from 'react';
import { useTheme, FONT, SPACE, TYPE } from '../../lib/theme';
import { sectionAccent } from '../../lib/keyPoints';
import ContentDiagramFrame from './ContentDiagramFrame';

function cellKey(subjectId, dimensionId) { return `${subjectId}\u0000${dimensionId}`; }

/** Below this a table would scroll sideways or squeeze its text. */
const tableRoom = (subjects) => Math.max(560, 150 + subjects * 150);

const Disc = ({ color, size = 14, open }) => (
  <span aria-hidden style={{ flexShrink: 0, boxSizing: 'border-box', width: size, height: size, borderRadius: '50%', border: `1.5px solid ${color}73`, padding: 2, display: 'inline-flex' }}>
    <span style={{ flex: 1, borderRadius: '50%', background: open ? 'none' : color }} />
  </span>
);

function Value({ cell, color, t, dot }) {
  if (!cell) return <span style={{ color: t.text3 }}>Not addressed in source</span>;
  if (!cell.distinguishing) return <span style={{ color: t.text2 }}>{cell.value}</span>;
  return (
    <span style={{ color: t.text, fontWeight: FONT.weight.semibold }}>
      <span role="img" aria-label="Key difference" style={!dot ? undefined : { display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: color, marginRight: 8, verticalAlign: '0.12em' }} />
      {cell.value}
    </span>
  );
}

/** @param {{diagram:{topic,subjects,dimensions,cells}}} props — a validated Comparison Map diagram. */
export default function ComparisonMapRenderer({ diagram }) {
  const { t, isDark } = useTheme();
  const page = isDark ? t.bg : t.surface2;
  const ref = useRef(null);
  const count = diagram?.subjects?.length || 0;
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => { if (el.clientWidth) setNarrow(el.clientWidth < tableRoom(count)); };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [count]);

  const subjects = (diagram?.subjects || []).map((s, i) => ({ ...s, color: sectionAccent(i, isDark) }));
  const dimensions = diagram?.dimensions || [];
  const cells = diagram?.cells || [];
  const cellByKey = new Map(cells.map(c => [cellKey(c.subjectId, c.dimensionId), c]));
  const line = `1px solid ${t.border}`;
  const text = { fontSize: TYPE.sm, lineHeight: 1.55, overflowWrap: 'anywhere' };

  return (
    <ContentDiagramFrame title={diagram?.topic || 'Comparison'}>
      <div ref={ref} style={{ fontFamily: 'Inter,sans-serif', padding: narrow ? `0 ${SPACE.lg}px ${SPACE.lg}px` : '0 0 8px' }}>
        {cells.some(c => c.distinguishing) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: narrow ? '0 4px 4px' : '0 20px 4px', fontSize: TYPE.xs, color: t.text2 }}>
            <span aria-hidden style={{ width: 7, height: 7, borderRadius: '50%', background: t.text2 }} />Key difference
          </div>
        )}
        {narrow ? dimensions.map((d, row) => (
          <section key={d.id} style={{ padding: '16px 4px', borderTop: row ? line : 'none' }}>
            <h4 style={{ margin: 0, fontSize: TYPE.md, fontWeight: FONT.weight.semibold, color: t.text, lineHeight: 1.35 }}>{d.label}</h4>
            {subjects.map(s => (
              <div key={s.id} style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                <span style={{ paddingTop: 2 }}><Disc color={s.color} open={!cellByKey.get(cellKey(s.id, d.id))?.distinguishing} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: TYPE.sm, fontWeight: FONT.weight.medium, color: s.color, lineHeight: 1.35 }}>{s.label}</div>
                  <div style={text}><Value cell={cellByKey.get(cellKey(s.id, d.id))} color={s.color} t={t} /></div>
                </div>
              </div>
            ))}
          </section>
        )) : (
          <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: 'clamp(130px, 22%, 210px)' }} />
              {subjects.map(s => <col key={s.id} />)}
            </colgroup>
            <thead>
              <tr>
                <th style={{ position: 'sticky', left: 0, top: 0, zIndex: 3, background: page, textAlign: 'left', verticalAlign: 'bottom',
                  padding: '12px 16px 14px 20px', fontSize: TYPE.sm, fontWeight: FONT.weight.medium, color: t.text2, borderBottom: `1px solid ${t.borderStrong}` }}>
                  Feature
                </th>
                {subjects.map(s => (
                  <th key={s.id} style={{ position: 'sticky', top: 0, zIndex: 2, background: page, textAlign: 'left', verticalAlign: 'bottom',
                    padding: '12px 16px 14px', borderBottom: `1px solid ${t.borderStrong}` }}>
                    <span style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <Disc color={s.color} size={20} />
                      <span style={{ minWidth: 0, fontSize: TYPE.md, fontWeight: FONT.weight.semibold, color: t.text, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{s.label}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dimensions.map((d, row) => {
                const borderBottom = row === dimensions.length - 1 ? 'none' : line;
                return (
                  <tr key={d.id}>
                    <th scope="row" style={{ ...text, position: 'sticky', left: 0, zIndex: 1, background: page, textAlign: 'left', verticalAlign: 'top',
                      padding: '14px 16px 14px 20px', fontWeight: FONT.weight.semibold, color: t.text, borderBottom }}>
                      {d.label}
                    </th>
                    {subjects.map(s => (
                      <td key={s.id} style={{ ...text, padding: '14px 16px', verticalAlign: 'top', borderBottom }}>
                        <Value dot cell={cellByKey.get(cellKey(s.id, d.id))} color={s.color} t={t} />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </ContentDiagramFrame>
  );
}
