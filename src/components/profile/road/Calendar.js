// components/profile/road/Calendar.js
//
// One month at a time: darker means more notes. Tapping a day shows it below.
// The month grid and its keyboard movement follow the calendar in BoardUI
// (boardui.com, MIT, © 2026 Mertcan Dundar Esmergul).
import React, { useLayoutEffect, useRef, useState } from 'react';
import { dayOf, dow, fmt, iso, isFull, num, parse, plural } from '../../../lib/examRoad';
import { play } from './helix';

const Arrow = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const monthOf = (d) => { const x = new Date(d * 86400000); return x.getUTCFullYear() * 12 + x.getUTCMonth(); };
const firstDay = (m) => dayOf(Math.floor(m / 12), (m % 12) + 1, 1);

function DayBox({ d, plan, name, tests, plans, days, api, onTest, onOff }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const { today, exam, by, did, off } = plan, past = d < today;
  const n = past ? days[iso(d)] || 0 : by[d] || 0, day = d === today ? 'Today' : fmt(d, { weekday: 'short', day: 'numeric', month: 'short' });
  const mine = tests.filter(x => x.test_date === iso(d)), written = plans.filter(p => p.day === iso(d));
  const mix = past || d >= exam ? [] : plan.mix(d), more = mix.slice(2).reduce((a, x) => a + x[1], 0);
  const what = d === exam ? name : d > exam ? 'after your exam' : past ? (n ? `${plural(n, 'note')} reviewed` : 'nothing reviewed') : d === today && did ? `${did} of ${plural(n, 'note')} done` : n ? plural(n, 'note') : 'day off';
  const add = (e) => { e.preventDefault(); const v = text.trim(); setAdding(false); setText(''); if (v) api.addPlan(iso(d), v); };
  if (adding) {
    return (
      <form className="xr-dayb" onSubmit={add} onKeyDown={e => { if (e.key === 'Escape') setAdding(false); }}>
        <input type="text" autoFocus value={text} onChange={e => setText(e.target.value)} aria-label={`Your plan for ${day}`} placeholder="Renal, 2 hours" maxLength={80} autoComplete="off" enterKeyHint="done" />
        <button className="xr-btn">Add</button></form>);
  }
  return (
    <div className="xr-dayb">
      <div className="xr-dayt" aria-live="polite">
        <p><b>{day}</b>, {what}</p>
        {mine.map(x => <button key={x.id} type="button" className="xr-dayl mb-keep-shape" onClick={() => onTest(x)}><i />{x.name}{x.score !== null && `, ${x.score} of ${x.out_of}`}</button>)}
        {written.map(p => <p key={p.id} className="xr-dayl">{p.body}<button type="button" aria-label={`Remove ${p.body}`} onClick={() => api.removePlan(p.id)}><Arrow d="M7 7l10 10M17 7L7 17" /></button></p>)}
        {!mine.length && !written.length && mix.length > 0 && <p className="xr-dayl">{mix.slice(0, 2).map(([s, k]) => `${s} ${k}`).join(', ')}{more ? ` and ${more} more` : ''}</p>}
      </div>
      {!past && d < exam && <div className="xr-dayg"><button type="button" className="xr-link" onClick={() => setAdding(true)}>Add plan</button>
        <button type="button" className="xr-link" onClick={() => onOff(d, !off(d))}>{off(d) ? 'Study' : 'Day off'}</button></div>}
    </div>
  );
}

