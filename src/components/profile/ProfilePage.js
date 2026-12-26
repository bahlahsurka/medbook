// components/profile/ProfilePage.js
//
// My Profile: the road to the exam. When the user will finish at their own
// pace, what today holds, a day for every note, mock tests, and the systems
// slipping most. Loaded only when opened (App.js).
//
// It only chooses what to show today. Due dates, ratings and intervals belong
// to the review queue and are never changed here.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../../lib/theme';
import { useProfile, examLabel, examPhrase, loadProfile, saveProfile } from '../../lib/profile';
import { downloadMyData } from '../../lib/exportData';
import { aim, buildPlan, DEFAULT_SETTINGS, fmt, iso, isFull, isOff, latestMock, parse, plural, todayDay } from '../../lib/examRoad';
import { useExamRoad } from '../../lib/examRoadStore';
import { EditProfile, DeleteAccount } from './ProfileDialogs';
import { PROFILE_CSS } from './fields';
import Hero from './road/Hero';
import Calendar from './road/Calendar';
import MockTests from './road/MockTests';
import Subjects from './road/Subjects';
import { bigDate, chartRange, createDotField } from './road/dotField';
import { DaySheet, LighterSheet, ShortSheet, TestSheet } from './road/sheets';
import Sheet, { calm, jumpTo, roadVars, scrollerOf } from './road/Sheet';
import './road/road.css';

