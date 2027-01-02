import { useEffect, useRef, useState } from 'react';
import { FONT, MOTION, RADIUS, SPACE, fs } from '../lib/theme';
import { IconCheck, IconX } from '../lib/icons';
import { settleIn, riseIn } from '../lib/anime';
import { findInNote } from '../lib/recall/text';

// The recall quiz's screens, shared by Review Queue and System Review. `c`
// carries the host screen's own colours, so a question looks like its cards.
const TITLE = { checkpoint: 'Recall check', final: 'Final recall check', owed: 'From last time', cold: 'Before you open it' };
const RESULT = { got: ['Got it', 'good'], partly: ['Partly', 'warn'], missed: ['Missed', 'bad'] };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

const css = (c) => `
  .mb-rc { max-width:640px; margin:0 auto; width:100%; font-family:Inter,sans-serif; color:${c.text}; padding:${SPACE.lg}px 0 ${SPACE.xl2}px; box-sizing:border-box; }
  .mb-rc-head { display:flex; align-items:baseline; justify-content:space-between; gap:${SPACE.md}px; margin-bottom:10px; font-size:${FONT.size.base}; }
  .mb-rc-bar { height:4px; border-radius:2px; background:${c.sunken}; overflow:hidden; margin-bottom:${SPACE.xl}px; }
  .mb-rc-bar i { display:block; height:100%; width:100%; background:${c.accent}; transform-origin:left; transition:transform ${MOTION.normal} ${MOTION.ease}; }
  .mb-rc-card { background:${c.card}; border:1px solid ${c.border}; border-radius:24px; padding:${SPACE.xl2}px; box-sizing:border-box; }
  .mb-rc-small { font-size:${FONT.size.sm}; color:${c.text3}; }
  .mb-rc-q { font-size:${fs(20)}; line-height:1.45; font-weight:${FONT.weight.semibold}; letter-spacing:-.01em; margin:6px 0 ${SPACE.xl}px; overflow-wrap:anywhere; }
  .mb-rc-input { width:100%; box-sizing:border-box; background:${c.quiet}; border:1px solid ${c.borderStrong}; border-radius:16px; color:${c.text};
    padding:12px 16px; font:inherit; font-size:max(16px, ${FONT.size.md}); line-height:1.5; resize:none; outline:none; }
  .mb-rc-input::placeholder { color:${c.text3}; }
  .mb-rc-input:focus { border-color:${c.accent}; }
  .mb-rc-btn { min-height:46px; border-radius:${RADIUS.pill}px; border:1px solid ${c.borderStrong}; background:none; color:${c.text2}; padding:0 20px;
    font:inherit; font-size:${FONT.size.md}; font-weight:${FONT.weight.medium}; cursor:pointer; transition:transform ${MOTION.fast} ${MOTION.ease}, background-color ${MOTION.fast} ${MOTION.ease}; }
  .mb-rc-btn:active, .mb-rc-opt:active:not(:disabled) { transform:scale(.98); }
  .mb-rc-btn:focus-visible, .mb-rc-opt:focus-visible { outline:2px solid ${c.accent}; outline-offset:2px; }
  .mb-rc-main { background:${c.accentFill}; border-color:transparent; color:#fff; font-weight:${FONT.weight.semibold}; width:100%; }
  .mb-rc-main:disabled { opacity:.45; cursor:default; }
  .mb-rc-link { border-color:transparent; color:${c.text3}; min-height:44px; font-size:${FONT.size.base}; }
  .mb-rc-opts { display:grid; gap:${SPACE.sm}px; }
  .mb-rc-opt { display:flex; align-items:center; gap:12px; text-align:left; min-height:52px; padding:10px 16px; border-radius:16px; border:1px solid ${c.borderStrong};
    background:none; color:${c.text}; font:inherit; font-size:${FONT.size.md}; line-height:1.4; cursor:pointer; overflow-wrap:anywhere; transition:transform ${MOTION.fast} ${MOTION.ease}, background-color ${MOTION.fast} ${MOTION.ease}; }
  .mb-rc-opt:disabled { cursor:default; color:${c.text2}; }
  .mb-rc-opt > span:first-child { width:20px; flex-shrink:0; color:${c.text3}; font-variant-numeric:tabular-nums; display:flex; justify-content:center; }
  @media (hover:hover) and (pointer:fine) { .mb-rc-opt:hover:not(:disabled), .mb-rc-btn:not(.mb-rc-main):hover { background:${c.quiet}; } }
  .mb-rc-points { list-style:none; margin:0; padding:0; display:grid; gap:10px; font-size:${FONT.size.md}; line-height:1.45; }
  .mb-rc-points li { display:flex; gap:10px; }
  .mb-rc-points li > span:first-child { flex-shrink:0; padding-top:3px; display:flex; }
  .mb-rc-source { border-top:1px solid ${c.border}; margin-top:${SPACE.xl}px; padding-top:${SPACE.lg}px; }
  .mb-rc-source p { margin:6px 0 0; line-height:1.6; font-size:${FONT.size.md}; color:${c.text2}; white-space:pre-line; overflow-wrap:anywhere; }
  .mb-rc-source mark { background:${c.mark}; color:inherit; border-radius:4px; padding:1px 2px; }
  .mb-rc-foot { display:grid; gap:${SPACE.sm}px; margin-top:${SPACE.lg}px; }
  .mb-rc-two { display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:${SPACE.sm}px; }
  @media (max-width:767px) { .mb-rc { padding-top:${SPACE.sm}px; } .mb-rc-card { padding:${SPACE.xl}px; border-radius:20px; } }
  @media (pointer:coarse) { .mb-rc-key { display:none; } }
`;

