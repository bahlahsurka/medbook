// lib/examRoad.js
//
// The numbers behind My Profile: how the notes that are left spread over the
// days until the exam, and what each exam's mock tests are. Pure functions;
// lib/examRoadStore.js loads and saves.
//
// This only chooses what to show. It never touches a note's due date, rating
// or interval.
//
// A day is a whole number (days since 1970), so no timezone or clock change
// can move one. "Today" comes from the user's own clock.

const DAY = 86400000;
export const dayOf = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY);
export const parse = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return dayOf(y, m, d); };
export const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const todayDay = (now = new Date()) => dayOf(now.getFullYear(), now.getMonth() + 1, now.getDate());
/** 0 = Monday … 6 = Sunday. */
export const dow = (n) => (new Date(n * DAY).getUTCDay() + 6) % 7;
export const fmt = (n, opts) => new Date(n * DAY).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts });
export const short = (n) => fmt(n, { day: 'numeric', month: 'short' });
export const num = (n) => Math.round(n).toLocaleString('en-US');
export const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;

export const LIGHT_DAYS = 7;    // the last week before the exam carries half
export const MIN_PACE_DAYS = 5; // fewer study days than this in two weeks: no prediction

export const DEFAULT_SETTINGS = { started_on: null, weekdays_off: [], skipped: [], target: 0.75, rule_on: true, rule_days: 7,
  boost_until: null, cap_day: null, cap_notes: null };

export const isOff = (d, off, weekdays) => { const v = off[iso(d)]; return v === undefined ? weekdays.includes(dow(d)) : v; };

const bad = (x) => (x.slip + x.unseen) / x.n;
export const weakestFirst = (systems) => [...systems].sort((a, b) => bad(b) - bad(a) || b.n - a.n);

export function statusOf(x) {
  if (x.unseen === x.n) return { key: 'new', label: 'Not started', why: 'No notes reviewed yet' };
  return 1 - bad(x) >= 0.75
    ? { key: 'solid', label: 'Solid', why: 'At least 3 in 4 notes are reviewed, on time and last rated Good or Easy' }
    : { key: 'fading', label: 'Fading', why: 'More than 1 in 4 notes are overdue, rated Again or Hard, or never opened' };
}

/**
 * The whole plan from one summary (exam_road() in the database).
 * `reviewedToday` holds ids of notes this device rated today, which the
 * summary may not know about yet (offline, or still sending).
 */
export function buildPlan(sum, exam, today, reviewedToday = new Set()) {
  const st = { ...DEFAULT_SETTINGS, ...(sum.settings || {}) };
  const skip = new Set(st.skipped);
  const skipped = (i) => skip.has(sum.systems[i]?.name);
  const start = Math.min(parse(sum.start), today);

  // Finished notes, by the day each was first reviewed in this plan.
  const doneBy = {}, doneToday = [];
  let before = 0;
  for (const [day, i, k] of sum.done) {
    if (skipped(i)) continue;
    const d = parse(day);
    if (d >= today) for (let j = 0; j < k; j++) doneToday.push(i);
    else { doneBy[d] = (doneBy[d] || 0) + k; before += k; }
  }
  let queue = [];
  for (const [id, i] of sum.queue) {
    if (skipped(i)) continue;
    if (reviewedToday.has(id)) doneToday.push(i); else queue.push([id, i]);
  }

  const did = doneToday.length, left = queue.length + did, total = before + left;
  const off = (d) => isOff(d, sum.off, st.weekdays_off);

  // Spread `left` over the study days. `cut` fixes today's number by hand
  // ("Short on time"), or because more is already done than was planned.
  const spread = (isOffDay, cut) => {
    const by = {}, days = [];
    for (let d = today; d < exam; d++) if (!isOffDay(d) && !(cut !== null && d === today)) days.push([d, d >= exam - LIGHT_DAYS ? 0.5 : 1]);
    const first = cut === null ? 0 : Math.min(left, cut), rest = left - first;
    if (cut !== null) by[today] = first;
    const weight = days.reduce((a, x) => a + x[1], 0);
    let w = 0, prev = 0;
    for (const [d, k] of days) {
      w += k;
      const c = Math.min(rest, Math.ceil((rest * w) / weight - 1e-9));
      by[d] = c - prev; prev = c;
    }
    return { by, weight, need: weight ? Math.ceil(rest / weight - 1e-9) : rest, stuck: !weight && rest > 0 };
  };
  const place = (isOffDay = off) => {
    const free = spread(isOffDay, null);
    const later = exam - today > 1 && Object.keys(spread(isOffDay, 0).by).length > 1;
    const capped = later && st.cap_day === iso(today) && st.cap_notes !== null;
    const quota = capped ? st.cap_notes : free.by[today] || 0;
    return { ...(capped || did > quota ? spread(isOffDay, Math.max(quota, did)) : free), canCap: later };
  };
  const p = place();
  const sum0 = (d) => Object.keys(p.by).reduce((a, k) => (+k < d ? a + p.by[k] : a), 0);

  // After a low mock: the three weakest systems come first until boost_until.
  const boost = st.boost_until && parse(st.boost_until) > today ? parse(st.boost_until) : null;
  if (boost) {
    const names = new Set(weakestFirst(sum.systems.filter(x => !skip.has(x.name))).slice(0, 3).map(x => x.name));
    const room = Math.max(0, sum0(Math.min(boost, exam)) - did);
    const first = queue.filter(([, i]) => names.has(sum.systems[i].name)).slice(0, room), taken = new Set(first);
    queue = [...first, ...queue.filter(q => !taken.has(q))];
  }
  const order = [...doneToday, ...queue.map(q => q[1])];

  // Different notes per day over the last 14 full days, days with none included.
  const pace = sum.pace.days >= MIN_PACE_DAYS ? sum.pace.notes / 14 : null;
  const wait = pace && left ? today + Math.ceil(left / pace) - 1 : null; // finish date at that pace

  return {
    st, start, today, exam, total, left, did, before, doneBy, pace, wait, boost, off, ...p,
    quota: p.by[today] || 0,
    needWith: (weekdays) => place(d => isOff(d, sum.off, weekdays)).need,
    beforeDay: (d) => before + sum0(d),
    /** [[system, notes]] planned for one day, in study order. */
    mix: (d) => {
      const a = sum0(d), m = new Map();
      for (const i of order.slice(a, a + (p.by[d] || 0))) m.set(sum.systems[i].name, (m.get(sum.systems[i].name) || 0) + 1);
      return [...m];
    },
    doneMix: () => { const m = new Map(); doneToday.forEach(i => m.set(sum.systems[i].name, (m.get(sum.systems[i].name) || 0) + 1)); return m; },
    /** Ids for "Start today's N": what is still left of today. */
    nextIds: () => queue.slice(0, Math.max(0, (p.by[today] || 0) - did)).map(q => q[0]),
    /** Notes left behind on exam day when finishing on day F. */
    lost: (F) => (F < exam ? 0 : left - Math.round((left * (exam - today)) / (F - today + 1))),
    /** Notes a study day needed to finish on day F. */
    rate: (F) => (F < exam ? p.need : Math.ceil(left / (((F - today + 1) * p.weight) / (exam - today)) - 1e-9)),
  };
}

