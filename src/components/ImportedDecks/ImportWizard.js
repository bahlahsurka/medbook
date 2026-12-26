// components/ImportedDecks/ImportWizard.js
//
// Phases H1 (entry point) → H2 (upload) → H3 (options) → H4 (progress) →
// H5 (failure UX). One state machine, one modal, matching the visual
// language of DeckBrowser's own Modal.

import { useState, useEffect, useRef, useCallback } from 'react';
import { useTheme, fs } from '../../lib/theme';
import * as api from '../../lib/importedDecks/api';
import { uploadApkg, createImportJob, startProcessing } from '../../lib/importedDecks/upload';
import { savePendingImport, loadPendingImport, clearPendingImport, warmPendingImportDB } from '../../lib/importedDecks/pendingImport';
import { IconChevronLeft } from '../../lib/icons';

// job.status -> human label (Phase H4's required state names). 'uploading'
// is a front-end-only step before any import_jobs row exists yet.
const STAGE_LABEL = {
  uploading: 'Uploading',
  pending: 'Processing',
  processing_metadata: 'Processing',
  importing_cards: 'Importing cards',
  importing_media: 'Importing media',
  verifying: 'Finalizing',
  completed: 'Complete',
  failed: 'Failed',
};

const POLL_MS = 3000;

export default function ImportWizard({ userId, onClose, onImported }) {
  const { t } = useTheme();
  // step: 'pick' | 'options' | 'uploading' | 'processing' | 'failed' | 'complete'
  const [step, setStep] = useState('pick');
  const [file, setFile] = useState(null);
  const [importMedia, setImportMedia] = useState(true);
  const [progressPct, setProgressPct] = useState(0);
  const [job, setJob] = useState(null);
  const [err, setErr] = useState('');
  const [resumed, setResumed] = useState(false);
  const abortRef = useRef(null);
  const pollRef = useRef(null);
  const fileInputRef = useRef(null);

  // Phase H4: recover an active job on mount rather than resetting the UI —
  // covers refresh/navigation during an active import. Extended here to
  // also recover a picked-but-not-yet-uploaded file: on some Android
  // tablets, the moment right around the OS file picker handing a file back
  // is enough for the browser to silently discard the tab and reload it —
  // no error, no warning, just a blank restart (see pendingImport.js). If
  // that already happened once, a real import_jobs row takes priority (the
  // upload made it through, the old stash is just stale); otherwise, offer
  // to pick back up from the last file that was chosen instead of sending
  // the user through the exact same picker interaction that lost it.
  useEffect(() => {
    // Open (and cache) the IndexedDB connection now, while the user is
    // still looking at "choose a file" — so the save at pick time below is
    // just a transaction + put, not also an open()/onupgradeneeded round
    // trip. See pendingImport.js's TIMING note.
    warmPendingImportDB();
    let cancelled = false;
    (async () => {
      try {
        const active = await api.getActiveImportJob(userId);
        if (cancelled) return;
        if (active) {
          setJob(active);
          setStep(active.status === 'failed' ? 'failed' : 'processing');
          clearPendingImport(userId);
          return;
        }
      } catch { /* fall through to the pending-file check either way */ }

      const pending = await loadPendingImport(userId);
      if (cancelled || !pending) return;
      setFile(pending.file);
      setImportMedia(pending.importMedia ?? true);
      setResumed(true);
      setStep('options');
    })();
    return () => { cancelled = true; };
  }, [userId]);

  const stopPolling = useCallback(() => { clearInterval(pollRef.current); pollRef.current = null; }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  useEffect(() => {
    if (step !== 'processing' || !job?.id) return;
    stopPolling();
    pollRef.current = setInterval(async () => {
      try {
        const result = await api.getImportJob(job.id);
        setJob(result);
        if (result.status === 'completed') { stopPolling(); setStep('complete'); onImported?.(); }
        else if (result.status === 'failed') { stopPolling(); setStep('failed'); }
      } catch { /* transient network hiccup — next tick retries */ }
    }, POLL_MS);
    return stopPolling;
  }, [step, job?.id, stopPolling, onImported]);

  const pickFile = (f) => {
    if (!f) return;
    if (!/\.apkg$/i.test(f.name)) { setErr('Please choose a .apkg file exported from Anki.'); return; }
    // Fired right here, synchronously in the SAME handler as the picker's
    // change event — deliberately NOT deferred to a useEffect, which would
    // only run after React commits and paints. That extra delay is exactly
    // what isn't affordable: the discard has been observed happening
    // "immediately" after the file comes back from the picker. See
    // pendingImport.js's TIMING note.
    savePendingImport(userId, { file: f, importMedia });
    setResumed(false); setFile(f); setErr(''); setStep('options');
  };

  // Re-stash whenever the chosen option changes on the Options screen —
  // less time-critical than the initial pick (there's no picker round trip
  // involved), so a plain effect is fine here.
  useEffect(() => {
    if (file) savePendingImport(userId, { file, importMedia });
  }, [file, importMedia, userId]);

  const startUpload = async () => {
    setStep('uploading'); setErr(''); setProgressPct(0);
    abortRef.current = new AbortController();
    try {
      const blob = await uploadApkg(file, {
        onProgress: ({ percentage }) => setProgressPct(Math.round(percentage)),
        signal: abortRef.current.signal,
      });
      const created = await createImportJob({ userId, blobUrl: blob.url, importMedia });
      clearPendingImport(userId); // it's a real import_jobs row now — the local stash has done its job
      setJob(created);
      setStep('processing');
      startProcessing(created.id);
    } catch (e) {
      if (e.cancelled) { setStep('options'); return; }
      setErr(e.message || 'Upload failed'); setStep('failed');
    }
  };

  // Wrap every close path so walking away from a picked file also drops the
  // stash — otherwise reopening Import later would offer to "resume" a file
  // the user deliberately backed out of.
  const closeAndClear = useCallback(() => { clearPendingImport(userId); onClose(); }, [userId, onClose]);

  const cancelUpload = () => abortRef.current?.abort();

  const retry = async () => {
    if (!job?.id) { setStep('pick'); return; }
    setErr('');
    try {
      await startProcessing(job.id);
      setStep('processing');
    } catch (e) { setErr(e.message || 'Retry failed'); }
  };

  const B = (bg, color = '#fff') => ({ background: bg, color, border: 'none', borderRadius: 14,
    padding: '12px 22px', fontSize: fs(14), fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter,sans-serif' });

  return (
    <div className="mb-scrim" onClick={step === 'pick' ? closeAndClear : undefined} style={{ position: 'fixed', inset: 0,
      background: t.overlay, zIndex: 300, display: 'flex', alignItems: 'center',
      justifyContent: 'center', padding: 16 }}>
      <div className="mb-dialog" onClick={e => e.stopPropagation()} style={{ background: t.surface, borderRadius: 16,
        padding: 28, maxWidth: 460, width: '100%', boxShadow: `0 8px 32px ${t.shadowStrong}`,
        fontFamily: 'Inter,sans-serif', maxHeight: '90vh', overflowY: 'auto' }}>

        {step === 'pick' && <PickStep t={t} B={B} err={err} onClose={closeAndClear}
          fileInputRef={fileInputRef} onPick={pickFile} />}

        {step === 'options' && <OptionsStep t={t} B={B} file={file} resumed={resumed}
          importMedia={importMedia} setImportMedia={setImportMedia}
          onBack={() => setStep('pick')} onStart={startUpload} />}

        {step === 'uploading' && <UploadingStep t={t} B={B} file={file}
          pct={progressPct} onCancel={cancelUpload} />}

        {step === 'processing' && <ProcessingStep t={t} B={B} job={job} onClose={closeAndClear} onNudge={retry} />}

        {step === 'failed' && <FailedStep t={t} B={B} job={job} err={err}
          onRetry={retry} onClose={closeAndClear} />}

        {step === 'complete' && <CompleteStep t={t} B={B} job={job} onClose={closeAndClear} />}
      </div>
    </div>
  );
}

/* ── Phase H1 — entry point, tablet-friendly file selection ────────── */
function PickStep({ t, B, err, onClose, fileInputRef, onPick }) {
  const [dragOver, setDragOver] = useState(false);
  return (
    <>
      <div style={{ fontSize: fs(17), fontWeight: 700, color: t.text, marginBottom: 6 }}>Import Anki deck</div>
      <div style={{ fontSize: fs(13), color: t.text3, marginBottom: 18 }}>
        Choose a .apkg file exported from Anki.
      </div>

      {/* Large tap target — works from a tablet's native file picker (Files /
          Photos-style sheet), not a desktop-only drag-and-drop-only widget. */}
      <div
        onClick={() => fileInputRef.current?.click()}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); onPick(e.dataTransfer.files?.[0]); }}
        style={{ border: `2px dashed ${dragOver ? t.accent : t.borderStrong}`, borderRadius: 18,
          padding: '40px 20px', textAlign: 'center', cursor: 'pointer',
          background: dragOver ? t.navActiveBg : t.surface2, marginBottom: 16,
          transition: 'all .15s' }}>
        <div style={{ fontSize: fs(34), marginBottom: 10 }}>📥</div>
        <div style={{ fontSize: fs(14), fontWeight: 600, color: t.text, marginBottom: 4 }}>
          Tap to choose a .apkg file
        </div>
        <div style={{ fontSize: fs(12), color: t.text4 }}>or drag one here</div>
      </div>
      <input ref={fileInputRef} type="file" accept=".apkg" style={{ display: 'none' }}
        onChange={e => onPick(e.target.files?.[0])} />

      {err && <div style={{ background: t.dangerBg, border: `1px solid ${t.dangerBorder}`, borderRadius: 14,
        padding: '10px 14px', fontSize: fs(13), color: t.danger, marginBottom: 14 }}>{err}</div>}

      <button onClick={onClose} style={{ ...B(t.surface3, t.text2), width: '100%' }}>Cancel</button>
    </>
  );
}

