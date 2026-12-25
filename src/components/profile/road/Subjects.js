// components/profile/road/Subjects.js — every system, weakest first, and the
// exact notes slipping in each.
import React, { useRef, useState } from 'react';
import { num, plural, statusOf, weakestFirst } from '../../../lib/examRoad';
import { useReveal } from './Sheet';

const why = ([, , rating, late]) => (rating ? `Rated ${rating[0].toUpperCase()}${rating.slice(1)}` : late > 0 ? `${plural(late, 'day')} late` : 'Due today');

function Row({ x, open, onToggle, onOpenNote, onOpenSystem }) {
  const s = statusOf(x), more = x.slip - x.top.length;
  return (
    <div className="xr-row">
      <button type="button" className="xr-rowb mb-keep-shape" aria-expanded={open} onClick={onToggle}>
        <span>{x.name}</span><span className={`xr-stt xr-stt--${s.key}`}>{s.label}</span></button>
      <div className="xr-fold" data-on={open || undefined}><div>
        <p>{s.why}</p>
        <ul>
          {x.top.map(n => <li key={n[0]}><button type="button" className="mb-keep-shape" onClick={() => onOpenNote(n[0])}><span>{n[1]}</span><span>{why(n)}</span></button></li>)}
          <li><button type="button" className="mb-keep-shape" onClick={() => onOpenSystem(x.name)}><span>{more > 0 ? `${num(more)} more slipping` : `Open ${plural(x.n, 'note')}`}</span></button></li>
        </ul>
      </div></div>
    </div>
  );
}

export default function Subjects({ systems, barRef, onOpenNote, onOpenSystem }) {
  const list = weakestFirst(systems);
  const [i, setI] = useState(0);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(() => new Set());
  const down = useRef(false);
  const reveal = useReveal();
  const at = Math.min(i, list.length - 1), x = list[at];
  const go = (k) => { setI(Math.max(0, Math.min(list.length - 1, k))); setAll(false); };
  const pick = (e) => {
    const k = [...e.currentTarget.children].findIndex(c => e.clientX < c.getBoundingClientRect().right + 1.5);
    go(k < 0 ? list.length - 1 : k);
  };
  const key = (e) => {
    const k = { ArrowRight: at + 1, ArrowUp: at + 1, ArrowLeft: at - 1, ArrowDown: at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (k !== undefined) { e.preventDefault(); go(k); }
  };
  const toggle = (name) => setOpen(o => { const n = new Set(o); if (!n.delete(name)) n.add(name); return n; });
  const row = (s) => <Row key={s.name} x={s} open={open.has(s.name)} onToggle={() => toggle(s.name)} onOpenNote={onOpenNote} onOpenSystem={onOpenSystem} />;
  const key3 = [['--ac', x.n - x.slip - x.unseen, 'solid'], ['--red', x.slip, 'slipping'], ['--un', x.unseen, 'never opened']].filter(k => k[1]);

  return (
    <section {...reveal} className="xr-s xr-in" aria-label="Weakest first">
      <div className="xr-hd"><h2>Weakest first</h2>{list.length > 1 && <button type="button" className="xr-quiet" onClick={() => setAll(!all)}>{all ? 'Show one' : `See all ${list.length}`}</button>}</div>
      <div ref={barRef} className="xr-lb" role="slider" tabIndex={0} aria-label="Your systems, weakest first" aria-valuemin={1} aria-valuemax={list.length} aria-valuenow={at + 1}
        aria-valuetext={`${x.name}, ${statusOf(x).label}`} onKeyDown={key} onPointerDown={e => { down.current = true; pick(e); }}
        onPointerMove={e => { if (down.current && e.buttons) pick(e); }} onPointerUp={() => { down.current = false; }} onPointerCancel={() => { down.current = false; }}>
        {list.map((s, k) => (
          <div key={s.name} data-on={k === at || undefined} style={{ flex: `${s.n} 1 0` }}>
            <b style={{ flex: `${s.unseen} 0 0` }} /><b className="r" style={{ flex: `${s.slip} 0 0` }} /><b className="a" style={{ flex: `${s.n - s.slip - s.unseen} 0 0` }} />
          </div>))}
      </div>
      <div className={all ? 'xr-subs--all' : undefined}>
        {all ? list.map(row) : <>{row(x)}
          <div className="xr-key">{key3.map(([c, n, w]) => <span key={w}><i style={{ background: `var(${c})` }} />{num(n)} {w}</span>)}</div></>}
      </div>
    </section>
  );
}
