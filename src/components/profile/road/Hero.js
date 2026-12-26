// components/profile/road/Hero.js — when you'll finish, and what to do today.
import React, { useEffect, useRef } from 'react';
import { num, plural, short } from '../../../lib/examRoad';
import { calm, earliest, play } from './helix';

const RINGS = [59, 44, 29], TURN = 2 * Math.PI;

function Rings({ rows, sweep, delay }) {
  const ref = useRef(null), was = useRef(sweep);
  const key = rows.map(r => r.join()).join();
  useEffect(() => { // from where each ring stood last to where it is now
    const now = rows.map(([, a, b]) => (b ? Math.min(1, a / b) : 0)), from = was.current || now;
    was.current = now;
    ref.current.querySelectorAll('.v').forEach((el, i) => {
      if (from[i] === now[i]) return;
      play(el, [{ strokeDashoffset: TURN * RINGS[i] * (1 - (from[i] || 0)), opacity: 1 }, {}], { delay: delay + i * 90, duration: 900 });
    });
  }, [key]);
  return (
    <div className="xr-rg">
      <svg ref={ref} viewBox="0 0 132 132" aria-hidden="true">
        {rows.map(([name, a, b, colour], i) => {
          const r = RINGS[i], len = TURN * r;
          return (
            <g key={name}>
              <circle cx="66" cy="66" r={r} stroke="var(--s2)" />
              <circle className="v" cx="66" cy="66" r={r} stroke={colour} strokeDasharray={len} strokeDashoffset={len * (1 - (b ? Math.min(1, a / b) : 0))} opacity={a ? 1 : 0} transform="rotate(-90 66 66)" />
            </g>);
        })}
      </svg>
      <ul aria-label="Progress">{rows.map(([name, a, b, colour]) => <li key={name}><i style={{ background: colour }} />{name}<b>{num(a)} of {num(b)}</b></li>)}</ul>
    </div>
  );
}

