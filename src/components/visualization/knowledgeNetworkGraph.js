// components/visualization/knowledgeNetworkGraph.js
//
// Converts a Knowledge Network into @xyflow/react's {nodes, edges}: the main
// topic as a hub and each fact as a disc with its text beside it, in one
// column that reads top to bottom (networkLayout.js), at the text's real
// rendered size and to suit the frame.
//
// Display-time clean-ups for saved networks (the stored data is never
// rewritten): one edge per pair of nodes (duplicates and "both ways" edges
// merged). Positions are recomputed on every render, so saved networks get
// this layout without regenerating.
import { layoutNetwork, readingOrder, treeFrom, textLeft } from './networkLayout';
import { linkPoints } from './networkGeometry';
import { DISC, HUB, kindOf, kindColor, measureCaption, measureHub } from './networkTheme';
import { humanizeLabel, nodeFact } from '../../services/ai/diagramLabels';

/** Lowest initial zoom: every word stays above 12px. Below this the network scrolls rather than shrinks. */
export const KN_MIN_INITIAL_ZOOM = 0.96;

const FACT_MAX_CHARS = 170; // longer facts are cut with "…"; tapping shows the rest
function cutFact(fact) {
  if (fact.length <= FACT_MAX_CHARS) return fact;
  return `${fact.slice(0, FACT_MAX_CHARS).replace(/\s+\S*$/, '').replace(/[,;:.]$/, '')}…`;
}

/** The root node's id, if the network has one (networks saved before roots existed don't). */
export function rootIdOf(diagram) {
  return (diagram?.nodes || []).find(n => n.category === 'root')?.id || null;
}

/**
 * One edge per pair of nodes, keeping the first; drops edges to missing
 * nodes and self-loops. Each kept edge remembers its index in the diagram.
 */
export function mergeEdgesForDisplay(diagram) {
  const ids = new Set((diagram?.nodes || []).map(n => n.id));
  const seen = new Set();
  const out = [];
  (diagram?.edges || []).forEach((e, index) => {
    if (!ids.has(e.source) || !ids.has(e.target) || e.source === e.target) return;
    const key = [e.source, e.target].sort().join('\u0000');
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...e, index });
  });
  return out;
}

/**
 * @param {{topic,nodes,edges}} diagram
 * @param {object} t — theme tokens
 * @param {{container?:{width,height,insets}}} [options] — the frame to suit
 */
export async function buildKnowledgeNetworkFlowGraph(diagram, t, { container } = {}) {
  const nodes = diagram?.nodes || [];
  const edges = mergeEdgesForDisplay(diagram);
  const rootId = rootIdOf(diagram);
  const isDark = t.name === 'dark';
  const inset = container?.insets || {};
  const width = container ? Math.max(300, (container.width - (inset.left ?? 16) - (inset.right ?? 16)) / KN_MIN_INITIAL_ZOOM) : 900;
  const height = container ? Math.max(300, (container.height - (inset.top ?? 16) - (inset.bottom ?? 16)) / KN_MIN_INITIAL_ZOOM) : 560;

  const tree = treeFrom(rootId, nodes, edges);
  const facts = new Map(nodes.map(n => {
    const label = humanizeLabel(n.label, { sourceRef: n.sourceRef });
    const whole = nodeFact(n);
    return [n.id, { label, whole, fact: cutFact(whole), kind: n.id === rootId ? 'root' : kindOf(n.category, label) }];
  }));
  const root = facts.get(rootId);
  const hub = root ? measureHub(root.label, root.fact) : null;
  if (hub && !hub.showsFact) root.fact = '';

  const rows = readingOrder(nodes, tree, rootId, id => facts.get(id).kind).map(({ id, depth }) => {
    const { label, fact, kind } = facts.get(id);
    return { id, depth, group: kind, r: (depth > 1 ? DISC.far : DISC.near) + DISC.ring, measure: (max) => measureCaption(label, fact, max) };
  });
  const placed = layoutNetwork({ hub: hub && { r: hub.r + HUB.ring }, rows, width, height });
  const rowOf = new Map(rows.map((row, i) => [row.id, { ...row, i }]));

  const flowNodes = nodes.map(n => {
    const { label, fact, whole, kind } = facts.get(n.id);
    const isHub = n.id === rootId;
    const r = isHub ? hub.r + HUB.ring : rowOf.get(n.id).r;
    const at = isHub ? placed.hub : placed.rows.get(n.id);
    const text = isHub ? null : at.text;
    const boxW = isHub ? r * 2 : r + textLeft(r) + text.w, boxH = isHub ? r * 2 : Math.max(r * 2, text.h);
    const disc = { x: r, y: boxH / 2, r };
    const color = isHub ? t.accent : kindColor(kind, isDark);
    return {
      id: n.id,
      type: 'networkNode',
      // A fact the user dragged while editing carries its own top-left
      // `position` (graphDiagramEdits.js's moveNode), which always wins.
      position: n.position || { x: at.x - disc.x, y: at.y - disc.y },
      draggable: true,
      data: {
        label, fact, complete: fact === whole, kind, disc, hub: isHub ? { w: hub.w } : null,
        caption: text && { x: r + textLeft(r), y: (boxH - text.h) / 2, w: text.w },
        width: boxW, height: boxH, order: isHub ? 0 : Math.min(rowOf.get(n.id).i + 1, 12),
        style: {
          color: t.text, factColor: t.text2, rule: color, ring: `${color}59`,
          // One tone deeper towards the lower edge: a solid body, not a sticker.
          fill: isHub ? `radial-gradient(circle at 36% 28%, ${color} 30%, color-mix(in srgb, ${color} 84%, #000) 100%)` : color,
        },
        category: n.category, explanation: n.explanation, sourceType: n.sourceType, sourceRef: n.sourceRef,
      },
    };
  });

  const discs = new Map(flowNodes.map(n => [n.id, { x: n.position.x + n.data.disc.x, y: n.position.y + n.data.disc.y, r: n.data.disc.r }]));
  const line = isDark ? '#3b4d78' : '#a9b8d9'; // one quiet blue: colour belongs to the discs
  const flowEdges = edges.map(e => {
    const { parent, depth } = tree;
    const isBranch = parent.get(e.target) === e.source || parent.get(e.source) === e.target;
    const flipped = isBranch ? parent.get(e.source) === e.target : depth.get(e.source) > depth.get(e.target);
    const from = flipped ? e.target : e.source, to = flipped ? e.source : e.target;
    const fromHub = from === rootId;
    const shape = !isBranch ? 'arc' : fromHub && !placed.narrow ? 'fan' : 'stem';
    return {
      id: `kn-e${e.index}-${e.source}-${e.target}`, source: from, target: to,
      type: 'network',
      style: { stroke: line, active: t.accent },
      data: {
        fromHub, shape,
        w0: fromHub ? 9 : isBranch ? 4 : 2, w1: 2,
        points: linkPoints(discs.get(from), discs.get(to), shape, fromHub), // so the detail card keeps clear of it
        order: Math.min((rowOf.get(to)?.i ?? 0) + 1, 12),
      },
    };
  });
  return { flowNodes, flowEdges, meta: { rootId, layout: placed.narrow ? 'stem' : 'fan' } };
}
