// components/profile/road/MockTests.js
//
// The next test, the last score against the target, and in a sheet the whole
// list. Each test keeps its own scale; nothing is converted or predicted.
import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { aim, byDate, catalogue, CMS, cmsForm, cmsForms, fmt, iso, isFull, latestMock, missingTests, parse, plural, short, spaceDays } from '../../../lib/examRoad';
import { newId } from '../../../lib/examRoadStore';
import { calm, play } from './helix';
import { scrollerOf } from './Sheet';

export const okScore = (v, max) => /^\d+$/.test(v) && +v <= max;
const longDay = (iso_) => fmt(parse(iso_), { weekday: 'long', day: 'numeric', month: 'long' });
const isNext = (x) => x.score === null;

/** The share right on each mock, against the target. The dotted line is the climb still to make, not a prediction. */
function Curve({ mocks, target }) {
  const W = 300, H = 84, v = mocks.map(x => x.score / x.out_of), low = Math.min(target, ...v), high = Math.max(target, ...v), pad = Math.max(0.02, (high - low) * 0.12);
  const y = (k) => 8 + ((high + pad - k) / (high - low + 2 * pad)) * (H - 16), x = (i) => 8 + i * Math.min(56, 180 / Math.max(1, mocks.length - 1));
  const last = v.length - 1, ty = y(target);
  let d = `M${x(0)},${y(v[0])}`;
  for (let i = 1; i <= last; i++) { const m = (x(i - 1) + x(i)) / 2; d += `C${m},${y(v[i - 1])} ${m},${y(v[i])} ${x(i)},${y(v[i])}`; }
  const under = v[last] < target;
  return (
    <svg className="xr-cv" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <clipPath id="xr-under"><rect x="0" y={ty} width={W} height={H} /></clipPath>
      <path className="ga" clipPath="url(#xr-under)" d={`${d}${under ? `L${W - 8},${ty}` : ''}V${ty}H${x(0)}Z`} />
      <path className="tg" d={`M8,${ty}H${W - 8}`} />
      {under && <path className="ds" d={`M${x(last)},${y(v[last])}L${W - 8},${ty}`} />}
      <path className="ln" pathLength="1" d={d} />
      {mocks.map((m, i) => <circle key={m.id} cx={x(i)} cy={y(v[i])} r={i === last ? 6 : 4.5} />)}
    </svg>
  );
}

/** Adds every test of one kind the exam has, evenly spaced. */
function addAll({ examId, kind, tests, exam, today, off, change, onNotify }) {
  const missing = missingTests(examId, tests, kind), full = tests.filter(isFull);
  const taken = new Set((kind === 'cms' ? full : tests).map(x => parse(x.test_date)));
  const days = spaceDays(missing.length, { today, exam, off, taken, share: kind === 'cms' });
  if (!days) { onNotify('Not enough study days left for all of them. Add the ones you want instead', 'warn'); return; }
  change([...tests, ...missing.map((m, i) => ({ id: newId(), exam: examId, ...m, test_date: iso(days[i]), score: null }))], `${plural(missing.length, 'test')} added`);
}