export default function Calendar({ plan, name, tests, plans, days, api, gridRef, onTest, onOff, openDay }) {
  const { today, exam, start, by, need, did } = plan;
  const [sel, setSel] = useState(openDay >= today ? openDay : today); // a day tapped on the Dashboard
  const [month, setMonth] = useState(() => monthOf(sel));
  const from = Math.min(monthOf(start), monthOf(today)), to = monthOf(exam), m = Math.max(from, Math.min(to, month));
  const focus = useRef(false), ring = useRef(null), slide = useRef(0), day = useRef(null);
  const first = firstDay(m), count = firstDay(m + 1) - first;

  useLayoutEffect(() => { if (openDay >= today) gridRef.current.scrollIntoView({ block: 'center' }); }, []); // on arrival only
  useLayoutEffect(() => {
    if (focus.current) { focus.current = false; gridRef.current.querySelector(`[data-d="${sel}"]`)?.focus({ preventScroll: true }); }
    const to_ = gridRef.current.querySelector('.xr-sel')?.getBoundingClientRect(), was = ring.current;
    ring.current = null;
    if (was && to_) { // the ring glides to the day that was tapped
      play(gridRef.current.querySelector('.xr-sel'), [{ transform: `translate(${was.left - to_.left}px, ${was.top - to_.top}px)` }, {}], { duration: 260 });
      play(day.current, [{ opacity: 0, transform: 'translateY(4px)' }, {}], { duration: 200 });
    }
  }, [sel, m, gridRef]);
  useLayoutEffect(() => {
    const dx = slide.current;
    slide.current = 0;
    if (dx) gridRef.current.querySelectorAll('.xr-d').forEach((el, i) => { const c = i % 7; play(el, [{ opacity: 0, transform: `translateX(${dx * 14}px) scale(.92)` }, {}], { delay: (dx > 0 ? c : 6 - c) * 16 + Math.floor(i / 7) * 22, duration: 280 }); });
  }, [m, gridRef]);

  const pick = (d) => { ring.current = gridRef.current.querySelector('.xr-sel')?.getBoundingClientRect() || null; setSel(d); };
  const turn = (dx) => { slide.current = dx; setMonth(m + dx); };
  const key = (e) => {
    const d = +e.target.dataset.d;
    if (!d) return;
    const n = { ArrowRight: d + 1, ArrowLeft: d - 1, ArrowDown: d + 7, ArrowUp: d - 7, Home: d - dow(d), End: d - dow(d) + 6, PageUp: d - 28, PageDown: d + 28 }[e.key];
    if (n === undefined) return;
    e.preventDefault();
    if (n < firstDay(from) || n >= firstDay(to + 1)) return;
    focus.current = true; setSel(n); setMonth(monthOf(n));
  };

  const past_ = Object.values(days).filter(Boolean), usual = past_.reduce((a, b) => a + b, 0) / Math.max(1, past_.length);
  const inView = sel >= first && sel < first + count;
  const cell = (d) => {
    const past = d < today, n = past ? days[iso(d)] || 0 : d < exam ? by[d] || 0 : 0, doneNow = d === today && did >= n && n > 0;
    const test = tests.find(x => isFull(x) && parse(x.test_date) === d), written = plans.some(p => p.day === iso(d));
    // Done days in full colour, against a usual study day; planned ones in a tint, against the plan.
    const v = n / Math.max(1, past || doneNow ? usual : need), tone = !n ? '' : past || doneNow ? (v < 0.6 ? 'p1' : v < 0.95 ? 'p2' : 'p3') : v < 0.75 ? 'f1' : v <= 1.2 ? 'f2' : 'f3';
    const label = `${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${d === exam ? name : d > exam ? 'after your exam' : past ? `${plural(n, 'note')} reviewed` : n ? `${plural(n, 'note')} planned` : 'day off'}${test ? `, ${test.name}` : ''}${written ? ', has a plan' : ''}`;
    return (
      <button key={d} type="button" className={`xr-d mb-keep-shape ${tone}`} data-d={d} data-n={!past && n && !doneNow ? n : undefined} data-exam={d === exam || undefined} aria-current={d === today ? 'date' : undefined}
        aria-pressed={d === sel} aria-label={label} tabIndex={d === (inView ? sel : first) ? 0 : -1} onClick={() => pick(d)}>
        {num(+fmt(d, { day: 'numeric' }))}{d !== exam && (test ? <i /> : written ? <i className="w" /> : null)}{d === sel && <b className="xr-sel" />}
      </button>);
  };
  const y = Math.floor(m / 12);

  return (
    <section className="xr-p xr-cal" aria-label="Study calendar">
      <div className="xr-hd"><h2 aria-live="polite">{fmt(first, { month: 'long', ...(y === Math.floor(monthOf(today) / 12) || to - from < 12 ? {} : { year: 'numeric' }) })}</h2>
        <div className="xr-mv"><button type="button" aria-label="Previous month" disabled={m <= from} onClick={() => turn(-1)}><Arrow d="M14 6l-6 6 6 6" /></button>
          <button type="button" aria-label="Next month" disabled={m >= to} onClick={() => turn(1)}><Arrow d="M10 6l6 6-6 6" /></button></div></div>
      <div className="xr-wk xr-wk--h" aria-hidden="true">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <span key={i}>{x}</span>)}</div>
      <div ref={gridRef} className="xr-wk xr-grid" onKeyDown={key}>{Array.from({ length: dow(first) }, (_, i) => <span key={`s${i}`} />)}{Array.from({ length: count }, (_, i) => cell(first + i))}</div>
      <div ref={day}><DayBox key={sel} d={sel} plan={plan} name={name} tests={tests} plans={plans} days={days} api={api} onTest={onTest} onOff={onOff} /></div>
    </section>
  );
}
