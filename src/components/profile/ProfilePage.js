// components/profile/ProfilePage.js
//
// My Profile: the road to the exam, in four panels. When the user will finish,
// a month of days, mock tests, and the systems slipping most. Loaded only when
// opened (App.js).
//
// It only chooses what to show today. Due dates, ratings and intervals belong
// to the review queue and are never changed here.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../../lib/theme';
import { examLabel, loadProfile, saveProfile } from '../../lib/profile';
import { downloadMyData } from '../../lib/exportData';
import { DEFAULT_SETTINGS, fmt, iso, isFull, isOff, parse, plural } from '../../lib/examRoad';
import { setFormatOnPaste, useFormatOnPaste } from '../../lib/autoFormatSetting';
import Switch from '../Switch';
import { useStudyPlan } from '../../lib/studyPlan';
import { EditProfile, DeleteAccount } from './ProfileDialogs';
import { PROFILE_CSS } from './fields';
import Hero from './road/Hero';
import Calendar from './road/Calendar';
import MockTests, { TestsSheet } from './road/MockTests';
import Subjects, { AllSubjects, SubjectSheet } from './road/Subjects';
import { bigDate, calm, createHelix, lineRange } from './road/helix';
import { LighterSheet, ShortSheet, TestSheet } from './road/sheets';
import Sheet, { scrollerOf } from './road/Sheet';
import { roadVars } from './road/vars';
import './road/road.css';

const cap = (s) => s[0].toUpperCase() + s.slice(1);
// What this page last showed: the full entrance plays once, later visits only show what changed.
let visit = {};

function Road({ userId, sum, plan, name, tests, api, setGoal, onSheet, onStart, onReview, dealer, mocks, openDay }) {
  const { t, isDark } = useTheme();
  const { today, exam, wait, goal, did, quota } = plan;
  const range = useMemo(() => lineRange(plan), [plan]);
  const F = goal ?? wait ?? exam - 1;
  const canvas = useRef(null), line = useRef(null), grid = useRef(null), motion = useRef(null), latest = useRef({});
  const [before] = useState(visit), fresh = before.user !== userId, more = !fresh && before.day === today ? did - before.did : 0;
  latest.current = { goal };
  useEffect(() => { visit = { user: userId, day: today, did }; }, [userId, today, did]);

  const cells = () => [...grid.current.querySelectorAll('[data-n]')], cell = (d) => grid.current.querySelector(`[data-d="${d}"]`);
  useLayoutEffect(() => {
    const hero = line.current.closest('.xr-hero');
    motion.current = createHelix({ hero, line: line.current, canvas: canvas.current, scroller: scrollerOf(hero), still: calm(), intro: true });
    return () => motion.current.destroy();
  }, []);
  useLayoutEffect(() => {
    const c = roadVars(t, isDark);
    motion.current.update({ plan, range, F, tests: tests.filter(x => isFull(x) && x.score === null && parse(x.test_date) >= today && parse(x.test_date) < exam).map(x => parse(x.test_date)),
      words: (d) => bigDate(d, today, line.current.clientWidth < 440), colours: { ac: c['--ac'], soft: c['--soft'], red: c['--red'], late: c['--late'], sf: c['--sf'] } });
  }, [plan, range, F, tests, today, exam, t, isDark]);
  useEffect(() => {
    if (fresh) motion.current.deal(cells(), { wait: 900, fill: true });
    else if (more > 0 && cell(today)) motion.current.ring(cell(today), line.current.closest('.xr-hero').querySelector('.xr-rg svg'), Math.min(more, 24));
  }, []); // on arrival only

  const next = (fn) => requestAnimationFrame(() => requestAnimationFrame(() => { if (grid.current) fn(); })); // once the new plan is on screen
  dealer.current = () => next(() => { if (cell(today)) motion.current.deal(cells().filter(e => +e.dataset.d !== today), { from: cell(today) }); });
  const release = (was, wait_ = 0) => next(() => { if (latest.current.goal !== was) motion.current.deal(cells(), { wait: wait_, fill: true }); });
  const off = (d, isOff_) => {
    const had = plan.by[d] || 0;
    api.setOff(iso(d), isOff_);
    next(() => { const el = cell(d); if (!el) return; const others = cells().filter(e => e !== el); if (had) motion.current.deal(others, { from: el }); else motion.current.gather(others, el); });
  };

  const rings = [...(quota ? [['Today', did, quota, 'var(--ac)']] : []), ['All notes', plan.before + did, plan.total, 'var(--soft)'],
    ...(mocks.length ? [['Mocks', mocks.filter(x => x.score !== null).length, mocks.length, 'var(--red)']] : [])];
  const sweep = fresh ? [0, 0, 0] : more > 0 && quota ? [before.did / quota, (plan.before + before.did) / plan.total] : null;
  return (
    <>
      <Hero plan={{ ...plan, range }} name={name} F={F} setGoal={setGoal} motion={motion} canvasRef={canvas} lineRef={line} rings={rings} sweep={sweep} onRelease={release}
        onStart={onStart} onReview={onReview} onShort={() => onSheet({ kind: 'short' })} onLighter={() => onSheet({ kind: 'lighter' })} />
      <Calendar openDay={openDay} plan={plan} name={cap(name)} tests={tests} plans={sum.plans} days={sum.days} api={api} gridRef={grid} onTest={test => onSheet({ kind: 'test', test })} onOff={off} />
    </>
  );
}

