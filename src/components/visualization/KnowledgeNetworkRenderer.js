// components/visualization/KnowledgeNetworkRenderer.js
//
// Knowledge Network: ELK 'layered' top-down from the entry's root topic,
// with routed edges and one label per edge (knowledgeNetworkGraph.js).
// Opens at full size (text never below ~12px) anchored on the root; a
// network wider or taller than the frame pans, and Fit shows all of it.
// Selecting a concept dims everything but its neighbourhood. Shared
// canvas: GraphDiagram.js.
import GraphDiagram from './GraphDiagram';
import { buildKnowledgeNetworkFlowGraph, rootIdOf, KN_MIN_INITIAL_ZOOM } from './knowledgeNetworkGraph';

const CONFIG = {
  vizType: 'knowledge_network',
  build: (diagram, t, opts) => buildKnowledgeNetworkFlowGraph(diagram, t, opts),
  focusNodeId: rootIdOf,
  // Never fit by shrinking text below ~12px; overflow pans instead.
  minInitialZoom: KN_MIN_INITIAL_ZOOM,
  alignFor: (meta) => (meta.direction === 'RIGHT' ? { alignX: 'start', alignY: 'center' } : { alignX: 'center', alignY: 'start' }),
  // The root (entry's main topic) can't be deleted or re-categorized while editing.
  lockedCategory: 'root',
  // One connection per pair of concepts, in either direction.
  uniquePairs: true,
  legend: [
    { tone: 'accent', label: 'Main topic' }, { tone: 'neutral', label: 'Concept' },
    { tone: 'danger', label: 'Red flag' }, { tone: 'warn', label: 'High yield' },
  ],
};

/** @param {{diagram:{topic,nodes,edges}, editable?:boolean, onDraftChange?:(next:object)=>void}} props */
export default function KnowledgeNetworkRenderer({ diagram, editable = false, onDraftChange }) {
  return <GraphDiagram diagram={diagram} editable={editable} onDraftChange={onDraftChange} config={CONFIG} />;
}
