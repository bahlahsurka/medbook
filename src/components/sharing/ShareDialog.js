// components/sharing/ShareDialog.js
//
// Makes a private link for a whole system, a My Cards deck or chosen cards.
//   what: { kind: 'system', name, entries } | { kind: 'cards', title, name, count, cardIds? }
import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTheme, FONT, SPACE } from '../../lib/theme';
import { settleIn } from '../../lib/anime';
import { shareUrl } from '../../lib/entrySharing';
import { share, countText, openShareMenu, copyText } from '../../lib/sharing/client';
import Dialog from '../Dialog';
import { PROFILE_CSS, mutedText } from '../profile/fields';

export const linkDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

export default function ShareDialog({ what, onClose }) {
  const { t } = useTheme();
  const system = what.kind === 'system';
  const [off, setOff] = useState(() => new Set()); // unticked notes
  const [withCards, setWithCards] = useState(true);
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const urlRef = useRef(null);
  const doneRef = useRef(null);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const ticked = system ? what.entries.length - off.size : 0;
  const url = link ? shareUrl(link.token) : '';

  useLayoutEffect(() => { if (link) settleIn(doneRef.current); }, [link]);

  const toggle = (id) => setOff(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  const create = async () => {
    setBusy(true); setError('');
    try {
      const made = await share('create', system
        ? { kind: 'system', system: what.name, entryIds: what.entries.filter(e => !off.has(e.id)).map(e => e.id), withCards }
        : { kind: 'cards', system: what.name, cardIds: what.cardIds });
      setLink(made);
      // Phones: straight to the share menu. If the phone wants a fresh tap for it, the button is right there.
      if (window.matchMedia?.('(pointer: coarse)').matches) openShareMenu(shareUrl(made.token), what.title || what.name);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const copy = async () => { await copyText(url, urlRef.current); setCopied(true); setTimeout(() => setCopied(false), 1800); };

  const row = { display: 'flex', alignItems: 'center', gap: SPACE.md, minHeight: 44, cursor: 'pointer', fontSize: FONT.size.md, color: t.text };
  const box = { width: 20, height: 20, margin: 0, flexShrink: 0, accentColor: t.accent, cursor: 'pointer' };
  return (
    <Dialog t={t} title={link ? 'Link ready' : `Share ${what.title || what.name}`} onClose={onClose} footer={<>
      <style>{PROFILE_CSS(t)}</style>
      {error && <p role="alert" style={{ margin: `0 0 ${SPACE.md}px`, fontSize: FONT.size.base, color: t.danger }}>{error}</p>}
      <div style={{ display: 'flex', gap: 10 }}>
        {link ? <>
          <button type="button" className={`mb-pf-btn${canShare ? '' : ' mb-pf-btn--primary'}`} style={{ flex: 1 }} onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
          {canShare && <button type="button" className="mb-pf-btn mb-pf-btn--primary" style={{ flex: 1 }} onClick={() => openShareMenu(url, what.title || what.name)}>Share</button>}
        </> : <>
          <button type="button" className="mb-pf-btn" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
          <button type="button" className="mb-pf-btn mb-pf-btn--primary" style={{ flex: 1 }} disabled={busy || (system && !ticked)} onClick={create}>{busy ? 'Creating…' : 'Create link'}</button>
        </>}
      </div>
    </>}>
      {link ? (
        <div ref={doneRef}>
          <p style={{ margin: `0 0 ${SPACE.lg}px`, fontSize: FONT.size.md, lineHeight: 1.5, color: t.text2 }}>
            {countText(link)}. The link works for 90 days. You can turn it off under My shared links.
          </p>
          <input ref={urlRef} className="mb-pf-input" readOnly value={url} aria-label="Link" onFocus={e => e.target.select()} />
        </div>
      ) : <>
        {system ? <>
          <label style={{ ...row, paddingBottom: SPACE.sm }}>
            <span style={{ flex: 1 }}>Include flashcards</span>
            <input type="checkbox" checked={withCards} onChange={e => setWithCards(e.target.checked)} style={box} />
          </label>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: `1px solid ${t.border}`, paddingTop: SPACE.sm }}>
            <span aria-live="polite" style={{ fontSize: FONT.size.base, color: mutedText(t), fontVariantNumeric: 'tabular-nums' }}>{ticked} of {what.entries.length} notes</span>
            <button type="button" className="mb-pf-btn mb-pf-btn--quiet" onClick={() => setOff(ticked ? new Set(what.entries.map(e => e.id)) : new Set())}>{ticked ? 'Untick all' : 'Tick all'}</button>
          </div>
          <div role="group" aria-label="Notes to share">
            {what.entries.map(e => (
              <label key={e.id} style={row}>
                <input type="checkbox" checked={!off.has(e.id)} onChange={() => toggle(e.id)} style={box} />
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.title}</span>
              </label>
            ))}
          </div>
        </> : <p style={{ margin: `0 0 ${SPACE.md}px`, fontSize: FONT.size.md, lineHeight: 1.5, color: t.text2 }}>{countText({ cards: what.count })}, without your review history.</p>}
        <p style={{ position: system ? 'sticky' : 'static', bottom: -20, margin: `${SPACE.sm}px 0 -20px`, padding: `${SPACE.md}px 0 ${SPACE.lg}px`, background: t.surface, fontSize: FONT.size.base, color: mutedText(t) }}>
          Check that nothing here identifies a patient.
        </p>
      </>}
    </Dialog>
  );
}
