// components/visualization/knowledgeNetworkGraph.js
//
// Converts a Knowledge Network into @xyflow/react's {nodes, edges}.
//
// Layout: ELK 'layered', top-down, at the nodes' and labels' REAL rendered
// sizes (elkLayout.js). The root (the entry's main topic) sits on top and
// each concept is placed by its distance from it, so related concepts form
// branches. ELK routes every edge orthogonally around nodes and places
// each label on its own edge, reserving room for it — so edges never cross
// a node and labels never drift or overlap. When top-down would be too
// wide for the container to read at full size, left-to-right is used if
// it's narrower (tall content scrolls; text is never shrunk to fit).
//
// Display-time clean-ups for saved networks (the stored data is never
// rewritten): one edge per pair of nodes (duplicates and "both ways" edges
// merged), and one label per edge (edgeDisplayLabel — never "a · b").
// Positions are recomputed on every render, so saved networks get this
// layout without regenerating.
// React Flow's MarkerType.ArrowClosed is the plain string 'arrowclosed', so this module stays importable without the React Flow runtime (e.g. in unit tests).
const ARROW = 'arrowclosed';
import { computeElkLayout } from './elkLayout';
import { nodeData, toneStyle } from './nodeTheme';
import { measureNode } from './nodeMetrics';
import { pickHandle } from './pickHandle';
import { boundsOfRects } from './viewport';
import { edgeDisplayLabel } from '../../services/ai/diagramLabels';

/**
 * Lowest initial zoom: concept text (12.5px) stays at 12px and edge labels
 * (12px) at about 11.5px. Below this the network pans rather than shrinks.
 */
export const KN_MIN_INITIAL_ZOOM = 0.96;

/** Edge-label typography: 12px. */
export const KN_LABEL_SPEC = { fontSize: 12, weight: 600, lineHeight: 1.3, padX: 7, padY: 3, minWidth: 0, maxWidth: 132, extraX: 2, extraY: 2 };
const KN_LABEL_SPEC_NARROW = { ...KN_LABEL_SPEC, maxWidth: 104 };

// Each box shows its fact under the label (factWidth), so a network can be
// studied by reading it; still narrow enough for siblings to sit side by side.
const NODE_SPEC = {
  root: { variant: 'primary', tone: 'accent', factWidth: 250 },
  concept: { variant: 'standard', tone: 'neutral', factWidth: 220 },
  red_flag: { variant: 'standard', tone: 'danger', icon: 'flag', factWidth: 220 },
  high_yield: { variant: 'standard', tone: 'warn', icon: 'star', factWidth: 220 },
};
const specOf = (n) => NODE_SPEC[n.category] || NODE_SPEC.concept;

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

/** Undirected hop distance of every node from `rootId` (unreachable: undefined). */
function distancesFrom(rootId, nodes, edges) {
  const dist = new Map();
  if (!rootId) return dist;
  const adj = new Map(nodes.map(n => [n.id, []]));
  edges.forEach(e => { adj.get(e.source)?.push(e.target); adj.get(e.target)?.push(e.source); });
  dist.set(rootId, 0);
  const queue = [rootId];
  while (queue.length) {
    const id = queue.shift();
    for (const next of adj.get(id) || []) if (!dist.has(next)) { dist.set(next, dist.get(id) + 1); queue.push(next); }
  }
  return dist;
}

/** Spacing grows with room per node: a sparse network breathes, a dense one stays compact. */
function spacingFor(nodeCount, edgeCount) {
  const dense = nodeCount > 12 || edgeCount > 16;
  return dense ? { nodeNode: 22, betweenLayers: 38 } : { nodeNode: 30, betweenLayers: 46 };
}

/**
 * @param {{topic,nodes,edges}} diagram
 * @param {object} t — theme tokens
 * @param {{container?:{width,height,insets}}} [options] — with a container,
 *   left-to-right replaces top-down only when top-down can't be read at
 *   full size in it and left-to-right can (or fits clearly better).
 */
