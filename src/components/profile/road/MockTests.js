// components/profile/road/MockTests.js
//
// The mocks this exam offers, in the order to take them, and the scores so far.
// Each test keeps its own scale; nothing is converted or predicted.
import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { aim, byDate, catalogue, CMS, iso, isFull, missingTests, parse, plural, short, fmt, spaceDays } from '../../../lib/examRoad';
import { newId } from '../../../lib/examRoadStore';
import { scrollerOf, useReveal, useWidth } from './Sheet';

const Icon = ({ d, children }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} />{children}</svg>;
export const okScore = (v, max) => /^\d+$/.test(v) && +v <= max;

function Chart({ mocks, count, target, exam, at, onPick }) {
  const [box, W] = useWidth();
  const down = useRef(false);
  const last = mocks[mocks.length - 1], sel = mocks.find(x => x.id === at) || last;
  const H = W < 560 ? 190 : 260, val = (x) => x.score / x.out_of;
  const vals = [...mocks.map(val), target], a = Math.min(...vals), b = Math.max(...vals), pad = Math.max(0.04, (b - a) * 0.25);
  const x = (i) => 10 + (i / Math.max(1, count)) * (W - 20), y = (k) => 20 + ((b + pad - k) / (b - a + 2 * pad)) * (H - 24);
  const ty = y(target), end = y(Math.max(val(last), target));
  let d = `M${x(0)},${y(val(mocks[0]))}`;
  for (let i = 1; i < mocks.length; i++) { const m = (x(i - 1) + x(i)) / 2; d += `C${m},${y(val(mocks[i - 1]))} ${m},${y(val(mocks[i]))} ${x(i)},${y(val(mocks[i]))}`; }
  const rest = `L${x(count)},${end}`;
  const pick = (e) => {
    const px = e.clientX - box.current.getBoundingClientRect().left;
    onPick(mocks.reduce((p, m, i) => (Math.abs(x(i) - px) < Math.abs(x(p) - px) ? i : p), 0));
  };
  const key = (e) => {
    const i = mocks.indexOf(sel), k = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: mocks.length - 1 }[e.key];
    if (k !== undefined) { e.preventDefault(); onPick(Math.max(0, Math.min(mocks.length - 1, k))); }
  };
  return (
    <div ref={box} className="xr-ct" role="slider" tabIndex={0} aria-label="Your mock scores in order" aria-valuemin={1} aria-valuemax={mocks.length}
      aria-valuenow={mocks.indexOf(sel) + 1} aria-valuetext={`${sel.name}, ${sel.score} of ${sel.out_of}`} onKeyDown={key}
      onPointerDown={e => { down.current = true; pick(e); }} onPointerMove={e => { if (down.current && e.buttons) pick(e); }}
      onPointerUp={() => { down.current = false; }} onPointerCancel={() => { down.current = false; }}>
      {W > 0 && (
        <svg viewBox={`0 0 ${W} ${H + 28}`} height={H + 28} aria-hidden="true">
          <clipPath id="xr-gap"><rect x="0" y={ty} width={W} height={H} /></clipPath>
          <path clipPath="url(#xr-gap)" d={`${d}${rest}V${ty}H${x(0)}Z`} fill="var(--red)" fillOpacity=".14" />
          <line className="tg" x1="0" x2={W} y1={ty} y2={ty} />
          <path className="p2" d={`M${x(mocks.length - 1)},${y(val(last))}${rest}`} />
          <path className="p1" pathLength="1" d={d} />
          <text className="k" x="0" y={ty - 8}>Your target</text>
          {mocks.map((m, i) => <circle key={m.id} cx={x(i)} cy={y(val(m))} r={m === sel ? 8 : 5.5} fill="var(--ac)" stroke="var(--bg)" strokeWidth="2.5" />)}
          <text x="0" y={H + 22}>{mocks[0].name}</text>
          {exam !== null && <text className="k" x={W} y={H + 22} textAnchor="end">Exam {short(exam)}</text>}
        </svg>
      )}
    </div>
  );
}

