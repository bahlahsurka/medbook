// components/visualization/MindMapRenderer.js
//
// Mind Map: the central topic on top and its branches under it in columns
// (mindMapGraph.js, mindMapLayout.js). Shared canvas: GraphDiagram.js.
import GraphDiagram from './GraphDiagram';
import { buildFlowGraph, centralIdOf } from './mindMapGraph';
import { MIN_INITIAL_ZOOM } from './flowGraph';

const CONFIG = {
  vizType: 'mind_map',
  build: buildFlowGraph,
  focusNodeId: centralIdOf,
  minInitialZoom: MIN_INITIAL_ZOOM,
  lockedCategory: 'central_topic',
};

/**
 * @param {{diagram:{centralTopic,nodes,edges}, editable?:boolean, onDraftChange?:(next:object)=>void}} props
 *   `diagram` is the saved diagram, or the caller's draft when `editable`.
 */
export default function MindMapRenderer({ diagram, editable = false, onDraftChange }) {
  return <GraphDiagram diagram={diagram} editable={editable} onDraftChange={onDraftChange} config={CONFIG} />;
}
