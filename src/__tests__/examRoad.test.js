// My Profile's numbers, against answers worked out by hand (the working is in
// the comments), and what each exam's test list may contain.
import { aim, buildPlan, catalogue, dow, iso, missingTests, parse, spaceDays, statusOf, todayDay, weakestFirst } from '../lib/examRoad';

const TODAY = parse('2026-12-25'); // a Friday
const summary = (over) => ({ today: iso(TODAY), start: '2026-11-25', settings: null, since: '2026-06-01', systems: [], queue: [], done: [], days: {}, pace: { notes: 0, days: 0 }, tests: [], plans: [], off: {}, ...over });
const sys = (name, n, slip = 0, unseen = 0) => ({ name, n, slip, unseen, top: [] });
const notes = (count, i = 0, tag = 'n') => Array.from({ length: count }, (_, k) => [`${tag}${k}`, i]);
const list = (p, from, to) => { const out = []; for (let d = parse(from); d <= parse(to); d++) out.push(p.by[d] ?? 0); return out; };
const total = (p) => Object.values(p.by).reduce((a, b) => a + b, 0);

describe('sample user 1: 60 notes left, 10 days, studies every day', () => {
  // 25, 26, 27 Dec count 1 each; the last seven days count a half each: 3 + 3.5 = 6.5.
  // 60 / 6.5 = 9.2, so 10 a day. Running totals 60 x (1, 2, 3, 3.5 … 6.5) / 6.5, rounded up:
  // 10, 19, 28, 33, 37, 42, 47, 51, 56, 60. The differences are each day's notes.
  const sum = summary({ systems: [sys('A', 60)], queue: notes(60), pace: { notes: 28, days: 6 } });
  const p = buildPlan(sum, parse('2027-01-04'), TODAY);
  test('each day', () => {
    expect(list(p, '2026-12-25', '2027-01-03')).toEqual([10, 9, 9, 5, 4, 5, 5, 4, 5, 4]);
    expect([p.need, total(p), p.quota, p.beforeDay(parse('2026-12-28'))]).toEqual([10, 60, 10, 28]);
  });
  test('finish date: 28 notes in 14 days is 2 a day, so 30 days, the last being 23 January', () => {
    expect(p.pace).toBe(2);
    expect(iso(p.wait)).toBe('2027-01-23');
    expect(p.lost(p.wait)).toBe(40); // 10 of those 30 days fall before the exam: 20 notes done, 40 left
    expect([p.lost(parse('2027-01-03')), p.rate(parse('2027-01-03'))]).toEqual([0, 10]);
  });
});

