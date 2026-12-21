import React, { useState, useRef, useCallback, useEffect } from 'react';
import PillSlider from './PillSlider';
import { supabase } from '../lib/supabase';
import { DIFFICULTY, DIFF_COLOR } from '../lib/constants';
import { toTitleCase } from '../lib/titleCase';
import { adjustHighlights, markedTextToHtml } from '../lib/highlights';
import { useHighlight } from '../lib/useHighlight';
import { useTheme, SPACE, RADIUS, FONT, MOTION, elevation } from '../lib/theme';
import { IconEdit, IconImages, IconUpload, IconX, IconCheck, IconSparkle, IconListBullet } from '../lib/icons';
import HLToolbar from './HLToolbar';
import ImageDropOverlay from './ImageDropOverlay';
import AIService from '../services/ai';
import { keyPointsRecord } from '../lib/keyPoints';
import { handleBulletKeyDown, handleRichPaste, handlePlainPaste,
  sanitizeForStorage, inlineTextWithMarks } from '../lib/bulletList';
import { asImageFile, useImageDrop, takePastedImages, stripEmbeddedMedia } from '../lib/imageInput';
import { snapshotImage, uploadEntryImage } from '../lib/imageUpload';
import { loadDraftImages, saveDraftImages, clearDraftImages } from '../lib/draftImages';

const DRAFT_KEY = 'medbook_draft_v2';
const loadDraft = sys => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY)||'{}')[sys]||null; } catch { return null; } };
const saveDraft = (sys,d) => { try { const o=JSON.parse(localStorage.getItem(DRAFT_KEY)||'{}'); o[sys]=d; localStorage.setItem(DRAFT_KEY,JSON.stringify(o)); } catch {} };
const clearDraft = sys => { try { const o=JSON.parse(localStorage.getItem(DRAFT_KEY)||'{}'); delete o[sys]; localStorage.setItem(DRAFT_KEY,JSON.stringify(o)); } catch {} };

// Stable field-label wrapper. MUST live at module scope — if it were defined
// inside the component it would be a new function every render, remounting the
// inputs on each keystroke and stealing focus.
function F({ label, children }) {
  const { t } = useTheme();
  return (
    <div>
      <div style={{fontSize:FONT.size.micro,color:t.text4,letterSpacing:.8,fontWeight:FONT.weight.semibold,textTransform:'uppercase'}}>{label}</div>
      {children}
    </div>
  );
}