export default function ProfilePage({ user, entries, onOpenSystem, onOpenEntry, onAddEntry, onReview, onStartReview, onNotify, openDay }) {
  const { t, isDark } = useTheme();
  const { profile, profileStatus, api, sum, status, today, exam, examId, upcoming, name, reviewedToday, setGoal, plan, tests } = useStudyPlan({ userId: user.id, entries, onNotify });
  const [sheet, setSheet] = useState(null);
  const [dialog, setDialog] = useState('');
  const [exporting, setExporting] = useState(false);
  const [undo, setUndo] = useState(null);
  const formatOnPaste = useFormatOnPaste();
  const dealer = useRef(null), [fresh] = useState(() => visit.user !== user.id);

  const st = { ...DEFAULT_SETTINGS, ...(sum?.settings || {}) };

  // The page shows one exam's tests; the others are kept as they are.
  const testApi = { ...api, setTests: (next) => api.setTests([...sum.tests.filter(x => x.exam !== examId), ...next]) };

  const change = (next, msg) => { setUndo({ msg, tests }); testApi.setTests(next); };
  const saveTest = (row, old) => change(old ? tests.map(x => (x.id === old.id ? row : x)) : [...tests, row], `${row.name} ${old ? 'updated' : 'added'}`);
  const removeTest = (row) => change(tests.filter(x => x.id !== row.id), `${row.name} deleted`);

  // A date after an exam that has passed starts a new plan from today.
  const newPlanIfNeeded = async (before) => {
    if (!sum || before === null || before > today) return;
    if (await api.setSettings({ started_on: iso(today), cap_day: null, cap_notes: null })) api.load();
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

  const edit = <button type="button" className="xr-link xr-edit" onClick={() => setDialog('edit')}>Edit profile</button>;
  const days = exam === null ? null : exam - today;
  const title = upcoming ? `${plural(days, 'day')} to ${name}` : examLabel(profile) || 'My Profile';
  const offline = status === 'saved' ? <p className="xr-note" role="status">You’re offline. This is your plan as it was last saved.</p> : null;
  const mocks = tests.filter(isFull);
  const ask = (heading, text, action) => (
    <section className="xr-p xr-ask" aria-label="Your exam"><p className="xr-q">{heading}</p>{text && <p>{text}</p>}{action}</section>);
  const dateField = (
    <label className="xr-date">Exam date<input type="date" min={iso(today + 1)} onBlur={e => { if (e.target.value && parse(e.target.value) > today) setDate(e.target.value); }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>);

  let top = null;
  if (status === 'loading' || (profileStatus === 'loading' && !profile) || profileStatus === 'idle') top = <div className="xr-wait" aria-busy="true" />;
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
  const closeSheet = () => { setSheet(null); setUndo(null); };
  const subject = sheet?.kind === 'subject' && sum?.systems.find(x => x.name === sheet.name);

  return (
    <div className="xr xr-page" data-dark={isDark || undefined} style={roadVars(t, isDark)}>
      <style>{PROFILE_CSS(t)}</style>
      <div className="xr-top"><h1>{top?.props['aria-busy'] ? 'My Profile' : title}</h1>{edit}</div>
      {more && offline}
      <div className="xr-panels" data-plan={(ready && !!plan) || undefined}>
        {top}
        {ready && plan && <Road userId={user.id} sum={sum} plan={plan} name={name} tests={tests} mocks={mocks} openDay={openDay} api={testApi} setGoal={setGoal} dealer={dealer} onSheet={setSheet} onStart={start} onReview={onReview} />}
        {more && <MockTests key={examId} examId={examId} exam={exam} today={today} off={off} tests={tests} target={st.target} fresh={fresh} covered={!!sheet} onNotify={onNotify}
          change={(next, msg) => { change(next, msg); setSheet({ kind: 'tests', tab: 'mock' }); }} onAll={tab => setSheet({ kind: 'tests', tab })} onAdd={() => setSheet({ kind: 'test', test: null })} />}
        {more && <Subjects systems={sum.systems} fresh={fresh} onPick={x => setSheet({ kind: 'subject', name: x.name })} onAll={() => setSheet({ kind: 'subjects' })} />}
      </div>
      <section className="xr-p xr-set" aria-label="Settings">
        <div><h2>Format notes when I paste</h2><p className="xr-mu">Bolds key terms and highlights important sentences. When this is off, you can still tap Auto format in a note.</p></div>
        <Switch t={t} on={formatOnPaste} label="Format notes when I paste" onChange={setFormatOnPaste} />
      </section>

      {sheet && sum && (
        <Sheet label={{ short: 'Short on time', lighter: 'Lighter days', tests: 'Mock tests', test: 'Test', subjects: 'All subjects', subject: 'Subject' }[sheet.kind]} onClose={closeSheet}>
          {(close) => {
            const back = () => (sheet.back ? setSheet(sheet.back) : close());
            if (sheet.kind === 'short' && plan) return <ShortSheet sum={sum} plan={plan} reviewedToday={reviewedToday} onLighter={() => setSheet({ kind: 'lighter' })} onPick={patch => { api.setSettings(patch); close(); dealer.current?.(); }} />;
            if (sheet.kind === 'lighter' && plan) return <LighterSheet plan={plan} api={api} onDate={setDate} />;
            if (sheet.kind === 'tests') return <TestsSheet tab={sheet.tab} setTab={tab => setSheet({ kind: 'tests', tab })} examId={examId} exam={exam} today={today} off={off} tests={tests} target={st.target} api={testApi}
              undo={undo} setUndo={setUndo} change={change} onNotify={onNotify} onEdit={test => setSheet({ kind: 'test', test, back: sheet })} />;
            if (sheet.kind === 'test') return <TestSheet test={sheet.test} examId={examId} exam={exam} today={today} tests={tests} onSave={(row, old) => { saveTest(row, old); back(); }} onDelete={(row) => { removeTest(row); back(); }} />;
            if (sheet.kind === 'subjects') return <AllSubjects systems={sum.systems} onPick={x => setSheet({ kind: 'subject', name: x.name })} />;
            if (subject) return <SubjectSheet x={subject} onOpenNote={onOpenEntry} onOpenSystem={onOpenSystem} />;
            return null;
          }}
        </Sheet>
      )}
      {dialog === 'edit' && <EditProfile user={user} onClose={() => setDialog('')} exporting={exporting} onExport={exportData} onDelete={() => setDialog('delete')}
        onSaved={() => { newPlanIfNeeded(exam); onNotify('Profile saved'); }} />}
      {dialog === 'delete' && <DeleteAccount user={user} entryCount={notes} exporting={exporting} onExport={exportData} onClose={() => setDialog('')} />}
    </div>
  );
}
