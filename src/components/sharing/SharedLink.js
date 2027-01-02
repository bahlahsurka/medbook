// components/sharing/SharedLink.js
//
// What a /s/<token> link shows: who shared what, and one button to add it.
// Signed out, it is a page of its own and the button leads to sign-in. A link
// to a single note opens as before (SharedEntryModal) once signed in.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTheme, FONT, SPACE, RADIUS, fs } from '../../lib/theme';
import { riseIn } from '../../lib/anime';
import { useBackClose } from '../../lib/backStack';
import { APP_NAME } from '../../lib/site';
import { share, addToLibrary, countText } from '../../lib/sharing/client';
import Dialog from '../Dialog';
import SharedEntryModal from '../SharedEntryModal';
import { PROFILE_CSS, mutedText } from '../profile/fields';

const CLOSED = {
  off: ['This link was turned off', 'Ask the person who sent it for a new one.'],
  expired: ['This link has expired', 'Links work for 90 days. Ask the person who sent it for a new one.'],
  missing: ['This link isn’t available', 'Check that you have the whole address.'],
};
const REASONS = [['patient_details', 'It shows patient details'], ['not_their_work', 'It isn’t theirs to share'], ['offensive', 'It is offensive'], ['other', 'Something else']];

function EntryLink(props) {
  useBackClose(true, props.onClose);
  return <SharedEntryModal {...props} />;
}