function Rules({ st, base, listed, canSpace, onChange, onSpace }) {
  const now = Math.round(st.target * base);
  const step = (v) => onChange({ target: Math.max(0.3, Math.min(1, ((Math.round((st.target * base) / 5) + v) * 5) / base)) });
  return (
    <div className="xr-tile" id="xr-rules" role="group" aria-label="Score rules">
      <h3>Score rules</h3>
      <div className="xr-r1">Target
        <span className="xr-st"><button type="button" aria-label="Lower target" onClick={() => step(-1)}>&minus;</button><span role="status">{now} of {base}</span>
          <button type="button" aria-label="Raise target" onClick={() => step(1)}>+</button></span></div>
      {listed && <p>Same as {aim(160, st.target)} of 160 on a UWSA and {aim(120, st.target)} of 120 on the Free 120</p>}
      <button type="button" className="xr-r1 mb-keep-shape" role="switch" aria-checked={st.rule_on} onClick={() => onChange({ rule_on: !st.rule_on })}>
        When a mock is under target, put my weakest systems first<span className="xr-sw"><i /></span></button>
      {st.rule_on && <div className="xr-r1">For<span className="xr-dy">{[3, 7, 14].map(d => (
        <button key={d} type="button" aria-pressed={st.rule_days === d} onClick={() => onChange({ rule_days: d })}>{d}</button>))}</span>days</div>}
      {canSpace && <button type="button" className="xr-r1 xr-link mb-keep-shape" onClick={onSpace}>Space my tests out evenly</button>}
    </div>
  );
}

