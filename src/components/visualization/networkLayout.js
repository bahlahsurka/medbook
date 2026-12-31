// components/visualization/networkLayout.js
//
// Knowledge Network layout, made for reading: the main topic is the hub and
// every fact sits in ONE column, top to bottom, text always to the right of
// its disc. A fact that hangs off another fact comes straight after it,
// indented. With room the hub stands to the left and its links fan out;
// on a narrow frame it sits on top with one stem running down the side.
// Pure and deterministic, and no text can overlap by construction.

const HUB_GAP = 132;     // hub to the column, for the links to fan out in
const INDENT = 46;       // per step away from the main topic
const TEXT_GAP = 12;     // disc to its text
const ROW_GAP = 18;
const GROUP_GAP = 30;    // between facts of different kinds
const NARROW = 640;      // below this the hub goes on top
const MAX_TEXT = 420, MIN_TEXT = 170;

/** Breadth-first tree from `centre`: each node's parent and depth. Nodes it can't reach start their own (parent null). */
export function treeFrom(centre, nodes, edges) {
  const adj = new Map(nodes.map(n => [n.id, []]));
  edges.forEach(e => { adj.get(e.source).push(e.target); adj.get(e.target).push(e.source); });
  const parent = new Map(), depth = new Map();
  const byLinks = nodes.map(n => n.id).sort((a, b) => adj.get(b).length - adj.get(a).length);
  for (const s of centre === null ? byLinks : [centre, ...byLinks]) {
    if (depth.has(s)) continue;
    depth.set(s, s === centre ? 0 : 1);
    parent.set(s, null);
    const queue = [s];
    while (queue.length) {
      const id = queue.shift();
      for (const next of adj.get(id)) if (!depth.has(next)) { depth.set(next, depth.get(id) + 1); parent.set(next, id); queue.push(next); }
    }
  }
  return { parent, depth };
}

/**
 * Reading order: facts beside the main topic grouped by kind (kinds in the
 * order they first appear), each followed by the facts that hang off it;
 * then anything not linked to the main topic.
 */
export function readingOrder(nodes, { parent, depth }, centre, kindOf) {
  const kids = new Map(nodes.map(n => [n.id, []]));
  const loose = [];
  nodes.forEach(n => { if (n.id === centre) return; const p = parent.get(n.id); (p === null ? loose : kids.get(p)).push(n.id); });
  const grouped = (ids) => {
    const seen = [...new Set(ids.map(kindOf))];
    return [...ids].sort((a, b) => seen.indexOf(kindOf(a)) - seen.indexOf(kindOf(b)));
  };
  const out = [];
  const visit = (id) => { out.push({ id, depth: depth.get(id) }); kids.get(id).forEach(visit); };
  if (centre !== null) grouped(kids.get(centre)).forEach(visit);
  loose.forEach(visit);
  return out;
}

/**
 * @param {{ hub:{r:number}|null, rows:Array<{id, depth, r, group:string, measure:(maxWidth)=>{w,h}}>, width:number, height:number }} p
 * @returns {{ narrow:boolean, hub:{x,y}|null, rows:Map<string,{x,y,text:{w,h}}> }} disc centres; text starts TEXT_GAP right of the disc
 */
export function layoutNetwork({ hub, rows, width, height }) {
  const narrow = width < NARROW;
  const firstR = rows.length ? Math.max(...rows.map(r => r.r)) : 0;
  const left = !hub ? firstR : narrow ? hub.r * 0.45 + 34 + firstR : hub.r * 2 + HUB_GAP + firstR;
  const top = hub && narrow ? hub.r * 2 + 34 : 0;
  const out = new Map();
  let y = top, last = null;
  for (const row of rows) {
    const step = Math.min(row.depth - 1, 3) * (narrow ? 34 : INDENT);
    const x = left + step;
    const text = row.measure(Math.max(MIN_TEXT, Math.min(MAX_TEXT, Math.floor(width - x - row.r - TEXT_GAP))));
    const tall = Math.max(text.h, row.r * 2);
    if (last) y += row.depth === 1 && row.group !== last.group ? GROUP_GAP : ROW_GAP;
    out.set(row.id, { x, y: y + tall / 2, text });
    y += tall;
    last = row.depth === 1 ? row : { ...last };
  }
  // The hub stands level with the middle of the column, or of the first
  // screenful when the column runs on below.
  const at = !hub ? null : narrow ? { x: hub.r, y: hub.r } : { x: hub.r, y: Math.max(hub.r, Math.min(y, height) / 2) };
  return { narrow, hub: at, rows: out };
}

export const textLeft = (r) => r + TEXT_GAP;