// ── Mock tests ──────────────────────────────────────────────────────────────
// What each exam offers. A score is the number of questions right, out of what
// that test has. Never converted, never predicted. Step 1 and Step 2 CK never
// share a list, and CMS forms belong to Step 2 CK only.
const nbme = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => [`NBME ${a + i}`, 'NBME', 200]);
const REST = [...[1, 2, 3].map(i => [`UWSA ${i}`, 'UWSA', 160]), ['Free 120', 'Free 120', 120]];
export const CMS = [['Medicine', 'Med'], ['Psychiatry', 'Psych'], ['Pediatrics', 'Peds'], ['Emergency Medicine', 'EM'], ['Ob/Gyn', 'Ob'],
  ['Surgery', 'Surg'], ['Neurology', 'Neuro'], ['Family Medicine', 'FM']];
export const CMS_OUT_OF = 50;
const CATALOGUE = { step1: { list: [...nbme(25, 34), ...REST], cms: false, base: 200 }, step2ck: { list: [...nbme(9, 17), ...REST], cms: true, base: 200 } };
export const catalogue = (exam) => CATALOGUE[exam] || { list: [], cms: false, base: 100 };

export const isFull = (t) => t.kind !== 'CMS';
export const byDate = (a, b) => (a.test_date < b.test_date ? -1 : a.test_date > b.test_date ? 1 : 0);
/** Questions right that reach the target share on this test. */
export const aim = (outOf, target) => Math.ceil(target * outOf - 1e-6);
export const latestMock = (tests) => tests.filter(t => isFull(t) && t.score !== null).sort(byDate).pop() || null;

/** Every test of one kind the exam offers that isn't on the list yet, in the order to take them. */
export function missingTests(exam, tests, kind) {
  const have = new Set(tests.map(t => t.name)), c = catalogue(exam);
  if (kind === 'cms') return CMS.filter(([s]) => !tests.some(t => t.subject === s)).map(([s]) => ({ name: `CMS ${s}`, kind: 'CMS', out_of: CMS_OUT_OF, subject: s }));
  const make = (rows) => rows.filter(r => !have.has(r[0])).map(([name, k, outOf]) => ({ name, kind: k, out_of: outOf, subject: null }));
  const nb = make(c.list.filter(r => r[1] === 'NBME')), uw = make(c.list.filter(r => r[1] === 'UWSA')), end = make(c.list.filter(r => r[1] === 'Free 120'));
  // UWSAs sit evenly between the NBMEs; the Free 120 is always last.
  const out = [...nb];
  uw.forEach((t, i) => out.splice(Math.round(((i + 1) * nb.length) / (uw.length + 1)) + i, 0, t));
  return [...out, ...end];
}

/**
 * Even gaps from tomorrow to a week before the exam, on study days no other
 * test uses. Returns the days in order, or null when there aren't enough.
 */
export function spaceDays(count, { today, exam, off, taken }) {
  const free = [];
  for (let d = today + 1; d <= exam - LIGHT_DAYS; d++) if (!off(d) && !taken.has(d)) free.push(d);
  if (!count || free.length < count) return null;
  const gap = free.length / count;
  return Array.from({ length: count }, (_, i) => free[Math.max(i, Math.ceil((i + 1) * gap) - 1)]);
}
