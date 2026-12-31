// components/visualization/mindMapLayout.js
//
// Mind Map layout, made for reading: the central topic on top, and its
// branches under it in columns like a page of notes, read down one column
// and then the next. Each branch's facts follow straight under it. A
// column's trunk runs down its left side, clear of all text.
// Pure and deterministic; nothing can overlap by construction.

const TEXT_GAP = 12;     // disc to its text
const TRUNK = 20;        // trunk to the branches' discs
const INDENT = 34;       // branch to its facts
const DEEPER = 24;       // and each level further
const FACT_GAP = 9;
const BRANCH_GAP = 30;
const COLUMN_GAP = 44;
const MIN_COLUMN = 280, MAX_COLUMN = 380, MAX_COLUMNS = 4;
const MIN_TEXT = 140;
const HUB_ROOM = 62;     // central topic to the columns, for the links to spread in

/** Splits heights, in order, into `count` columns with the shortest tallest column. */
function split(heights, count) {
  const at = (from, left) => {
    if (left === 1 || heights.length - from <= 1) return { tall: heights.slice(from).reduce((s, h) => s + h + BRANCH_GAP, 0), cuts: [] };
    let best = null, sum = 0;
    for (let i = from; i <= heights.length - left; i++) {
      sum += heights[i] + BRANCH_GAP;
      if (best && sum >= best.tall) break;
      const rest = at(i + 1, left - 1), tall = Math.max(sum, rest.tall);
      if (!best || tall < best.tall) best = { tall, cuts: [i + 1, ...rest.cuts] };
    }
    return best;
  };
  return at(0, count);
}

/**
 * @param {{ hubR:number, branches:Array<Array<{id:string, depth:number}>>, width:number, height:number,
 *           radiusOf:(id)=>number, measure:(id, maxWidth:number)=>{w,h,top} }} p
 *   branches: each branch and everything under it, in reading order (depth 1 = the branch)
 * @returns {{ hub:{x,y}, rows:Map<string,{x,y,text}>, trunks:Map<string,{x,y}>, columns:number }}
 *   disc centres; trunks: by branch id, the top of the trunk it hangs from
 */
export function layoutMindMap({ hubR, branches, width, height, radiusOf, measure }) {
  const headR = Math.max(0, ...branches.map(b => radiusOf(b[0].id)));
  const top = hubR * 2 + HUB_ROOM;
  const place = (columns) => {
    const inset = columns === 1 ? hubR * 0.45 : 0; // one column hangs from the topic itself
    const col = columns === 1 ? Math.min(MAX_COLUMN + 60, width - inset) : Math.min(MAX_COLUMN, (width - COLUMN_GAP * (columns - 1)) / columns);
    const blocks = branches.map(rows => {
      const out = [];
      let y = 0;
      rows.forEach(({ id, depth }, i) => {
        const r = radiusOf(id), x = TRUNK + headR + (depth > 1 ? INDENT + (depth - 2) * DEEPER : 0);
        const text = measure(id, Math.floor(Math.max(MIN_TEXT, col - x - r - TEXT_GAP)));
        const up = Math.max(r, -text.top);
        if (i) y += FACT_GAP + (i === 1 ? 3 : 0);
        out.push({ id, x, y: y + up, text });
        y += up + Math.max(r, text.top + text.h);
      });
      return { rows: out, h: y };
    });
    return { columns, inset, col, blocks, ...split(blocks.map(b => b.h), columns) };
  };
  // As few columns as show it all at once; the most that fit when none do.
  // Facts many levels deep need the whole width.
  const deep = branches.some(b => b.some(row => row.depth > 4));
  const most = deep ? 1 : Math.max(1, Math.min(MAX_COLUMNS, branches.length, Math.floor((width + COLUMN_GAP) / (MIN_COLUMN + COLUMN_GAP))));
  let page = place(1);
  for (let c = 2; c <= most && top + page.tall - BRANCH_GAP > height; c++) page = place(c);

  const wide = page.col * page.columns + COLUMN_GAP * (page.columns - 1);
  const rows = new Map(), trunks = new Map();
  let column = 0, y = top;
  page.blocks.forEach((b, i) => {
    if (page.cuts.includes(i)) { column++; y = top; }
    const x = column * (page.col + COLUMN_GAP) + page.inset;
    trunks.set(b.rows[0].id, { x, y: top - 8 });
    b.rows.forEach(({ id, ...r }) => rows.set(id, { ...r, x: r.x + x, y: r.y + y }));
    y += b.h + BRANCH_GAP;
  });
  return { hub: { x: page.columns === 1 ? hubR : wide / 2, y: hubR }, rows, trunks, columns: page.columns };
}
