// components/OwnerImages.js — /owner/images
//
// Copies entry images from Supabase to R2 and checks the result. The server
// decides who may use it (api/owner-images.mjs); this page only runs the loop
// and shows what comes back. Closing it at any point is safe.
import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useTheme, FONT, SPACE, RADIUS } from '../lib/theme';

const mb = (n) => `${Math.round(n / 1e6).toLocaleString()} MB`;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

async function ask(body, tries = 4) {
  for (let i = 1; ; i++) {
    let status = 0, data = null;
    try {
      const { data: s } = await supabase.auth.getSession();
      const res = await fetch('/api/owner-images', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s?.session?.access_token || ''}` }, body: JSON.stringify(body) });
      status = res.status; data = await res.json().catch(() => null);
      if (res.ok && data) return data;
    } catch { /* offline: try again below */ }
    if ([400, 401, 403, 503].includes(status) || i >= tries) throw new Error(data?.error || 'No connection. Nothing was lost: press the button again to carry on.');
    await wait(2000 * i);
  }
}

function Paths({ title, list, t }) {
  if (!list?.length) return null;
  return (
    <div style={{ marginTop: SPACE.md }}>
      <div style={{ fontWeight: FONT.weight.semibold, color: t.danger }}>{title}</div>
      <ul style={{ margin: `${SPACE.xs}px 0 0`, paddingLeft: SPACE.xl, fontSize: FONT.size.sm, overflowWrap: 'anywhere' }}>
        {list.map(p => <li key={p.path || p}>{p.path ? `${p.path}: ${p.reason}` : p}</li>)}
      </ul>
    </div>
  );
}

export default function OwnerImages() {
  const { t } = useTheme();
  const [busy, setBusy] = useState('');       // 'copy' | 'verify' | 'sample'
  const [copy, setCopy] = useState(null);
  const [check, setCheck] = useState(null);
  const [sample, setSample] = useState(null);
  const [error, setError] = useState('');
  const stop = useRef(false);
  const [allowed, setAllowed] = useState(false); // only what to draw: the server checks every request itself
  useEffect(() => {
    ask({ action: 'open' }).then(() => setAllowed(true), e => setError(e.message));
    return () => { stop.current = true; };
  }, []);

  const run = (name, fn) => async () => {
    stop.current = false; setBusy(name); setError('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy('');
  };

  const verify = async () => {
    const sum = { total: 0, checked: 0, yours: 0, others: 0, missing: [], different: [], unchecked: [], onlyInR2: [], finished: false };
    setCheck({ ...sum });
    let after = '';
    while (!stop.current) {
      const r = await ask({ action: 'verify', after });
      sum.total = r.total; sum.checked += r.checked; sum.yours += r.matched.yours; sum.others += r.matched.others;
      sum.missing.push(...r.missing); sum.different.push(...r.different); sum.unchecked.push(...r.unchecked);
      if (r.onlyInR2) sum.onlyInR2 = r.onlyInR2;
      sum.finished = !r.next;
      setCheck({ ...sum });
      if (!r.next) return;
      after = r.next;
    }
  };

  const start = async () => {
    const problems = [];
    setCheck(null);
    while (!stop.current) {
      const r = await ask({ action: 'copy', skip: problems.map(p => p.path) });
      problems.push(...r.problems);
      setCopy({ ...r, problems: [...problems] });
      if (r.conflicts.length || r.halted) return;
      if (r.finished) { await verify(); return; }
    }
  };

  const matched = check ? check.yours + check.others : 0;
  const perfect = check?.finished && check.total > 0 && matched === check.total && check.checked === check.total;
  const btn = (primary) => ({ minHeight: 44, padding: '0 20px', borderRadius: RADIUS.pill, fontFamily: 'inherit', fontSize: FONT.size.md, fontWeight: FONT.weight.semibold,
    cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.5 : 1, border: primary ? 'none' : `1px solid ${t.borderStrong}`, background: primary ? t.accent : t.surface, color: primary ? '#fff' : t.text2 });
  const card = { background: t.surface, border: `1px solid ${t.border}`, borderRadius: RADIUS.lg, padding: SPACE.xl, marginTop: SPACE.lg };
  const h2 = { margin: 0, fontSize: FONT.size.lg, fontWeight: FONT.weight.semibold, color: t.text };

  if (!allowed) return <p role="status" style={{ padding: SPACE.xl, color: t.text2 }}>{error || 'Checking…'}</p>;

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: SPACE.lg, color: t.text2, fontSize: FONT.size.md, lineHeight: 1.5 }}>
      <p style={{ margin: 0 }}>Copies every entry image from Supabase to R2, then checks each one. The originals in Supabase are only read, never changed.</p>
      {error && <div role="alert" style={{ ...card, borderColor: t.danger, color: t.danger }}>{error}</div>}

      <section style={card}>
        <h2 style={h2}>1. Copy and check</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md }}>
          <button type="button" style={btn(true)} disabled={!!busy} onClick={run('copy', start)}>{copy && !copy.finished ? 'Continue' : 'Start'}</button>
          <button type="button" style={btn(false)} disabled={!!busy} onClick={run('verify', verify)}>Check only</button>
          {(busy === 'copy' || busy === 'verify') && (
            <button type="button" style={{ ...btn(false), opacity: 1, cursor: 'pointer' }} onClick={() => { stop.current = true; }}>Stop</button>
          )}
        </div>
        <div aria-live="polite">
          {busy === 'copy' && !copy && <p>Looking at both sides…</p>}
          {copy && (<>
            <p style={{ marginBottom: SPACE.sm }}>Copied {copy.done.toLocaleString()} of {copy.total.toLocaleString()} files ({mb(copy.doneBytes)} of {mb(copy.totalBytes)})</p>
            <progress value={copy.done} max={copy.total || 1} aria-label="Copied" style={{ width: '100%', accentColor: t.accent }} />
          </>)}
          <Paths t={t} title="Stopped. These already exist in R2 with different contents, and nothing was overwritten:" list={copy?.conflicts} />
          <Paths t={t} title="These could not be copied. Press Start to try them again:" list={copy?.problems} />
          {check && (<>
            <p style={{ marginBottom: SPACE.sm }}>Checked {check.checked.toLocaleString()} of {check.total.toLocaleString()} files</p>
            <progress value={check.checked} max={check.total || 1} aria-label="Checked" style={{ width: '100%', accentColor: t.accent }} />
            <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: SPACE.md, margin: `${SPACE.lg}px 0 0` }}>
              {[['Matched', matched], ['Missing', check.missing.length], ['Different', check.different.length], ['Could not check', check.unchecked.length]].map(([k, n]) => (
                <div key={k}><dt style={{ fontSize: FONT.size.sm, color: t.text3 }}>{k}</dt>
                  <dd style={{ margin: 0, fontSize: FONT.size.xl2, fontWeight: FONT.weight.semibold, color: k !== 'Matched' && n ? t.danger : t.text, fontVariantNumeric: 'tabular-nums' }}>{n.toLocaleString()}</dd></div>
              ))}
            </dl>
            <p style={{ fontSize: FONT.size.sm, color: t.text3 }}>Matched: {check.yours.toLocaleString()} yours, {check.others.toLocaleString()} from other users.
              {check.onlyInR2.length > 0 && ` ${check.onlyInR2.length} more are in R2 only, because they were deleted from Supabase after being copied.`}</p>
            {perfect && <p style={{ fontWeight: FONT.weight.semibold, color: t.text }}>All {check.total.toLocaleString()} files are identical in both places.</p>}
            {check.finished && !perfect && <p style={{ fontWeight: FONT.weight.semibold, color: t.danger }}>Not complete yet. Press Start again, and send a screenshot if this stays.</p>}
          </>)}
          <Paths t={t} title="Missing in R2:" list={check?.missing} />
          <Paths t={t} title="Different in R2:" list={check?.different} />
          <Paths t={t} title="Could not be read from R2 (press Check only again):" list={check?.unchecked} />
        </div>
      </section>

      <section style={card}>
        <h2 style={h2}>2. Look for yourself</h2>
        <p style={{ margin: `${SPACE.xs}px 0 ${SPACE.md}px` }}>30 random entries of your own, Supabase on the left and R2 on the right.</p>
        <button type="button" style={btn(false)} disabled={!!busy} onClick={run('sample', async () => setSample((await ask({ action: 'sample' })).entries))}>
          {busy === 'sample' ? 'Loading…' : sample ? 'Show 30 others' : 'Show 30 entries'}
        </button>
        {sample?.length === 0 && <p>You have no entries with images.</p>}
        {sample?.map(e => (
          <article key={e.id} data-entry={e.id} style={{ borderTop: `1px solid ${t.border}`, marginTop: SPACE.lg, paddingTop: SPACE.lg }}>
            <a href={`/entry/${e.id}`} target="_blank" rel="noreferrer" style={{ color: t.text, fontWeight: FONT.weight.semibold }}>{e.title}</a>
            <span style={{ color: t.text3 }}> · {e.system}</span>
            {e.images.map((img, i) => (
              <figure key={i} style={{ margin: `${SPACE.md}px 0 0` }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: SPACE.sm }}>
                  {[['Supabase', img.supabaseUrl], ['R2', img.r2Url]].map(([side, src]) => (
                    <div key={side} style={{ minWidth: 0 }}>
                      <div style={{ fontSize: FONT.size.sm, color: t.text3 }}>{side}</div>
                      {src ? <img loading="lazy" src={src} alt={`${side} copy`} style={{ width: '100%', height: 220, objectFit: 'contain', background: '#fff', borderRadius: RADIUS.sm, border: `1px solid ${t.border}` }} />
                        : <div style={{ height: 220, display: 'grid', placeItems: 'center', border: `1px dashed ${t.border}`, borderRadius: RADIUS.sm }}>Not there</div>}
                    </div>
                  ))}
                </div>
                <figcaption style={{ fontSize: FONT.size.sm, overflowWrap: 'anywhere', color: img.status === 'same' ? t.text3 : t.danger }}>
                  {img.status === 'same' ? 'Same checksum' : `Problem: ${img.status}`}{img.path ? ` · ${img.path.split('/')[1]}` : ''}
                </figcaption>
              </figure>
            ))}
          </article>
        ))}
      </section>
    </div>
  );
}
