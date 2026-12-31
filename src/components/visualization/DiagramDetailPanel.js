// components/visualization/DiagramDetailPanel.js
//
// Read-only detail for a selected node/cell/highlight, shared by all six
// renderers: the name as a heading and its explanation as subtext — nothing
// else. Presented as one of the app's own cards: the selected node's accent
// colour as a stripe, the app's type scale, an icon close button; top
// right by default, or wherever `position` says (graph diagrams pick the
// spot that covers the least: cardPlacement.js).
import { forwardRef } from 'react';
import { useTheme, RADIUS, FONT, elevation, fs } from '../../lib/theme';
import { IconX } from '../../lib/icons';
import { conceptKey, humanizeLabel } from '../../services/ai/diagramLabels';

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * @param {{
 *   node: {label, explanation?, sourceRef?}|null,
 *   onClose: () => void,
 *   accent?: string,   // the selected node's accent colour (defaults to the app accent)
 *   factShown?: boolean, // the diagram already shows the explanation in full
 *   connections?: {out:Array<{rel,other}>, inc:Array<{rel,other}>}, // how it links to the rest, as short sentences
 *   position?: object, // style placing the card in its canvas
 * }} props
 */
const DiagramDetailPanel = forwardRef(function DiagramDetailPanel({ node, onClose, accent, position, factShown, connections }, ref) {
  const { t } = useTheme();
  if (!node) return null;
  const title = humanizeLabel(node.label, { sourceRef: node.sourceRef });
  // An explanation that only restates the heading adds nothing.
  const explanation = String(node.explanation || '').trim();
  const showExplanation = !factShown && !!explanation && conceptKey(explanation) !== conceptKey(title);

  const links = connections ? [
    ...connections.out.map(c => <>{sentence(c.rel || 'linked to')} <b style={{ fontWeight: FONT.weight.semibold, color: t.text }}>{c.other}</b></>),
    ...connections.inc.map(c => <><b style={{ fontWeight: FONT.weight.semibold, color: t.text }}>{c.other}</b> {c.rel || 'linked to'} this</>),
  ] : [];
  if (connections && !links.length && !showExplanation) return null;

  const placement = position
    || { top: 12, right: 12, width: 340, maxWidth: 'calc(100% - 24px)', maxHeight: 'calc(100% - 24px)' };

  return (
    <div ref={ref} className="mb-viz-pop" role="dialog" aria-label={title} style={{
      position: 'absolute', zIndex: 6, ...placement, overflowY: 'auto', boxSizing: 'border-box',
      background: t.surface, border: `1px solid ${t.border}`, borderLeft: `3px solid ${accent || t.accent}`,
      borderRadius: RADIUS.lg, boxShadow: elevation(t, 'lg'), fontFamily: 'Inter,sans-serif',
      padding: showExplanation ? '14px 14px 16px 18px' : '12px 12px 12px 18px',
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: fs(15), fontWeight: FONT.weight.semibold, color: t.text, lineHeight: 1.4,
          paddingTop: 4, overflowWrap: 'anywhere' }}>{title}</div>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className="mb-viz-btn"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, width: 30, height: 30,
            margin: '-1px -2px 0 0', padding: 0, background: 'none', border: 'none', borderRadius: RADIUS.sm,
            color: t.text4, cursor: 'pointer' }}>
          <IconX size={16} />
        </button>
      </div>
      {showExplanation && (
        <div data-selectable="true" style={{ fontSize: fs(13.5), color: t.text2, lineHeight: 1.65, marginTop: 6, paddingRight: 6,
          overflowWrap: 'break-word' }}>{explanation}</div>
      )}
      {links.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: '0 6px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {links.map((line, i) => <li key={i} style={{ fontSize: fs(13.5), color: t.text2, lineHeight: 1.45, overflowWrap: 'break-word' }}>{line}</li>)}
        </ul>
      )}
    </div>
  );
});

export default DiagramDetailPanel;
