// components/profile/road/Subjects.js — every system as a bar, weakest first,
// and the exact notes slipping in each.
import React, { useEffect, useRef } from 'react';
import { num, plural, weakestFirst } from '../../../lib/examRoad';
import { play } from './helix';

const why = ([, , rating, late]) => (rating ? `Rated ${rating[0].toUpperCase()}${rating.slice(1)}` : late > 0 ? `${plural(late, 'day')} late` : 'Due today');
const parts = (x) => [['late', x.slip, 'Slipping'], ['ac', x.n - x.slip - x.unseen, 'Solid'], ['s2', x.unseen, 'New']];
const Legend = () => <div className="xr-lg" aria-hidden="true">{[['late', 'Slipping'], ['ac', 'Solid'], ['s2', 'New']].map(([c, w]) => <span key={c}><i style={{ background: `var(--${c})` }} />{w}</span>)}</div>;

function Rows({ list, onPick }) {
  const most = Math.max(...list.map(x => x.n));
  return list.map(x => (
    <button key={x.name} type="button" className="xr-su mb-keep-shape" onClick={() => onPick(x)} aria-label={`${x.name}: ${parts(x).map(([, n, w]) => `${num(n)} ${w.toLowerCase()}`).join(', ')}`}>
      <span>{x.name}</span><b>{num(x.slip)}</b>
      <span className="xr-br" style={{ width: `${Math.max(8, (x.n / most) * 100)}%` }}>{parts(x).filter(p => p[1]).map(([c, n]) => <i key={c} style={{ flex: `${n} 1 0`, background: `var(--${c})` }} />)}</span>
    </button>));
}

export default function Subjects({ systems, fresh, onPick, onAll }) {
  const list = weakestFirst(systems), ref = useRef(null);
  useEffect(() => {
    if (fresh) ref.current.querySelectorAll('.xr-br').forEach((el, i) => play(el, [{ clipPath: 'inset(0 100% 0 0 round 4px)' }, { clipPath: 'inset(0 0 0 0 round 4px)' }], { delay: 380 + i * 55, duration: 720 }));
  }, [fresh]);
  return (
    <section className="xr-p xr-subs" aria-label="Weakest subjects">
      <div className="xr-hd"><h2>Weakest subjects</h2>{list.length > 5 && <button type="button" className="xr-link" onClick={onAll}>See all</button>}</div>
      <div ref={ref} className="xr-ls"><Rows list={list.slice(0, 8)} onPick={onPick} /></div>
      <Legend />
    </section>
  );
}

export const AllSubjects = ({ systems, onPick }) => <><h2>All subjects</h2><div className="xr-lsa"><Rows list={weakestFirst(systems)} onPick={onPick} /></div><Legend /></>;

export function SubjectSheet({ x, onOpenNote, onOpenSystem }) {
  const more = x.slip - x.top.length;
  return (
    <>
      <h2>{x.name}</h2>
      <p className="xr-sub">{x.slip ? 'Slipping means you rated it Again or Hard, or it’s overdue.' : x.unseen ? `${plural(x.unseen, 'note')} not opened yet, none slipping.` : 'Nothing is slipping here.'}</p>
      {x.top.map(n => <button key={n[0]} type="button" className="xr-ln mb-keep-shape" onClick={() => onOpenNote(n[0])}>{n[1]}<span>{why(n)}</span></button>)}
      <button type="button" className="xr-btn" onClick={() => onOpenSystem(x.name)}>{more > 0 ? `See the other ${num(more)}` : `Open all ${plural(x.n, 'note')}`}</button>
    </>
  );
}