describe('sample user 2: Sundays off, one extra day off, 4 done today, part done before', () => {
  // 30 Dec to exam 15 Jan is the shape: 21 days, less Sundays 27 Dec, 3 and 10 Jan and 1 Jan off = 17 study days.
  // The last week (8 to 14 Jan) has 6 of them at a half: 11 + 3 = 14. 116 left + 4 done today = 120. 120 / 14 = 8.6, so 9 a day.
  const sum = summary({ systems: [sys('A', 100), sys('B', 50)], settings: { weekdays_off: [6] }, off: { '2027-01-01': true },
    done: [['2026-12-20', 0, 25], ['2026-12-24', 1, 5], ['2026-12-25', 0, 4]], queue: [...notes(70, 0, 'a'), ...notes(46, 1, 'b')], pace: { notes: 70, days: 5 } });
  const exam = parse('2027-01-15');
  const p = buildPlan(sum, exam, TODAY);
  test('totals', () => {
    expect([p.before, p.did, p.left, p.total, p.need, p.quota]).toEqual([30, 4, 120, 150, 9, 9]);
    expect(total(p)).toBe(120);
    expect(list(p, '2026-12-27', '2026-12-27').concat(list(p, '2027-01-01', '2027-01-01'))).toEqual([0, 0]);
    expect(p.nextIds()).toEqual(['a0', 'a1', 'a2', 'a3', 'a4']);
    expect(p.pace).toBe(5);
    expect(iso(p.wait)).toBe('2027-01-17'); // 120 / 5 = 24 days, today included
  });
  test('a note rated on this device counts at once, and today’s number does not move', () => {
    const q = buildPlan(sum, exam, TODAY, new Set(['a0', 'b0']));
    expect([q.did, q.quota, q.left, q.nextIds().length]).toEqual([6, 9, 120, 3]);
    expect(q.doneMix().get('B')).toBe(1);
  });
  test('short on time: 5 today, the other 115 over 13 = 8.8, so 9 a day', () => {
    const q = buildPlan({ ...sum, settings: { ...sum.settings, cap_day: '2026-12-25', cap_notes: 5 } }, exam, TODAY);
    expect([q.quota, q.need, total(q)]).toEqual([5, 9, 120]);
    expect(buildPlan({ ...sum, settings: { cap_day: '2026-12-24', cap_notes: 5 } }, exam, TODAY).quota).not.toBe(5); // yesterday's
  });
  test('doing more than planned pulls the rest down', () => {
    const q = buildPlan({ ...sum, done: [...sum.done.slice(0, 2), ['2026-12-25', 0, 30]], queue: notes(90) }, exam, TODAY);
    expect([q.quota, q.did, total(q), q.need]).toEqual([30, 30, 120, 7]); // 90 / 13 = 6.9
  });
  test('skipping a system leaves its notes out everywhere', () => {
    const q = buildPlan({ ...sum, settings: { skipped: ['B'] } }, exam, TODAY);
    expect([q.total, q.before, q.left]).toEqual([99, 25, 74]);
    expect(q.mix(TODAY).every(([n]) => n === 'A')).toBe(true);
  });
});

describe('sample user 3: 7 notes, 3 days of data, exam tomorrow', () => {
  const sum = summary({ systems: [sys('Ward <b>', 7, 0, 7)], queue: notes(7), pace: { notes: 9, days: 3 } });
  const p = buildPlan(sum, TODAY + 1, TODAY);
  test('everything is today and nothing is predicted', () => {
    expect([p.quota, p.pace, p.wait, p.canCap]).toEqual([7, null, null, false]); // the only day left holds all 7
    expect(p.mix(TODAY)).toEqual([['Ward <b>', 7]]);
  });
});

describe('rules', () => {
  test('1,500 notes are all placed, none twice, days off empty', () => {
    const sum = summary({ systems: [sys('A', 1500)], queue: notes(1500), settings: { weekdays_off: [5, 6] } });
    const p = buildPlan(sum, parse('2027-03-29'), TODAY);
    expect(total(p)).toBe(1500);
    Object.keys(p.by).forEach(d => expect(dow(+d)).toBeLessThan(5));
    expect(p.by[parse('2027-03-24')]).toBeLessThan(p.by[parse('2027-03-10')]);
  });
  test('every day left is a day off', () => {
    const p = buildPlan(summary({ systems: [sys('A', 5)], queue: notes(5), off: { '2026-12-25': true, '2026-12-26': true } }), TODAY + 2, TODAY);
    expect([p.stuck, p.quota]).toEqual([true, 0]);
  });
  test('all notes done', () => {
    const p = buildPlan(summary({ systems: [sys('A', 5)], done: [['2026-12-20', 0, 5]], pace: { notes: 5, days: 6 } }), TODAY + 20, TODAY);
    expect([p.left, p.quota, p.wait]).toEqual([0, 0, null]);
  });
  test('after a low mock the three weakest systems come first, then the usual order', () => {
    const sum = summary({ systems: [sys('Strong', 40), sys('W1', 10, 9), sys('W2', 10, 8), sys('W3', 10, 7)],
      queue: [...notes(40, 0, 's'), ...notes(10, 1, 'x'), ...notes(10, 2, 'y'), ...notes(10, 3, 'z')], settings: { boost_until: '2026-12-28' } });
    const p = buildPlan(sum, parse('2027-01-24'), TODAY);
    expect(p.nextIds()[0]).toBe('x0');
    expect(p.mix(TODAY).map(m => m[0])).not.toContain('Strong');
    expect(new Set([0, 1, 2].flatMap(k => p.mix(TODAY + k).map(m => m[0]))).has('Strong')).toBe(false);
    expect(total(p)).toBe(70);
  });
  test('a skipped day off on a weekly day off is studied', () => {
    const sun = '2026-12-27', base = summary({ systems: [sys('A', 30)], queue: notes(30), settings: { weekdays_off: [6] } });
    expect(buildPlan(base, TODAY + 20, TODAY).by[parse(sun)]).toBeUndefined();
    expect(buildPlan({ ...base, off: { [sun]: false } }, TODAY + 20, TODAY).by[parse(sun)]).toBeGreaterThan(0);
  });
  test('labels', () => {
    expect(['Not started', 'Solid', 'Fading']).toEqual([sys('a', 4, 0, 4), sys('b', 4, 1), sys('c', 4, 2)].map(x => statusOf(x).label));
    expect(weakestFirst([sys('b', 4, 1), sys('c', 4, 2), sys('a', 4, 0, 4)]).map(x => x.name)).toEqual(['a', 'c', 'b']);
  });
  test('a day is the user’s own calendar day', () => {
    expect(iso(todayDay(new Date(2026, 11, 25, 23, 59)))).toBe('2026-12-25');
    expect(iso(todayDay(new Date(2026, 11, 25, 0, 1)))).toBe('2026-12-25');
  });
});

