// components/visualization/cardPlacement.js
//
// Where the detail card goes when a node is tapped (pure, no DOM): the spot
// in the canvas that covers the least of the diagram, then the one nearest
// the tapped node. The tapped node, its neighbours and their labels weigh far
// more than faded parts, so if nothing is free only faded parts get covered.

const GAP = 8;    // clear space kept around whatever the card avoids
const STEP = 12;  // spacing of the positions tried

export const WEIGHT = { selected: 400, near: 40, faded: 1 };

function steps(from, to) {
  if (to <= from) return [from];
  const out = [];
  for (let v = from; v < to; v += STEP) out.push(v);
  out.push(to);
  return out;
}

/**
 * All values are canvas pixels.
 * @param {{ card:{w,h}, area:{x0,y0,x1,y1}, anchor:{x,y,w,h},
 *           obstacles:Array<{x,y,w,h,weight}> }} p
 * @returns {{ left:number, top:number, covered:number }} covered = 0 when nothing is hidden
 */
export function placeCard({ card, area, anchor, obstacles }) {
  let best = null;
  for (const top of steps(area.y0, area.y1 - card.h)) {
    for (const left of steps(area.x0, area.x1 - card.w)) {
      let covered = 0;
      for (const o of obstacles) {
        const w = Math.min(left + card.w, o.x + o.w + GAP) - Math.max(left, o.x - GAP);
        const h = Math.min(top + card.h, o.y + o.h + GAP) - Math.max(top, o.y - GAP);
        if (w > 0 && h > 0) covered += w * h * o.weight;
      }
      const dx = Math.max(anchor.x - (left + card.w), left - (anchor.x + anchor.w), 0);
      const dy = Math.max(anchor.y - (top + card.h), top - (anchor.y + anchor.h), 0);
      const score = covered + Math.hypot(dx, dy);
      if (!best || score < best.score) best = { left, top, covered, score };
    }
  }
  return { left: best.left, top: best.top, covered: best.covered };
}

/** What the card should avoid, in canvas pixels: nodes, visible labels and the tapped node's own lines. */
export function obstaclesFor(flowNodes, flowEdges, selectedId, vp) {
  const rect = (x, y, w, h, weight) => ({ x: x * vp.zoom + vp.x, y: y * vp.zoom + vp.y, w: w * vp.zoom, h: h * vp.zoom, weight });
  const out = flowNodes.map(n => rect(n.position.x, n.position.y, n.data?.width || 150, n.data?.height || 40,
    n.id === selectedId ? WEIGHT.selected : n.data?.dimmed ? WEIGHT.faded : WEIGHT.near));
  for (const e of flowEdges) {
    const faded = !!e.data?.dimmed;
    const lb = e.data?.labelBox;
    if (lb && e.data?.showLabel !== false) out.push(rect(lb.x, lb.y, lb.width, lb.height, faded ? WEIGHT.faded : WEIGHT.near));
    if (faded) continue;
    const pts = e.data?.points || [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      out.push(rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x) + 1, Math.abs(a.y - b.y) + 1, WEIGHT.near));
    }
  }
  return out;
}

/** The part of the canvas on screen (not under the app's bars): {top,bottom} in canvas pixels. */
export function visibleBand(el, atX) {
  const r = el.getBoundingClientRect();
  const all = { top: 0, bottom: r.height };
  if (typeof document.elementFromPoint !== 'function') return all;
  let top = null, bottom = null;
  for (let y = 4; y < r.height; y += 8) {
    const hit = document.elementFromPoint(r.left + atX, r.top + y);
    if (hit && el.contains(hit)) { if (top === null) top = y - 4; bottom = y + 4; }
  }
  return top === null ? all : { top, bottom: Math.min(bottom, r.height) };
}
