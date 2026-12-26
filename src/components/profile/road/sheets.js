// components/profile/road/sheets.js — what opens inside the page's one sheet:
// less time today, lighter days, and one test.
import React, { useState } from 'react';
import { buildPlan, catalogue, iso, num, parse, plural } from '../../../lib/examRoad';
import { newId } from '../../../lib/examRoadStore';
import { okScore } from './MockTests';

const Row = ({ children, value, ...p }) => <button type="button" {...p} className={`xr-ln mb-keep-shape ${p.className || ''}`}>{children}{value !== undefined && <span>{value}</span>}</button>;
const Err = ({ children }) => <p className="xr-err" role="alert">{children}</p>;

export function ShortSheet({ sum, plan, reviewedToday, onPick, onLighter }) {
  const { today, exam, quota, did, goal } = plan;
  const n = buildPlan({ ...sum, settings: { ...(sum.settings || {}), cap_day: null } }, exam, today, reviewedToday, goal).quota;
  const sizes = [...new Set([n, Math.round(n * 0.7), Math.round(n * 0.35), 0])].filter(v => v === 0 ? !did : v >= did);
  return (
    <>
      <h2>Short on time?</h2>
      <div className="xr-size" role="group" aria-label="Notes for today">{sizes.map(v => (
        <button key={v} type="button" className={`mb-keep-shape${v ? '' : ' w'}`} aria-pressed={quota === v}
          onClick={() => onPick(v === n ? { cap_day: null, cap_notes: null } : { cap_day: iso(today), cap_notes: v })}>{v ? num(v) : 'Not today'}</button>))}</div>
      <p className="xr-sub">The rest moves to your other study days. Notes you rated Again or Hard come first.</p>
      <Row value={`${num(plan.need)} a day`} onClick={onLighter}>Make every day lighter</Row>
    </>
  );
}

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function LighterSheet({ plan, api, onDate }) {
  const { st, today, exam } = plan, rest = st.weekdays_off;
  const day = (i) => {
    const next = rest.includes(i) ? rest.filter(x => x !== i) : [...rest, i].sort();
    if (next.length < 7) api.setSettings({ weekdays_off: next });
  };
  return (
    <>
      <h2 aria-live="polite">{num(plan.need)} a day</h2><p className="xr-sub">Days you study</p>
      <div className="xr-wdays" role="group" aria-label="Days you study">{WEEK.map((w, i) => (
        <button key={w} type="button" className="mb-keep-shape" aria-label={w} aria-pressed={!rest.includes(i)} onClick={() => day(i)}>{w[0]}</button>))}</div>
      <label className="xr-ln">Exam date<input type="date" min={iso(today + 1)} defaultValue={iso(exam)} onChange={e => { if (e.target.value && parse(e.target.value) > today) onDate(e.target.value); }} /></label>
    </>
  );
}

export function TestSheet({ test, examId, exam, today, tests, onSave, onDelete }) {
  const cat = catalogue(examId), listed = cat.list.filter(a => !tests.some(x => x.name === a[0]));
  const pickOf = (v, date) => {
    const a = cat.list.find(r => r[0] === v);
    if (a) return { name: a[0], kind: a[1], out_of: a[2], subject: null, test_date: date };
    return { name: '', kind: 'Own', out_of: 100, subject: null, test_date: date };
  };
  const last = exam !== null && exam > today ? exam - 1 : null;
  const [pick, setPick] = useState(() => listed[0]?.[0] || 'own');
  const [x, setX] = useState(() => test || pickOf(pick, iso(last === null ? today + 7 : Math.min(today + 7, last))));
  const [score, setScore] = useState(test?.score ?? '');
  const [max, setMax] = useState(x.out_of);
  const [err, setErr] = useState('');
  const set = (patch) => { setX(v => ({ ...v, ...patch })); setErr(''); };
  const choose = (v) => { const n = pickOf(v, x.test_date); setPick(v); setX(n); setMax(n.out_of); setErr(''); };
  const submit = (e) => {
    e.preventDefault();
    const name = x.name.trim(), v = String(score).trim(), outOf = +max, day = parse(x.test_date);
    if (!name) return setErr('Give it a name');
    if (!(Number.isInteger(outOf) && outOf >= 1 && outOf <= 999)) return setErr('How many questions does it have?');
    if (v && !okScore(v, outOf)) return setErr(`Use 0 to ${outOf}`);
    if (!x.test_date) return setErr('Pick a date');
    if (!v && day < today) return setErr('Add the score or pick a later date');
    if (last !== null && day > last) return setErr('That is after your exam');
    return onSave({ id: test?.id || newId(), exam: examId, name, kind: x.kind, subject: x.subject ?? null, out_of: outOf, score: v ? +v : null, test_date: iso(v ? Math.min(day, today) : day) }, test || null);
  };
  return (
    <form onSubmit={submit} noValidate>
      <h2>{x.kind === 'CMS' ? x.name : <input type="text" aria-label="Test name" placeholder="Test name" maxLength={40} autoComplete="off" value={x.name} onChange={e => set({ name: e.target.value })} />}</h2>
      {!test && cat.list.length > 0 && <label className="xr-ln">Test<select value={pick} onChange={e => choose(e.target.value)}>
        {listed.map(a => <option key={a[0]}>{a[0]}</option>)}
        <option value="own">My own test</option></select></label>}
      {x.kind === 'Own' && <label className="xr-ln">Questions<input className="n" type="text" inputMode="numeric" maxLength={3} value={max} onChange={e => { setMax(e.target.value); setErr(''); }} /></label>}
      <label className="xr-ln">Date<input type="date" value={x.test_date} onChange={e => set({ test_date: e.target.value })} /></label>
      <label className="xr-ln">Score, out of {max || '?'}<input className="n" type="text" inputMode="numeric" maxLength={3} autoComplete="off" placeholder="Later" value={score} onChange={e => { setScore(e.target.value); setErr(''); }} /></label>
      <Err>{err}</Err>
      <button className="xr-btn">Save</button>
      {test && <Row className="xr-ln--del" onClick={() => onDelete(test)}>Delete</Row>}
    </form>
  );
}
