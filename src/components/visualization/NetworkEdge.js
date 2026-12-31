// components/visualization/NetworkEdge.js
//
// A Knowledge Network link: a line that leaves the main topic thick and
// thins on its way to the fact, like a vessel. It carries no words (tapping
// a fact lists how it connects), and links between two facts further apart
// appear only while one of them is selected, so the page stays easy to read.
import { memo } from 'react';
import { useInternalNode } from '@xyflow/react';
import { linkPoints, taperPath } from './networkGeometry';

function discOf(node) {
  const p = node?.internals?.positionAbsolute || node?.position;
  const d = node?.data?.disc;
  return p && d ? { x: p.x + d.x, y: p.y + d.y, r: d.r } : null;
}

export const NetworkEdge = memo(function NetworkEdge({ source, target, style, data }) {
  const a = discOf(useInternalNode(source)), b = discOf(useInternalNode(target));
  if (!a || !b || (data.shape === 'arc' && !data.active)) return null;
  return (
    <path className="mb-kn-link" d={taperPath(linkPoints(a, b, data.shape, data.fromHub), data.w0, data.w1)}
      fill={data.active ? style.active : style.stroke} style={{ opacity: data.dimmed ? 0.35 : 1, '--kn-i': data.order }} />
  );
});