export default function MockTests({ examId, exam, today, off, tests, st, api, addRef, onEdit, onNotify, undo, setUndo, scored }) {
  const cat = catalogue(examId), base = cat.base;
  const [tab, setTab] = useState('mock');
  const [long, setLong] = useState(false);
  const [rules, setRules] = useState(false);
  const [at, setAt] = useState(null);
  const [say, setSay] = useState('');
  const gear = useRef(null), tile = useRef(null), more = useRef(null), list = useRef(null), moved = useRef(false);
  const reveal = useReveal();

  const cms = tab === 'cms' && cat.cms, mine = tests.filter(x => isFull(x) !== cms).sort(byDate);
  const done = mine.filter(x => x.score !== null), coming = mine.filter(x => x.score === null);
  const mocks = tests.filter(x => isFull(x) && x.score !== null).sort(byDate);
  const shown = mocks.find(x => x.id === at) || mocks[mocks.length - 1];
  const rows = [...(long ? done : done.slice(-1)), ...(long ? coming : coming.slice(0, 4))];
  const upcomingExam = exam !== null && exam > today;
  const missing = missingTests(examId, tests, cms ? 'cms' : 'mock');

  useEffect(() => {
    if (!rules) return undefined;
    const out = (e) => { if (!tile.current?.contains(e.target) && !gear.current?.contains(e.target)) setRules(false); };
    const esc = (e) => { if (e.key === 'Escape') { setRules(false); gear.current?.focus({ preventScroll: true }); } };
    document.addEventListener('pointerdown', out, true);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esc); };
  }, [rules]);

  // Every change to the list can be undone, the study order it caused included.
  const change = (next, msg) => { setUndo({ msg, tests, boost: st.boost_until }); return api.setTests(next); };
  const dates = (items, days) => { const by = new Map(items.map((x, i) => [x.id, iso(days[i])])); return tests.map(x => (by.has(x.id) && by.get(x.id) !== x.test_date ? { ...x, test_date: by.get(x.id) } : x)); };

  // Order is the user's, dates stay put: a moved test takes the date of the place it lands in.
  const move = (id, to) => {
    const order = [...coming], i = order.findIndex(x => x.id === id), k = Math.max(0, Math.min(order.length - 1, to));
    if (i < 0 || i === k) return false;
    const days = coming.map(x => parse(x.test_date));
    order.splice(k, 0, order.splice(i, 1)[0]);
    // Two tests on one day would otherwise keep their old order.
    for (let n = 1; n < days.length; n++) if (days[n] <= days[n - 1] && (exam === null || days[n - 1] + 1 < exam)) days[n] = days[n - 1] + 1;
    change(dates(order, days), 'Order changed');
    setSay(`${order[k].name} moved to ${short(days[k])}`);
    return true;
  };
  const taken = (skip) => new Set(tests.filter(x => !skip.includes(x)).map(x => parse(x.test_date)));
  const space = () => {
    const days = spaceDays(coming.length, { today, exam, off, taken: taken(coming) });
    setRules(false); gear.current?.focus({ preventScroll: true });
    if (!days) { onNotify('Not enough study days left before your exam', 'warn'); return; }
    change(dates(coming, days), 'Tests spaced out');
  };
  const addAll = () => {
    const days = spaceDays(missing.length, { today, exam, off, taken: taken([]) });
    if (!days) { onNotify('Not enough study days left for all of them. Add the ones you want with +', 'warn'); return; }
    change([...tests, ...missing.map((m, i) => ({ id: newId(), exam: examId, ...m, test_date: iso(days[i]), score: null }))], `${plural(missing.length, 'test')} added`);
  };
  const quick = (x, input) => {
    const v = input.value.trim();
    if (!v) return;
    if (!okScore(v, x.out_of)) { input.value = ''; input.placeholder = `0-${x.out_of}`; setSay(`Use 0 to ${x.out_of}`); return; }
    const row = { ...x, score: +v, test_date: iso(Math.min(parse(x.test_date), today)) }, next = tests.map(y => (y.id === x.id ? row : y));
    change(next, `${x.name} saved`); setAt(null);
    scored(row, next);
  };

  // Drag a test by its handle. The rows make room as it passes them.
  const drag = useRef(null);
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
    if (drag.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const els = [...list.current.querySelectorAll('[data-move]')], pane = scrollerOf(list.current);
    drag.current = { el: els[i], rows: els, i, to: i, h: els[1] ? els[1].offsetTop - els[0].offsetTop : 68, y: e.clientY, y0: e.clientY, pane, top: pane.scrollTop };
    els[i].setAttribute('data-lift', '');
    roll();
  };
  const drop = (e) => {
    const g = drag.current;
    if (!g) return;
    drag.current = null;
    const same = e.type === 'pointercancel' || g.to === g.i;
    if (!same) g.rows.forEach(r => { r.style.transition = 'none'; }); // the new order is already where the rows are
    if (!same) flushSync(() => { move(g.el.dataset.move, g.to); });
    g.rows.forEach(r => { r.style.transform = ''; });
    g.el.removeAttribute('data-lift');
    if (!same) requestAnimationFrame(() => requestAnimationFrame(() => g.rows.forEach(r => { r.style.transition = ''; })));
  };
  useEffect(() => () => { drag.current = null; }, []);
  useEffect(() => { if (moved.current) { list.current.querySelector(`[data-grip="${moved.current}"]`)?.focus(); moved.current = false; } });

  const showLess = () => {
    const y = more.current.getBoundingClientRect().top;
    flushSync(() => setLong(!long));
    if (long && more.current) scrollerOf(more.current).scrollTop += more.current.getBoundingClientRect().top - y;
  };

  const gap = shown ? aim(shown.out_of, st.target) - shown.score : 0;
  const boost = st.boost_until && parse(st.boost_until) > today ? parse(st.boost_until) : null;

  return (
    <section {...reveal} className="xr-s xr-in" aria-label="Mock tests">
      <div className="xr-hd"><h2>Mock tests</h2>
        <div style={{ display: 'flex' }}>
          <button ref={gear} type="button" className="xr-ic" aria-label="Score rules" aria-expanded={rules} aria-controls="xr-rules" onClick={() => setRules(!rules)}>
            <Icon d="M4 8h9M19 8h1M4 16h1M11 16h9"><circle cx="16" cy="8" r="3" /><circle cx="8" cy="16" r="3" /></Icon></button>
          <button ref={addRef} type="button" className="xr-ic" aria-label="Add a test" onClick={() => onEdit(null, cms)}><Icon d="M12 5v14M5 12h14" /></button>
        </div></div>
      {rules && <div ref={tile}><Rules st={st} base={base} listed={cat.list.length > 0} canSpace={coming.length > 1 && upcomingExam} onChange={api.setSettings} onSpace={space} /></div>}
      {cat.cms && <div className="xr-sg" role="group" aria-label="Which tests">{[['mock', 'Full mocks'], ['cms', 'CMS']].map(([k, v]) => (
        <button key={k} type="button" aria-pressed={(k === 'cms') === cms} onClick={() => { setTab(k); setLong(false); setUndo(null); }}>{v}</button>))}</div>}
      <div className="xr-tw">
        <div>
          <div className="xr-rd" aria-live="polite">
            {cms ? <><b>{done.length} <small>of {mine.length}</small></b><span>CMS forms done, 50 questions each</span></>
              : shown ? <><b>{shown.score} <small>of {shown.out_of}</small></b><span>{shown.name}. {gap > 0 ? `${gap} more right to reach your target` : 'On target'}</span></>
              : <b><small>{mine.length ? 'Add your first score' : 'No mocks yet'}</small></b>}
            {!cms && boost && <div className="xr-rw">Weakest systems first until {short(boost - 1)}<button type="button" className="xr-link" onClick={() => api.setSettings({ boost_until: null })}>Stop</button></div>}
          </div>
          {!cms && shown && <Chart mocks={mocks} count={tests.filter(isFull).length} target={st.target} exam={upcomingExam ? exam : null} at={at} onPick={i => setAt(mocks[i].id)} />}
          {cms && <div className="xr-cb">{CMS.map(([c, abbr]) => {
            const x = tests.filter(y => y.subject === c && y.score !== null).sort(byDate).pop();
            return <div key={c} role="img" aria-label={`${c}, ${x ? `${x.score} of ${x.out_of}` : 'not done yet'}`}><b>{x ? x.score : ''}</b><u>{x && <i style={{ height: `${(x.score / x.out_of) * 100}%` }} />}</u>{abbr}</div>;
          })}</div>}
        </div>
        <div>
          {undo && <div className="xr-nt">{undo.msg}<button type="button" className="xr-link" onClick={() => { const u = undo; setUndo(null); api.setTests(u.tests); if (u.boost !== st.boost_until) api.setSettings({ boost_until: u.boost }); }}>Undo</button></div>}
          <div ref={list} onPointerMove={e => { if (drag.current) { drag.current.y = e.clientY; shift(); } }} onPointerUp={drop} onPointerCancel={drop}>
            {rows.map(x => {
              const i = coming.indexOf(x), under = x.score !== null && isFull(x) ? aim(x.out_of, st.target) - x.score : 0;
              return (
                <div key={x.id} className="xr-tr" data-move={i >= 0 ? x.id : undefined}>
                  <button type="button" className="xr-nm mb-keep-shape" onClick={() => onEdit(x)}>{x.name}
                    <small>{fmt(parse(x.test_date), { weekday: 'short' })} {short(parse(x.test_date))}{x.score !== null && isFull(x) ? (under > 0 ? <>, <em>{under} under</em></> : ', on target') : ''}</small></button>
                  <span className="xr-sc">{x.score !== null ? <>{x.score} <small>of {x.out_of}</small></>
                    : i === 0 && <><input inputMode="numeric" type="text" maxLength={3} autoComplete="off" placeholder="Score" aria-label={`${x.name} score, out of ${x.out_of}`}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} onBlur={e => quick(x, e.currentTarget)} /><small>of {x.out_of}</small></>}</span>
                  {i >= 0 && coming.length > 1 ? <button type="button" className="xr-gr mb-keep-shape" data-grip={x.id} aria-label={`Move ${x.name}, ${i + 1} of ${coming.length}. Use the up and down arrows`}
                    onPointerDown={e => grab(e, i)} onKeyDown={e => { const v = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (v) { e.preventDefault(); if (i + v < (long ? coming.length : 4) && move(x.id, i + v)) moved.current = x.id; } }}>
                    <Icon d="M5 8h14M5 12h14M5 16h14" /></button> : <span />}
                </div>);
            })}
          </div>
          {!mine.length && missing.length > 0 && upcomingExam && <button type="button" className="xr-btn" onClick={addAll}>Add all {missing.length}, evenly spaced</button>}
          {(long || mine.length > rows.length) && <button ref={more} type="button" className="xr-more" aria-expanded={long} onClick={showLess}>{long ? 'Show fewer' : `Show all ${mine.length}`}</button>}
        </div>
      </div>
      <div className="xr-vh" role="status">{say}</div>
    </section>
  );
}