describe('mock tests', () => {
  const names = (exam, kind) => missingTests(exam, [], kind).map(x => x.name);
  test('Step 1: NBME 25 to 34, UWSA 1 to 3, Free 120 last, and no CMS', () => {
    const c = catalogue('step1'), n = names('step1', 'mock');
    expect(c.cms).toBe(false);
    expect(n).toHaveLength(14);
    expect(n.filter(x => x.startsWith('NBME'))).toEqual([25, 26, 27, 28, 29, 30, 31, 32, 33, 34].map(i => `NBME ${i}`));
    expect(n.at(-1)).toBe('Free 120');
  });
  test('Step 2 CK: NBME 9 to 17, UWSA 1 to 3, Free 120 last, and eight CMS subjects of 50', () => {
    const n = names('step2ck', 'mock');
    expect(n.filter(x => x.startsWith('NBME'))).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17].map(i => `NBME ${i}`));
    expect(n.filter(x => x.startsWith('UWSA'))).toHaveLength(3);
    expect(n.at(-1)).toBe('Free 120');
    expect(missingTests('step2ck', [], 'cms').map(x => x.out_of)).toEqual(Array(8).fill(50));
    expect(Object.fromEntries(missingTests('step2ck', [], 'mock').map(x => [x.kind, x.out_of]))).toEqual({ NBME: 200, UWSA: 160, 'Free 120': 120 });
  });
  test('other exams offer nothing of their own', () => {
    ['dental', 'neetpg', 'step3', 'other'].forEach(e => expect(names(e, 'mock')).toEqual([]));
  });
  test('target shares and spacing', () => {
    expect([aim(200, 0.75), aim(160, 0.75), aim(120, 0.75)]).toEqual([150, 120, 90]);
    const exam = parse('2027-03-29'), days = spaceDays(13, { today: TODAY, exam, off: d => dow(d) === 6, taken: new Set([TODAY + 1]) });
    expect(new Set(days).size).toBe(13);
    expect(days.every((d, i) => dow(d) !== 6 && d > TODAY + 1 && d <= exam - 7 && (!i || d > days[i - 1]))).toBe(true);
    expect(spaceDays(13, { today: TODAY, exam: TODAY + 10, off: () => false, taken: new Set() })).toBe(null);
  });
});

test('a zone name the database does not know falls back to the device clock', () => {
  const { fixedZone } = require('../lib/examRoadStore');
  expect(fixedZone(-330)).toBe('<+05:30>-05:30'); // India
  expect(fixedZone(480)).toBe('<-08:00>+08:00');  // Los Angeles, winter
  expect(fixedZone(0)).toBe('<+00:00>-00:00');
});