/* ── Phase H3 — import options ───────────────────────────────────────── */
function OptionsStep({ t, B, file, resumed, importMedia, setImportMedia, onBack, onStart }) {
  const row = (label, checked, onChange, note, locked) => (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 0',
      borderBottom: `1px solid ${t.border}` }}>
      <label style={{ position: 'relative', display: 'inline-block', width: 40, height: 22, flexShrink: 0,
        marginTop: 1, opacity: locked ? 0.6 : 1 }}>
        <input type="checkbox" checked={checked} disabled={locked}
          onChange={e => onChange?.(e.target.checked)}
          style={{ opacity: 0, width: '100%', height: '100%', position: 'absolute', margin: 0,
            cursor: locked ? 'default' : 'pointer' }} />
        <span style={{ position: 'absolute', inset: 0, borderRadius: 22,
          background: checked ? t.accent : t.surface3, transition: 'background .15s' }} />
        <span style={{ position: 'absolute', top: 2, left: checked ? 20 : 2, width: 18, height: 18,
          borderRadius: '50%', background: '#fff', transition: 'left .15s',
          boxShadow: '0 1px 3px rgba(0,0,0,.3)' }} />
      </label>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: fs(13.5), fontWeight: 600, color: t.text }}>{label}</div>
        {note && <div style={{ fontSize: fs(11.5), color: t.text4, marginTop: 2, lineHeight: 1.5 }}>{note}</div>}
      </div>
    </div>
  );

  return (
    <>
      <div style={{ fontSize: fs(17), fontWeight: 700, color: t.text, marginBottom: 4 }}>Import Options</div>
      <div style={{ fontSize: fs(12.5), color: t.text4, marginBottom: resumed ? 8 : 16, overflow: 'hidden',
        textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {file?.name} · {file ? (file.size / 1024 / 1024).toFixed(1) : '0'} MB
      </div>

      {resumed && (
        <div style={{ background: t.navActiveBg, border: `1px solid ${t.navActiveBorder}`, borderRadius: 14,
          padding: '9px 12px', fontSize: fs(12), color: t.navActiveText, marginBottom: 16, lineHeight: 1.5 }}>
          Picked up where you left off. This file was still waiting after the last attempt was interrupted.
        </div>
      )}

      {row('Import media', importMedia, setImportMedia,
        'Images and audio referenced by cards. Turning this off imports notes/cards only, much faster for a quick preview.')}
      {row('Preserve hierarchy', true, null,
        'Always on. The importer preserves your Anki deck structure.', true)}
      {row('Preserve tags', true, null,
        'Always on. Every note keeps its original Anki tags.', true)}
      {row('Import scheduling history', false, null,
        'Not supported. A shared/imported deck always starts fresh rather than inheriting someone else’s review intervals.', true)}

      <div style={{ fontSize: fs(12), color: t.text4, lineHeight: 1.6, margin: '16px 0' }}>
        The original .apkg is temporary. It's automatically deleted once the import is verified.
        If the import fails, it's kept so you don't have to re-upload.
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={onStart} style={B(t.accent)}>Start Import</button>
        <button onClick={onBack} style={B(t.surface3, t.text2)}>Back</button>
      </div>
    </>
  );
}

/* ── Phase H2 — upload progress ──────────────────────────────────────── */
function UploadingStep({ t, B, file, pct, onCancel }) {
  return (
    <>
      <div style={{ fontSize: fs(17), fontWeight: 700, color: t.text, marginBottom: 4 }}>Uploading…</div>
      <div style={{ fontSize: fs(12.5), color: t.text4, marginBottom: 20 }}>{file?.name}</div>
      <div style={{ height: 8, background: t.surface3, borderRadius: 10, marginBottom: 10, overflow: 'hidden' }}>
        <div style={{ height: '100%', background: t.accent, borderRadius: 10,
          width: `${pct}%`, transition: 'width .2s' }} />
      </div>
      <div style={{ fontSize: fs(13), color: t.text3, marginBottom: 20 }}>{pct}%</div>
      <button onClick={onCancel} style={{ ...B(t.surface3, t.text2), width: '100%' }}>Cancel Upload</button>
    </>
  );
}

/* ── Phase H4 — real processing progress, real counts, no fake % ───────── */
// Resume/nudge (added after a real job sat stuck on 250/N media for 2+
// hours): the pipeline continues itself via one server function calling
// itself — if that single hand-off silently fails (now logged server-side,
// but still not retried automatically), the job just sits wherever its
// cursor was, forever, looking identical to "still working." There was no
// way to get it moving again short of finding its id and re-POSTing to the
// endpoint by hand. This reuses the exact same startProcessing() call the
// Retry button on a 'failed' job already used — always safe to call even
// if the job turns out not to actually be stuck (import-process.mjs's own
// duplicate-detection handles a harmless overlap with a chain that's still
// alive after all).
function ProcessingStep({ t, B, job, onClose, onNudge }) {
  const stage = STAGE_LABEL[job?.status] || 'Processing';
  const notesLine = job?.total_notes
    ? `${(job.imported_notes || 0).toLocaleString()} / ${job.total_notes.toLocaleString()}` : null;
  const mediaLine = job?.total_media
    ? `${(job.imported_media || 0).toLocaleString()} / ${job.total_media.toLocaleString()}` : null;

  const [nudging, setNudging] = useState(false);
  const [nudgeErr, setNudgeErr] = useState('');
  const staleMs = job?.updated_at ? Date.now() - new Date(job.updated_at).getTime() : 0;
  const looksStalled = staleMs > 2 * 60 * 1000; // no progress written in 2+ minutes

  const nudge = async () => {
    setNudging(true); setNudgeErr('');
    try { await onNudge(); } catch (e) { setNudgeErr(e.message || 'Could not resume'); }
    setNudging(false);
  };

  return (
    <>
      <div style={{ fontSize: fs(17), fontWeight: 700, color: t.text, marginBottom: 4 }}>Importing Deck</div>
      <div style={{ fontSize: fs(13), color: t.accentText, fontWeight: 600, marginBottom: 18 }}>{stage}…</div>

      {job?.status === 'importing_cards' && notesLine && (
        <ProgressLine t={t} label="Importing cards" value={notesLine} />
      )}
      {job?.status === 'importing_media' && mediaLine && (
        <ProgressLine t={t} label="Importing media" value={mediaLine} />
      )}
      {!['importing_cards', 'importing_media'].includes(job?.status) && (
        <div style={{ fontSize: fs(12.5), color: t.text4, marginBottom: 16 }}>
          Working. This can take a few minutes for a large deck.
        </div>
      )}

      {looksStalled && (
        <div style={{ background: t.dangerBg, border: `1px solid ${t.dangerBorder}`, borderRadius: 14,
          padding: '10px 14px', fontSize: fs(12.5), color: t.danger, marginBottom: 14, lineHeight: 1.6 }}>
          No progress in a couple of minutes. The background hand-off may have dropped.
          Tap Resume below; whatever's already imported is safe either way.
        </div>
      )}
      {nudgeErr && <div style={{ background: t.dangerBg, border: `1px solid ${t.dangerBorder}`, borderRadius: 14,
        padding: '10px 14px', fontSize: fs(12.5), color: t.danger, marginBottom: 14 }}>{nudgeErr}</div>}

      <div style={{ fontSize: fs(11.5), color: t.text4, lineHeight: 1.6, marginBottom: 18 }}>
        You can safely close this and come back. The import keeps running, and reopening
        Import will pick up right where it left off.
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={nudge} disabled={nudging} style={{ ...B(t.accent), flex: 1, opacity: nudging ? 0.7 : 1 }}>
          {nudging ? 'Resuming…' : 'Resume'}
        </button>
        <button onClick={onClose} style={{ ...B(t.surface3, t.text2), flex: 1 }}>
          Close
        </button>
      </div>
    </>
  );
}

function ProgressLine({ t, label, value }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: fs(12.5), color: t.text3, marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: fs(20), fontWeight: 700, color: t.text }}>{value}</div>
    </div>
  );
}

