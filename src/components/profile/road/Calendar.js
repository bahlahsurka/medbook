// components/profile/road/Calendar.js
//
// Every note has a day. The month grid and its keyboard movement follow the
// calendar in BoardUI (boardui.com, MIT, © 2026 Mertcan Dundar Esmergul).
import React, { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { byDate, dow, fmt, iso, isFull, LIGHT_DAYS, num, parse, plural, short } from '../../../lib/examRoad';
import { chartRange } from './dotField';
import { scrollerOf } from './Sheet';

const FITS = 25; // more notes than this in one day are written as a number

export default function Calendar({ plan, name, tests, plans, days, selected, fold, setFold, view, setView, onDay }) {
  const { today, exam, start, total, by, off } = plan;
  const { early, full } = view;
  const [at, setAt] = useState(today);
  const box = useRef(null), more = useRef(null);
  const thisWeek = today - dow(today), w0 = chartRange(plan).w0;
  const from = early && !fold ? w0 : thisWeek;
  const cut = fold ? thisWeek + (thisWeek + 6 - today < 2 ? 14 : 7) : full ? Infinity : thisWeek + 28;
  const onDayTests = (d) => tests.filter(x => x.test_date === iso(d)).sort((a, b) => isFull(b) - isFull(a));
  const hasPlan = (d) => plans.some(p => p.day === iso(d));
  const reviewed = (d) => days[iso(d)] || 0;

  const toggle = () => {
    const y = more.current.getBoundingClientRect().top, first = thisWeek + 28;
    flushSync(() => setView({ early, full: !full }));
    if (!full) { setAt(first); box.current.querySelector(`[data-d="${first}"]`)?.focus({ preventScroll: true }); return; }
    scrollerOf(box.current).scrollTop += more.current.getBoundingClientRect().top - y; // the button stays under the finger
    more.current.focus({ preventScroll: true });
  };
  const key = (e) => {
    const d = +e.target.dataset.d;
    if (!d) return;
    const n = { ArrowRight: d + 1, ArrowLeft: d - 1, ArrowDown: d + 7, ArrowUp: d - 7, Home: d - dow(d), End: d - dow(d) + 6 }[e.key];
    const to = n !== undefined && box.current.querySelector(`[data-d="${n}"]`);
    if (to) { e.preventDefault(); setAt(n); to.focus(); }
  };

  const cell = (d) => {
    if (d < start) return <span key={d} />;
    const past = d < today, free = !past && off(d), n = past ? plan.doneBy[d] || 0 : by[d] || 0, test = onDayTests(d)[0];
    const date = +fmt(d, { day: 'numeric' }), first = date === 1 || d === from || (d === start && early);
    const label = `${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${free && !n ? 'day off' : past ? `${plural(reviewed(d), 'note')} reviewed` : `${plural(n, 'note')} planned`}${test ? `, ${test.name}` : ''}${hasPlan(d) ? ', has a plan' : ''}`;
    return (
      <button key={d} type="button" className={`xr-day mb-keep-shape${d === today ? ' xr-day--today' : ''}`} data-d={d} data-dots={n && n <= FITS ? d : undefined}
        data-sel={selected === d || undefined} tabIndex={d === at ? 0 : -1} aria-label={label} onFocus={() => setAt(d)} onClick={() => onDay(d)}>
        <span>{d === today ? 'Today' : first ? <b>{date} {fmt(d, { month: 'short' })}</b> : date}
          {test ? <i className={isFull(test) ? 't' : 'c'} /> : hasPlan(d) ? <i /> : null}</span>
        {free && !n ? <em>Off</em> : n > FITS ? <em>{num(n)}</em> : null}
      </button>
    );
  };

  const rows = [];
  for (let w = from; w <= exam; w += 7) {
    if (w >= cut && w + 7 <= exam) {
      const skipped = Math.floor((exam - w) / 7), next = tests.filter(x => isFull(x) && x.score === null).sort(byDate);
      const marks = (fold ? next.filter(x => parse(x.test_date) >= today && parse(x.test_date) < exam).slice(0, 1)
        : next.filter(x => parse(x.test_date) >= w && parse(x.test_date) < exam).slice(0, 3)).map(x => [parse(x.test_date), x.name, false]);
      if (!fold && exam - LIGHT_DAYS >= w) marks.push([exam - LIGHT_DAYS, 'Lighter last week', true]);
      if (marks.length) {
        rows.push(
          <div key="marks" className="xr-cps">{marks.sort((a, b) => a[0] - b[0]).map(([d, label, light]) => (
            <button key={d + label} type="button" className="xr-cp mb-keep-shape" onClick={() => onDay(d)}><i className={light ? 'w' : undefined} />
              <span>{label}<small>{short(d)}, {num(plan.beforeDay(d))} of {num(total)} notes done</small></span></button>))}
          </div>);
      }
      if (!fold) rows.push(<button key="more" ref={more} type="button" className="xr-more" onClick={toggle}>Show all {plural(skipped, 'week')}</button>);
      w += (skipped - 1) * 7;
      continue;
    }
    const cells = [];
    for (let d = w; d < Math.min(w + 7, exam); d++) cells.push(cell(d));
    if (cells.length) rows.push(<div key={w} className="xr-wk">{cells}</div>);
    if (exam < w + 7) rows.push(<div key="exam" className="xr-exam"><span>{name}</span><span>{short(exam)}</span></div>);
  }
  if (full && !fold && exam >= thisWeek + 35) rows.push(<button key="more" ref={more} type="button" className="xr-more" onClick={toggle}>Show fewer weeks</button>);

  return (
    <section className="xr-road" aria-label="Study calendar">
      <div className="xr-hd">
        <h2><button type="button" className="xr-foldbtn" aria-expanded={!fold} aria-controls="xr-days" onClick={() => setFold(!fold)}>Every note has a day
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button></h2>
        {!fold && w0 < thisWeek && <button type="button" className="xr-quiet" aria-label={early ? 'Hide earlier weeks' : 'Show earlier weeks'} onClick={() => setView({ early: !early, full })}>{early ? 'Hide' : 'Earlier'}</button>}
      </div>
      <div className="xr-wd" aria-hidden="true">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <span key={i}>{x}</span>)}</div>
      <div id="xr-days" ref={box} onKeyDown={key}>{rows}</div>
    </section>
  );
}