export default function MockTests({ examId, exam, today, off, tests, target, fresh, covered, change, onNotify, onAll, onAdd }) {
  const mocks = tests.filter(x => isFull(x) && x.score !== null).sort(byDate).slice(-6), last = latestMock(tests);
  const full = tests.filter(x => isFull(x) && isNext(x)).sort(byDate), cms = tests.filter(x => !isFull(x) && isNext(x)).sort(byDate)[0];
  const soon = [...full.slice(1, 3), ...(cms ? [cms] : [])].sort(byDate);
  const next = full[0], goal = last ? aim(last.out_of, target) : 0, gap = last ? goal - last.score : 0;
  const all = missingTests(examId, tests, 'mock').length, upcoming = exam !== null && exam > today;

  // The line draws itself on arrival and after a new score, once no sheet covers it.
  const box = useRef(null), seen = useRef(fresh ? '' : `${last?.id}${last?.score}`), key = `${last?.id}${last?.score}`;
  useEffect(() => {
    if (covered || !last || seen.current === key) return undefined;
    const wait = seen.current ? 80 : 350;
    seen.current = key;
    const $ = (s) => box.current.querySelector(s);
    play($('.ln'), [{ strokeDasharray: '1', strokeDashoffset: 1 }, { strokeDasharray: '1', strokeDashoffset: 0 }], { delay: wait, duration: 1000, easing: 'cubic-bezier(.77,0,.175,1)' });
    play($('.ds'), [{ opacity: 0 }, {}], { delay: wait + 950, duration: 450 });
    play($('.ga'), [{ opacity: 0 }, {}], { delay: wait + 750, duration: 600 });
    box.current.querySelectorAll('circle').forEach((el, i, a) => {
      el.style.transformOrigin = `${el.getAttribute('cx')}px ${el.getAttribute('cy')}px`;
      play(el, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'scale(1.25)', opacity: 1, offset: 0.6 }, { transform: 'none' }], { delay: wait + 120 + (i * 760) / a.length, duration: 320 });
    });
    if (calm()) return undefined;
    const el = $('[data-score]'), score = last.score, t = performance.now() + wait;
    let raf = requestAnimationFrame(function up(now) {
      const u = Math.max(0, Math.min(1, (now - t) / 1000));
      el.textContent = Math.round(score * (1 - (1 - u) ** 4));
      if (u < 1) raf = requestAnimationFrame(up);
    });
    return () => { cancelAnimationFrame(raf); el.textContent = score; };
  }, [covered, key, last]);

  return (
    <section ref={box} className="xr-p" aria-label="Mock tests">
      <div className="xr-hd"><h2>Mock tests</h2>{tests.length > 0 && <button type="button" className="xr-link" onClick={() => onAll('mock')}>See all</button>}</div>
      {next ? <><div className="xr-nx">{next.name}</div>
        <p className="xr-mu">{longDay(next.test_date)}</p>
        {parse(next.test_date) <= today && <button type="button" className="xr-link xr-addscore" onClick={() => onAll('mock')}>Add your score</button>}</>
        : <div className="xr-nx">{mocks.length ? 'All done' : 'No mocks yet'}</div>}
      {last && <div className="xr-gap">
        <div><span>{last.name} <b data-score="">{last.score}</b> of {last.out_of}</span><span>Target <b>{goal}</b></span></div>
        <Curve mocks={mocks} target={target} />
        <p className="xr-mu">{gap > 0 ? `${gap} more right to reach it` : 'You’re on target'}</p></div>}
      {!tests.some(isFull) && (all > 0 && upcoming
        ? <><p className="xr-mu">{all} tests, evenly spaced until your exam.</p><button type="button" className="xr-btn xr-btn--gap" onClick={() => addAll({ examId, kind: 'mock', tests, exam, today, off, change, onNotify })}>Plan my mocks</button></>
        : <><p className="xr-mu">Add one to see your scores against your target.</p><button type="button" className="xr-btn xr-btn--gap" onClick={onAdd}>Add a test</button></>)}
      {soon.length > 0 && <div className="xr-up">{soon.map(x => (
        <button key={x.id} type="button" className="xr-rw mb-keep-shape" onClick={() => onAll(isFull(x) ? 'mock' : 'cms')}><i data-cms={!isFull(x) || undefined} /><span>{x.name}</span><span>{short(parse(x.test_date))}</span></button>))}</div>}
    </section>
  );
}

const Grip = () => <svg viewBox="0 0 18 18" aria-hidden="true">{[4, 9, 14].flatMap(y => [6, 12].map(x => <circle key={`${x}${y}`} cx={x} cy={y} r="1.6" />))}</svg>;

