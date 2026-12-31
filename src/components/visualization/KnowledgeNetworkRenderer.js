// components/visualization/KnowledgeNetworkRenderer.js
//
// Knowledge Network: the entry's main topic as a hub, with its facts in one
// column growing out of it (knowledgeNetworkGraph.js, networkLayout.js).
// Opens at full size from the top; a longer network scrolls, and Fit shows
// all of it. Selecting a fact dims everything but its neighbourhood. Shared canvas: GraphDiagram.js.
import GraphDiagram from './GraphDiagram';
import { buildKnowledgeNetworkFlowGraph, rootIdOf, KN_MIN_INITIAL_ZOOM } from './knowledgeNetworkGraph';

const CONFIG = {
  vizType: 'knowledge_network',
  build: (diagram, t, opts) => buildKnowledgeNetworkFlowGraph(diagram, t, opts),
  focusNodeId: rootIdOf,
  // Never fit by shrinking text below ~12px; overflow pans instead.
  minInitialZoom: KN_MIN_INITIAL_ZOOM,
  alignX: 'center', alignY: 'start',
  // Links carry no words, so tapping a fact lists how it connects.
  listConnections: true,
  plainPage: true,
  refitFullscreen: true,
  // The root (entry's main topic) can't be deleted or re-categorized while editing.
  lockedCategory: 'root',
  // One connection per pair of concepts, in either direction.
  uniquePairs: true,
};

/** @param {{diagram:{topic,nodes,edges}, editable?:boolean, onDraftChange?:(next:object)=>void}} props */
export default function KnowledgeNetworkRenderer({ diagram, editable = false, onDraftChange }) {
  return <GraphDiagram diagram={diagram} editable={editable} onDraftChange={onDraftChange} config={CONFIG} />;
}
