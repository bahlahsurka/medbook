import { SWIPE, inOpenZone, classifyMove, dragProgress, settlesOpen, isExcludedTarget } from '../lib/sidebarSwipe';

describe('open zone stays clear of the system back gesture', () => {
  test('only 16–60px from the left edge', () => {
    expect(inOpenZone(0)).toBe(false);
    expect(inOpenZone(8)).toBe(false);
    expect(inOpenZone(16)).toBe(true);
    expect(inOpenZone(40)).toBe(true);
    expect(inOpenZone(60)).toBe(true);
    expect(inOpenZone(61)).toBe(false);
  });
});

describe('classifyMove', () => {
  test('undecided until it has moved a little', () => {
    expect(classifyMove(4, 3, 50)).toBeNull();
  });
  test('clearly horizontal → horizontal', () => {
    expect(classifyMove(30, 5, 80)).toBe('horizontal');
  });
  test('diagonal or vertical → not ours (scrolling wins)', () => {
    expect(classifyMove(20, 15, 80)).toBe('vertical');
    expect(classifyMove(3, 40, 80)).toBe('vertical');
  });
  test('a long still press before moving is a selection, not a swipe', () => {
    expect(classifyMove(40, 2, SWIPE.holdMs + 1)).toBe('vertical');
  });
});

describe('drag and release', () => {
  test('progress follows the finger', () => {
    expect(dragProgress('open', 150, 300)).toBeCloseTo(0.5);
    expect(dragProgress('open', 999, 300)).toBe(1);
    expect(dragProgress('close', -150, 300)).toBeCloseTo(0.5);
    expect(dragProgress('close', 50, 300)).toBe(1);
  });
  test('opening needs at least 50px, then a third of the way or a flick', () => {
    expect(settlesOpen('open', 40, 300, 2)).toBe(false);
    expect(settlesOpen('open', 120, 300, 0)).toBe(true);
    expect(settlesOpen('open', 60, 300, 0)).toBe(false);
    expect(settlesOpen('open', 60, 300, 0.8)).toBe(true);
  });
  test('closing mirrors it', () => {
    expect(settlesOpen('close', -30, 300, -2)).toBe(true);   // too short: stays open
    expect(settlesOpen('close', -150, 300, 0)).toBe(false);  // far enough: closes
    expect(settlesOpen('close', -60, 300, -0.8)).toBe(false); // flick: closes
    expect(settlesOpen('close', -60, 300, 0)).toBe(true);
  });
});

describe('never starts on things that need the touch', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  const mount = (html) => { document.body.innerHTML = html; return document.getElementById('t'); };
  test('form fields, selectable text, diagram canvas', () => {
    expect(isExcludedTarget(mount('<input id="t">'))).toBe(true);
    expect(isExcludedTarget(mount('<div class="mb-study-scope"><span id="t">note</span></div>'))).toBe(true);
    expect(isExcludedTarget(mount('<div data-selectable="true"><b id="t">x</b></div>'))).toBe(true);
    expect(isExcludedTarget(mount('<div class="react-flow"><div id="t"></div></div>'))).toBe(true);
  });
  test('the padding of a card holding selectable text', () => {
    expect(isExcludedTarget(mount('<div class="mb-detail-card" id="t"><div class="mb-study-scope">note</div></div>'))).toBe(true);
  });
  test('anything floating on top (modals, lightboxes)', () => {
    expect(isExcludedTarget(mount('<div style="position:fixed"><img id="t"></div>'))).toBe(true);
  });
  test('while a study session card is up', () => {
    expect(isExcludedTarget(mount('<div id="mb-study-toolbar-slot"><span></span></div><p id="t">x</p>'))).toBe(true);
  });
  test('ordinary page content is fine', () => {
    expect(isExcludedTarget(mount('<main><div><p id="t">Dashboard</p></div></main>'))).toBe(false);
  });
});
