// components/profile/road/sheets.js — what opens inside the page's one sheet:
// a day, less time today, lighter days, and one test.
import React, { useState } from 'react';
import { buildPlan, catalogue, CMS, CMS_OUT_OF, fmt, iso, num, parse, plural, short, weakestFirst } from '../../../lib/examRoad';
import { newId } from '../../../lib/examRoadStore';
import { okScore } from './MockTests';

const Row = ({ children, value, ...p }) => <button type="button" {...p} className={`xr-ln mb-keep-shape ${p.className || ''}`}>{children}{value !== undefined && <span>{value}</span>}</button>;
const Err = ({ children }) => <p className="xr-err" role="alert">{children}</p>;

export function DaySheet({ d, plan, days, tests, plans, api, onEdit }) {
  const [text, setText] = useState('');
  const { today, by, did, off } = plan, past = d < today, free = !past && off(d), n = past ? days[iso(d)] || 0 : by[d] || 0;
  const mix = past ? [] : plan.mix(d), done = d === today ? plan.doneMix() : new Map();
  const next = d === today ? mix.find(([s, k]) => (done.get(s) || 0) < k)?.[0] : null;
  const sub = free && !n ? 'Day off' : past ? (n ? `${plural(n, 'note')} reviewed` : 'Nothing reviewed') : d === today && did ? `${did} of ${plural(n, 'note')} done` : plural(n, 'note');
  const add = (e) => { e.preventDefault(); const v = text.trim(); if (v) { api.addPlan(iso(d), v); setText(''); } };
  return (
    <>
      <h2>{d === today ? 'Today' : `${fmt(d, { weekday: 'long' })} ${short(d)}`}</h2><p className="xr-sub">{sub}</p>
      {mix.length > 0 && <ul className="xr-mx">{mix.slice(0, 4).map(([s, k]) => (
        <li key={s} data-done={(done.get(s) || 0) >= k || undefined} data-next={s === next || undefined}>{s}<span>{s === next ? 'Next, ' : ''}{k}</span></li>))}
        {mix.length > 4 && <li><span>{plural(mix.length - 4, 'more system')}</span></li>}</ul>}
      {tests.filter(x => x.test_date === iso(d)).map(x => <Row key={x.id} value={x.score !== null ? `${x.score} of ${x.out_of}` : 'Test day'} onClick={() => onEdit(x)}>{x.name}</Row>)}
      {plans.filter(p => p.day === iso(d)).map(p => (
        <div key={p.id} className="xr-ln">{p.body}<button type="button" className="xr-ic" aria-label={`Remove ${p.body}`} onClick={() => api.removePlan(p.id)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></div>))}
      {!past && <>
        <form onSubmit={add}><input type="text" value={text} onChange={e => setText(e.target.value)} aria-label="Add a plan" placeholder="Add a plan, like Renal, 2 hours" maxLength={80} autoComplete="off" enterKeyHint="done" />
          {text.trim() && <button className="xr-btn">Add plan</button>}</form>
        <Row className="xr-ln--act" onClick={() => api.setOff(iso(d), !free)}>{free ? 'Study this day' : 'Take it off'}</Row></>}
    </>
  );
}

export function ShortSheet({ sum, plan, reviewedToday, api, onLighter }) {
  const { today, exam, quota, did } = plan;
  const n = buildPlan({ ...sum, settings: { ...(sum.settings || {}), cap_day: null } }, exam, today, reviewedToday).quota;
  const sizes = [...new Set([n, Math.round(n * 0.7), Math.round(n * 0.35), 0])].filter(v => v === 0 ? !did : v >= did);
  const moved = n - quota;
  return (
    <>
      <h2>Short on time?</h2>
      <div className="xr-size" role="group" aria-label="Notes for today">{sizes.map(v => (
        <button key={v} type="button" className={`mb-keep-shape${v ? '' : ' w'}`} aria-pressed={quota === v}
          onClick={() => api.setSettings(v === n ? { cap_day: null, cap_notes: null } : { cap_day: iso(today), cap_notes: v })}>{v ? num(v) : 'Not today'}</button>))}</div>
      <p className="xr-sub" style={{ minHeight: '2.9em' }}>{moved > 0 ? `${plural(moved, 'note')} spread over your other days, now ${num(plan.need)} a day.` : 'Notes you rated Again or Hard come first.'}</p>
      <Row value={`${num(plan.need)} a day`} onClick={onLighter}>Make every day lighter</Row>
    </>
  );
}

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function LighterSheet({ sum, plan, api, onDate }) {
  const [open, setOpen] = useState(false);
  const { st, today, exam } = plan, rest = st.weekdays_off, skip = st.skipped;
  const day = (i) => {
    const next = rest.includes(i) ? rest.filter(x => x !== i) : [...rest, i].sort();
    if (next.length < 7) api.setSettings({ weekdays_off: next });
  };
  const system = (name) => {
    const next = skip.includes(name) ? skip.filter(x => x !== name) : [...skip, name];
    if (sum.systems.some(x => !next.includes(x.name))) api.setSettings({ skipped: next });
  };
  return (
    <>
      <h2 aria-live="polite">{num(plan.need)} a day</h2><p className="xr-sub">Days you study</p>
      <div className="xr-wdays" role="group" aria-label="Days you study">{WEEK.map((w, i) => (
        <button key={w} type="button" className="mb-keep-shape" aria-label={w} aria-pressed={!rest.includes(i)} onClick={() => day(i)}>{w[0]}</button>))}</div>
      <Row aria-expanded={open} value={skip.length ? `${skip.length} skipped` : ''} onClick={() => setOpen(!open)}>Skip a system</Row>
      {open && <div className="xr-chips">{weakestFirst(sum.systems).map(x => <button key={x.name} type="button" className="xr-chip" aria-pressed={skip.includes(x.name)} onClick={() => system(x.name)}>{x.name}</button>)}</div>}
      <label className="xr-ln">Exam date<input type="date" min={iso(today + 1)} defaultValue={iso(exam)} onChange={e => { if (e.target.value && parse(e.target.value) > today) onDate(e.target.value); }} /></label>
    </>
  );
}

export function TestSheet({ test, cms, examId, exam, today, tests, onSave, onDelete }) {
  const cat = catalogue(examId), listed = cat.list.filter(a => !tests.some(x => x.name === a[0]));
  const pickOf = (v, date) => {
    const a = cat.list.find(r => r[0] === v);
    if (a) return { name: a[0], kind: a[1], out_of: a[2], subject: null, test_date: date };
    if (v === 'own') return { name: '', kind: 'Own', out_of: 100, subject: null, test_date: date };
    const c = v.slice(4), n = tests.filter(x => x.subject === c).length;
    return { name: v + (n ? ` ${n + 1}` : ''), kind: 'CMS', out_of: CMS_OUT_OF, subject: c, test_date: date };
  };
  const last = exam !== null && exam > today ? exam - 1 : null;
  const [pick, setPick] = useState(() => (cms ? `CMS ${CMS.find(([c]) => !tests.some(x => x.subject === c))?.[0] || CMS[0][0]}` : listed[0]?.[0] || 'own'));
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
      <h2><input type="text" aria-label="Test name" placeholder="Test name" maxLength={40} autoComplete="off" value={x.name} onChange={e => set({ name: e.target.value })} /></h2>
      {!test && cat.list.length > 0 && <label className="xr-ln">Test<select value={pick} onChange={e => choose(e.target.value)}>
        {listed.length > 0 && <optgroup label="Full mocks">{listed.map(a => <option key={a[0]}>{a[0]}</option>)}</optgroup>}
        {cat.cms && <optgroup label="CMS">{CMS.map(([c]) => <option key={c} value={`CMS ${c}`}>{c}</option>)}</optgroup>}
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
