// components/systemHeader/EditCoverSheet.js
//
// "Edit cover" on the System page: how the header's backdrop looks for this
// system, and which icon it shows. Saved on the system itself (inside the
// user's systems list), so it follows the account. A manual icon choice is
// never replaced by the automatic picker; "Automatic" hands it back.
import React, { useEffect, useRef, useState } from 'react';
import { fs } from '../../lib/theme';
import { ICON_CATALOGUE } from '../../lib/systemIcons/catalogue';
import { resolveSystemIcon } from '../../lib/systemIcons/keywords';
import { IconGlyph, loadIconPaths } from './SystemIcon';
import { snapshotImage, uploadEntryImage } from '../../lib/imageUpload';
import { IconCheck } from '../../lib/icons';
import { imageSrc } from '../../lib/imageUrl';

export const COVER_MODES = [
  { id: 'animated', label: 'Animated pattern + icon', help: 'Contour lines from the system’s name, with its icon' },
  { id: 'pattern', label: 'Pattern only', help: 'The same contour lines, no icon' },
  { id: 'photos', label: 'My photos', help: 'Your latest entry photo, blurred and tinted. Pattern if there are none' },
  { id: 'upload', label: 'Upload an image', help: 'Your own image, blurred and tinted' },
];
export const coverModeOf = (system) => (COVER_MODES.some(m => m.id === system?.cover) ? system.cover : 'animated');