export async function buildKnowledgeNetworkFlowGraph(diagram, t, { container } = {}) {
  const nodes = diagram?.nodes || [];
  const edges = mergeEdgesForDisplay(diagram);
  const rootId = rootIdOf(diagram);
  const built = new Map(nodes.map(n => [n.id, nodeData(n, specOf(n))]));
  const dist = distancesFrom(rootId, nodes, edges);

  // Layout direction of each edge: away from the root, so the root is on
  // top and concepts hang below it by distance. The arrow still shows the
  // relationship's real direction (drawn at the start when flipped).
  const laid = edges.map(e => {
    const ds = dist.get(e.source), dt = dist.get(e.target);
    const flipped = ds !== undefined && dt !== undefined && ds > dt;
    const text = edgeDisplayLabel(e);
    return {
      e, flipped, text,
      from: flipped ? e.target : e.source,
      to: flipped ? e.source : e.target,
      id: `kn-e${e.index}-${e.source}-${e.target}`,
      size: text ? measureNode(text, KN_LABEL_SPEC) : null,
      // Left-to-right puts labels side by side in a column: wrap them narrower.
      sizeNarrow: text ? measureNode(text, KN_LABEL_SPEC_NARROW) : null,
    };
  });

  // Model order: root first, then by distance, so ELK keeps branches together.
  const rank = (id) => (dist.has(id) ? dist.get(id) : Infinity);
  const orderedNodes = [...nodes].sort((a, b) => rank(a.id) - rank(b.id));
  const orderedEdges = [...laid].sort((a, b) => rank(a.from) - rank(b.from));
  const elkNodes = orderedNodes.map(n => ({ id: n.id, ...built.get(n.id).size }));
  const elkEdgesFor = (narrow) => orderedEdges.map(l => {
    const size = narrow ? l.sizeNarrow : l.size;
    return { id: l.id, source: l.from, target: l.to, label: size ? { text: l.text, width: size.width, height: size.height } : undefined };
  });
  const spacing = spacingFor(nodes.length, edges.length);

  // Labels sit ON their edges, so top-down grows wider with a concept's
  // number of children and left-to-right grows wider with chain depth.
  // Top-down is the default; left-to-right (children stacked in a column,
  // labels wrapped narrower) is used when it fits the width better — see
  // chooseLayout. Taller is fine: the frame scrolls.
  const candidates = [{ direction: 'DOWN', narrow: false, spacing }];
  if (container) candidates.push({ direction: 'RIGHT', narrow: true, spacing: { ...spacing, betweenLayers: Math.round(spacing.betweenLayers * 0.75) } });
  const layouts = await Promise.all(candidates.map(async (c) => {
    const result = await computeElkLayout(elkNodes, elkEdgesFor(c.narrow), { algorithm: 'layered', direction: c.direction, spacing: c.spacing, inlineLabels: true, balanced: true });
    return { key: c.direction, direction: c.direction, ...result, bounds: boundsOfRects([...result.positions.values(), ...labelRects(result.routes)]) };
  }));
  const chosen = chooseLayout(layouts, container);
  const { positions, routes } = chosen;

  // A node the user dragged while editing carries its own top-left
  // `position` (graphDiagramEdits.js's moveNode), which always wins; edges
  // touching it fall back from ELK's route to a live curve.
  const byId = new Map(nodes.map(n => [n.id, n]));
  const layoutAt = (id) => { const p = positions.get(id); return p ? { x: p.x, y: p.y } : { x: 0, y: 0 }; };
  const positionOf = (id) => byId.get(id)?.position || layoutAt(id);

  const flowNodes = nodes.map(n => ({
    id: n.id,
    type: 'graphNode',
    position: positionOf(n.id),
    data: { ...built.get(n.id).data, style: { ...toneStyle(t, specOf(n).tone), color: t.text, factColor: t.text2 } },
    draggable: true,
  }));

  const stroke = t.text4;
  const flowEdges = laid.map(l => {
    const s = positionOf(l.from), tp = positionOf(l.to);
    const dx = tp.x - s.x, dy = tp.y - s.y;
    const route = routes.get(l.id);
    const marker = { type: ARROW, color: stroke, width: 15, height: 15 };
    const directed = l.e.directed !== false;
    return {
      id: l.id,
      source: l.from, target: l.to,
      sourceHandle: pickHandle(dx, dy), targetHandle: pickHandle(-dx, -dy),
      type: 'routed',
      label: l.text || undefined,
      labelStyle: { fill: t.text3, fontSize: KN_LABEL_SPEC.fontSize, fontWeight: KN_LABEL_SPEC.weight, fontFamily: 'Inter,sans-serif' },
      style: { stroke, strokeWidth: 1.5 },
      markerEnd: directed && !l.flipped ? marker : undefined,
      markerStart: directed && l.flipped ? marker : undefined,
      data: { points: route?.points, labelBox: route?.labelBox, sourceAt: layoutAt(l.from), targetAt: layoutAt(l.to), showLabel: true },
    };
  });

  // Labels only count where their edge still follows ELK's route.
  const labelRectsOnLayout = laid.filter(l => !byId.get(l.from)?.position && !byId.get(l.to)?.position)
    .map(l => routes.get(l.id)?.labelBox).filter(Boolean);
  return { flowNodes, flowEdges, meta: { direction: chosen.direction, layout: chosen.key, rootId, labelRects: labelRectsOnLayout } };
}

const availableWidth = (container) => Math.max(40, container.width - (container.insets?.left ?? 16) - (container.insets?.right ?? 16));
const labelRects = (routes) => [...routes.values()].map(r => r.labelBox).filter(Boolean);

/**
 * Top-down if it can be read at full size (KN_MIN_INITIAL_ZOOM or more)
 * across the container's width; otherwise left-to-right if that can; otherwise whichever is
 * narrower (less to pan). Height doesn't matter: the frame scrolls.
 */
export function chooseLayout(layouts, container) {
  if (!container || layouts.length === 1) return layouts[0];
  const availW = availableWidth(container);
  const fitting = layouts.find(l => l.bounds.width * KN_MIN_INITIAL_ZOOM <= availW);
  if (fitting) return fitting;
  return layouts.reduce((best, l) => (l.bounds.width < best.bounds.width ? l : best));
}
