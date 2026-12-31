// components/visualization/mindMapGraph.js
//
// Turns a Mind Map ({centralTopic, nodes, edges}) into @xyflow/react's
// {nodes, edges}: the central topic as a hub, each branch as a disc coloured
// by what it holds, and its facts as dots of that colour in a readable
// column under it (mindMapLayout.js). Red flags and high-yield facts keep
// their own icon and colour. Pure data transform (unit-tested without a DOM).
import { layoutMindMap } from './mindMapLayout';
import { treeFrom, readingOrder } from './networkLayout';
import { linkPoints } from './networkGeometry';
import { HUB, branchKindOf, cutFact, kindColor, kindOf, measureHub, measureStack } from './networkTheme';
import { discAt, discNode, drawableEdges, lineColor, roomIn } from './flowGraph';
import { edgeDisplayLabel, humanizeLabel, nodeFact } from '../../services/ai/diagramLabels';
import { sectionAccent } from '../../lib/keyPoints';

export const centralIdOf = (diagram) => (diagram?.nodes || []).find(n => n.category === 'central_topic')?.id;

/**
 * @param {{centralTopic:string, nodes:Array, edges:Array}} diagram
 * @param {object} t — theme tokens
 * @param {{container?:{width,height,insets}}} [options] — the frame to suit
 */
export function buildFlowGraph(diagram, t, { container } = {}) {
  const nodes = diagram?.nodes || [];
  const isDark = t.name === 'dark';
  const central = nodes.find(n => n.category === 'central_topic') || null;
  const edges = drawableEdges(diagram, e => String(e.label || '').replace(/\s+/g, ' ').trim());
  const byIndex = diagram?.edges || [];
  const tree = treeFrom(central?.id ?? null, nodes, edges);
  const name = new Map(nodes.map(n => [n.id, humanizeLabel(n.label, { sourceRef: n.sourceRef })]));

  // Reading order, cut into branches: each depth-1 node starts one.
  const branches = [];
  readingOrder(nodes, tree, central?.id ?? null, id => id).forEach(row => {
    if (row.depth === 1 || !branches.length) branches.push([]);
    branches[branches.length - 1].push(row);
  });
  const byId = new Map(nodes.map(n => [n.id, n]));
  const colorOf = new Map();
  let plain = 0;
  const parts = new Map(branches.flatMap(rows => {
    const head = byId.get(rows[0].id), group = rows.length > 1;
    const headKind = (group ? branchKindOf : kindOf)(head.category, name.get(head.id));
    // A branch whose heading says nothing about its content still gets a colour of its own.
    const color = group && headKind === 'idea' ? sectionAccent(plain++, false) : kindColor(headKind, isDark);
    return rows.map(({ id }, i) => {
      const n = byId.get(id), own = kindOf(n.category, ''), whole = nodeFact(n);
      const into = edges.find(e => (e.source === id && e.target === tree.parent.get(id)) || (e.target === id && e.source === tree.parent.get(id)));
      const links = edges.filter(e => e.source === id && e !== into && tree.parent.get(e.target) !== id)
        .map(e => `Also ${edgeDisplayLabel(byIndex[e.index]) || 'linked to'} “${name.get(e.target)}”`);
      const marked = own !== 'idea';
      const kind = i === 0 ? headKind : own;
      colorOf.set(id, i === 0 || !marked ? color : kindColor(own, isDark));
      const parentOf = [...tree.parent.values()].includes(id);
      return [id, {
        label: name.get(id), whole, fact: cutFact(whole), links, pre: into?.text || '', preStyle: 'verb', kind, branchColor: color,
        level: i === 0 ? (group ? 'head' : 'row') : parentOf ? 'row' : 'leaf',
        r: i === 0 ? (group ? 25 : 22) : marked ? 11 : parentOf ? 6 : 4.5, dot: i > 0,
      }];
    });
  }));

  const topic = central && { label: name.get(central.id), whole: nodeFact(central) };
  const hub = topic && measureHub(topic.label, topic.whole);
  const hubFact = hub?.showsFact ? topic.whole : '';
  const hubR = hub ? hub.r + HUB.ring : 0;
  const placed = layoutMindMap({
    hubR, branches, ...roomIn(container),
    radiusOf: id => parts.get(id).r,
    measure: (id, max) => measureStack(parts.get(id), parts.get(id).level, parts.get(id).r, max),
  });

  const order = new Map([...placed.rows.keys()].map((id, i) => [id, Math.min(i + 1, 12)]));
  const flowNodes = nodes.map(n => (n === central ? {
    id: n.id, type: 'networkNode', position: { x: placed.hub.x - hubR, y: placed.hub.y - hubR },
    // The central topic anchors the whole map, so it stays put while editing.
    draggable: false,
    data: {
      label: topic.label, fact: hubFact, complete: hubFact === topic.whole, kind: 'root', hub: { w: hub.w }, caption: null,
      disc: { x: hubR, y: hubR, r: hubR }, width: hubR * 2, height: hubR * 2, order: 0,
      style: {
        color: t.text, factColor: t.text2, rule: t.accent, ring: `${t.accent}59`,
        fill: `radial-gradient(circle at 36% 28%, ${t.accent} 30%, color-mix(in srgb, ${t.accent} 84%, #000) 100%)`,
      },
      category: n.category, explanation: n.explanation, sourceType: n.sourceType, sourceRef: n.sourceRef,
    },
  } : discNode(n, t, { ...parts.get(n.id), at: placed.rows.get(n.id), color: colorOf.get(n.id), order: order.get(n.id) })));

  const discs = new Map(flowNodes.map(n => [n.id, discAt(n)]));
  const flowEdges = edges.map(e => {
    const { parent } = tree;
    const down = parent.get(e.target) === e.source, up = !down && parent.get(e.source) === e.target;
    const from = up ? e.target : e.source, to = up ? e.source : e.target;
    const fromHub = from === central?.id;
    const shape = !down && !up ? 'none' : fromHub && placed.columns > 1 ? 'drop' : 'stem';
    const trunk = placed.trunks.get(to);
    return {
      id: `e${e.index}-${e.source}-${e.target}`, source: from, target: to, type: 'network',
      style: { stroke: fromHub ? lineColor(t) : `${parts.get(to).branchColor}8c`, active: t.accent },
      data: {
        shape, fromHub, trunk, order: order.get(to) ?? 0, w0: fromHub ? 9 : 2.5, w1: fromHub ? 2 : 1.5,
        points: shape === 'none' ? [] : linkPoints(discs.get(from), discs.get(to), shape, fromHub, trunk),
      },
    };
  });
  return { flowNodes, flowEdges, meta: { columns: placed.columns } };
}
