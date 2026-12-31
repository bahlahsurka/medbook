// components/visualization/AnchorHandles.js
//
// Four invisible anchors (top/right/bottom/left) on a node's disc, used to
// draw connections while editing; the links themselves attach to the disc
// (NetworkEdge.js).
import { Handle, Position } from '@xyflow/react';

const HANDLE_POSITIONS = [
  { id: 'top', position: Position.Top },
  { id: 'right', position: Position.Right },
  { id: 'bottom', position: Position.Bottom },
  { id: 'left', position: Position.Left },
];
// Invisible in view mode; in edit mode they appear on hover as drag-to-
// connect dots (styled by the canvas's shared CSS, see diagramStyles.js).
export function AnchorHandles({ connectable }) {
  return HANDLE_POSITIONS.map(h => (
    <Handle key={h.id} id={h.id} type="source" position={h.position}
      className={`mb-viz-handle${connectable ? ' mb-viz-handle--live' : ''}`} isConnectable={!!connectable} />
  ));
}
