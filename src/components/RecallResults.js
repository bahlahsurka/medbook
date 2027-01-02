import { useEffect, useState } from 'react';
import { FONT, SPACE } from '../lib/theme';
import { fetchColdAnswers, remembered, coldBySystem, GAPS, MIN } from '../lib/recall/results';

const TNUM = { fontVariantNumeric: 'tabular-nums' };

/** The signed-in person's cold answers: undefined while loading, null when they can't be read. */
export function useColdAnswers(userId) {
  const [rows, setRows] = useState();
  useEffect(() => {
    if (!userId) return undefined;
    let live = true;
    fetchColdAnswers(userId).then(r => live && setRows(r), () => live && setRows(null));
    return () => { live = false; };
  }, [userId]);
  return rows;
}

function Row({ t, name, color, got, of }) {
  const tested = of >= MIN;
  return (
    <li style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, borderTop: `1px solid ${t.border}` }}>
      {color && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />}
      <span style={{ flex: 1, minWidth: 0, fontSize: FONT.size.md, color: t.text, overflowWrap: 'anywhere' }}>{name}</span>
      {tested && <span aria-hidden="true" style={{ width: 64, height: 4, borderRadius: 2, background: t.surface3, overflow: 'hidden', flexShrink: 0 }}>
        <span style={{ display: 'block', height: '100%', width: `${(got / of) * 100}%`, background: t.text3 }} />
      </span>}
      <span style={{ minWidth: 92, textAlign: 'right', fontSize: FONT.size.base, color: tested ? t.text2 : t.text3, ...TNUM }}>{tested ? `${got} of ${of}` : 'Not tested yet'}</span>
    </li>
  );
}

/** Insights: what was really remembered, by time since the last review and by system. */
export default function RecallResults({ t, rows, colorOf, style, h2, muted }) {
  if (rows === undefined) return null;
  const week = remembered(rows || [], 7);
  const list = { listStyle: 'none', margin: 0, padding: 0 }, head = { ...muted, fontSize: FONT.size.sm, marginBottom: 8 };
  const systems = coldBySystem(rows || []);
  return (
    <section style={{ ...style, padding: '18px 20px 12px', marginBottom: SPACE.lg }} aria-label="What you remember">
      <h2 style={h2}>What you remember</h2>
      <p style={{ margin: '6px 0 0', fontSize: FONT.size.md, lineHeight: 1.5, color: t.text2, ...TNUM }}>
        {rows === null ? 'These results couldn’t load. Check your connection and open Insights again.'
          : week.of >= MIN ? `You remembered ${week.got} of ${week.of} notes after a week or more.` : 'Not tested yet after a week or more.'}
      </p>
      <p style={{ ...muted, margin: '4px 0 0', lineHeight: 1.5 }}>From questions asked before you open a due note. Each line needs {MIN} tested notes.</p>
      {rows !== null && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', columnGap: 32, rowGap: SPACE.xl, marginTop: SPACE.lg }}>
          <div><div style={head}>Time since your last review</div>
            <ul style={list}>{GAPS.map(([name, min, max]) => <Row key={name} t={t} name={name} {...remembered(rows, min, max)} />)}</ul></div>
          <div><div style={head}>By system</div>
            {systems.length ? <ul style={list}>{systems.map(s => <Row key={s.name} t={t} color={colorOf[s.name] || t.text4} {...s} />)}</ul>
              : <div style={{ ...muted, borderTop: `1px solid ${t.border}`, padding: '12px 0' }}>Not tested yet</div>}</div>
        </div>
      )}
    </section>
  );
}
