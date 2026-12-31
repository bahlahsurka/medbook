// components/visualization/NetworkEdge.js
//
// A link of any diagram: a line that starts thick and thins on its way,
// like a vessel, with an arrowhead where order matters. It carries no
// words; 'arc' links between two facts further apart appear only while one
// of them is selected, so the page stays easy to read.
import { memo } from 'react';
import { useInternalNode } from '@xyflow/react';
import { headPath, linkPoints, taperPath } from './networkGeometry';

function discOf(node) {
  const p = node?.internals?.positionAbsolute || node?.position;
  const d = node?.data?.disc;
  return p && d ? { x: p.x + d.x, y: p.y + d.y, r: d.r, port: d.port } : null;
}

export const NetworkEdge = memo(function NetworkEdge({ source, target, style, data }) {
  const a = discOf(useInternalNode(source)), b = discOf(useInternalNode(target));
  if (!a || !b || data.shape === 'none' || (data.shape === 'arc' && !data.active)) return null;
  const points = linkPoints(a, b, data.shape, data.fromHub, data.trunk);
  return (
    <path className="mb-kn-link" d={taperPath(points, data.w0, data.w1) + (data.head ? headPath(points) : '')}
      fill={data.active ? style.active : style.stroke} style={{ opacity: data.dimmed ? 0.35 : 1, '--kn-i': data.order }} />
  );
});