export default function AddEntry({ activeSystem, color, userId, onSaved, onCancel, userSystems }) {
  const { t, isDark } = useTheme();
  const draft = loadDraft(activeSystem);
  const [title,     setTitle]   = useState(draft?.title     || '');
  const [notes,     setNotes]   = useState(draft?.notes     || '');
  const [difficulty,setDiff]    = useState(draft?.difficulty|| 'Medium');
  const [systems,   setSystems] = useState(draft?.systems?.length ? draft.systems : [activeSystem]);
  const [images,    setImages]  = useState([]);
  const [saving,    setSaving]  = useState(false);
  const [saveStatus,setSS]      = useState('');
  const [err,       setErr]     = useState('');
  const [sysOpen,   setSysOpen] = useState(false);
  const [hlMode,    setHlMode]  = useState(false);
  const [plainPaste,setPP]      = useState(false);

  const fileRef = useRef(); const galRef = useRef(); const taRef = useRef();
  // Synchronous duplicate-submit guard (setSaving is async; two fast clicks can race).
  const saveInFlight = useRef(false);
  const hl = useHighlight(taRef, draft?.highlights || [], { textColor: t.text, isDark });

  // The contentEditable's initial content, computed ONCE from the restored
  // draft (markedTextToHtml — the same conversion RenderedNotes/RichRuns.js
  // use everywhere else, so a draft with existing bold/highlights etc. looks
  // identical here to how it'll look once saved). Never recomputed after
  // mount: this editor is uncontrolled after that point (see onInput below)
  // — React re-rendering it from live `notes` state on every keystroke would
  // reset the caret position on every single character typed.
  const [initialNotesHtml] = useState(() =>
    markedTextToHtml(draft?.notes || '', draft?.highlights || [], t.text, isDark));

  // "Fieldless until active" — a soft recessed surface2 fill with no
  // visible border at rest, instead of a permanent hard 1px line. The
  // border only appears (as the active system's colour, with a soft glow
  // ring) once the field is actually focused — see .mb-ae-input below —
  // which is what makes a form built from these read as considered rather
  // than a stack of identical grey boxes.
  const inp = {
    display:'block', width:'100%', marginTop:8, background:t.surface2,
    border:'1px solid transparent', borderRadius:RADIUS.md, color:t.text,
    padding:'10px 12px', fontSize:FONT.size.md, outline:'none', boxSizing:'border-box',
    fontFamily:'Inter,sans-serif'
  };

  useEffect(() => {
    saveDraft(activeSystem, { title, notes, difficulty, systems, highlights: hl.highlights });
  }, [title, notes, difficulty, systems, hl.highlights, activeSystem]);

  // The draft's images (lib/draftImages.js): restored once on open, then kept
  // in step with the attachments. Nothing is written until the restore has
  // finished, so an empty list can't overwrite the saved images first.
  const [imagesRestored, setImagesRestored] = useState(false);
  useEffect(() => {
    let live = true;
    loadDraftImages(activeSystem).then(saved => {
      if (!live) return;
      if (saved.length) setImages(p => [...saved, ...p]);
      setImagesRestored(true);
    });
    return () => { live = false; };
  }, [activeSystem]);
  useEffect(() => {
    if (imagesRestored) saveDraftImages(activeSystem, images);
  }, [images, imagesRestored, activeSystem]);

  const toggleSys = n => setSystems(p => p.includes(n) ? p.filter(s=>s!==n) : [...p,n]);

  // Each image is copied into memory as it's added (see lib/imageUpload.js).
  const loadFiles = useCallback(files => {
    Array.from(files || []).map(asImageFile).filter(Boolean).forEach(f => {
      snapshotImage(f).then(img => setImages(p=>[...p,img]))
        .catch(() => setErr('Could not read that image. Try adding it again'));
    });
  }, []);

  // Image files dropped anywhere on this screen become attachments (see
  // lib/imageInput.js for why the old drop box alone didn't work).
  const drop = useImageDrop(loadFiles, { enabled: !saving });

  const uploadImg = img => uploadEntryImage(userId, img);

  const save = async (alsoKeyPoints = false) => {
    if (saveInFlight.current) return;   // ignore repeat clicks while saving
    setErr('');
    // Validate BEFORE claiming the lock, so a validation bail-out can't leave
    // the button permanently jammed.
    if (!title.trim()) { setErr('Title is required'); return; }
    if (!systems.length) { setErr('Select at least one system'); return; }
    saveInFlight.current = true;
    setSaving(true);
    try {
      let urls = [];
      if (images.length > 0) { setSS('Uploading images…'); urls = await Promise.all(images.map(uploadImg)); }
      setSS('Saving…');
      // Saving trims the notes, which shifts every character offset after the
      // trim point if the raw text had leading/trailing whitespace — common
      // when pasting review text (a stray leading space or blank line from
      // the source page). Highlights were positioned against the UNTRIMMED
      // textarea text, so without this correction every highlight silently
      // drifts by however many characters trim() removed from the front.
      const trimmedNotes = notes.trim();
      const adjustedHighlights = adjustHighlights(notes, trimmedNotes, hl.highlights);
      // A literal NUL character or an unpaired UTF-16 surrogate (both real
      // fallout from pasting out of some PDFs) makes Supabase/PostgREST
      // reject the whole insert with "unsupported Unicode escape sequence"
      // — sanitize right before the payload is built, after highlight
      // offsets are already computed against the untouched text, so this
      // can't shift any highlight position.
      // Belt-and-suspenders alongside the title field's own onBlur: guarantees
      // the SAVED title is title-cased even if Save is clicked in the same
      // tick the field blurs (its state update should already have landed by
      // then, but this makes correctness independent of that timing).
      const cleanTitle = sanitizeForStorage(toTitleCase(title.trim()));
      const cleanNotes = sanitizeForStorage(trimmedNotes);
      const rows = systems.map(sys => ({
        user_id:userId, system:sys, title:cleanTitle, notes:cleanNotes,
        difficulty, images:urls, highlights:adjustedHighlights,
        pinned:false, review_count:0, last_reviewed:null
      }));
      const {data,error} = await supabase.from('entries').insert(rows).select();
      if (error) throw new Error(`Save failed: ${error.message}`);

      let saved = data;
      if (alsoKeyPoints) {
        // Entry is already safely saved. If Key Points fail we keep the entry
        // and simply report it — notes are never at risk. Generated once (the
        // server reads the saved notes) and stored on every system's copy.
        setSS('Generating Key Points…');
        try {
          const result = await AIService.generateKeyPoints(data[0].id);
          const payload = { ai_sections: { keyPoints: keyPointsRecord(result) } };
          const ids = data.map(d => d.id);
          const { error: kpErr } = await supabase.from('entries').update(payload).in('id', ids);
          if (kpErr) throw new Error(kpErr.message);
          saved = data.map(d => ({ ...d, ...payload }));
        } catch (e) {
          setSS('');
          setErr(`Entry saved, but Key Points failed: ${e.message}`);
          setSaving(false);
          setTimeout(() => onSaved(data), 1200);   // still hand back the saved entry
          return;
        }
      }

      setSS('Saved ✓');
      clearDraft(activeSystem);
      clearDraftImages(activeSystem);
      onSaved(saved);
    } catch(e) { setErr(e.message); setSaving(false); setSS(''); }
    finally { saveInFlight.current = false; }
  };

  const hasDraft = !!(draft?.title||draft?.notes);

  const localCss = `
    .mb-ae-btn { transition: filter ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
    .mb-ae-btn:hover:not(:disabled) { filter: brightness(0.97); }
    body.medbook-dark .mb-ae-btn:hover:not(:disabled) { filter: brightness(1.15); }
    .mb-ae-btn:active:not(:disabled) { transform: scale(0.96); }
    .mb-ae-drop { transition: border-color ${MOTION.fast} ${MOTION.ease}, background ${MOTION.fast} ${MOTION.ease}, box-shadow ${MOTION.fast} ${MOTION.ease}; }
    .mb-ae-drop:hover { border-color: ${color}; box-shadow: 0 6px 20px -10px ${color}50; }
    .mb-ae-chip { transition: filter ${MOTION.fast} ${MOTION.ease}; }
    .mb-ae-chip:hover { filter: brightness(0.96); }
    .mb-ae-fade { animation: medbook-fade-in ${MOTION.normal} ${MOTION.ease}; }
    .mb-ae-thumb-x { transition: transform ${MOTION.fast} ${MOTION.ease}; }
    .mb-ae-thumb-x:hover { transform: scale(1.12); }
    /* The one "field becomes active" treatment shared by the title input
       and the notes editor — a colour-matched border + soft glow ring on
       focus, instead of a permanent hard grey line sitting there unused
       95% of the time. */
    .mb-ae-input { transition: border-color ${MOTION.fast} ${MOTION.ease}, box-shadow ${MOTION.fast} ${MOTION.ease}; }
    .mb-ae-input:focus { border-color: ${color}; box-shadow: 0 0 0 3px ${color}1f; outline: none; }
    /* contentEditable has no native placeholder attribute — :empty only
       matches when it truly has zero child nodes, which is exactly what
       dangerouslySetInnerHTML leaves it with for an empty note. */
    .mb-ae-notes:empty:before { content: attr(data-placeholder); color: ${t.text4}; pointer-events: none; }
  `;

  return (
    <div className="mb-ae-fade" style={{maxWidth:720,margin:'0 auto',fontFamily:'Inter,sans-serif'}}>
      <style>{localCss}</style>
      <ImageDropOverlay show={drop.dragging} color={color} />

      <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:SPACE.xl}}>
        <span style={{width:8,height:8,borderRadius:RADIUS.circle,background:color,flexShrink:0}} />
        <div style={{fontSize:FONT.size.xl,fontWeight:FONT.weight.bold,color:t.text}}>New Entry</div>
        {hasDraft && <span style={{fontSize:FONT.size.xs,background:t.hlBtnBg,color:t.hlBtnText,
          borderRadius:RADIUS.sm-1,padding:'2px 9px',fontWeight:FONT.weight.semibold,border:`1px solid ${t.hlBtnBorder}`}}>
          Draft restored</span>}
      </div>

      {/* One premium-feeling shell for the whole form — a colour-tinted
          wash fading into the surface plus a colour-matched glow shadow
          (the same language the Review Queue card and the Add Entry CTA
          elsewhere in the app already use), instead of a flat bordered
          rectangle. Inner fields are deliberately simpler (a recessed
          surface2 fill, see .mb-ae-input) so this one shell reads as the
          premium surface rather than every element piling on its own
          gradient. */}
      <div style={{background:`linear-gradient(180deg, ${color}10 0%, ${t.surface} 240px)`,
        border:`1px solid ${t.border}`,borderRadius:RADIUS.xl2,
        boxShadow:`0 24px 56px -30px ${color}40, ${elevation(t,'sm')}`,padding:SPACE.xl2}}>
        <div style={{display:'flex',flexDirection:'column',gap:SPACE.xl}}>

          <F label="TITLE *">
            <input value={title} onChange={e=>setTitle(e.target.value)}
              onBlur={()=>setTitle(tt=>toTitleCase(tt))}
              onKeyDown={e=>{ if (e.key==='Enter') e.target.blur(); }}
              className="mb-ae-input"
              placeholder="e.g. Digoxin toxicity: ECG changes"
              style={inp} autoFocus disabled={saving} />
          </F>

          <F label="SYSTEMS">
            <div style={{marginTop:8}}>
              <div style={{display:'flex',flexWrap:'wrap',gap:6,marginBottom:8}}>
                {systems.map(s => {
                  const sys = (userSystems||[]).find(u=>u.name===s);
                  const c = sys?.color||'#2563eb';
                  return (
                    <span key={s} className="mb-ae-chip" onClick={()=>!saving&&toggleSys(s)} style={{
                      display:'flex',alignItems:'center',gap:5,fontSize:FONT.size.sm,fontWeight:FONT.weight.semibold,
                      background:`${c}1f`,color:c,border:`1px solid ${c}55`,
                      borderRadius:RADIUS.sm-1,padding:'3px 10px',cursor:saving?'default':'pointer'
                    }}>{s}{!saving&&<IconX size={9} />}</span>
                  );
                })}
                {!saving && <button className="mb-ae-btn" onClick={()=>setSysOpen(p=>!p)} style={{
                  fontSize:FONT.size.sm,background:t.surface3,border:`1px solid ${t.border}`,
                  borderRadius:RADIUS.sm-1,padding:'3px 12px',cursor:'pointer',
                  color:t.text2,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif'
                }}>{sysOpen?'▲ Close':'+ Add System'}</button>}
              </div>
              {sysOpen && !saving && (
                <div style={{background:t.surface2,border:`1px solid ${t.border}`,borderRadius:RADIUS.md,
                  padding:SPACE.md,display:'flex',flexWrap:'wrap',gap:6,
                  boxShadow:elevation(t,'sm')}}>
                  {/* Every system visible at once (wrapped chips) — no
                      small inner scroll box to hunt through. */}
                  {(userSystems||[]).map(s => {
                    const sel = systems.includes(s.name); const c = s.color||'#2563eb';
                    return (
                      <button key={s.name} className="mb-ae-btn" onClick={()=>toggleSys(s.name)} style={{
                        fontSize:FONT.size.sm,fontWeight:sel?FONT.weight.semibold:FONT.weight.regular,
                        background:sel?`${c}1f`:t.surface,color:sel?c:t.text2,
                        border:`1px solid ${sel?c+'66':t.border}`,
                        borderRadius:RADIUS.sm-1,padding:'5px 12px',cursor:'pointer',fontFamily:'Inter,sans-serif'
                      }}>{s.name}</button>
                    );
                  })}
                </div>
              )}
            </div>
          </F>

          <F label="DIFFICULTY">
