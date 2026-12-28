import { placeCard, obstaclesFor, WEIGHT } from '../components/visualization/cardPlacement';

const area = { x0: 10, y0: 10, x1: 740, y1: 480 };
const card = { w: 340, h: 140 };
const hits = (at, o) => at.left < o.x + o.w && at.left + card.w > o.x && at.top < o.y + o.h && at.top + card.h > o.y;

test('uses free space next to the tapped node, covering nothing', () => {
  const node = { x: 460, y: 340, w: 130, h: 30, weight: WEIGHT.selected };
  const others = [{ x: 100, y: 180, w: 110, h: 40, weight: WEIGHT.faded }, { x: 240, y: 180, w: 130, h: 40, weight: WEIGHT.faded },
    { x: 440, y: 60, w: 160, h: 70, weight: WEIGHT.faded }, { x: 455, y: 230, w: 135, h: 28, weight: WEIGHT.near }];
  const at = placeCard({ card, area, anchor: node, obstacles: [node, ...others] });
  expect(at.covered).toBe(0);
  [node, ...others].forEach(o => expect(hits(at, o)).toBe(false));
});

test('with no free spot, only faded nodes are covered', () => {
  const node = { x: 300, y: 200, w: 130, h: 30, weight: WEIGHT.selected };
  const near = { x: 300, y: 330, w: 130, h: 30, weight: WEIGHT.near };
  const faded = [];
  for (let x = 10; x < 740; x += 110) for (let y = 10; y < 480; y += 60) {
    if (Math.abs(x - 330) > 160) faded.push({ x, y, w: 90, h: 36, weight: WEIGHT.faded });
  }
  const at = placeCard({ card: { w: 260, h: 140 }, area, anchor: node, obstacles: [node, near, ...faded] });
  const c = { ...at }; const over = (o) => c.left < o.x + o.w && c.left + 260 > o.x && c.top < o.y + o.h && c.top + 140 > o.y;
  expect(over(node)).toBe(false);
  expect(over(near)).toBe(false);
});

test('a card as big as the canvas still gets a position inside it', () => {
  const node = { x: 20, y: 20, w: 50, h: 20, weight: WEIGHT.selected };
  const at = placeCard({ card: { w: 900, h: 900 }, area, anchor: node, obstacles: [node] });
  expect([at.left, at.top]).toEqual([10, 10]);
});

test('obstacles follow the view and include the tapped node\'s labels and lines', () => {
  const nodes = [{ id: 'a', position: { x: 10, y: 20 }, data: { width: 100, height: 40 } },
    { id: 'b', position: { x: 10, y: 200 }, data: { width: 100, height: 40, dimmed: true } }];
  const edges = [{ data: { showLabel: true, labelBox: { x: 40, y: 100, width: 60, height: 20 }, points: [{ x: 60, y: 60 }, { x: 60, y: 200 }] } }];
  const o = obstaclesFor(nodes, edges, 'a', { x: 5, y: 6, zoom: 2 });
  expect(o[0]).toEqual({ x: 25, y: 46, w: 200, h: 80, weight: WEIGHT.selected });
  expect(o[1].weight).toBe(WEIGHT.faded);
  expect(o).toHaveLength(4);
});
