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

export const DEFAULT_SETTINGS = { started_on: null, weekdays_off: [], target: 0.75, cap_day: null, cap_notes: null };

export const isOff = (d, off, weekdays) => { const v = off[iso(d)]; return v === undefined ? weekdays.includes(dow(d)) : v; };

/** Most notes slipping first, then most never opened. */
export const weakestFirst = (systems) => [...systems].sort((a, b) => b.slip - a.slip || b.unseen - a.unseen || b.n - a.n);

/**
 * The whole plan from one summary (exam_road() in the database).
 * `reviewedToday` holds ids of notes this device rated today, which the
 * summary may not know about yet (offline, or still sending).
 * `goal` is the last study day the user picked, or null for the day before the exam.
 */
export function buildPlan(sum, exam, today, reviewedToday = new Set(), goal = null) {
  const st = { ...DEFAULT_SETTINGS, ...(sum.settings || {}) };
  const end = goal === null ? exam : Math.min(exam, goal + 1);
  const start = Math.min(parse(sum.start), today);

  // Finished notes, by the day each was first reviewed in this plan.
  const doneBy = {}, doneToday = [];
  let before = 0;
  for (const [day, i, k] of sum.done) {
    const d = parse(day);
    if (d >= today) for (let j = 0; j < k; j++) doneToday.push(i);
    else { doneBy[d] = (doneBy[d] || 0) + k; before += k; }
  }
  const queue = [];
  for (const [id, i] of sum.queue) {
    if (reviewedToday.has(id)) doneToday.push(i); else queue.push([id, i]);
  }

  const did = doneToday.length, left = queue.length + did, total = before + left;
  const off = (d) => isOff(d, sum.off, st.weekdays_off);

  // Spread `left` over the study days. `cut` fixes today's number by hand
  // ("Short on time"), or because more is already done than was planned.
  const spread = (cut) => {
    const by = {}, days = [];
    for (let d = today; d < end; d++) if (!off(d) && !(cut !== null && d === today)) days.push([d, d >= exam - LIGHT_DAYS ? 0.5 : 1]);
    const first = cut === null ? 0 : Math.min(left, cut), rest = left - first;
    if (cut !== null) by[today] = first;
    const weight = days.reduce((a, x) => a + x[1], 0);
    let w = 0, prev = 0;
    for (const [d, k] of days) {
      w += k;
      const c = Math.min(rest, Math.ceil((rest * w) / weight - 1e-9));
      by[d] = c - prev; prev = c;
    }
    return { by, need: days.length ? Math.max(...days.map(x => by[x[0]])) : rest, stuck: !weight && rest > 0 };
  };
  const free = spread(null);
  const canCap = end - today > 1 && Object.keys(spread(0).by).length > 1;
  const capped = canCap && st.cap_day === iso(today) && st.cap_notes !== null;
  const quota = capped ? st.cap_notes : free.by[today] || 0;
  const p = capped || did > quota ? spread(Math.max(quota, did)) : free;
  const sum0 = (d) => Object.keys(p.by).reduce((a, k) => (+k < d ? a + p.by[k] : a), 0);
  const order = [...doneToday, ...queue.map(q => q[1])];

  // Different notes per day over the last 14 full days, days with none included.
  const pace = sum.pace.days >= MIN_PACE_DAYS ? sum.pace.notes / 14 : null;
  const wait = pace && left ? today + Math.ceil(left / pace) - 1 : null; // finish date at that pace

  return {
    st, start, today, exam, total, left, did, before, doneBy, pace, wait, goal, off, canCap, ...p,
    quota: p.by[today] || 0,
    /** [[system, notes]] planned for one day, in study order. */
    mix: (d) => {
      const a = sum0(d), m = new Map();
      for (const i of order.slice(a, a + (p.by[d] || 0))) m.set(sum.systems[i].name, (m.get(sum.systems[i].name) || 0) + 1);
      return [...m];
    },
    doneMix: () => { const m = new Map(); doneToday.forEach(i => m.set(sum.systems[i].name, (m.get(sum.systems[i].name) || 0) + 1)); return m; },
    /** Ids for "Start today's N": what is still left of today. */
    nextIds: () => queue.slice(0, Math.max(0, (p.by[today] || 0) - did)).map(q => q[0]),
  };
}

// ── The line to the exam ────────────────────────────────────────────────────
export const bigDate = (n, today, narrow) => (n - today > 330 ? fmt(n, { month: 'short', year: 'numeric' })
  : fmt(n, { day: 'numeric', month: narrow && fmt(n, { day: 'numeric', month: 'long' }).length > 8 ? 'short' : 'long' }));

/** What the line spans: from this plan's first weeks to the exam, or to the finish date when that is later. */
export function lineRange({ today, exam, start, wait }) {
  const from = Math.max(start, today - 84), first = from - dow(from);
  // A finish date years away is drawn no further than this; its date is still written in full.
  const far = Math.max(exam, Math.min(wait || 0, today + Math.max(3 * (exam - today), 120)));
  const squeeze = wait && wait > far ? (far - exam) / (wait - exam) : 1;
  const see = (d) => (d <= exam ? d : exam + (d - exam) * squeeze);
  const end = Math.max(far, exam + (exam - first) * 0.04), span = end - first;
  return { first, end, span, see, x: (d) => (see(d) - first) / span, dayAt: (f) => { const v = first + f * span; return v <= exam ? v : exam + (v - exam) / squeeze; } };
}

// ── Mock tests ──────────────────────────────────────────────────────────────
// What each exam offers. A score is the number of questions right, out of what
// that test has. Never converted, never predicted. Step 1 and Step 2 CK never
// share a list, and CMS forms belong to Step 2 CK only.
const nbme = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => [`NBME ${a + i}`, 'NBME', 200]);
const REST = [...[1, 2, 3].map(i => [`UWSA ${i}`, 'UWSA', 160]), ['Free 120', 'Free 120', 120]];
export const CMS = ['Medicine', 'Psychiatry', 'Pediatrics', 'Emergency Medicine', 'Ob/Gyn', 'Surgery', 'Neurology', 'Family Medicine'];
export const CMS_FORMS = 5; // of 50 questions, for every subject
export const cmsForm = (subject, i) => ({ name: `CMS ${subject} ${i + 1}`, kind: 'CMS', out_of: 50, subject });
/** A subject's five forms: the saved test, or undefined for one not added yet. */
export const cmsForms = (tests, subject) => Array.from({ length: CMS_FORMS }, (_, i) => tests.find(t => t.name === cmsForm(subject, i).name));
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
  if (kind === 'cms') return CMS.flatMap(s => cmsForms([], s).map((_, i) => cmsForm(s, i))).filter(t => !have.has(t.name));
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
 * With `share`, short CMS forms may double up on a day instead.
 */
export function spaceDays(count, { today, exam, off, taken, share }) {
  const free = [];
  for (let d = today + 1; d <= exam - LIGHT_DAYS; d++) if (!off(d) && !taken.has(d)) free.push(d);
  if (!count || !free.length) return null;
  if (free.length < count) return share ? Array.from({ length: count }, (_, i) => free[Math.floor((i * free.length) / count)]) : null;
  const gap = free.length / count;
  return Array.from({ length: count }, (_, i) => free[Math.max(i, Math.ceil((i + 1) * gap) - 1)]);
}
