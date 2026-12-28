import { findSideWidth, LONGER_BY } from '../lib/columnBalance';

// Text columns: height = amount of text / width.
const columns = (note, side, total) => (w) => side / w - note / (total - w);

describe('findSideWidth', () => {
  test('keeps the normal width when Key Points are the shorter column', () => {
    expect(findSideWidth({ base: 320, max: 570, diffAt: columns(800000, 100000, 1140) })).toBeNull();
  });

  test('ignores a difference of about a line', () => {
    expect(findSideWidth({ base: 320, max: 570, diffAt: () => LONGER_BY })).toBeNull();
  });

  test('widens just enough for both columns to end level', () => {
    const diffAt = columns(500000, 260000, 1140);
    const w = findSideWidth({ base: 320, max: 570, diffAt });
    expect(w).toBeGreaterThan(320);
    expect(w).toBeLessThan(570);
    expect(Math.abs(diffAt(w))).toBeLessThan(15);
  });

  test('stops at equal widths when Key Points are far longer', () => {
    expect(findSideWidth({ base: 320, max: 570, diffAt: columns(50000, 600000, 1140) })).toBe(570);
  });

  test('does nothing when the column is already as wide as the note', () => {
    expect(findSideWidth({ base: 480, max: 480, diffAt: () => 500 })).toBeNull();
  });
});
