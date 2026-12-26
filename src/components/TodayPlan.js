// components/TodayPlan.js
//
// The top of the Dashboard for someone with an exam ahead: today's notes in a
// ring, the next seven days, and one line to the exam. The numbers come from
// lib/studyPlan.js, the same ones My Profile shows; nothing here changes a
// due date, a rating or an interval.
import React, { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../lib/theme';
import { bigDate, byDate, fmt, lineRange, num, parse, plural } from '../lib/examRoad';
import { IconChevronRight } from '../lib/icons';
import { roadVars } from './profile/road/vars';

const QuickShort = lazy(() => import('./profile/road/QuickShort'));

const OUT = 'cubic-bezier(.23,1,.32,1)';
const TURN = 2 * Math.PI * 53, MAX_FLY = 20;
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const inOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
// What was last on screen. The full entrance plays once; coming back shows only what changed.
let seen = {};

/** One value moved smoothly from where it is to where it should be, drawn by `draw`. */
function useTravel(value, start, draw, { delay = 0, duration = 900 } = {}) {
  const at = useRef(start), raf = useRef(0), first = useRef(true), latest = useRef(draw);
  latest.current = draw;
  useLayoutEffect(() => {
    const from = at.current, wait = first.current ? delay : 0;
    first.current = false;
    const show = (v) => { at.current = v; latest.current(v); };
    if (from === value || calm()) { show(value); return undefined; }
    show(from);
    let t0 = 0;
    const step = (now) => {
      t0 = t0 || now + wait;
      const k = Math.min(1, Math.max(0, (now - t0) / duration));
      if (k > 0) show(from + (value - from) * inOut(k));
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [value, delay, duration]);
}

/** When you'll finish: the way travelled, the way ahead, and any days past the exam. */
function FinishLine({ plan, name, was, fresh, onOpen }) {
  const { today, exam, left, did, total, wait, goal, need, stuck } = plan;
  const range = useMemo(() => lineRange(plan), [plan]);
  const allDone = left - did <= 0, F = goal ?? wait, dated = !allDone && !stuck && F !== null;
  const box = useRef(null), date = useRef(null), cap = useRef(null), mark = useRef(null), ahead = useRef(null), over = useRef(null);
  const xe = range.x(exam), xt = range.x(today);
  const late = (d) => d >= exam;
  const say = (d) => (late(d) ? `${plural(Math.max(1, d - exam), 'day')} late` : `${plural(exam - d, 'day')} to spare`);

  useTravel(dated ? F : today, dated && was ? was : today, (v) => {
    if (!dated) return;
    const d = Math.round(v), x = range.x(v);
    mark.current.style.transform = `translateX(${x * 100}%)`;
    ahead.current.style.transform = `translateX(${(x - 1) * 100}%)`;
    over.current.style.transform = `translateX(${Math.min(0, ((x - xe) / (1 - xe)) * 100 - 100)}%)`;
    date.current.textContent = bigDate(d, today, false);
    cap.current.textContent = say(d);
    box.current.toggleAttribute('data-late', late(d));
  }, { delay: fresh ? 450 : 250, duration: fresh ? 1300 : 900 });

  const pre = allDone ? 'You’ve done them all' : !dated ? `To finish before ${name}` : goal === null ? 'At your pace, you’ll finish' : `At ${num(need)} a day, you’ll finish`;
  const under = allDone ? `${plural(total, 'note')} reviewed` : stuck ? 'Every day left is a day off' : 'Study on 5 different days and your finish date shows here';
  const words = dated ? `${pre} ${bigDate(F, today, false)}, ${say(F)}. ` : `${pre}. ${under}. `;
  return (
    <button ref={box} type="button" className="mb-tp-fin mb-keep-shape" onClick={() => onOpen()} aria-label={`${words}Exam ${fmt(exam, { day: 'numeric', month: 'long' })}. Open My Profile`} data-late={stuck || undefined}>
      <span className="mb-tp-say">{pre}
        {dated ? <><b key="d" ref={date} /><em key="c" ref={cap} /></> : <><b key="n">{allDone ? 'Done' : `${num(need)} a day`}</b><em key="u">{under}</em></>}
      </span>
      <span className="mb-tp-ln" aria-hidden="true">
        <span className="rl">
          {dated && <span className="ah" ref={ahead} />}
          {dated && <span className="ov" style={{ left: `calc(10px + ${xe} * (100% - 20px))` }}><i ref={over} /></span>}
          <span className="dn" style={{ width: allDone ? '100%' : `calc(10px + ${xt} * (100% - 20px))` }} />
        </span>
        <span className="ex" style={{ left: `${xe * 100}%` }} />
        {dated && <span className="mk" ref={mark} />}
        {xe - xt > 0.36 && <small style={{ left: `max(20px, ${xt * 100}%)` }}>Today</small>}
        <small style={{ left: `min(100% - 38px, ${xe * 100}%)` }}>Exam {fmt(exam, { day: 'numeric', month: 'short' })}</small>
      </span>
      <IconChevronRight size={20} />
    </button>
  );
}

export default function TodayPlan({ userId, study, due, onStart, onReview, onOpenProfile, onNotify }) {
  const { t, isDark } = useTheme();
  const { plan, tests, name, status } = study;
  const { today, exam, by, off, quota, did, left, canCap, goal, wait } = plan;
  const [short, setShort] = useState(false);
  const [was] = useState(() => (seen.user === userId ? seen : null)), fresh = !was;
  useEffect(() => { seen = { user: userId, day: today, did, quota, F: goal ?? wait }; });

  const allDone = left - did <= 0, dayDone = !allDone && quota > 0 && did >= quota, togo = Math.max(0, quota - did);
  const share = allDone ? 1 : quota ? Math.min(1, did / quota) : 0;
  const before = !was ? 0 : was.day === today && was.quota ? Math.min(1, was.did / was.quota) : share;
  const arc = useRef(null), fill = useRef(null), root = useRef(null);
  useTravel(share, before, (v) => {
    arc.current.style.strokeDashoffset = TURN * (1 - v);
    arc.current.style.opacity = v ? 1 : 0;
    fill.current.style.transform = `scaleY(${v})`;
  }, { delay: fresh ? 300 : 250 });

  // Back from studying: the notes just reviewed fly from today's tile into the ring.
  const flown = useRef(was && was.day === today ? was.did : did);
  useEffect(() => {
    const from = flown.current, n = Math.min(MAX_FLY, did - from);
    flown.current = did;
    if (!(n > 0) || calm() || !root.current.animate) return undefined;
    const R = root.current, box = R.getBoundingClientRect(), a = fill.current.parentElement.getBoundingClientRect(), b = arc.current.ownerSVGElement.getBoundingClientRect();
    const r = b.width * 0.44, cx = b.left - box.left + b.width / 2, cy = b.top - box.top + b.height / 2;
    const flies = Array.from({ length: n }, (_, i) => {
      const e = R.appendChild(Object.assign(document.createElement('i'), { className: 'mb-tp-fly' }));
      const x0 = a.left - box.left + a.width * (0.2 + 0.6 * ((i * 0.618) % 1)), y0 = a.top - box.top + a.height * (0.2 + 0.6 * ((i * 0.382) % 1));
      const q = ((from + ((i + 0.5) / n) * (did - from)) / Math.max(1, quota)) * 2 * Math.PI - Math.PI / 2, x1 = cx + r * Math.cos(q) - 4, y1 = cy + r * Math.sin(q) - 4;
      const mx = (x0 + x1) / 2, my = Math.min(y0, y1) - 40;
      const path = Array.from({ length: 13 }, (__, s) => { const k = s / 12, u = 1 - k; return { transform: `translate(${u * u * x0 + 2 * u * k * mx + k * k * x1}px, ${u * u * y0 + 2 * u * k * my + k * k * y1}px)`, opacity: s === 0 || s === 12 ? 0 : 1 }; });
      e.animate(path, { duration: 620, delay: 200 + i * 40, easing: 'cubic-bezier(.45,0,.3,1)', fill: 'both' }).onfinish = () => e.remove();
      return e;
    });
    return () => flies.forEach(e => e.remove());
  }, [did]); // only when more has been done

  const week = Array.from({ length: 7 }, (_, i) => today + i);
  const most = Math.max(1, ...week.map(d => by[d] || 0));
  const next = tests.filter(x => x.score === null && parse(x.test_date) >= today && parse(x.test_date) < today + 7).sort(byDate);
  const testOn = (d) => next.some(x => parse(x.test_date) === d);
  const dayName = (d) => (d === today ? 'today' : `on ${fmt(d, { weekday: 'long' })}`);
  const under = (d) => (d === exam ? 'Exam' : d > exam ? '' : off(d) ? 'Off' : by[d] ? num(by[d]) : '–');

  const title = allDone ? 'All done' : dayDone ? 'Done for today' : quota ? 'Today’s notes' : 'Rest today';
  const plain = allDone || dayDone || !quota;
  return (
    <section ref={root} className={`mb-db-card mb-tp mb-rise${fresh ? ' mb-tp--fresh' : ''}`} aria-label="Today" style={roadVars(t, isDark)}>
      <style>{CSS}</style>
      <div className="mb-tp-two">
        <div className="mb-tp-td">
          <div className="mb-tp-ring">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="53" /><circle ref={arc} className="v" cx="60" cy="60" r="53" strokeDasharray={TURN} />
            </svg>
            <div>{allDone || dayDone
              ? <svg className="ok" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              : <><b data-long={togo > 999 || undefined}>{num(togo)}</b>{!quota ? 'today' : did ? 'left' : 'to go'}</>}</div>
          </div>
          <div className="mb-tp-do">
            <h2>{title}</h2>
            {due > 0 && <p>{num(due)} due in total</p>}
            <button type="button" className={`mb-tp-go${plain ? ' q' : ''}`} onClick={plain ? onReview : () => onStart(plan.nextIds())}>
              {dayDone ? 'Review more' : plain ? 'Open review queue' : did ? 'Continue' : 'Start review'}</button>
            {!allDone && canCap && togo > 0 && status !== 'loading' && <button type="button" className="mb-tp-link" onClick={() => setShort(true)}>Short on time?</button>}
          </div>
        </div>
        <div className="mb-tp-wk">
          <h2>Next 7 days</h2>
          <div className="mb-tp-ds">{week.map((d, i) => (
            <button key={d} type="button" className="mb-tp-dy mb-keep-shape" onClick={() => onOpenProfile(d)} style={{ '--i': i }}
              data-now={!i || undefined} data-off={under(d) === 'Off' || d > exam || undefined} data-exam={d === exam || undefined} data-full={(by[d] || 0) > most * 0.95 || undefined}
              aria-label={`${i ? fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }) : 'Today'}, ${d === exam ? name : d > exam ? 'after your exam' : off(d) ? 'day off' : plural(by[d] || 0, 'note')}${testOn(d) ? ', test' : ''}`}>
              {i ? fmt(d, { weekday: 'short' }) : 'Today'}
              <span className="tl">{!i && <u ref={fill} />}{testOn(d) && <i />}<b>{fmt(d, { day: 'numeric' })}</b><small>{under(d)}</small></span>
            </button>))}</div>
          {next.length > 0 && <button type="button" className="mb-tp-tx mb-keep-shape" onClick={() => onOpenProfile(parse(next[0].test_date))}><i /><span><b>{next[0].name}</b> {dayName(parse(next[0].test_date))}{next.length > 1 ? ` and ${next.length - 1} more` : ''}</span></button>}
        </div>
      </div>
      <FinishLine plan={plan} name={name} was={was?.F} fresh={fresh} onOpen={onOpenProfile} />
      {short && <Suspense fallback={null}><QuickShort userId={userId} study={study} onNotify={onNotify} onClose={() => setShort(false)} /></Suspense>}
    </section>
  );
}

// Sizes follow the page's own width (.mb-db--plan is the container), because
// the docked navigation can take part of the window.
const f = (n) => `calc(${n}px * var(--mb-fs, 1))`;
const CSS = `
.mb-db .mb-tp { padding: 0; position: relative; font: 400 ${f(15)}/1.4 Inter, sans-serif; color: var(--t2); font-variant-numeric: tabular-nums; }
.mb-tp h2, .mb-tp p { margin: 0; } .mb-tp h2 { font-size: ${f(18)}; font-weight: 600; letter-spacing: -.01em; line-height: 1.2; color: var(--tx); }
:where(.mb-tp) button { background: none; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer; text-align: start; -webkit-tap-highlight-color: transparent; }
.mb-tp-two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr); }
.mb-tp-td { display: flex; align-items: center; gap: 28px; padding: 26px 28px; }
.mb-tp-ring { position: relative; width: 184px; flex: none; } .mb-tp-ring > svg { display: block; width: 100%; transform: rotate(-90deg); }
.mb-tp-ring circle { fill: none; stroke-width: 11; stroke: var(--s2); } .mb-tp-ring .v { stroke: var(--ac); stroke-linecap: round; }
.mb-tp-ring > div { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; }
.mb-tp-ring b { display: block; font-size: 68px; line-height: .95; font-weight: 600; letter-spacing: -.045em; color: var(--tx); } .mb-tp-ring b[data-long] { font-size: 46px; }
.mb-tp-ring .ok { width: 72px; fill: none; stroke: var(--ac); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; } .ok path { stroke-dasharray: 24; }
.mb-tp-do { min-width: 0; } .mb-tp-do h2 { font-size: ${f(24)}; letter-spacing: -.02em; }
.mb-db .mb-tp-go { display: block; margin-top: 18px; min-height: 52px; padding: 0 24px; border-radius: 26px; background: var(--ac); color: #fff; font-weight: 600; font-size: ${f(16)}; white-space: nowrap; transition: transform .16s ${OUT}, background-color .2s ease; }
.mb-db .mb-tp-go.q { background: var(--s2); color: var(--tx); }
.mb-tp-link { min-height: 44px; margin: 6px 0 -8px; color: var(--acT) !important; font-weight: 500 !important; white-space: nowrap; }
.mb-tp-go:active, .mb-tp-dy:active { transform: scale(.97); }
.mb-tp-wk { border-left: 1px solid var(--bd); margin: 22px 0; padding: 0 28px; display: flex; flex-direction: column; justify-content: center; gap: 12px; }
.mb-tp-ds { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 7px; }
.mb-db .mb-tp-dy { text-align: center; font-size: min(${f(13)}, 3.6cqw); color: var(--t3); transition: transform .16s ${OUT}; } .mb-db .mb-tp-dy[data-now] { color: var(--tx); font-weight: 600; }
.mb-tp .tl { position: relative; display: grid; align-content: center; height: 92px; margin-top: 6px; border-radius: 14px; overflow: hidden; color: var(--tx); isolation: isolate; background: color-mix(in srgb, var(--ac) 11%, var(--sf)); }
.mb-tp-dy[data-full] .tl { background: color-mix(in srgb, var(--ac) 20%, var(--sf)); } .mb-tp-dy[data-off] .tl { background: none; box-shadow: inset 0 0 0 1px var(--bd); }
.mb-tp-dy[data-now] .tl { box-shadow: inset 0 0 0 2px var(--ac); } .mb-tp-dy[data-exam] .tl { background: var(--tx); color: var(--sf); }
.tl b { font-size: ${f(22)}; font-weight: 600; letter-spacing: -.02em; line-height: 1.15; } .tl small { font-size: ${f(13)}; font-weight: 400; color: var(--t2); min-height: 1.4em; } .mb-tp-dy[data-exam] small { color: inherit; } .mb-tp-dy[data-off] small { color: var(--t3); }
.tl u { position: absolute; z-index: -1; inset: 0; background: color-mix(in srgb, var(--ac) 40%, var(--sf)); transform-origin: 50% 100%; }
.tl i, .mb-tp-tx i { width: 9px; height: 9px; border-radius: 50%; box-shadow: inset 0 0 0 2px var(--red); flex: none; } .tl i { position: absolute; top: 9px; left: 50%; margin-left: -4.5px; }
.mb-tp-tx { display: flex; align-items: center; gap: 9px; min-height: 44px; margin: -8px 0 -12px; } .mb-tp-tx b { font-weight: 500; color: var(--tx); }
.mb-db .mb-tp-fin { display: grid; grid-template-columns: 236px minmax(0, 1fr) 20px; align-items: center; gap: 32px; width: 100%; border-top: 1px solid var(--bd); padding: 20px 24px 20px 28px; border-radius: 0 0 22px 22px; }
.mb-db .mb-tp-fin:focus-visible { outline-offset: -4px; }
.mb-tp-say { line-height: 1.3; } .mb-tp-say b { display: block; font-size: ${f(32)}; line-height: 1.2; font-weight: 600; letter-spacing: -.03em; color: var(--tx); white-space: nowrap; }
.mb-tp-say em { display: block; font-style: normal; font-weight: 500; transition: color .3s ease; } .mb-tp-fin[data-late] em { color: var(--late); }
.mb-tp-fin > svg { color: var(--t3); transition: transform .2s ${OUT}; }
.mb-tp-ln { position: relative; display: block; height: 56px; margin: 0 10px; } .mb-tp-ln > * { position: absolute; }
.mb-tp-ln .rl { left: -10px; right: -10px; top: 12px; height: 8px; border-radius: 4px; overflow: hidden; background: var(--s2); } .rl span, .ov i { display: block; position: absolute; inset: 0; }
.mb-tp-ln .rl .ah { left: 10px; right: 10px; background: var(--rail); box-shadow: -10px 0 var(--rail); } .rl .ov { overflow: hidden; right: 10px !important; } .ov i { background: var(--late); }
.mb-tp-ln .rl .dn { right: auto; background: var(--ac); border-radius: 0 4px 4px 0; box-shadow: 2px 0 var(--sf); }
.mb-tp { --rail: color-mix(in srgb, var(--t3) 45%, var(--sf)); }
.mb-tp-ln .mk { inset: 0 0 auto; height: 32px; pointer-events: none; } .mk::before { content: ""; position: absolute; left: -10px; top: 6px; width: 20px; height: 20px; border-radius: 50%; background: var(--sf); border: 5px solid var(--ac); box-shadow: 0 0 0 3px var(--sf); transition: border-color .3s ease; box-sizing: border-box; } .mb-tp-fin[data-late] .mk::before { border-color: var(--late); }
.mb-tp-ln .ex { top: 4px; width: 2px; height: 24px; margin-left: -1px; border-radius: 1px; background: var(--tx); box-shadow: 0 0 0 2px var(--sf); }
.mb-tp-ln small { top: 36px; font-size: min(${f(14)}, 4cqw); line-height: 20px; white-space: nowrap; transform: translateX(-50%); }
.mb-tp-fly { position: absolute; left: 0; top: 0; width: 8px; height: 8px; border-radius: 50%; background: var(--ac); pointer-events: none; z-index: 1; }
@media (hover: hover) and (pointer: fine) { .mb-tp-fin:hover > svg { transform: translateX(4px); } .mb-tp-link:hover, .mb-tp-tx:hover b { text-decoration: underline; text-underline-offset: 3px; } }
@container (max-width: 980px) { .mb-tp-two { grid-template-columns: minmax(0, 1fr); } .mb-tp-wk { border: 0; border-top: 1px solid var(--bd); margin: 0 28px; padding: 18px 0 22px; } .mb-tp .tl { height: 84px; } }
@container (max-width: 620px) {
  .mb-tp-td { padding: 20px; gap: 18px; } .mb-tp-ring { width: 132px; } .mb-tp-ring b { font-size: 50px; } .mb-tp-ring b[data-long] { font-size: 34px; } .mb-tp-ring .ok { width: 54px; }
  .mb-tp-do h2 { font-size: ${f(21)}; } .mb-db .mb-tp-go { min-height: 48px; padding: 0 20px; margin-top: 12px; }
  .mb-tp-wk { margin: 0 20px; padding: 16px 0 18px; } .mb-tp-ds { gap: 5px; } .mb-tp .tl { height: 76px; border-radius: 12px; padding-top: 6px; } .tl b { font-size: ${f(19)}; } .tl i { top: 6px; width: 8px; height: 8px; margin-left: -4px; }
  .mb-db .mb-tp-fin { grid-template-columns: minmax(0, 1fr) 20px; gap: 14px 12px; padding: 16px 20px 14px; } .mb-tp-ln { grid-column: 1 / -1; grid-row: 2; } .mb-tp-say b { font-size: ${f(28)}; }
  .mk::before { width: 16px; height: 16px; left: -8px; top: 8px; border-width: 4px; box-shadow: 0 0 0 2px var(--sf); } .mb-tp-ln .ex { z-index: 1; box-shadow: none; }
}
@container (max-width: 340px) { .mb-tp-td { flex-direction: column; align-items: flex-start; } }
@media (prefers-reduced-motion: no-preference) {
  .mb-tp--fresh .tl { animation: mb-tp-pop .4s calc(.25s + var(--i) * 45ms) ${OUT} backwards; } @keyframes mb-tp-pop { from { opacity: 0; transform: translateY(6px) scale(.95); } }
  .mb-tp-ring .ok path { animation: mb-tp-tick .5s .6s ${OUT} backwards; } @keyframes mb-tp-tick { from { stroke-dashoffset: 24; } }
}
@media (prefers-reduced-motion: reduce) { .mb-tp *, .mb-tp *::before { transition: none !important; } }
`;
