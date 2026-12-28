// components/profile/ProfileDialogs.js — edit the profile, delete the account.
import React, { useEffect, useRef, useState } from 'react';
import { useTheme, FONT, Z, fs } from '../../lib/theme';
import { FIELDS, saveProfile, saveAvatar, removeAvatar, useProfile } from '../../lib/profile';
import { supabase } from '../../lib/supabase';
import { clearPendingImport } from '../../lib/importedDecks/pendingImport';
import { Avatar } from '../nav/navParts';
import { useBackClose } from '../../lib/backStack';
import FieldInput, { mutedText } from './fields';

function Dialog({ t, title, label, onClose, children, footer, role = 'dialog' }) {
  const ref = useRef(null);
  useBackClose(true, onClose);
  useEffect(() => {
    const from = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const els = [...ref.current.querySelectorAll('button:not(:disabled), input:not([type="file"])')];
      const first = els[0], end = els[els.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); end?.focus(); }
      else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); from?.focus?.({ preventScroll: true }); };
  }, []);
  return (
    <div className="mb-scrim" onClick={onClose} style={{ position: 'fixed', inset: 0, background: t.overlay, zIndex: Z.modal, display: 'flex',
      alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div ref={ref} tabIndex={-1} className="mb-dialog" role={role} aria-modal="true" aria-label={label || title} onClick={e => e.stopPropagation()}
        style={{ background: t.surface, color: t.text, borderRadius: 20, maxWidth: 520, width: '100%', maxHeight: 'calc(100dvh - 32px)', display: 'flex',
          flexDirection: 'column', boxShadow: `0 8px 32px ${t.shadowStrong}`, fontFamily: 'Inter,sans-serif', outline: 'none' }}>
        <h2 style={{ margin: 0, padding: '20px 20px 12px', fontSize: fs(18), fontWeight: FONT.weight.semibold }}>{title}</h2>
        <div style={{ overflowY: 'auto', padding: '4px 20px 20px' }}>{children}</div>
        <div style={{ padding: '12px 20px 18px', borderTop: `1px solid ${t.border}` }}>{footer}</div>
      </div>
    </div>
  );
}

const Problem = ({ t, text }) => (text ? <div role="alert" style={{ color: t.danger, fontSize: FONT.size.base, lineHeight: 1.5, marginBottom: 10 }}>{text}</div> : null);

export function EditProfile({ user, onClose, onSaved, onExport, exporting, onDelete }) {
  const { t } = useTheme();
  const { status, profile, avatarUrl } = useProfile();
  // Without the saved answers the form would start empty, and saving it would erase them.
  const ready = useRef(status === 'ready').current;
  const [draft, setDraft] = useState(() => ({ ...(profile || {}) }));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const run = async (what, fn) => {
    setBusy(what); setError('');
    try { await fn(); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(''); }
  };
  const save = async () => {
    if (draft.exam === 'other' && !draft.exam_other?.trim()) { setError('Add the name of your exam, or pick one from the list.'); return; }
    const patch = Object.fromEntries([...FIELDS.map(f => f.key), 'exam_other'].map(k => [k, draft[k] ?? null]));
    if (await run('save', () => saveProfile(user.id, { ...patch, onboarded_at: profile?.onboarded_at || new Date().toISOString() }))) { onSaved?.(); onClose(); }
  };
  return (
    <Dialog t={t} title="Edit profile" onClose={onClose} footer={<>
      <Problem t={t} text={error} />
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="mb-pf-btn" style={{ flex: 1 }} onClick={onClose}>{ready ? 'Cancel' : 'Close'}</button>
        {ready && <button type="button" className="mb-pf-btn mb-pf-btn--primary" style={{ flex: 1 }} disabled={!!busy} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button>}
      </div>
    </>}>
      {ready ? <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 24 }}>
        <Avatar t={t} user={user} size={64} tinted />
        <button type="button" className="mb-pf-btn" disabled={!!busy} onClick={() => fileRef.current?.click()}>
          {busy === 'photo' ? 'Uploading…' : avatarUrl ? 'Change photo' : 'Add photo'}</button>
        {profile?.avatar_path && <button type="button" className="mb-pf-btn mb-pf-btn--quiet" disabled={!!busy} onClick={() => run('photo', () => removeAvatar(user.id))}>Remove</button>}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (f) run('photo', () => saveAvatar(user.id, f));
        }} />
      </div>
      <div style={{ display: 'grid', gap: 20 }}>
        {FIELDS.map(f => (
          <div key={f.key}>
            <div id={`mb-pe-${f.key}`} style={{ fontSize: FONT.size.base, fontWeight: FONT.weight.medium, marginBottom: 8 }}>{f.label}</div>
            <FieldInput field={f} id={`mb-pe-${f.key}`} draft={draft} onChange={p => setDraft(d => ({ ...d, ...p }))} />
          </div>
        ))}
      </div>
      </> : <p style={{ margin: 0, color: mutedText(t) }}>Your profile couldn’t be loaded, so it can’t be edited right now.</p>}
      <p style={{ margin: '32px 0 0', fontSize: FONT.size.base, color: mutedText(t) }}>Your profile is private. No other user can see it.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        <button type="button" className="mb-pf-btn" disabled={exporting} onClick={onExport}>{exporting ? 'Preparing…' : 'Export my data'}</button>
        <button type="button" className="mb-pf-btn mb-pf-btn--danger" onClick={onDelete}>Delete my account</button>
      </div>
    </Dialog>
  );
}