export default function SharedLink({ token, signedIn, onSignIn, onClose, onAdded, onUndone, ...entryProps }) {
  const { t } = useTheme();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const closed = useRef(false);
  const bodyRef = useRef(null);

  useEffect(() => {
    closed.current = false;
    share('preview', { token }).then(setData, () => setFailed(true));
    return () => { closed.current = true; };
  }, [token]);
  useLayoutEffect(() => { if (data) riseIn(bodyRef.current?.children, { distance: 6, duration: 240, step: 30 }); }, [data]);

  const ready = data?.state === 'ok';
  if (signedIn && (failed || (ready && data.kind === 'entry'))) return <EntryLink token={token} onClose={onClose} {...entryProps} />;

  const close = () => { closed.current = true; onClose(!!progress); };
  const add = async () => {
    setBusy('add'); setError('');
    try {
      const done = await addToLibrary(token, p => { if (closed.current) throw new Error(''); setProgress(p); });
      if (!closed.current) await onAdded({ ...done, title: data.title });
    } catch (e) { if (!closed.current) { setError(e.message); setBusy(''); } }
  };
  const run = async (name, fn) => {
    setBusy(name); setError('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy('');
  };
  const undo = () => run('undo', async () => onUndone(await share('undo', { token })));
  const report = (reason) => run('report', async () => { await share('report', { token, reason }); setReported(true); setReporting(false); });

  const [closedTitle, closedText] = CLOSED[data?.state] || [];
  const title = ready ? data.title : closedTitle || (failed ? 'The link couldn’t be opened' : 'Opening…');
  const saved = progress || data?.saved;
  const partly = saved?.total > 0 && saved.done < saved.total;
  const more = ready ? data.entries + data.cards - (data.samples?.length || 0) : 0;
  const line = { margin: 0, fontSize: FONT.size.md, lineHeight: 1.5, color: t.text2 };

  const body = ready ? (
    <div ref={bodyRef}>
      <p style={line}>{data.isOwner ? 'You shared this. Others see' : `${data.senderName || 'Someone'} shared`} {countText(data)}.</p>
      <ul style={{ listStyle: 'none', margin: `${SPACE.lg}px 0`, padding: 0 }}>
        {data.samples?.map((s, i) => (
          <li key={i} style={{ padding: '10px 0', borderTop: `1px solid ${t.border}`, fontSize: FONT.size.md, color: t.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s}</li>
        ))}
        {more > 0 && <li style={{ padding: '10px 0', borderTop: `1px solid ${t.border}`, fontSize: FONT.size.base, color: mutedText(t) }}>and {more.toLocaleString()} more</li>}
      </ul>
      {!data.isOwner && <p style={{ ...line, fontSize: FONT.size.base, color: mutedText(t) }}>You get your own copy. Review starts fresh, and your own notes stay as they are.</p>}
      {signedIn && !data.isOwner && (
        <div style={{ marginTop: SPACE.md, marginLeft: -8 }}>
          {reported ? <p role="status" style={{ ...line, marginLeft: 8, fontSize: FONT.size.base }}>Thank you. We’ll look at it.</p>
            : reporting ? <div role="group" aria-label="What is wrong with it?" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginLeft: 8 }}>
              {REASONS.map(([k, label]) => <button key={k} type="button" className="mb-pf-btn" disabled={!!busy} onClick={() => report(k)}>{label}</button>)}
            </div>
              : <button type="button" className="mb-pf-btn mb-pf-btn--quiet" onClick={() => setReporting(true)}>Report</button>}
        </div>
      )}
    </div>
  ) : <p role="status" style={line}>{closedText || (failed ? 'Check your connection, then open the link again.' : 'One moment.')}</p>;

  const actions = <>
    <style>{PROFILE_CSS(t)}</style>
    {error && <p role="alert" style={{ margin: `0 0 ${SPACE.md}px`, fontSize: FONT.size.base, color: t.danger }}>{error}</p>}
    {busy === 'add' && progress ? (
      <div role="progressbar" aria-label="Adding to your library" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: FONT.size.base, color: t.text2, marginBottom: SPACE.sm, fontVariantNumeric: 'tabular-nums' }}>
          <span>Adding to your library</span><span>{progress.done} of {progress.total}</span>
        </div>
        <div style={{ height: 6, borderRadius: RADIUS.pill, background: t.surface3, overflow: 'hidden' }}>
          <div style={{ height: '100%', borderRadius: RADIUS.pill, background: t.accent, transformOrigin: 'left', transform: `scaleX(${progress.total ? progress.done / progress.total : 1})`, transition: 'transform 300ms cubic-bezier(0.23, 1, 0.32, 1)' }} />
        </div>
      </div>
    ) : (
      <div style={{ display: 'flex', gap: 10 }}>
        {!signedIn ? ready && <button type="button" className="mb-pf-btn mb-pf-btn--primary" style={{ flex: 1 }} onClick={onSignIn}>Sign in to add this</button>
          : !ready || data.isOwner ? <button type="button" className="mb-pf-btn" style={{ flex: 1 }} onClick={close}>Close</button>
            : <>
              {saved?.done > 0 && !partly ? <button type="button" className="mb-pf-btn" style={{ flex: 1 }} disabled={!!busy} onClick={undo}>{busy === 'undo' ? 'Removing…' : 'Undo adding'}</button>
                : <button type="button" className="mb-pf-btn" style={{ flex: 1 }} disabled={busy === 'add'} onClick={close}>Not now</button>}
              <button type="button" className="mb-pf-btn mb-pf-btn--primary" style={{ flex: 1.4 }} disabled={!!busy} onClick={add}>{busy === 'add' ? 'Starting…' : partly ? 'Carry on adding' : 'Add to my library'}</button>
            </>}
      </div>
    )}
  </>;

  if (signedIn) return <Dialog t={t} title={title} onClose={close} footer={actions}>{body}</Dialog>;
  return (
    <main style={{ minHeight: '100dvh', boxSizing: 'border-box', background: t.appBg, color: t.text, fontFamily: 'Inter,sans-serif', padding: `${SPACE.xl2}px ${SPACE.lg}px`, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ width: '100%', maxWidth: 480 }}>
        <div style={{ fontSize: FONT.size.md, fontWeight: FONT.weight.semibold, color: t.text }}>{APP_NAME}</div>
        <div style={{ marginTop: '10vh', padding: SPACE.xl, background: t.surface, border: `1px solid ${t.border}`, borderRadius: 20 }}>
          <h1 style={{ margin: `0 0 ${SPACE.sm}px`, fontSize: fs(22), fontWeight: FONT.weight.semibold, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{title}</h1>
          {body}
          <div style={{ marginTop: SPACE.xl }}>{actions}</div>
        </div>
      </div>
    </main>
  );
}