/* ── Phase H5 — failure UX ───────────────────────────────────────────── */
function FailedStep({ t, B, job, err, onRetry, onClose }) {
  // Human-readable only — the raw error_detail.stack is intentionally
  // never rendered here (dev builds can still see it in Vercel logs).
  const message = err || job?.error_message || 'The import could not be completed.';
  const canRetry = !!job?.id;
  return (
    <>
      <div style={{ fontSize: fs(34), marginBottom: 10 }}>⚠️</div>
      <div style={{ fontSize: fs(17), fontWeight: 700, color: t.text, marginBottom: 6 }}>Import Failed</div>
      {job?.status && (
        <div style={{ fontSize: fs(12), color: t.text4, marginBottom: 12 }}>
          Stopped at: {STAGE_LABEL[job.status] || job.status}
        </div>
      )}
      <div style={{ background: t.dangerBg, border: `1px solid ${t.dangerBorder}`, borderRadius: 14,
        padding: '10px 14px', fontSize: fs(13), color: t.danger, marginBottom: 18, lineHeight: 1.6 }}>
        {message}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        {canRetry && <button onClick={onRetry} style={B(t.accent)}>Retry</button>}
        <button onClick={onClose} style={{ ...B(t.surface3, t.text2), display: 'inline-flex', alignItems: 'center', gap: 6 }}><IconChevronLeft size={16} /> Imported decks</button>
      </div>
    </>
  );
}

/* ── Complete ─────────────────────────────────────────────────────────── */
function CompleteStep({ t, B, job, onClose }) {
  return (
    <>
      <div style={{ fontSize: fs(40), marginBottom: 12, textAlign: 'center' }}>✅</div>
      <div style={{ fontSize: fs(17), fontWeight: 700, color: t.text, marginBottom: 6, textAlign: 'center' }}>
        Import Complete
      </div>
      <div style={{ fontSize: fs(13), color: t.text3, marginBottom: 20, textAlign: 'center' }}>
        {job?.imported_notes ? `${job.imported_notes.toLocaleString()} notes imported. ` : ''}
        The original .apkg has been deleted.
      </div>
      <button onClick={onClose} style={{ ...B(t.accent), width: '100%' }}>Go to Imported Decks</button>
    </>
  );
}
