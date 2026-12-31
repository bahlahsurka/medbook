// components/visualization/flowGraph.js
//
// Turns a Clinical Flowchart or a Mechanism Diagram into @xyflow/react's
// {nodes, edges}: discs with their text beside them on one main path
// (flowLayout.js). How a step is reached (the branch's condition, or the
// verb: "leads to") is written above its heading, and a link to a step
// placed elsewhere is written under the step it leaves, so every link can be
// read without following a line. Positions are recomputed on every render,
// so saved diagrams get this layout without regenerating.
import { flowTree, layoutFlow, TEXT_GAP } from './flowLayout';
import { linkPoints } from './networkGeometry';
import { cutFact, kindColor, measureStack } from './networkTheme';
import { humanizeLabel, nodeFact } from '../../services/ai/diagramLabels';

/** Opens at the text's full size; a longer diagram scrolls rather than shrinks. */
export const MIN_INITIAL_ZOOM = 0.96;

/** The room a diagram has, in its own units, inside a frame {width, height, insets}. */
export function roomIn(container) {
  if (!container) return { width: 900, height: 560 };
  const { width, height, insets: i = {} } = container;
  return {
    width: Math.max(300, (width - (i.left ?? 16) - (i.right ?? 16)) / MIN_INITIAL_ZOOM),
    height: Math.max(300, (height - (i.top ?? 16) - (i.bottom ?? 16)) / MIN_INITIAL_ZOOM),
  };
}

export const lineColor = (t) => (t.name === 'dark' ? '#3b4d78' : '#a9b8d9'); // one quiet blue: colour belongs to the discs

/** A React Flow node: a disc at `at`, its measured text beside it. */
export function discNode(n, t, { at, r, dot, kind, color, label, fact, whole, level, pre, preStyle, links, order }) {
  const { text } = at;
  const up = Math.max(r, -text.top), left = r + TEXT_GAP;
  return {
    id: n.id,
    type: 'networkNode',
    // A node the user dragged while editing carries its own top-left
    // `position` (graphDiagramEdits.js's moveNode), which always wins.
    position: n.position || { x: at.x - r, y: at.y - up },
    draggable: true,
    data: {
      label, fact, complete: fact === whole, kind, hub: null,
      disc: { x: r, y: up, r, dot, port: left + text.w + 12 },
      caption: { x: r + left, y: up + text.top, w: text.w, level, pre, preStyle, links },
      width: r + left + text.w, height: up + Math.max(r, text.top + text.h), order,
      style: {
        color: t.text, factColor: t.text2, rule: color, ring: `${color}59`, fill: color,
        condition: t.name === 'dark' ? '#2a3550' : '#d9e3f8',
      },
      category: n.category, explanation: n.explanation, sourceType: n.sourceType, sourceRef: n.sourceRef,
    },
  };
}

export const discAt = (node) => ({ x: node.position.x + node.data.disc.x, y: node.position.y + node.data.disc.y, r: node.data.disc.r, port: node.data.disc.port });

/** Links that can be drawn: both ends exist, and one per pair and direction, its labels joined. */
export function drawableEdges(diagram, textOf) {
  const ids = new Set((diagram?.nodes || []).map(n => n.id)), byPair = new Map();
  (diagram?.edges || []).forEach((e, index) => {
    if (!ids.has(e.source) || !ids.has(e.target) || e.source === e.target) return;
    const key = `${e.source}\u0000${e.target}`, text = textOf(e), had = byPair.get(key);
    if (!had) byPair.set(key, { source: e.source, target: e.target, index, text });
    else if (text && had.text !== text) had.text = [had.text, text].filter(Boolean).join(' / ');
  });
  return [...byPair.values()];
}

/**
 * @param {{topic,nodes,edges}} diagram
 * @param {object} t — theme tokens
 * @param {{ kindFor:(node, label)=>string, startId?:string, rankOf?:(node)=>number, textOf:(edge)=>string,
 *           preStyle:'verb'|'condition', linkLine:(text, name)=>string, container?:object }} type
 */
export function buildFlowDiagram(diagram, t, { kindFor, startId, rankOf, textOf, preStyle, linkLine, container }) {
  const nodes = diagram?.nodes || [];
  const isDark = t.name === 'dark';
  const edges = drawableEdges(diagram, textOf);
  const tree = flowTree(nodes, edges, startId, rankOf);
  const name = new Map(nodes.map(n => [n.id, humanizeLabel(n.label, { sourceRef: n.sourceRef })]));
  const joinText = new Map([...tree.joins.values()].flat().map(e => [e.source, e]));

  const parts = new Map(nodes.map(n => {
    const label = name.get(n.id), whole = nodeFact(n), first = n.id === (startId || tree.roots[0]);
    const links = [...tree.refs.filter(e => e.source === n.id), ...(joinText.has(n.id) && joinText.get(n.id).text ? [joinText.get(n.id)] : [])]
      .map(e => linkLine(e.text, name.get(e.target), joinText.get(n.id) === e));
    return [n.id, { label, whole, fact: cutFact(whole), links, pre: tree.via.get(n.id)?.text || '', preStyle, kind: kindFor(n, label), level: first ? 'lead' : 'row', r: first ? 29 : 25 }];
  }));
  const { rows, wide } = layoutFlow({
    tree, width: roomIn(container).width,
    radiusOf: id => parts.get(id).r,
    measure: (id, max) => measureStack(parts.get(id), parts.get(id).level, parts.get(id).r, max),
  });

  const order = new Map([...rows.keys()].map((id, i) => [id, Math.min(i, 12)]));
  const flowNodes = nodes.map(n => discNode(n, t, { ...parts.get(n.id), at: rows.get(n.id), color: kindColor(parts.get(n.id).kind, isDark), order: order.get(n.id) }));
  const discs = new Map(flowNodes.map(n => [n.id, discAt(n)]));
  const joins = new Set([...tree.joins.values()].flat());
  const flowEdges = edges.map(e => {
    const shape = tree.via.get(e.target) === e ? rows.get(e.target).shape : joins.has(e) ? 'join' : 'none';
    return {
      id: `fl-e${e.index}-${e.source}-${e.target}`, source: e.source, target: e.target, type: 'network',
      style: { stroke: lineColor(t), active: t.accent },
      data: {
        shape, head: true, w0: shape === 'side' ? 3 : 4.5, w1: 2, text: e.text, order: order.get(e.target),
        points: shape === 'none' ? [] : linkPoints(discs.get(e.source), discs.get(e.target), shape),
      },
    };
  });
  return { flowNodes, flowEdges, meta: { wide } };
}