/** The source line with the answer marked in it. */
function Source({ q }) {
  const parts = [];
  let rest = q.source_line;
  const wanted = q.kind === 'facts' ? q.answer.points.map(p => p.text) : q.answer.topic ? [] : [q.answer.text];
  for (const w of wanted) {
    const hit = findInNote(rest, w);
    if (!hit) continue;
    const at = rest.indexOf(hit);
    parts.push(rest.slice(0, at), <mark key={w}>{hit}</mark>);
    rest = rest.slice(at + hit.length);
  }
  return <p>{parts}{rest}</p>;
}

const LINES = { facts: 'Type what matters, in a line or two', gap: 'Type the missing word' };

function Ask({ item, c, recall, onSkip }) {
  const { q } = item;
  const [text, setText] = useState(item.draft || '');
  const input = useRef(null), { draft } = recall;
  const typed = q.kind !== 'mcq';
  useEffect(() => { if (window.matchMedia?.('(pointer: fine)').matches) input.current?.focus(); }, []);
  // What's typed so far is kept with the session, like everything else in it.
  useEffect(() => {
    if (!typed || text === (item.draft || '')) return undefined;
    const id = setTimeout(() => draft(text), 500);
    return () => clearTimeout(id);
  }, [text, typed, item.draft]);
  useEffect(() => {
    if (typed) return undefined;
    const pick = (e) => { const o = !e.ctrlKey && !e.metaKey && !e.altKey && q.options[Number(e.key) - 1]; if (o) { e.preventDefault(); recall.answer(o); } };
    document.addEventListener('keydown', pick);
    return () => document.removeEventListener('keydown', pick);
  }, [typed, q]);
  const send = (e) => { e?.preventDefault(); if (text.trim()) recall.answer(text.trim()); };

  if (!typed) return (
    <>
      <div className="mb-rc-opts" role="group" aria-label="Options">
        {q.options.map((o, i) => (
          <button key={o} className="mb-rc-opt" onClick={() => recall.answer(o)}><span>{i + 1}</span><span>{o}</span></button>
        ))}
      </div>
      <div className="mb-rc-two" style={{ marginTop: SPACE.md }}>
        <button className="mb-rc-btn mb-rc-link" onClick={() => recall.answer('')}>I don’t know</button>
        <button className="mb-rc-btn mb-rc-link" onClick={onSkip}>Skip for now</button>
      </div>
    </>
  );
  return (
    <form onSubmit={send}>
      <textarea ref={input} className="mb-rc-input" rows={q.kind === 'facts' ? 3 : 1} value={text} maxLength={1000} enterKeyHint="done"
        aria-label={LINES[q.kind]} placeholder={LINES[q.kind]} autoComplete="off" autoCapitalize="off"
        onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} />
      <div className="mb-rc-foot">
        <button type="submit" className="mb-rc-btn mb-rc-main" disabled={!text.trim()}>Check</button>
        <div className="mb-rc-two">
          <button type="button" className="mb-rc-btn mb-rc-link" onClick={() => recall.answer('')}>I don’t know</button>
          <button type="button" className="mb-rc-btn mb-rc-link" onClick={onSkip}>Skip for now</button>
        </div>
      </div>
    </form>
  );
}