<div className="mb-pill-track" role="group" aria-label="Difficulty" style={{display:'inline-flex',gap:4,marginTop:8,flexWrap:'wrap',padding:4,background:t.surface2,borderRadius:RADIUS.pill,maxWidth:'100%'}}>
              <PillSlider style={{background:`${DIFF_COLOR[difficulty]}1f`,borderRadius:RADIUS.pill,boxShadow:`0 2px 10px -4px ${DIFF_COLOR[difficulty]}60`}} />
              {DIFFICULTY.map(d => (
                <button key={d} type="button" aria-pressed={difficulty===d} className="mb-ae-btn" onClick={()=>!saving&&setDiff(d)} style={{
                  padding:'7px 16px',borderRadius:RADIUS.pill,
                  border:'none',
                  cursor:saving?'default':'pointer',fontSize:FONT.size.base,fontWeight:FONT.weight.semibold,
                  background:'transparent',
                  color:difficulty===d?DIFF_COLOR[d]:t.text3,fontFamily:'Inter,sans-serif'
                }}>{d}</button>
              ))}
            </div>
          </F>

          <F label="REVIEW NOTES">
            <div style={{display:'flex',alignItems:'center',gap:8,marginTop:8,marginBottom:6,flexWrap:'wrap'}}>
              <button
                className="mb-ae-btn"
                onMouseDown={e=>e.preventDefault()}
                onTouchStart={e=>e.preventDefault()}
                onClick={()=>setHlMode(p=>!p)}
                style={{
                  fontSize:FONT.size.xs,background:hlMode?t.hlBtnBg:t.surface2,
                  border:'none',
                  borderRadius:RADIUS.pill,padding:'5px 11px',cursor:'pointer',
                  color:hlMode?t.hlBtnText:t.text3,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif',
                  display:'flex',alignItems:'center',gap:5
                }}><IconEdit size={11} /> {hlMode?'Highlighting on':'Highlight'}</button>
              <button
                className="mb-ae-btn"
                onMouseDown={e=>e.preventDefault()}
                onTouchStart={e=>e.preventDefault()}
                onClick={()=>{ const next = hl.toggleBullets(); if (next != null) setNotes(next); }}
                title="Turn the current line (or selected lines) into bullet points"
                style={{
                  fontSize:FONT.size.xs,background:t.surface2,border:'none',
                  borderRadius:RADIUS.pill,padding:'5px 11px',cursor:'pointer',
                  color:t.text3,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif',
                  display:'flex',alignItems:'center',gap:5
                }}><IconListBullet size={11} /> Bullets</button>
              <button
                className="mb-ae-btn"
                onMouseDown={e=>e.preventDefault()}
                onTouchStart={e=>e.preventDefault()}
                onClick={()=>setPP(p=>!p)}
                title="While on, pasted text is inserted exactly as copied — no auto bold/italic/bullets — so you can format it yourself"
                style={{
                  fontSize:FONT.size.xs,background:plainPaste?t.hlBtnBg:t.surface2,
                  border:'none',
                  borderRadius:RADIUS.pill,padding:'5px 11px',cursor:'pointer',
                  color:plainPaste?t.hlBtnText:t.text3,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif',
                  display:'flex',alignItems:'center',gap:5
                }}>{plainPaste?'Plain paste on':'Plain Paste'}</button>
              {hl.highlights.length>0 && (
                <span style={{fontSize:FONT.size.xs,color:t.text4}}>
                  {hl.highlights.length} highlight{hl.highlights.length!==1?'s':''}
                </span>
              )}
            </div>

            {hlMode && (
              <HLToolbar
                onApply={hl.applyHL}
                onRemove={hl.removeHL}
                onClearAll={hl.clearAllHL}
                hasSelection={hl.hasSel}
                onToggleBold={()=>{ const next = hl.toggleRich('bold'); if (next != null) setNotes(next); }}
                onToggleUnderline={()=>{ const next = hl.toggleRich('underline'); if (next != null) setNotes(next); }}
                isBold={hl.selFmt.bold}
                isUnderline={hl.selFmt.underline}
              />
            )}

            <div style={{position:'relative', marginTop:8}}>
              {/* A real contentEditable, not a <textarea> — bold/italic/size
                  show formatted here, live, the moment you paste or type
                  them, via the exact same rendering (markedTextToHtml)
                  RenderedNotes/RichRuns.js use for the read-only view. Its
                  initial content (initialNotesHtml) is set ONCE at mount;
                  afterward this is deliberately uncontrolled — typing,
                  pasting and the bullet/highlight helpers all mutate the
                  live DOM directly (native typing, or execCommand), and
                  onInput reads it back into `notes` state one-directionally.
                  Re-rendering this div's content from React state on every
                  keystroke would reset the caret position on every single
                  character typed. */}
              <div
                ref={taRef}
                className="mb-ae-notes mb-ae-input"
                contentEditable={!saving}
                suppressContentEditableWarning
                dangerouslySetInnerHTML={{ __html: initialNotesHtml }}
                onInput={() => {
                  // Images never belong inside the text (they go to the
                  // images section below), whatever route they came in by.
                  stripEmbeddedMedia(taRef.current);
                  const next = inlineTextWithMarks(taRef.current);
                  hl.handleTextChange(notes, next);
                  setNotes(next);
                }}
                onMouseUp={hl.onSelChange}
                onKeyUp={hl.onSelChange}
                onTouchEnd={hl.onSelChange}
                onKeyDown={e => { handleBulletKeyDown(e); if (!e.defaultPrevented) hl.handleShortcut(e); }}
                onPaste={e => {
                  if (takePastedImages(e, loadFiles)) return; // a pasted image → images section
                  plainPaste ? handlePlainPaste(e) : handleRichPaste(e, t.text);
                }}
                data-placeholder="Key concepts, mnemonics, clinical pearls…"
                style={{
                  ...inp, minHeight:200, lineHeight:'1.7', marginTop:0,
                  fontSize:FONT.size.lg, whiteSpace:'pre-wrap', overflowWrap:'break-word',
                  fontWeight:400, letterSpacing:'normal',
                  WebkitTextSizeAdjust:'100%', textSizeAdjust:'100%',
                  borderRadius:RADIUS.xl,
                  caretColor: t.text,
                  color: t.text,
                }}
              />
            </div>
          </F>

          <F label="SCREENSHOTS / IMAGES">
            <div style={{display:'flex',gap:10,marginTop:8,flexWrap:'wrap'}}>
              <div className="mb-ae-drop" data-image-drop
                onClick={()=>!saving&&fileRef.current?.click()}
                style={{flex:1,minWidth:120,border:`2px dashed ${drop.dragging?color:t.borderStrong}`,
                  borderRadius:RADIUS.xl,padding:'20px 14px',textAlign:'center',
                  cursor:saving?'default':'pointer',background:drop.dragging?`${color}12`:t.surface2}}>
                <IconImages size={20} style={{color:t.text3,marginBottom:6}} />
                <div style={{fontSize:FONT.size.sm,color:t.text3}}>Drag & Drop or Paste</div>
              </div>
              <div className="mb-ae-drop" onClick={()=>!saving&&galRef.current?.click()}
                style={{flex:1,minWidth:120,border:`2px dashed ${t.borderStrong}`,borderRadius:RADIUS.xl,
                  padding:'20px 14px',textAlign:'center',cursor:saving?'default':'pointer',background:t.surface2}}>
                <IconUpload size={20} style={{color:t.text3,marginBottom:6}} />
                <div style={{fontSize:FONT.size.sm,color:t.text3}}>From Gallery</div>
              </div>
            </div>
            <input ref={fileRef} type="file" accept="image/*" multiple style={{display:'none'}}
              onChange={e=>loadFiles(e.target.files)} />
            <input ref={galRef} type="file" accept="image/*" multiple style={{display:'none'}}
              onChange={e=>loadFiles(e.target.files)} />
            {drop.notice && (
              <div role="status" style={{fontSize:FONT.size.sm,color:t.text3,marginTop:8}}>{drop.notice}</div>
            )}
            {images.length > 0 && (
              <div style={{display:'flex',flexWrap:'wrap',gap:10,marginTop:12}}>
                {images.map((img,i) => (
                  <div key={i} style={{position:'relative'}}>
                    <img src={img.preview} alt="" style={{width:100,height:76,objectFit:'cover',
                      borderRadius:RADIUS.lg,boxShadow:elevation(t,'sm')}} />
                    {!saving && <button className="mb-ae-thumb-x" onClick={()=>setImages(p=>p.filter((_,j)=>j!==i))} style={{
                      position:'absolute',top:-7,right:-7,background:t.danger,border:'none',
                      borderRadius:RADIUS.circle,width:20,height:20,color:'#fff',
                      cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>
                      <IconX size={10} />
                    </button>}
                  </div>
                ))}
              </div>
            )}
            <div style={{fontSize:FONT.size.xs,color:t.text4,marginTop:8}}>
              Text, highlights and images are kept as a draft until you save.
            </div>
          </F>

          {err && (
            <div style={{background:t.dangerBg,border:`1px solid ${t.dangerBorder}`,
              borderRadius:RADIUS.md,padding:'12px 16px',fontSize:FONT.size.base,color:t.danger}}>
              <strong>Error:</strong> {err}
              <div style={{marginTop:6,fontSize:FONT.size.sm,color:t.danger}}>Your draft, including images, is kept. Tap Save to try again.</div>
            </div>
          )}

          <div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap'}}>
            <button className="mb-ae-btn" onClick={()=>save(false)} disabled={saving} style={{
              background:saving?'#93c5fd':color, color:'#fff', border:'none',
              borderRadius:RADIUS.md, padding:'12px 28px', fontSize:FONT.size.md, fontWeight:FONT.weight.semibold,
              cursor:saving?'not-allowed':'pointer', fontFamily:'Inter,sans-serif',
              minWidth:180, display:'flex', alignItems:'center', justifyContent:'center', gap:8,
              boxShadow:saving?'none':`0 4px 14px -2px ${color}55`
            }}>
              {saving ? <>
                <span style={{display:'inline-block',width:14,height:14,
                  border:'2px solid rgba(255,255,255,.4)',borderTop:'2px solid #fff',
                  borderRadius:RADIUS.circle,animation:'medbook-spin .7s linear infinite'}} />
                {saveStatus||'Saving…'}
              </> : <><IconCheck size={13} /> Save to {systems.length} system{systems.length!==1?'s':''}</>}
            </button>

            {/* Save + Key Points — only offered when AI is configured and there's
                actually a Review to summarise. AI never runs on its own. */}
            {!saving && AIService.isConfigured() && notes.trim().length >= 40 && (
              <button className="mb-ae-btn" onClick={()=>save(true)} title="Save, then generate Key Points from your Review"
                style={{
                  background:t.navActiveBg, color:t.navActiveText,
                  border:`1px solid ${t.navActiveBorder}`,
                  borderRadius:RADIUS.md, padding:'12px 20px', fontSize:FONT.size.md, fontWeight:FONT.weight.semibold,
                  cursor:'pointer', fontFamily:'Inter,sans-serif',
                  display:'flex', alignItems:'center', gap:7,
                  boxShadow:`0 4px 14px -4px ${t.navActiveText}40`
                }}>
                <IconSparkle size={13} /> Save + Key Points
              </button>
            )}

            {!saving && (
              <button className="mb-ae-btn" onClick={()=>{
                // Cancel discards the draft, so ask first when there's anything to lose.
                if ((title.trim() || notes.trim() || images.length)
                  && !window.confirm('Discard this draft? Its text and images will be deleted.')) return;
                clearDraft(activeSystem); clearDraftImages(activeSystem); onCancel();
              }} style={{
                background:t.surface3,color:t.text3,border:`1px solid ${t.border}`,
                borderRadius:RADIUS.md,padding:'12px 20px',fontSize:FONT.size.md,
                cursor:'pointer',fontFamily:'Inter,sans-serif'}}>Cancel</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
