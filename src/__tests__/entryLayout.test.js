import { chooseImageSide, galleryHeight, leftGalleryCols, MOVE_LEFT_GAIN } from '../lib/entryLayout';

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
  // pageIfRight = rightH + chrome + railGallery; pageIfLeft = notesH + chrome + leftGallery
  const notesH = rightH + railGallery - leftGallery - (MOVE_LEFT_GAIN - 20);
  expect(notesH).toBeLessThan(rightH);
  expect(chooseImageSide({ ...one, notesH, rightH, current: 'right' }).side).toBe('right');
  expect(chooseImageSide({ ...one, notesH, rightH, current: 'left' }).side).toBe('left');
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