function Answer({ item, c, recall, kind, last }) {
  const { q, phase, result, points } = item;
  const box = useRef(null), next = useRef(null);
  const marked = phase === 'marked';
  useEffect(() => { if (marked) { riseIn(box.current?.querySelectorAll('[data-rise]'), { distance: 6, duration: 220, step: 30 }); next.current?.focus({ preventScroll: true }); } }, [marked]);

  if (phase === 'checking') return (
    <div role="status">
      <div className="mb-rc-small">You wrote</div>
      <p style={{ margin: `6px 0 ${SPACE.lg}px`, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{item.draft}</p>
      <div style={{ color: c.text2, fontSize: FONT.size.md }}>Checking your answer</div>
      <button className="mb-rc-btn mb-rc-link" style={{ paddingLeft: 0, marginTop: 4 }} onClick={recall.chooseMyself}>Show me the answer instead</button>
    </div>
  );

  const [label, tone] = RESULT[result] || [];
  const got = points?.filter(Boolean).length;
  const typed = q.kind !== 'mcq' && item.draft;
  return (
    <div ref={box}>
      {typed && <div data-rise>
        <div className="mb-rc-small">You wrote</div>
        <p style={{ margin: `6px 0 ${SPACE.xl}px`, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{item.draft}</p>
      </div>}
      {marked && <div data-rise role="status" style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: SPACE.md }}>
        <strong style={{ fontSize: FONT.size.lg, fontWeight: FONT.weight.semibold, color: c[tone] }}>{label}</strong>
        {points && <span className="mb-rc-small">{got} of {plural(points.length, 'point')}</span>}
      </div>}
      {q.kind === 'facts' && (
        <ul className="mb-rc-points" data-rise>
          {q.answer.points.map((p, i) => {
            const ok = points ? points[i] === true : result === 'got', plain = !marked || (!points && result === 'partly');
            return <li key={p.text}>
              {!plain && <span style={{ color: ok ? c.good : c.bad }} role="img" aria-label={ok ? 'Got it' : 'Missed'}>{ok ? <IconCheck size={16} /> : <IconX size={16} />}</span>}
              <span>{p.text}</span></li>;
          })}
        </ul>
      )}
      {q.kind === 'mcq' && (
        <div className="mb-rc-opts" data-rise>
          {q.options.map(o => {
            const right = o === q.answer.text, mine = o === item.draft;
            return <div key={o} className="mb-rc-opt" style={{ cursor: 'default', borderColor: right ? c.good : mine ? c.bad : c.border, color: right || mine ? c.text : c.text3 }}>
              <span style={{ color: right ? c.good : c.bad }} role={right || mine ? 'img' : undefined} aria-label={right ? 'Right answer' : mine ? 'Your answer' : undefined}>{right ? <IconCheck size={16} /> : mine ? <IconX size={16} /> : null}</span><span>{o}</span></div>;
          })}
        </div>
      )}
      {q.kind === 'gap' && <p data-rise style={{ margin: 0, fontSize: FONT.size.lg, fontWeight: FONT.weight.semibold, overflowWrap: 'anywhere' }}>{q.answer.text}</p>}
      <div className="mb-rc-source" data-rise>
        <div className="mb-rc-small">From your note{q.answer.topic ? `, ${item.title}` : ''}</div>
        <Source q={q} />
      </div>
      {marked && result === 'missed' && item.attempt?.undo && (
        <p data-rise className="mb-rc-small" style={{ margin: `${SPACE.lg}px 0 0`, lineHeight: 1.5, color: c.text2 }}>
          This note comes back first tomorrow. Your {item.attempt.undo.rating[0].toUpperCase() + item.attempt.undo.rating.slice(1)} rating is undone.
        </p>
      )}

      {phase === 'choose' ? (
        <div className="mb-rc-foot">
          <div style={{ fontSize: FONT.size.md, color: c.text2 }}>How did you do?</div>
          <div className="mb-rc-two">
            {Object.entries(RESULT).map(([k, [name]]) => <button key={k} className="mb-rc-btn" style={{ padding: '0 8px' }} onClick={() => recall.settle(k)}>{name}</button>)}
          </div>
        </div>
      ) : (
        <div className="mb-rc-foot">
          <button ref={next} className="mb-rc-btn mb-rc-main" onClick={recall.next}>{kind === 'cold' ? 'Open the note' : last ? 'Done' : 'Continue'}</button>
          <div className="mb-rc-two">
            {result !== 'got' && !item.again && <button className="mb-rc-btn" onClick={recall.wasRight}>I was right</button>}
            <button className={`mb-rc-btn${result === 'got' || item.again ? ' mb-rc-link' : ''}`} onClick={recall.badQuestion}>Bad question</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RecallRound({ recall, c }) {
  const { round } = recall, card = useRef(null);
  const item = round.items[round.pos];
  useEffect(() => { settleIn(card.current); card.current?.scrollIntoView?.({ block: 'nearest' }); }, [item.q.id, round.pos]);
  const { q } = item, hideTitle = q.answer.topic && item.phase !== 'marked';
  return (
    <section className="mb-rc" aria-label={TITLE[round.kind]}>
      <style>{css(c)}</style>
      <div className="mb-rc-head">
        <span style={{ fontWeight: FONT.weight.semibold }}>{TITLE[round.kind]}</span>
        {round.items.length > 1 && <span className="mb-rc-small" style={{ fontVariantNumeric: 'tabular-nums' }}>{round.pos + 1} of {round.items.length}</span>}
      </div>
      {round.items.length > 1 && <div className="mb-rc-bar" aria-hidden><i style={{ transform: `scaleX(${(round.pos + (item.phase === 'marked' ? 1 : 0)) / round.items.length})` }} /></div>}
      <div ref={card} key={`${round.pos}-${q.id}`} className="mb-rc-card">
        <div className="mb-rc-small" style={{ overflowWrap: 'anywhere' }}>
          {item.again ? 'Once more · ' : ''}{hideTitle ? 'Which topic is this?' : q.kind === 'facts' || q.answer.topic ? item.system : `${item.system} · ${item.title}`}
        </div>
        <h2 className="mb-rc-q" style={q.kind === 'facts' ? { marginBottom: 6 } : undefined}>{q.kind === 'facts' ? item.title : q.prompt}</h2>
        {q.kind === 'facts' && <p style={{ margin: `0 0 ${SPACE.xl}px`, fontSize: FONT.size.md, lineHeight: 1.5, color: c.text2 }}>{q.prompt}</p>}
        {item.phase === 'ask' ? <Ask item={item} c={c} recall={recall} onSkip={recall.skip} />
          : <Answer item={item} c={c} recall={recall} kind={round.kind} last={round.pos === round.items.length - 1} />}
      </div>
      {item.phase !== 'ask' && round.kind !== 'cold' && round.pos < round.items.length - 1 && (
        <div style={{ textAlign: 'center', marginTop: SPACE.sm }}><button className="mb-rc-btn mb-rc-link" onClick={recall.skip}>Skip the rest for now</button></div>
      )}
    </section>
  );
}

/** At the end: the notes coming back tomorrow, each with a way to keep its rating. */
export function RecallMisses({ recall, c }) {
  const { misses } = recall.state;
  if (!misses.length) return null;
  return (
    <section style={{ textAlign: 'left', border: `1px solid ${c.border}`, borderRadius: 20, padding: `${SPACE.lg}px ${SPACE.lg}px ${SPACE.sm}px`, marginBottom: SPACE.xl, color: c.text, fontFamily: 'Inter,sans-serif' }}>
      <style>{css(c)}</style>
      <h2 style={{ fontSize: FONT.size.md, fontWeight: FONT.weight.semibold, margin: 0 }}>Coming back tomorrow</h2>
      <p className="mb-rc-small" style={{ margin: '4px 0 8px', lineHeight: 1.5 }}>You missed {misses.length === 1 ? 'this note' : 'these notes'} in the recall check, so {misses.length === 1 ? 'its rating was' : 'their ratings were'} undone.</p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {misses.map(m => (
          <li key={m.attempt.id} style={{ display: 'flex', alignItems: 'center', gap: SPACE.md, flexWrap: 'wrap', borderTop: `1px solid ${c.border}`, padding: '8px 0' }}>
            <div style={{ flex: '1 1 180px', minWidth: 0 }}>
              <div style={{ fontSize: FONT.size.md, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{m.title}</div>
              <div className="mb-rc-small">{m.system}</div>
            </div>
            <button className="mb-rc-btn" style={{ minHeight: 44, fontSize: FONT.size.base, padding: '0 16px' }} onClick={() => recall.keep(m)}>Keep my rating instead</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
