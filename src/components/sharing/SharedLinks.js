// components/sharing/SharedLinks.js — "My shared links": copy one again, or turn it off.
import React, { useEffect, useState } from 'react';
import { useTheme, FONT, SPACE } from '../../lib/theme';
import { shareUrl } from '../../lib/entrySharing';
import { share, countText, copyText } from '../../lib/sharing/client';
import Dialog from '../Dialog';
import { PROFILE_CSS, mutedText } from '../profile/fields';
import { linkDay } from './ShareDialog';

export default function SharedLinks({ onClose }) {
  const { t } = useTheme();
  const [links, setLinks] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [sure, setSure] = useState('');
  useEffect(() => { share('list').then(d => setLinks(d.links), e => setError(e.message)); }, []);
  const copy = async (token) => { await copyText(shareUrl(token)); setCopied(token); setTimeout(() => setCopied(''), 1800); };
  const turnOff = async (token) => {
    setError('');
    try { await share('off', { token }); setLinks(l => l.filter(x => x.token !== token)); } catch (e) { setError(e.message); }
    setSure('');
  };
  return (
    <Dialog t={t} title="My shared links" onClose={onClose}
      footer={<><style>{PROFILE_CSS(t)}</style><button type="button" className="mb-pf-btn" style={{ width: '100%' }} onClick={onClose}>Close</button></>}>
      {error && <p role="alert" style={{ margin: `0 0 ${SPACE.md}px`, fontSize: FONT.size.base, color: t.danger }}>{error}</p>}
      {!links && !error && <p role="status" style={{ margin: 0, color: mutedText(t) }}>Loading…</p>}
      {links?.length === 0 && <p style={{ margin: 0, fontSize: FONT.size.md, lineHeight: 1.5, color: t.text2 }}>No links yet. Open a system or a deck in My Cards and press Share.</p>}
      {links?.map((l, i) => (
        <div key={l.token} style={{ padding: `${SPACE.md}px 0`, borderTop: i ? `1px solid ${t.border}` : 'none' }}>
          <div style={{ fontSize: FONT.size.md, fontWeight: FONT.weight.medium, color: t.text, overflowWrap: 'anywhere' }}>{l.title}</div>
          <div style={{ marginTop: 2, fontSize: FONT.size.base, color: mutedText(t) }}>{countText({ entries: l.entry_count, cards: l.card_count })}. Works until {linkDay(l.expires_at)}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: SPACE.sm }}>
            {sure === l.token ? <>
              <span style={{ fontSize: FONT.size.base, color: t.text2 }}>People who added it keep their copy.</span>
              <button type="button" className="mb-pf-btn mb-pf-btn--danger" onClick={() => turnOff(l.token)}>Turn off link</button>
              <button type="button" className="mb-pf-btn mb-pf-btn--quiet" onClick={() => setSure('')}>Keep</button>
            </> : <>
              <button type="button" className="mb-pf-btn" aria-label={`Copy the link to ${l.title}`} onClick={() => copy(l.token)}>{copied === l.token ? 'Copied' : 'Copy link'}</button>
              <button type="button" className="mb-pf-btn mb-pf-btn--quiet" aria-label={`Turn off the link to ${l.title}`} onClick={() => setSure(l.token)}>Turn off</button>
            </>}
          </div>
        </div>
      ))}
    </Dialog>
  );
}