export default function Hero({ plan, name, F, setGoal, motion, canvasRef, lineRef, rings, sweep, onRelease, onStart, onReview, onShort, onLighter }) {
  const { today, exam, left, did, quota, total, pace, wait, goal, range } = plan;
  const grab = useRef(null), ignore = useRef(false);
  const allDone = left - did <= 0, own = goal === null, late = F >= exam, lo = earliest(plan);
  const canPull = !allDone && !plan.stuck && (lo < exam - 1 || late);

  const spare = exam - F, dated = !allDone && !plan.stuck && !(own && wait === null);
  const pre = allDone ? 'You’ve done them all' : !dated ? `To finish before ${name}` : own ? 'At your pace, you’ll finish' : `At ${num(plan.need)} a day, you’ll finish`;
  const cap = allDone ? `${plural(total, 'note')} reviewed, ${plural(exam - today, 'day')} to spare`
    : plan.stuck ? 'Every day left is a day off'
    : !dated ? 'Study on 5 different days and your finish date shows here'
    : late ? `${plural(Math.max(1, F - exam), 'day')} too late. ${num(plan.need)} a day gets you there.` : `${plural(spare, 'day')} to spare`;

  // Between the exam and the user's own pace there is nothing useful, so it snaps.
  const pull = (d) => {
    const n = Math.round(d);
    setGoal(wait !== null && wait >= exam && n >= (exam + wait) / 2 ? null : Math.max(lo, Math.min(exam - 1, n)));
  };
  const at = (e, off = 0) => { const b = lineRef.current.getBoundingClientRect(); return range.dayAt((e.clientX - b.left - off) / b.width); };
  // Press or tap to take hold, move, let go. A cursor passing over does nothing.
  const down = (e) => {
    if (e.button || grab.current) return;
    e.preventDefault();
    const b = lineRef.current.getBoundingClientRect();
    grab.current = { id: e.pointerId, off: e.clientX - b.left - range.x(F) * b.width, goal, el: e.currentTarget };
    ignore.current = true;
    lineRef.current.setPointerCapture(e.pointerId);
    e.currentTarget.setAttribute('data-held', '');
    e.currentTarget.focus({ preventScroll: true });
    motion.current.hold(true);
  };
  const drop = () => {
    const g = grab.current;
    if (!g) return;
    grab.current = null;
    g.el.removeAttribute('data-held');
    motion.current.hold(false);
    setTimeout(() => { ignore.current = false; }, 50); // the click that ends a drag
    onRelease(g.goal);
  };
  const move = (e) => {
    const g = grab.current;
    if (!g || e.pointerId !== g.id) return;
    if (e.pointerType === 'mouse' && !e.buttons) drop(); else pull(at(e, g.off));
  };
  const tap = (e) => {
    if (ignore.current || !canPull) { ignore.current = false; return; }
    motion.current.nudge(900);
    pull(at(e));
    onRelease(goal, 260);
    lineRef.current.querySelector('.xr-knob').focus({ preventScroll: true });
  };
  const key = (e) => {
    const step = { ArrowLeft: -7, ArrowDown: -7, ArrowRight: 7, ArrowUp: 7, PageDown: -28, PageUp: 28 }[e.key], end = { Home: lo, End: Math.max(wait || 0, exam - 1) }[e.key];
    if (step === undefined && end === undefined) return;
    e.preventDefault();
    motion.current.nudge(420);
    pull(end ?? (late && step < 0 ? exam - 1 : step > 0 && F === exam - 1 && wait >= exam ? wait : F + step));
  };

  const start = quota === 0 ? 'Rest today' : did >= quota ? 'Done for today' : did ? `Continue, ${num(quota - did)} left` : `Start today’s ${num(quota)}`;

  return (
    <section className="xr-p xr-hero" aria-label="Where you stand" data-late={late || plan.stuck || undefined}>
      <div className="xr-say">
        <div className="xr-head">
          <div>
            <p className="xr-pre">{pre}</p>
            {allDone ? <div className="xr-big">Done</div> : dated ? <div className="xr-big" data-date="" /> : <div className="xr-big">{num(plan.need)} a day</div>}
            <p className="xr-cap">{cap}</p>
          </div>
          <div className="xr-act">
            {allDone ? <button type="button" className="xr-btn" onClick={onReview}>Open the review queue</button>
              : <button type="button" className="xr-btn" disabled={quota === 0 || did >= quota} onClick={onStart}>{start}</button>}
            {!own ? <button type="button" className="xr-link" onClick={() => { motion.current.nudge(500); setGoal(null); onRelease(goal, 240); }}>Reset</button>
              : plan.stuck || (pace !== null && !allDone && plan.need > 2 * pace) ? <button type="button" className="xr-link" onClick={onLighter}>{plan.stuck ? 'Pick study days' : 'Make it lighter'}</button>
              : !allDone && plan.canCap && quota > did && <button type="button" className="xr-link" onClick={onShort}>Short on time?</button>}
          </div>
        </div>
        <div ref={lineRef} className="xr-line" data-pull={canPull || undefined} onClick={tap} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} onLostPointerCapture={drop}>
          <canvas ref={canvasRef} aria-hidden="true" />
          <div className="xr-l xr-l1" /><div className="xr-l xr-l2" />
          <div className="xr-exm" style={{ left: `${range.x(exam) * 100}%` }} />
          {range.x(exam) - range.x(today) > 0.36 && <span className="xr-lb" style={{ left: `max(20px, ${range.x(today) * 100}%)` }}>Today</span>}
          <span className="xr-lb" style={{ left: `min(100% - 34px, ${range.x(exam) * 100}%)` }}>Exam {short(exam)}</span>
          {canPull && (
            <div className="xr-knob" role="slider" tabIndex={0} aria-label="Your finish date" aria-valuemin={lo} aria-valuemax={Math.max(wait || 0, exam - 1)} aria-valuenow={F}
              aria-valuetext={`${short(F)}, ${cap}`} onPointerDown={down} onKeyDown={key}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5" /></svg>
            </div>)}
        </div>
      </div>
      <Rings rows={rings} sweep={sweep} delay={calm() ? 0 : 380} />
    </section>
  );
}