export default function EditCoverSheet({ t, system, color, userId, onSave, onClose }) {
  const auto = resolveSystemIcon({ ...system, iconSource: undefined });
  const [mode, setMode] = useState(coverModeOf(system));
  const [image, setImage] = useState(system.coverImage || '');
  const [icon, setIcon] = useState(system.iconSource === 'manual' ? system.iconId : null); // null = automatic
  const [busy, setBusy] = useState(''); // 'upload' | 'save'
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const sheetRef = useRef(null);

  useEffect(() => { loadIconPaths().catch(() => {}); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey, true);
    sheetRef.current?.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const pickFile = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type) || /svg/i.test(f.type)) { setError('Choose a photo or screenshot (JPG, PNG, WebP).'); return; }
    setError(''); setBusy('upload');
    try { setImage(await uploadEntryImage(userId, await snapshotImage(f))); setMode('upload'); }
    catch (err) { setError(err.message || 'The image could not be uploaded.'); }
    finally { setBusy(''); }
  };

  const save = async () => {
    if (mode === 'upload' && !image) { setError('Upload an image first, or pick another cover.'); return; }
    setBusy('save'); setError('');
    const patch = { cover: mode, coverImage: mode === 'upload' ? image : (system.coverImage || undefined) };
    if (icon) Object.assign(patch, { iconId: icon, iconSource: 'manual', iconFor: system.name });
    else if (system.iconSource === 'manual') Object.assign(patch, { iconId: undefined, iconSource: undefined, iconFor: undefined });
    try { await onSave(patch); onClose(); }
    catch (err) { setError(err.message || 'Could not save. Try again.'); setBusy(''); }
  };

  const radio = (on) => ({
    display: 'flex', alignItems: 'flex-start', gap: 12, width: '100%', textAlign: 'left', padding: '12px 14px',
    borderRadius: 14, cursor: 'pointer', fontFamily: 'Inter,sans-serif', background: on ? t.navActiveBg : 'transparent',
    border: `1.5px solid ${on ? t.navActiveBorder : t.border}`, color: t.text,
  });
  const showIcons = mode === 'animated';

  return (
    <div className="mb-scrim" onClick={onClose} style={{ position: 'fixed', inset: 0, background: t.overlay, zIndex: 310,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div ref={sheetRef} className="mb-dialog" role="dialog" aria-modal="true" aria-label={`Edit cover for ${system.name}`} onClick={e => e.stopPropagation()}
        style={{ background: t.surface, borderRadius: 20, maxWidth: 520, width: '100%', maxHeight: 'calc(100dvh - 32px)',
          display: 'flex', flexDirection: 'column', boxShadow: `0 8px 32px ${t.shadowStrong}`, fontFamily: 'Inter,sans-serif' }}>
        <div style={{ padding: '20px 20px 12px' }}>
          <div style={{ fontSize: fs(16), fontWeight: 600, color: t.text }}>Edit cover</div>
          <div style={{ fontSize: fs(12.5), color: t.text3, marginTop: 2 }}>{system.name} · saved to your account</div>
        </div>

        <div style={{ overflowY: 'auto', padding: '0 20px 8px' }}>
          <div role="radiogroup" aria-label="Cover" style={{ display: 'grid', gap: 8 }}>
            {COVER_MODES.map(m => {
              const on = mode === m.id;
              return (
                <button key={m.id} type="button" role="radio" aria-checked={on} className="mb-ec-opt"
                  onClick={() => { setMode(m.id); setError(''); if (m.id === 'upload' && !image) fileRef.current?.click(); }}
                  style={radio(on)}>
                  <span aria-hidden style={{ width: 18, height: 18, borderRadius: '50%', flexShrink: 0, marginTop: 1, boxSizing: 'border-box',
                    border: `1.5px solid ${on ? t.navActiveText : t.borderStrong}`, display: 'grid', placeItems: 'center' }}>
                    {on && <span style={{ width: 8, height: 8, borderRadius: '50%', background: t.navActiveText }} />}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: fs(14), fontWeight: 500 }}>{m.label}</span>
                    <span style={{ display: 'block', fontSize: fs(12.5), color: t.text3, marginTop: 2, lineHeight: 1.4 }}>{m.help}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {mode === 'upload' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10 }}>
              {image && <img src={imageSrc(image)} alt="" style={{ width: 64, height: 40, objectFit: 'cover', borderRadius: 8, border: `1px solid ${t.border}` }} />}
              <button type="button" className="mb-ec-btn" onClick={() => fileRef.current?.click()} disabled={busy === 'upload'}
                style={{ minHeight: 40, padding: '0 14px', borderRadius: 12, border: `1px solid ${t.border}`, background: t.surface2,
                  color: t.text2, fontSize: fs(13.5), fontWeight: 500, cursor: 'pointer', fontFamily: 'Inter,sans-serif' }}>
                {busy === 'upload' ? 'Uploading…' : image ? 'Choose another image' : 'Choose an image'}
              </button>
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={pickFile} style={{ display: 'none' }} />

          {showIcons && (
            <div style={{ marginTop: 20 }}>
              <div style={{ fontSize: fs(13.5), fontWeight: 600, color: t.text, marginBottom: 8 }}>Icon</div>
              <div role="radiogroup" aria-label="Icon" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(56px, 1fr))', gap: 6 }}>
                <button type="button" role="radio" aria-checked={icon === null} className="mb-ec-icon" onClick={() => setIcon(null)}
                  title={`Automatic (${ICON_CATALOGUE.find(i => i.id === auto.id)?.label || 'General study'})`}
                  style={{ ...iconCell(t, icon === null), flexDirection: 'column', gap: 2 }}>
                  <IconGlyph id={auto.id} size={22} color={t.text3} />
                  <span style={{ fontSize: fs(10.5), color: t.text3 }}>Auto</span>
                </button>
                {ICON_CATALOGUE.map(i => (
                  <button key={i.id} type="button" role="radio" aria-checked={icon === i.id} aria-label={i.label} title={i.label}
                    className="mb-ec-icon" onClick={() => setIcon(i.id)} style={iconCell(t, icon === i.id)}>
                    <IconGlyph id={i.id} size={28} color={icon === i.id ? color : t.text2} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div style={{ padding: '12px 20px 18px', borderTop: `1px solid ${t.border}` }}>
          {error && <div role="alert" style={{ fontSize: fs(12.5), color: t.danger, marginBottom: 10, lineHeight: 1.5 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="mb-ec-btn" onClick={onClose} style={{ flex: 1, minHeight: 46, borderRadius: 14, border: `1px solid ${t.border}`,
              background: t.surface2, color: t.text2, fontSize: fs(14), fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter,sans-serif' }}>
              Cancel
            </button>
            <button type="button" className="mb-ec-btn" onClick={save} disabled={!!busy} style={{ flex: 1, minHeight: 46, borderRadius: 14, border: 'none',
              background: t.accent, color: '#fff', fontSize: fs(14), fontWeight: 600, cursor: busy ? 'default' : 'pointer',
              opacity: busy ? 0.6 : 1, fontFamily: 'Inter,sans-serif', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              {busy === 'save' ? 'Saving…' : <><IconCheck size={16} /> Save</>}
            </button>
          </div>
        </div>
      </div>
      <style>{`
        .mb-ec-opt, .mb-ec-icon, .mb-ec-btn { transition: background 150ms ease, border-color 150ms ease, transform 160ms cubic-bezier(0.23, 1, 0.32, 1); }
        .mb-ec-opt:active, .mb-ec-icon:active, .mb-ec-btn:active { transform: scale(0.97); }
        @media (hover: hover) and (pointer: fine) {
          .mb-ec-opt[aria-checked="false"]:hover, .mb-ec-icon[aria-checked="false"]:hover { background: ${t.surface2}; }
        }
        .mb-ec-opt:focus-visible, .mb-ec-icon:focus-visible, .mb-ec-btn:focus-visible { outline: 2px solid ${t.accent}; outline-offset: 2px; }
      `}</style>
    </div>
  );
}

const iconCell = (t, on) => ({
  height: 56, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 12, cursor: 'pointer',
  background: on ? t.navActiveBg : 'transparent', border: `1.5px solid ${on ? t.navActiveBorder : 'transparent'}`, padding: 0,
});