/** Rows that change places: by their handle, or with the arrow keys on it. */
function useSort(list, move) {
  const drag = useRef(null), refocus = useRef(null);
  const shift = () => {
    const g = drag.current, y = g.y + g.pane.scrollTop - g.top - g.y0;
    g.el.style.transform = `translateY(${y}px)`;
    const to = Math.max(0, Math.min(g.rows.length - 1, g.i + Math.round(y / g.h)));
    if (to === g.to) return;
    g.to = to;
    g.rows.forEach((e, k) => { if (k !== g.i) e.style.transform = k > g.i && k <= to ? `translateY(${-g.h}px)` : k < g.i && k >= to ? `translateY(${g.h}px)` : ''; });
  };
  const roll = () => {
    const g = drag.current;
    if (!g) return;
    const r = g.pane.getBoundingClientRect(), v = g.y < r.top + 90 && g.y < g.y0 - 8 ? -8 : g.y > r.bottom - 90 && g.y > g.y0 + 8 ? 8 : 0;
    if (v) { g.pane.scrollTop += v; shift(); }
    requestAnimationFrame(roll);
  };
  const grab = (e, i) => {
    if (drag.current || e.button) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rows = [...list.current.querySelectorAll('[data-move]')], pane = scrollerOf(list.current), was = rows[i].getBoundingClientRect().top;
    list.current.setAttribute('data-sorting', ''); // folds an open subject, so every row is one height
    pane.scrollTop -= was - rows[i].getBoundingClientRect().top;
    drag.current = { el: rows[i], rows, i, to: i, h: rows[1] ? rows[1].offsetTop - rows[0].offsetTop : 60, y: e.clientY, y0: e.clientY, pane, top: pane.scrollTop };
    rows[i].setAttribute('data-lift', '');
    roll();
  };
  const drop = (e) => {
    const g = drag.current;
    if (!g) return;
    drag.current = null;
    const same = e.type === 'pointercancel' || g.to === g.i;
    if (!same) { g.rows.forEach(r => { r.style.transition = 'none'; }); flushSync(() => move(g.i, g.to)); } // the new order is already where the rows are
    g.rows.forEach(r => { r.style.transform = ''; });
    g.el.removeAttribute('data-lift');
    list.current.removeAttribute('data-sorting');
    if (!same) requestAnimationFrame(() => requestAnimationFrame(() => g.rows.forEach(r => { r.style.transition = ''; })));
  };
  useEffect(() => () => { drag.current = null; }, []);
  useEffect(() => { if (refocus.current !== null) { list.current.querySelectorAll('.xr-gr')[refocus.current]?.focus(); refocus.current = null; } });
  return {
    area: { ref: list, onPointerMove: (e) => { if (drag.current) { drag.current.y = e.clientY; shift(); } }, onPointerUp: drop, onPointerCancel: drop },
    grip: (name, i, count) => (
      <button type="button" className="xr-gr mb-keep-shape" aria-label={`Move ${name}, ${i + 1} of ${count}. Use the up and down arrows`} onPointerDown={e => grab(e, i)}
        onKeyDown={e => { const v = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!v) return; e.preventDefault(); if (i + v >= 0 && i + v < count) { refocus.current = i + v; move(i, i + v); } }}><Grip /></button>),
  };
}

function Score({ x, label, onSave }) {
  const [bad, setBad] = useState(false);
  const save = (e) => {
    const v = e.currentTarget.value.trim();
    if (v === String(x.score ?? '')) return setBad(false);
    if (v && !okScore(v, x.out_of)) { e.currentTarget.value = x.score ?? ''; return setBad(true); }
    setBad(false);
    return onSave(v ? +v : null);
  };
  return <input key={x.score} className="xr-k" type="text" inputMode="numeric" maxLength={3} autoComplete="off" defaultValue={x.score ?? ''} placeholder={bad ? `0-${x.out_of}` : `/ ${x.out_of}`} aria-label={`${label} score, out of ${x.out_of}`}
    aria-invalid={bad || undefined} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} onBlur={save} />;
}

