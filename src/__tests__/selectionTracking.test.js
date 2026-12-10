import { trackTextSelection, LIVE_SELECTION_HIGHLIGHT, SETTLE_MS } from '../lib/selectionTracking';

// The iPhone bug this covers: a long-press / native handle drag hands the
// touch to iOS, which ends it with `touchcancel` (or nothing) instead of
// `touchend`. The old loops only listened for touchend, so they thought a
// finger was still down. They never put the highlight toolbar back, even
// though selecting kept working ("works invisibly").

const RECT = { top: 100, bottom: 120, left: 10, right: 90, width: 80, height: 20 };

function setup({ mirror = false } = {}) {
  let current = null; // what read() returns
  const calls = { range: [], rect: [], clear: 0 };
  const tracker = trackTextSelection({
    read: () => current,
    onRange: (s) => calls.range.push(s),
    onRect: (r) => calls.rect.push(r),
    onClear: () => { calls.clear += 1; },
    mirror,
  });
  const select = (sel) => { current = sel; document.dispatchEvent(new Event('selectionchange')); };
  return { tracker, calls, select };
}

const touch = (type, remaining = 0) => {
  const e = new Event(type, { bubbles: true });
  Object.defineProperty(e, 'touches', { value: Array.from({ length: remaining }) });
  document.dispatchEvent(e);
};
const mouse = (type) => document.dispatchEvent(new MouseEvent(type, { bubbles: true }));
const fakeRange = () => ({ cloneRange() { return this; } });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('a selection made with no pointer down positions the toolbar right away', () => {
  const { tracker, calls, select } = setup();
  select({ start: 0, end: 5, rect: RECT });
  expect(calls.range).toHaveLength(1);
  expect(calls.rect).toEqual([RECT]);
  tracker.stop();
});

test('touchcancel ends the touch, so the toolbar comes back', () => {
  const { tracker, calls, select } = setup();
  touch('touchstart');
  select({ start: 0, end: 5, rect: RECT });
  expect(calls.range).toHaveLength(1);   // selection is always known...
  expect(calls.rect).toHaveLength(0);    // ...but the toolbar waits for the finger
  touch('touchcancel');
  expect(calls.rect).toEqual([RECT]);
  tracker.stop();
});

test('a touch iOS never ends still shows the toolbar once the selection settles', () => {
  const { tracker, calls, select } = setup();
  touch('touchstart');
  select({ start: 0, end: 5, rect: RECT });
  jest.advanceTimersByTime(SETTLE_MS - 50);
  const RECT2 = { ...RECT, right: 120, width: 110 };
  select({ start: 0, end: 9, rect: RECT2 }); // still dragging: timer restarts
  jest.advanceTimersByTime(SETTLE_MS - 50);
  expect(calls.rect).toHaveLength(0);
  jest.advanceTimersByTime(100);
  expect(calls.rect).toEqual([RECT2]);
  // And it's no longer stuck "down": later changes reposition immediately.
  const RECT3 = { ...RECT, right: 150, width: 140 };
  select({ start: 0, end: 12, rect: RECT3 });
  expect(calls.rect[calls.rect.length - 1]).toEqual(RECT3);
  tracker.stop();
});

test('lifting one finger while another is still down does not end the touch', () => {
  const { tracker, calls, select } = setup();
  touch('touchstart');
  select({ start: 0, end: 5, rect: RECT });
  touch('touchend', 1);
  expect(calls.rect).toHaveLength(0);
  touch('touchend', 0);
  expect(calls.rect).toEqual([RECT]);
  tracker.stop();
});

test('a desktop mouse drag is unchanged: no toolbar until mouseup, however long it takes', () => {
  const { tracker, calls, select } = setup();
  mouse('mousedown');
  select({ start: 0, end: 5, rect: RECT });
  jest.advanceTimersByTime(SETTLE_MS * 4);
  expect(calls.rect).toHaveLength(0);
  mouse('mouseup');
  expect(calls.rect).toEqual([RECT]);
  tracker.stop();
});

test('losing the selection clears the toolbar state', () => {
  const { tracker, calls, select } = setup();
  select({ start: 0, end: 5, rect: RECT });
  select(null);
  expect(calls.clear).toBe(1);
  tracker.stop();
});

test('stop() removes every listener', () => {
  const { tracker, calls, select } = setup();
  tracker.stop();
  select({ start: 0, end: 5, rect: RECT });
  touch('touchcancel');
  expect(calls.range).toHaveLength(0);
  expect(calls.rect).toHaveLength(0);
});