// Everything this browser kept for the account goes too, the stored session
// included. No signOut(): the account no longer exists, and its event would
// swap in the Sign in screen before the page leaves for the landing page.
async function forgetThisDevice(userId) {
  await clearPendingImport(userId).catch(() => {});
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* storage blocked */ }
  for (const name of ['medbook-entry-images', 'medbook-deck-images']) { // saved by public/sw.js and cardContent.js
    try { window.caches?.delete(name).catch(() => {}); } catch { /* storage blocked */ }
  }
}

export function DeleteAccount({ user, entryCount, onExport, exporting, onClose }) {
  const { t } = useTheme();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const armed = typed.trim() === 'DELETE';
  const close = () => { if (!busy) onClose(); };
  const remove = async () => {
    if (!armed || busy) return;
    setBusy(true); setError('');
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/delete-account', { method: 'POST', body: JSON.stringify({ confirm: 'DELETE' }),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data?.session?.access_token || ''}` } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.deleted) throw new Error(body.error || 'Your account could not be deleted. Try again.');
    } catch (e) { setError(e instanceof TypeError ? 'No connection to the server. Try again when you’re online.' : e.message); setBusy(false); return; }
    await forgetThisDevice(user.id);
    window.location.replace('/');
  };
  return (
    <Dialog t={t} role="alertdialog" title="Delete your account?" onClose={close} footer={<>
      <Problem t={t} text={error} />
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="mb-pf-btn" style={{ flex: 1 }} disabled={busy} onClick={close}>Keep account</button>
        <button type="button" className="mb-pf-btn" disabled={!armed || busy} onClick={remove}
          style={{ flex: 1, background: '#dc2626', borderColor: '#dc2626', color: '#fff', fontWeight: FONT.weight.semibold }}>{busy ? 'Deleting…' : 'Delete account'}</button>
      </div>
    </>}>
      <p style={{ margin: 0, fontSize: fs(15), lineHeight: 1.6 }}>
        This permanently deletes {entryCount > 0 ? `your ${entryCount.toLocaleString()} entries` : 'your entries'}, flashcards, imported decks, images, study history,
        study plan, mock tests, profile and sign-in for {user.email}. Links you shared stop working. It can’t be undone.
      </p>
      <p style={{ margin: '12px 0 0', fontSize: fs(14), lineHeight: 1.6, color: mutedText(t) }}>
        Copies other people saved from your shared links stay in their accounts.
      </p>
      <button type="button" className="mb-pf-btn" style={{ marginTop: 16 }} disabled={exporting || busy} onClick={onExport}>{exporting ? 'Preparing…' : 'Export my data first'}</button>
      <label htmlFor="mb-del" style={{ display: 'block', margin: '20px 0 8px', fontSize: FONT.size.base, fontWeight: FONT.weight.medium }}>Type DELETE to confirm</label>
      <input id="mb-del" className="mb-pf-input" value={typed} autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={busy}
        onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') remove(); }} />
    </Dialog>
  );
}