export function TestsSheet({ tab, setTab, examId, exam, today, off, tests, target, api, undo, setUndo, change, onNotify, onEdit }) {
  const cat = catalogue(examId), cms = tab === 'cms' && cat.cms, upcoming = exam !== null && exam > today;
  const full = tests.filter(isFull).sort(byDate), coming = full.filter(isNext), done = full.filter(x => !isNext(x));
  const list = useRef(null);
  const [say, setSay] = useState('');
  const [open, setOpen] = useState(CMS[0]);

  const write = (days) => tests.map(x => (days.has(x.id) && days.get(x.id) !== x.test_date ? { ...x, test_date: days.get(x.id) } : x));
  // The order is the user's, the dates stay put: a moved test takes the date of the place it lands in.
  const moveFull = (i, k) => {
    const order = [...coming], days = coming.map(x => parse(x.test_date));
    order.splice(k, 0, order.splice(i, 1)[0]);
    for (let n = 1; n < days.length; n++) if (days[n] <= days[n - 1] && (exam === null || days[n - 1] + 1 < exam)) days[n] = days[n - 1] + 1; // two on one day would keep their old order
    change(write(new Map(order.map((x, n) => [x.id, iso(days[n])]))), 'Order changed');
    setSay(`${order[k].name} moved to ${short(days[k])}`);
  };
  // Subjects follow the dates of the forms still to take.
  const nextForms = (s) => cmsForms(tests, s).filter(x => x && isNext(x));
  const firstDay = (s) => nextForms(s).map(x => x.test_date).sort()[0] || '9999';
  const subjects = [...CMS].sort((a, b) => (firstDay(a) < firstDay(b) ? -1 : firstDay(a) > firstDay(b) ? 1 : 0)), movable = subjects.filter(s => nextForms(s).length);
  const moveCms = (i, k) => {
    const order = [...movable], days = movable.flatMap(nextForms).map(x => x.test_date).sort();
    order.splice(k, 0, order.splice(i, 1)[0]);
    change(write(new Map(order.flatMap(nextForms).map((x, n) => [x.id, days[n]]))), 'Order changed');
    setSay(`${order[k]} is now number ${k + 1}`);
  };
  const sort = useSort(list, cms ? moveCms : moveFull);

  const score = (x, v) => {
    const row = { ...x, score: v, ...(v === null ? {} : { test_date: iso(Math.min(parse(x.test_date), today)) }) };
    change(tests.some(y => y.id === x.id) ? tests.map(y => (y.id === x.id ? row : y)) : [...tests, row], v === null ? `${x.name} score removed` : `${x.name} saved`);
  };
  const base = cat.base, now = Math.round(target * base);
  const aimAt = (v) => api.setSettings({ target: Math.max(0.3, Math.min(1, ((Math.round((target * base) / 5) + v) * 5) / base)) });
  const missing = missingTests(examId, tests, cms ? 'cms' : 'mock');

  return (
    <>
      <h2>Mock tests</h2>
      {cat.cms && <div className="xr-sg" data-second={cms || undefined} role="group" aria-label="Which tests"><i />{[['mock', 'Full mocks'], ['cms', 'CMS']].map(([k, v]) => (
        <button key={k} type="button" aria-pressed={(k === 'cms') === cms} onClick={() => setTab(k)}>{v}</button>))}</div>}
      {undo && <div className="xr-nt" role="status">{undo.msg}<button type="button" className="xr-link" onClick={() => { const u = undo; setUndo(null); api.setTests(u.tests); }}>Undo</button></div>}
      {!cms && <div className="xr-goal">Target<span><button type="button" aria-label="Lower target" onClick={() => aimAt(-1)}>&minus;</button><b role="status">{now} of {base}</b><button type="button" aria-label="Raise target" onClick={() => aimAt(1)}>+</button></span></div>}
      <div key={cms ? 'c' : 'm'} {...sort.area}>
        {!cms && [...done, ...coming].map(x => {
          const i = coming.indexOf(x);
          return (
            <div key={x.id} className="xr-ts" data-move={i >= 0 ? '' : undefined}>
              {i >= 0 && coming.length > 1 ? sort.grip(x.name, i, coming.length) : <span className="xr-dot" />}
              <button type="button" className="xr-nm mb-keep-shape" onClick={() => onEdit(x)}>{x.name}<small>{short(parse(x.test_date))}</small></button>
              <Score x={x} label={x.name} onSave={v => score(x, v)} />
            </div>);
        })}
        {cms && [...movable, ...subjects.filter(s => !movable.includes(s))].map(s => {
          const forms = cmsForms(tests, s), i = movable.indexOf(s), n = forms.filter(x => x && !isNext(x)).length, on = open === s;
          return (
            <div key={s} className="xr-cs" data-move={i >= 0 ? '' : undefined} >
              <div className="xr-ch">{i >= 0 && movable.length > 1 ? sort.grip(s, i, movable.length) : <span className="xr-dot" />}
                <button type="button" className="xr-cn mb-keep-shape" aria-expanded={on} onClick={() => setOpen(on ? null : s)}>{s}<span role="img" aria-label={`${n} of ${forms.length} forms done`}>{forms.map((x, j) => <i key={j} data-on={(x && !isNext(x)) || undefined} />)}</span></button></div>
              {on && <div className="xr-fm">{forms.map((x, j) => {
                const row = x || { id: newId(), exam: examId, ...cmsForm(s, j), test_date: iso(today), score: null };
                return <div key={j}><span>Form {j + 1}</span><Score x={row} label={`${s} form ${j + 1}`} onSave={v => { if (x || v !== null) score(row, v); }} />
                  {x ? <button type="button" aria-label={`${s} form ${j + 1}, ${short(parse(x.test_date))}. Change date`} onClick={() => onEdit(x)}>{short(parse(x.test_date))}</button> : <em />}</div>;
              })}</div>}
            </div>);
        })}
      </div>
      {missing.length > 0 && upcoming && (cms ? !coming.length || !movable.length : !full.length) && <button type="button" className="xr-btn" onClick={() => addAll({ examId, kind: cms ? 'cms' : 'mock', tests, exam, today, off, change, onNotify })}>
        {cms ? `Give all ${missing.length} forms a date` : `Add all ${missing.length}, evenly spaced`}</button>}
      {!cms && <button type="button" className="xr-link xr-new" onClick={() => onEdit(null)}>Add a test</button>}
      <div className="xr-vh" role="status">{say}</div>
    </>
  );
}