describe('live-selection mirror (iPhone/iPad)', () => {
  let registry;
  beforeEach(() => {
    registry = new Map();
    global.CSS = { highlights: registry };
    global.Highlight = class { constructor(r) { this.range = r; } };
  });
  afterEach(() => { delete global.CSS; delete global.Highlight; });

  test('paints the selection, follows it, and removes it when it goes away', () => {
    const { tracker, select } = setup({ mirror: true });
    const r1 = fakeRange();
    select({ start: 0, end: 5, rect: RECT, range: r1 });
    expect(registry.get(LIVE_SELECTION_HIGHLIGHT).range).toBe(r1);
    const r2 = fakeRange();
    select({ start: 0, end: 9, rect: RECT, range: r2 });
    expect(registry.get(LIVE_SELECTION_HIGHLIGHT).range).toBe(r2);
    select(null);
    expect(registry.has(LIVE_SELECTION_HIGHLIGHT)).toBe(false);
    tracker.stop();
  });

  test('is removed when the screen stops tracking', () => {
    const { tracker, select } = setup({ mirror: true });
    select({ start: 0, end: 5, rect: RECT, range: fakeRange() });
    tracker.stop();
    expect(registry.has(LIVE_SELECTION_HIGHLIGHT)).toBe(false);
  });

  test('stays off when mirroring is off (every non-Apple-touch device)', () => {
    const { tracker, select } = setup({ mirror: false });
    select({ start: 0, end: 5, rect: RECT, range: fakeRange() });
    expect(registry.size).toBe(0);
    tracker.stop();
  });
});

describe('live-selection tint is cleared visibly (it used to linger after cancelling)', () => {
  let registry;
  beforeEach(() => {
    registry = new Map();
    global.CSS = { highlights: registry };
    global.Highlight = class { constructor(r) { this.range = r; } };
  });
  afterEach(() => { delete global.CSS; delete global.Highlight; });
  const rangeIn = (el) => ({ commonAncestorContainer: el, cloneRange() { return this; } });

  test('clearing forces the painted text to repaint, then restores it', () => {
    const notes = document.createElement('div'); document.body.appendChild(notes);
    const { tracker, select } = setup({ mirror: true });
    select({ start: 0, end: 5, rect: RECT, range: rangeIn(notes) });
    select(null);
    expect(registry.has(LIVE_SELECTION_HIGHLIGHT)).toBe(false);
    expect(notes.style.opacity).toBe('0.999');      // nudged to repaint
    jest.advanceTimersByTime(50);
    expect(notes.style.opacity).toBe('');           // and put back
    tracker.stop(); notes.remove();
  });

  test('a new touch or click outside the toolbar drops the tint at once', () => {
    const notes = document.createElement('div'); document.body.appendChild(notes);
    const { tracker, select } = setup({ mirror: true });
    select({ start: 0, end: 5, rect: RECT, range: rangeIn(notes) });
    notes.dispatchEvent(new Event('touchstart', { bubbles: true }));
    expect(registry.has(LIVE_SELECTION_HIGHLIGHT)).toBe(false);
    select({ start: 0, end: 5, rect: RECT, range: rangeIn(notes) }); // still selected → back
    expect(registry.has(LIVE_SELECTION_HIGHLIGHT)).toBe(true);
    notes.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(registry.has(LIVE_SELECTION_HIGHLIGHT)).toBe(false);
    tracker.stop(); notes.remove();
  });

  test('using the highlight toolbar keeps the tint (the selection is still being acted on)', () => {
    const notes = document.createElement('div');
    const bar = document.createElement('div'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Highlight selection');
    const btn = document.createElement('button'); bar.appendChild(btn);
    document.body.append(notes, bar);
    const { tracker, select } = setup({ mirror: true });
    select({ start: 0, end: 5, rect: RECT, range: rangeIn(notes) });
    btn.dispatchEvent(new Event('touchstart', { bubbles: true }));
    expect(registry.has(LIVE_SELECTION_HIGHLIGHT)).toBe(true);
    tracker.stop(); notes.remove(); bar.remove();
  });
});

test('two clears in one frame never leave the text at the nudge opacity', () => {
  const registry = new Map();
  global.CSS = { highlights: registry };
  global.Highlight = class { constructor(r) { this.range = r; } };
  const notes = document.createElement('div'); document.body.appendChild(notes);
  const rangeIn = (el) => ({ commonAncestorContainer: el, cloneRange() { return this; } });
  const { tracker, select } = setup({ mirror: true });
  select({ start: 0, end: 5, rect: RECT, range: rangeIn(notes) });
  select(null);                                                     // nudge #1
  select({ start: 0, end: 5, rect: RECT, range: rangeIn(notes) });
  notes.dispatchEvent(new Event('touchstart', { bubbles: true }));  // clear again, same frame
  jest.advanceTimersByTime(50);
  expect(notes.style.opacity).toBe('');
  tracker.stop(); notes.remove(); delete global.CSS; delete global.Highlight;
});
