import { chooseImageSide, galleryHeight, leftGalleryCols, placementCost, planEntryGallery, rowTarget,
  MOVE_LEFT_GAIN, STAY_LEFT_GAIN } from '../lib/entryLayout';

// Laptop-ish geometry: ~740px wide Review column, ~370px right column.
const base = { chrome: 110, count: 3, leftW: 740, railW: 366, gap: 10 };

test('short Review + busy right column: images move under the Review', () => {
  const r = chooseImageSide({ ...base, notesH: 330, rightH: 1800 });
  expect(r.side).toBe('left');
  expect(r.cols).toBe(leftGalleryCols(740, 10)); // 3 thumbnails per row at this width
  expect(r.cols).toBe(3);
});

test('long Review: images stay on the right, as before', () => {
  expect(chooseImageSide({ ...base, notesH: 2400, rightH: 900 }).side).toBe('right');
});

test('Review at least as long as the right column counts as long, even if left would be marginally shorter', () => {
  // The case found in the visual check: both columns ~2000px.
  expect(chooseImageSide({ ...base, notesH: 1944, rightH: 1867, current: 'right' }).side).toBe('right');
  expect(chooseImageSide({ ...base, notesH: 1944, rightH: 1867, current: 'left' }).side).toBe('right');
});

test('nothing else in the right column: images never leave it empty', () => {
  expect(chooseImageSide({ ...base, notesH: 200, rightH: 0 }).side).toBe('right');
});

test('no images: right (nothing to place)', () => {
  expect(chooseImageSide({ ...base, count: 0, notesH: 200, rightH: 2000 }).side).toBe('right');
});

test('a small gain is not enough to move left, but enough to stay there (no flip-flopping)', () => {
  // One wide (landscape) image, so the right column's copy is shorter than
  // the left gallery's; then pick a Review height where moving left saves
  // more than STAY_LEFT_GAIN but less than MOVE_LEFT_GAIN.
  const one = { ...base, count: 1, singleRatio: 0.3 };
  const railGallery = 366 * 0.3;
  const leftGallery = galleryHeight({ width: 740, count: 1, cols: 3, gap: 10 });
  const rightH = 1000;
  const gainAt = (notesH) => placementCost(notesH, rightH + base.chrome + railGallery)
    - placementCost(notesH + base.chrome + leftGallery, rightH);
  let notesH = null;
  for (let n = 400; n < rightH; n += 0.5) {
    const g = gainAt(n);
    if (g > STAY_LEFT_GAIN + 1 && g < MOVE_LEFT_GAIN - 1) { notesH = n; break; }
  }
  expect(notesH).not.toBeNull();
  expect(chooseImageSide({ ...one, notesH, rightH, current: 'right' }).side).toBe('right');
  expect(chooseImageSide({ ...one, notesH, rightH, current: 'left' }).side).toBe('left');
});

test('a short Review is not left above a tall empty gap just to save a little page height', () => {
  // The visual-check case: 3 images, short Review. Under the Review the
  // gallery is taller (wider rows), so the page is ~equal either way, but
  // on the right the Review column would end ~660px early.
  const real = { chrome: 94, count: 3, leftW: 686, railW: 337, gap: 12, notesH: 334, rightH: 644 };
  const heightAt = (w) => planEntryGallery([{ w: 600, h: 800 }, { w: 800, h: 560 }, { w: 1200, h: 400 }], w, 480).height;
  expect(chooseImageSide({ ...real, heightAt }).side).toBe('left');
});

test('collapsing Flashcards (shorter right column) can send the images back to the right', () => {
  expect(chooseImageSide({ ...base, notesH: 330, rightH: 1800, current: 'left' }).side).toBe('left');
  // e.g. Key Points not generated yet and Flashcards collapsed:
  expect(chooseImageSide({ ...base, notesH: 330, rightH: 150, current: 'left' }).side).toBe('right');
});

test('gallery geometry', () => {
  expect(leftGalleryCols(300, 10)).toBe(2);            // never fewer than 2 columns
  expect(galleryHeight({ width: 370, count: 3, cols: 2, gap: 10 })).toBeCloseTo(2 * 180 * 0.75 + 10);
  expect(galleryHeight({ width: 370, count: 0, cols: 2, gap: 10 })).toBe(0);
});

describe('planEntryGallery (justified rows, every image complete)', () => {
  const sizes = (g) => g.rows.map(r => r.items.map(it => `${it.width}x${it.height}`).join(' '));

  test('a lone wide image fills the column at its own aspect ratio', () => {
    const g = planEntryGallery([{ w: 1400, h: 330 }], 686, 480);
    expect(g.rows).toHaveLength(1);
    const [it] = g.rows[0].items;
    expect(it.width).toBe(686);
    expect(it.height).toBe(Math.floor(686 * 330 / 1400));
    expect(g.height).toBe(it.height);
  });

  test('never drawn above its real size', () => {
    const g = planEntryGallery([{ w: 320, h: 220 }], 686, 480);
    expect(sizes(g)).toEqual(['320x220']);
  });

  test('a lone tall image is capped at maxH, keeping its shape', () => {
    const [it] = planEntryGallery([{ w: 600, h: 1600 }], 686, 480).rows[0].items;
    expect(it.height).toBe(480);
    expect(it.width).toBe(180);
  });

  test('images share a row height and a full row fills the width', () => {
    const g = planEntryGallery([{ w: 600, h: 800 }, { w: 800, h: 560 }, { w: 1200, h: 400 }], 686, 480, 12);
    expect(g.rows.map(r => r.items.map(it => it.index))).toEqual([[0, 1], [2]]);
    const [a, b] = g.rows[0].items;
    expect(a.height).toBe(b.height);
    expect(a.width + b.width + 12).toBeGreaterThan(686 - 3);   // fills (floor rounding only)
    expect(a.width + b.width + 12).toBeLessThanOrEqual(686);
    // aspect ratios kept
    expect(a.width / a.height).toBeCloseTo(600 / 800, 1);
    expect(b.width / b.height).toBeCloseTo(800 / 560, 1);
    // the last row is not stretched far past the target height
    expect(g.rows[1].items[0].height).toBeLessThanOrEqual(Math.round(rowTarget(686) * 1.3));
    expect(g.height).toBe(a.height + g.rows[1].items[0].height + 12);
  });

  test('no row is ever wider than the column', () => {
    const many = [[800, 560], [600, 800], [700, 700], [1200, 400], [500, 900], [900, 600], [1600, 300]].map(([w, h]) => ({ w, h }));
    for (const width of [337, 480, 686, 900]) {
      for (const r of planEntryGallery(many, width, 480, 12).rows) {
        const used = r.items.reduce((t, it) => t + it.width, 0) + (r.items.length - 1) * 12;
        expect(used).toBeLessThanOrEqual(width);
      }
    }
  });

  test('unknown sizes are planned as a 4:3 photo, not as a 4px image', () => {
    const g = planEntryGallery([null], 400, 480);
    expect(g.rows[0].items[0].width).toBe(400);
    expect(g.rows[0].items[0].height).toBe(300);
  });

  test('empty / zero width', () => {
    expect(planEntryGallery([], 400, 480)).toEqual({ rows: [], height: 0 });
    expect(planEntryGallery([{ w: 10, h: 10 }], 0, 480)).toEqual({ rows: [], height: 0 });
  });
});
