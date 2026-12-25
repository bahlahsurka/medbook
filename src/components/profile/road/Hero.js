// components/profile/road/Hero.js — when you'll finish, and what to do today.
import React, { useRef, useState } from 'react';
import { num, plural, short } from '../../../lib/examRoad';
import { chartRange } from './dotField';
import { useWidth } from './Sheet';

const RINGS = [58, 43, 28];

function Rings({ rows }) {
  return (
    <div className="xr-rg" role="group" aria-label="Progress">
      <svg viewBox="0 0 132 132" aria-hidden="true">
        {rows.map(([name, a, b, colour], i) => {
          const r = RINGS[i], len = 2 * Math.PI * r;
          return (
            <g key={name}>
              <circle cx="66" cy="66" r={r} strokeWidth="11" stroke="var(--s2)" />
              <circle className="v" cx="66" cy="66" r={r} strokeWidth="11" stroke={colour} strokeDasharray={len}
                strokeDashoffset={len * (1 - (b ? Math.min(1, a / b) : 0))} opacity={a ? 1 : 0} />
            </g>
          );
        })}
      </svg>
      <ul>{rows.map(([name, a, b, colour, go]) => (
        <li key={name}><button type="button" onClick={go}><i style={{ background: colour }} />{name}<b>{num(a)} of {num(b)}</b></button></li>
      ))}</ul>
    </div>
  );
}

export default function Hero({ plan, name, title, F, setFinish, dragging, setDragging, dateRef, trackRef, hint, rings, onStart, onReview, onShort, onToday, onLighter, onEdit }) {
  const { today, exam, left, did, quota, total, pace, wait } = plan;
  const [boxRef, width] = useWidth();
  const [touched, setTouched] = useState(false);
  const grab = useRef(null);
  const range = chartRange(plan);
  const at = (d) => `calc((100% - 20px) * ${range.x(d)})`;
  const px = (d) => (width - 20) * range.x(d);

  const allDone = left - did <= 0;
  const late = F !== null && F >= exam;
  const lo = wait === null ? null : Math.min(exam - 1, wait);
  const canPull = !allDone && wait !== null && wait > lo;
  const lateBy = late ? Math.max(1, F - exam) : 0;
  const cap = allDone ? `${plural(total, 'note')} reviewed, ${plural(exam - today, 'day')} to spare`
    : plan.stuck ? 'Every day left is a day off'
    : F === null ? 'Review on 5 different days and your finish date shows here'
    : late ? `${plural(lateBy, 'day')} too late, ${plural(plan.lost(F), 'note')} left behind` : `In time for ${name}`;
  const pre = allDone ? 'You’ve done them all' : F === null ? `To finish before ${name}` : `At ${F === wait ? 'your pace' : `${plan.rate(F)} a day`}, you’ll finish`;

  const pull = (d) => { setTouched(true); let n = Math.max(lo, Math.min(wait, Math.round(d))); if (n - (exam - 1) < 4) n = lo; setFinish(n); };
  const down = (e) => {
    if (grab.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = e.clientX - e.currentTarget.getBoundingClientRect().left - 24;
    setDragging(true);
  };
  const move = (e) => {
    if (grab.current === null) return;
    const x = e.clientX - grab.current - boxRef.current.getBoundingClientRect().left;
    pull(range.dayAt(x / (width - 20)) - 1);
  };
  const up = () => { grab.current = null; setDragging(false); };
  const key = (e) => {
    const step = { ArrowLeft: -7, ArrowDown: -7, ArrowRight: 7, ArrowUp: 7, PageDown: -28, PageUp: 28 }[e.key], end = { Home: lo, End: wait }[e.key];
    if (step === undefined && end === undefined) return;
    e.preventDefault();
    pull(end ?? F + step);
  };

  const mix = plan.mix(today), doneMix = plan.doneMix();
  const busy = pace !== null && !allDone && plan.need > 2 * pace;
  const start = quota === 0 ? 'Rest today' : did >= quota ? 'Done for today' : did ? `Continue, ${quota - did} left` : `Start today’s ${num(quota)}`;
  const showPull = canPull && late && F === wait && px(F + 1) - px(exam) > 116;

  return (
    <section className={`xr-hero${late || plan.stuck ? '' : ' xr-safe'}`} aria-label="Where you stand">
      <div className="xr-top"><h1>{title}</h1>{onEdit}</div>
      <div className="xr-say">
        <p className="xr-pre">{pre}</p>
        {allDone ? <div className="xr-big">Done</div> : F === null || plan.stuck ? <div className="xr-big">{num(plan.need)} a day</div> : <div className="xr-big" ref={dateRef} />}
        <p className="xr-cap">{cap}</p>
      </div>
      <div className="xr-track" ref={(el) => { boxRef.current = el; trackRef.current = el; }}>
        <div className="xr-exm" style={{ left: at(exam) }} />
        <div className="xr-line" style={{ left: 0, width: at(F === null ? today : Math.min(exam, F + 1)) }} />
        {late && <div className="xr-line xr-line--late" style={{ left: at(exam), width: `calc((100% - 20px) * ${range.x(F + 1) - range.x(exam)})` }} />}
        <button type="button" className="xr-exl" style={{ left: `max(44px, ${at(exam)})` }} disabled={!canPull} onClick={() => pull(lo)}>Exam {short(exam)}</button>
        {showPull && <span className="xr-pull" aria-hidden="true" style={{ left: at(F + 1) }}>Pull it back</span>}
        {canPull && (
          <div className="xr-knob" role="slider" tabIndex={0} aria-label="Your finish date" aria-valuemin={lo} aria-valuemax={wait} aria-valuenow={F}
            aria-valuetext={`${short(F)}, ${pre.split(',')[0]}, ${cap}`} data-hint={(hint && !touched) || undefined} style={{ left: at(F + 1) }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 7l-5 5 5 5" /></svg>
          </div>
        )}
      </div>
      <div className="xr-go">
        {allDone ? <button type="button" className="xr-btn" onClick={onReview}>Open the review queue</button>
          : <button type="button" className="xr-btn" disabled={quota === 0 || did >= quota} onClick={onStart}>{start}</button>}
        {!allDone && plan.canCap && quota > did && <button type="button" className="xr-btn xr-btn--quiet" onClick={onShort}>Short on time?</button>}
      </div>
      {quota > 0 && (
        <button type="button" className="xr-now mb-keep-shape" onClick={onToday}>
          {mix.slice(0, 4).map(([sys, k]) => {
            const n = Math.min(k, doneMix.get(sys) || 0), text = `${sys} ${k}`;
            return <span key={sys}>{n >= k ? <s>{text}</s> : text}{k <= 24 && <em aria-hidden="true">{Array.from({ length: k }, (_, i) => <i key={i} data-k={i < n || undefined} />)}</em>}</span>;
          })}
          {mix.length > 4 && <span>{mix.length - 4} more</span>}
        </button>
      )}
      {(busy || plan.stuck) && (
        <button type="button" className="xr-note xr-busy" onClick={onLighter}>
          {plan.stuck ? 'Pick a day to study' : `That’s more than twice your usual ${num(Math.max(1, pace))} a day. Make it lighter`}
        </button>
      )}
      <Rings rows={rings} />
    </section>
  );
}