const FOLD_KEY = 'medbook_road_fold';
const readFold = () => { try { return localStorage.getItem(FOLD_KEY) === '1'; } catch { return false; } };
// The exam, kept on this device so the plan still opens without a connection.
const EXAM_KEYS = ['exam', 'exam_other', 'exam_date'];
const examKey = (userId) => `medbook_road_exam_${userId}`;
const readExam = (userId) => { try { return JSON.parse(localStorage.getItem(examKey(userId))); } catch { return null; } };
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Today, kept right when the page is left open past midnight. */
function useToday(onNewDay) {
  const [today, setToday] = useState(() => todayDay());
  useEffect(() => {
    const look = () => { const d = todayDay(); if (d !== today) { setToday(d); onNewDay(); } };
    const timer = setInterval(look, 60000);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [today, onNewDay]);
  return today;
}

function Road({ sum, plan, name, tests, api, onSheet, sheet, onStart, onReview, edit, title, rings, offline }) {
  const { t, isDark } = useTheme();
  const [pulled, setPulled] = useState(null); // where the finish date was dragged to
  const [dragging, setDragging] = useState(false);
  const [hint, setHint] = useState(false);
  const [fold, setFoldState] = useState(readFold);
  const [view, setView] = useState({ early: false, full: false });
  const setFold = (v) => { setFoldState(v); try { localStorage.setItem(FOLD_KEY, v ? '1' : '0'); } catch { /* blocked */ } };
  const canvas = useRef(null), flow = useRef(null), track = useRef(null), date = useRef(null), field = useRef(null);

  const { wait, exam, today } = plan;
  const F = wait === null ? null : Math.max(Math.min(exam - 1, wait), Math.min(wait, pulled ?? wait));
  const context = useRef({});
  context.current = { today };

  useLayoutEffect(() => {
    const pane = scrollerOf(flow.current);
    const fit = () => flow.current?.style.setProperty('--vh', `${pane.clientHeight - 40}px`);
    fit();
    field.current = createDotField({ canvas: canvas.current, flow: flow.current, track: track.current, scroller: pane, still: calm(), onSettled: () => setHint(true),
      onDate: (d) => { if (date.current) date.current.textContent = bigDate(d, context.current.today, flow.current.clientWidth < 660); } });
    const o = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    o?.observe(pane);
    return () => { o?.disconnect(); field.current.destroy(); };
  }, []);
  // `cells` changes whenever a day may have moved on screen.
  const cells = `${fold}${view.early}${view.full}`;
  const c = roadVars(t, isDark);
  useLayoutEffect(() => {
    field.current.update({ plan, range: chartRange(plan), F, layout: cells, drag: dragging || pulled !== null, colours: { ac: c['--ac'], soft: c['--soft'], red: c['--red'], dark: isDark } });
  }, [plan, F, cells, dragging, isDark]);

  return (
    <div ref={flow} className="xr-flow">
      <canvas ref={canvas} aria-hidden="true" />
      <Hero plan={plan} name={name} title={title} F={F} setFinish={setPulled} dragging={dragging} setDragging={setDragging} dateRef={date} trackRef={track} hint={hint}
        rings={rings} onStart={onStart} onReview={onReview} onShort={() => onSheet({ kind: 'short' })} onToday={() => onSheet({ kind: 'day', d: today })}
        onLighter={() => onSheet({ kind: 'lighter' })} onEdit={edit} />
      {offline}
      <Calendar plan={plan} name={cap(name)} tests={tests} plans={sum.plans} days={sum.days} selected={sheet?.kind === 'day' ? sheet.d : null} fold={fold} setFold={setFold}
        view={view} setView={setView} onDay={d => onSheet({ kind: 'day', d })} />
    </div>
  );
}

export default function ProfilePage({ user, entries, onOpenSystem, onOpenEntry, onAddEntry, onReview, onStartReview, onNotify }) {
  const { t, isDark } = useTheme();
  const live = useProfile();
  const kept = useMemo(() => (live.status === 'error' && !live.profile ? readExam(user.id) : null), [live.status, live.profile, user.id]);
  const profile = live.profile || kept, profileStatus = kept ? 'ready' : live.status;
  useEffect(() => {
    if (live.status !== 'ready') return;
    try { localStorage.setItem(examKey(user.id), JSON.stringify(Object.fromEntries(EXAM_KEYS.map(k => [k, live.profile?.[k] ?? null])))); } catch { /* blocked */ }
  }, [live.status, live.profile, user.id]);
  const api = useExamRoad(user.id, onNotify);
  const { status, data: sum } = api;
  const today = useToday(api.load);
  const [sheet, setSheet] = useState(null);
  const [dialog, setDialog] = useState('');
  const [exporting, setExporting] = useState(false);
  const [undo, setUndo] = useState(null);
  useEffect(() => {
    if (!kept) return undefined;
    const again = () => loadProfile(user.id);
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [kept, user.id]);
  const bars = useRef(null), add = useRef(null);

  // Notes rated on this device today, which the summary may not have yet.
  const reviewedToday = useMemo(() => {
    const ids = new Set();
    Object.values(entries).flat().forEach(e => { if (e.last_reviewed && todayDay(new Date(e.last_reviewed)) === today) ids.add(e.id); });
    return ids;
  }, [entries, today]);

  const examId = profile?.exam || 'other';
  const exam = profile?.exam_date ? parse(profile.exam_date) : null;
  const name = examPhrase(profile);
  const upcoming = exam !== null && exam > today;
  const plan = useMemo(() => (sum && upcoming && sum.systems.length ? buildPlan(sum, exam, today, reviewedToday) : null), [sum, exam, upcoming, today, reviewedToday]);
  const tests = useMemo(() => (sum ? sum.tests.filter(x => x.exam === examId) : []), [sum, examId]);
  const st = { ...DEFAULT_SETTINGS, ...(sum?.settings || {}) };

  // The page shows one exam's tests; the others are kept as they are.
  const testApi = { ...api, setTests: (next) => api.setTests([...sum.tests.filter(x => x.exam !== examId), ...next]) };

  // A new latest mock: under target puts the weakest systems first for a few days, on target stops that.
  const scored = (row, next) => {
    if (!isFull(row) || latestMock(next)?.id !== row.id) return;
    const under = row.score < aim(row.out_of, st.target), until = under ? iso(today + st.rule_days) : null;
    if ((!under || st.rule_on) && until !== st.boost_until) api.setSettings({ boost_until: until });
  };
  const saveTest = (row, old) => {
    const next = old ? tests.map(x => (x.id === old.id ? row : x)) : [...tests, row];
    setUndo({ msg: old ? 'Test updated' : 'Test added', tests, boost: st.boost_until });
    testApi.setTests(next);
    if (row.score !== null && row.score !== old?.score) scored(row, next);
  };
  const removeTest = (row) => { setUndo({ msg: 'Test deleted', tests, boost: st.boost_until }); testApi.setTests(tests.filter(x => x.id !== row.id)); };

  // A date after an exam that has passed starts a new plan from today.
  const newPlanIfNeeded = async (before) => {
    if (!sum || before === null || before > today) return;
    if (await api.setSettings({ started_on: iso(today), boost_until: null, cap_day: null, cap_notes: null })) api.load();
  };
  const setDate = async (value) => {
    const before = exam;
    try { await saveProfile(user.id, { exam_date: value }); } catch (e) { onNotify(e.message, 'err'); return; }
    newPlanIfNeeded(before);
  };

  const start = () => onStartReview(plan.nextIds());
  const exportData = async () => {
    setExporting(true);
    try { await downloadMyData(user); onNotify('Your data was exported'); } catch (e) { onNotify(e.message, 'err'); } finally { setExporting(false); }
  };

  const edit = <button type="button" className="xr-quiet" onClick={() => setDialog('edit')}>Edit profile</button>;
  const days = exam === null ? null : exam - today;
  const title = upcoming ? `${plural(days, 'day')} to ${name}` : examLabel(profile) || 'My Profile';
  const offline = status === 'saved' ? <p className="xr-note" role="status">You’re offline. This is your plan as it was last saved.</p> : null;
  const mocks = tests.filter(isFull);
  const rings = plan && [...(plan.quota ? [['Today', plan.did, plan.quota, 'var(--ac)', () => setSheet({ kind: 'day', d: today })]] : []),
    ['All notes', plan.before + plan.did, plan.total, 'var(--soft)', () => jumpTo(bars.current)],
    ...(mocks.length ? [['Mocks', mocks.filter(x => x.score !== null).length, mocks.length, 'var(--red)', () => jumpTo(add.current)]] : [])];

  const ask = (heading, text, action) => (
    <section className="xr-ask" aria-label="Your exam"><div className="xr-top"><h1>{title}</h1>{edit}</div>
      <p className="xr-q" style={{ marginTop: 40 }}>{heading}</p>{text && <p>{text}</p>}{action}</section>);
  const dateField = (
    <label className="xr-date">Exam date<input type="date" min={iso(today + 1)} onBlur={e => { if (e.target.value && parse(e.target.value) > today) setDate(e.target.value); }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>);

  let top = null;
  if (status === 'loading' || (profileStatus === 'loading' && !profile) || profileStatus === 'idle') top = <div className="xr-wait" aria-busy="true"><div className="xr-top"><h1>My Profile</h1>{edit}</div></div>;
  else if (profileStatus === 'error') top = ask('Your profile couldn’t be loaded', null, <button type="button" className="xr-btn" onClick={() => loadProfile(user.id)}>Try again</button>);
  else if (status === 'unavailable') top = ask('Your study plan isn’t ready yet', 'It’s being set up and will appear here soon.');
  else if (status === 'error') top = ask('Your plan couldn’t be loaded', 'Check your connection and try again.', <button type="button" className="xr-btn" onClick={api.load}>Try again</button>);
  else if (!sum.systems.length) top = ask('Start with your first note', upcoming ? `Every note you add gets a day before ${name}.` : 'Your plan is built from the notes you add.', <button type="button" className="xr-btn" onClick={onAddEntry}>Add a note</button>);
  else if (exam === null) top = ask('When is your exam?', 'Pick a date and every note gets a day.', dateField);
  else if (days === 0) top = ask(`${cap(name)} is today`, 'You’ve done the work. Good luck.');
  else if (days < 0) top = ask(`${cap(name)} was on ${fmt(exam, { day: 'numeric', month: 'long' })}`, 'Pick your next exam date to start a new plan.', dateField);
  const ready = sum && (status === 'ready' || status === 'saved') && top === null;
  const more = sum && (status === 'ready' || status === 'saved') && profileStatus !== 'loading' && profileStatus !== 'idle' && sum.systems.length > 0;
  const notes = more ? sum.systems.reduce((a, x) => a + x.n, 0) : 0;
  const off = (d) => isOff(d, sum.off, st.weekdays_off);
  const closeSheet = () => setSheet(null);

  return (
    <div className="xr xr-page" style={roadVars(t, isDark)}>
      <style>{PROFILE_CSS(t)}</style>
      {top}
      {ready && plan && <Road sum={sum} plan={plan} name={name} title={title} tests={tests} api={testApi} sheet={sheet} onSheet={setSheet} onStart={start} onReview={onReview} edit={edit} rings={rings} offline={offline} />}
      {more && !ready && offline}
      {more && <MockTests key={examId} examId={examId} exam={exam} today={today} off={off} tests={tests} st={st} api={testApi} addRef={add} undo={undo} setUndo={setUndo}
        scored={scored} onNotify={onNotify} onEdit={(test, cms) => setSheet({ kind: 'test', test, cms })} />}
      {more && <Subjects systems={sum.systems} barRef={bars} onOpenNote={onOpenEntry} onOpenSystem={onOpenSystem} />}
      {more && <p className="xr-lib">{plural(notes, 'note')} since {fmt(parse(sum.since), { month: 'long', ...(sum.since.slice(0, 4) === iso(today).slice(0, 4) ? {} : { year: 'numeric' }) })}</p>}

      {sheet && sum && (
        <Sheet label={{ day: 'Day', short: 'Short on time', lighter: 'Lighter days', test: 'Test' }[sheet.kind]} onClose={closeSheet}>
          {(close) => (
            sheet.kind === 'day' && plan ? <DaySheet key={sheet.d} d={sheet.d} plan={plan} days={sum.days} tests={tests} plans={sum.plans} api={api} onEdit={test => setSheet({ kind: 'test', test })} />
              : sheet.kind === 'short' && plan ? <ShortSheet sum={sum} plan={plan} reviewedToday={reviewedToday} api={api} onLighter={() => setSheet({ kind: 'lighter' })} />
              : sheet.kind === 'lighter' && plan ? <LighterSheet sum={sum} plan={plan} api={api} onDate={setDate} />
              : sheet.kind === 'test' ? <TestSheet test={sheet.test} cms={sheet.cms} examId={examId} exam={exam} today={today} tests={tests}
                onSave={(row, old) => { saveTest(row, old); close(); }} onDelete={(row) => { removeTest(row); close(); }} />
              : null)}
        </Sheet>
      )}
      {dialog === 'edit' && <EditProfile user={user} onClose={() => setDialog('')} exporting={exporting} onExport={exportData} onDelete={() => setDialog('delete')}
        onSaved={() => { newPlanIfNeeded(exam); onNotify('Profile saved'); }} />}
      {dialog === 'delete' && <DeleteAccount user={user} entryCount={notes} exporting={exporting} onExport={exportData} onClose={() => setDialog('')} />}
    </div>
  );
}
