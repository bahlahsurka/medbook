// components/visualization/networkGeometry.js
//
// Pure geometry of the diagrams' links (no React, no DOM): the line between
// two discs {x, y, r}, as points, and its outline. Worked out
// from where the discs are now, so links follow a dragged fact.

const STEPS = 32;
const cubic = (p0, c1, c2, p1) => Array.from({ length: STEPS + 1 }, (_, i) => {
  const t = i / STEPS, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * p0.x + b * c1.x + c * c2.x + d * p1.x, y: a * p0.y + b * c1.y + c * c2.y + d * p1.y };
});

/** Where the shared stem leaves a disc's underside: under a fact's centre, towards the left of the main topic. */
export const stemX = (disc, isHub) => (isHub ? disc.x - disc.r * 0.55 : disc.x);

/**
 * Points along the link from `a` to `b`.
 *  - 'fan':  out of the main topic's right side, sweeping level into the fact.
 *  - 'stem': down from the disc above, then a short turn into the fact.
 *  - 'arc':  between two facts further apart in the list, bowed out to the left.
 *  - 'down': straight to the next step below.
 *  - 'join': another cause, turning down into the step they share.
 *  - 'side': from the end of a step's text (`a.port`) across to what hangs off it.
 *  - 'drop': from the hub down a column's `trunk` {x, y}, then into the branch.
 */
export function linkPoints(a, b, shape, isHub, trunk) {
  const end = { x: b.x - b.r - 3, y: b.y };
  const under = { x: b.x, y: b.y - b.r - 4 };
  if (shape === 'down' && Math.abs(a.x - b.x) < 6 && under.y > a.y + a.r + 6) return [{ x: a.x, y: a.y + a.r + 4 }, under];
  if (shape === 'join' && a.x - a.r - 3 > b.x + 4 && under.y > a.y + 6) {
    const start = { x: a.x - a.r - 3, y: a.y }, turn = Math.min(22, start.x - b.x, under.y - a.y);
    return [start, ...cubic({ x: b.x + turn, y: a.y }, { x: b.x + turn * 0.35, y: a.y }, { x: b.x, y: a.y + turn * 0.35 }, { x: b.x, y: a.y + turn }), under];
  }
  if (shape === 'side' && a.port && end.x > a.x + a.port + 12) {
    const start = { x: a.x + a.port, y: a.y }, reach = end.x - start.x;
    return cubic(start, { x: start.x + reach * 0.55, y: start.y }, { x: end.x - reach * 0.55, y: end.y }, end);
  }
  if (shape === 'drop' && trunk && end.x > trunk.x + 4 && b.y > trunk.y + 8) {
    const away = Math.max(-1, Math.min(1, (trunk.x - a.x) / (a.r * 1.6)));
    const angle = Math.PI / 2 - away * 1.05; // from straight down, round to the hub's side
    const start = { x: a.x + Math.cos(angle) * (a.r + 1), y: a.y + Math.sin(angle) * (a.r + 1) };
    const far = Math.abs(trunk.x - start.x), turn = Math.min(22, end.x - trunk.x, b.y - trunk.y);
    return [
      ...cubic(start, { x: start.x + Math.cos(angle) * far * 0.6, y: start.y + Math.max(8, Math.sin(angle) * 24) }, { x: trunk.x, y: trunk.y - 34 }, trunk),
      ...cubic({ x: trunk.x, y: b.y - turn }, { x: trunk.x, y: b.y - turn * 0.35 }, { x: trunk.x + turn * 0.35, y: b.y }, { x: trunk.x + turn, y: b.y }), end];
  }
  if (shape === 'stem') {
    const x = stemX(a, isHub), top = a.y + Math.sqrt(Math.max(0, a.r * a.r - (x - a.x) ** 2)) + 4;
    if (end.x > x + 4 && b.y > top + 8) {
      const turn = Math.min(26, end.x - x, b.y - top);
      return [{ x, y: top }, ...cubic({ x, y: b.y - turn }, { x, y: b.y - turn * 0.35 }, { x: x + turn * 0.35, y: b.y }, { x: x + turn, y: b.y }), end];
    }
  }
  if (shape === 'arc') {
    const start = { x: a.x - a.r - 3, y: a.y }, bow = Math.min(start.x, end.x) - Math.min(70, 26 + Math.abs(b.y - a.y) * 0.12);
    return cubic(start, { x: bow, y: a.y }, { x: bow, y: b.y }, end);
  }
  // Also where a fact ends up after being dragged: the near sides face each other.
  const side = b.x >= a.x ? 1 : -1;
  const into = { x: b.x - side * (b.r + 3), y: b.y };
  const angle = Math.max(-1.15, Math.min(1.15, Math.atan2(b.y - a.y, Math.abs(b.x - a.x)) * 0.85));
  const out = { x: a.x + side * Math.cos(angle) * (a.r + 1), y: a.y + Math.sin(angle) * (a.r + 1) };
  const reach = Math.max(24, Math.abs(into.x - out.x));
  return cubic(out, { x: out.x + side * Math.cos(angle) * reach * 0.4, y: out.y + Math.sin(angle) * reach * 0.4 }, { x: into.x - side * reach * 0.55, y: into.y }, into);
}

const f = (v) => Math.round(v * 10) / 10;

/** Filled outline of a line, `w0` thick at its start thinning to `w1`, like a vessel. */
export function taperPath(points, w0, w1) {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const total = at[at.length - 1] || 1, left = [], right = [];
  points.forEach((p, i) => {
    const q = points[Math.max(0, i - 1)], r = points[Math.min(points.length - 1, i + 1)];
    const l = Math.hypot(r.x - q.x, r.y - q.y) || 1, nx = -(r.y - q.y) / l, ny = (r.x - q.x) / l;
    const w = (w1 + (w0 - w1) * (1 - at[i] / total) ** 1.5) / 2;
    left.push(`${f(p.x + nx * w)} ${f(p.y + ny * w)}`);
    right.push(`${f(p.x - nx * w)} ${f(p.y - ny * w)}`);
  });
  return `M ${left.join(' L ')} L ${right.reverse().join(' L ')} Z`;
}

/** A small arrowhead on the end of a line. */
export function headPath(points) {
  const tip = points[points.length - 1], from = points[Math.max(0, points.length - 3)];
  const l = Math.hypot(tip.x - from.x, tip.y - from.y) || 1, ux = (tip.x - from.x) / l, uy = (tip.y - from.y) / l;
  const at = (back, side) => `${f(tip.x - ux * back - uy * side)} ${f(tip.y - uy * back + ux * side)}`;
  return `M ${at(-1, 0)} L ${at(8, -4.8)} L ${at(6.5, 0)} L ${at(8, 4.8)} Z`;
}
