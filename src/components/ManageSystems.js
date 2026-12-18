import { useCallback, useEffect, useRef, useState } from 'react';
import { useTheme, RADIUS, FONT, MOTION, fs } from '../lib/theme';
import { IconX, IconChevronDown, IconEdit, IconTrash, IconCheck, IconPlus } from '../lib/icons';

const PRESET_COLORS = [
  '#2563eb','#dc2626','#16a34a','#d97706','#7c3aed',
  '#db2777','#0891b2','#ea580c','#15803d','#be123c',
  '#0369a1','#92400e','#4338ca','#0f766e','#374151','#6d28d9'
];

export default function ManageSystems({ systems, synced = true, onPersist, onClose }) {
  const { t } = useTheme();
  const [list, setList]         = useState(() => systems.map(s => ({ ...s })));
  const [newName, setNewName]   = useState('');
  const [newColor, setNewColor] = useState('#2563eb');
  const [editIdx, setEditIdx]   = useState(null);
  const [editName, setEditName] = useState('');
  const [err, setErr]           = useState('');
  const [status, setStatus]     = useState('idle'); // idle | saving | saved | error
  const [flash, setFlash]       = useState(null);   // name of the row just added
  const bodyRef = useRef(null);
  const inputRef = useRef(null);

  // Every change is saved as it happens (no separate Save step that a phone
  // keyboard can hide). Saves run one after another, newest list last.
  const lastSaved = useRef(systems);
  const chain     = useRef(Promise.resolve());
  const inflight  = useRef(0);
  const pending   = useRef(null);   // debounced list (colour drags, reorders)
  const timer     = useRef(null);
  const mounted   = useRef(true);
  const persistRef = useRef(onPersist);
  persistRef.current = onPersist;

  const enqueue = useCallback((next, rename = null) => {
    inflight.current += 1;
    setStatus('saving');
    chain.current = chain.current.then(async () => {
      try {
        await persistRef.current(next, rename);
        lastSaved.current = next;
        inflight.current -= 1;
        if (mounted.current && inflight.current === 0) setStatus('saved');
      } catch (e) {
        inflight.current -= 1;
        if (!mounted.current) return;
        setList(lastSaved.current.map(s => ({ ...s })));
        setErr(e?.message || "Couldn't save. Check your connection and try again.");
        setStatus('error');
      }
    });
  }, []);

  const flushPending = useCallback(() => {
    clearTimeout(timer.current);
    if (pending.current) { const n = pending.current; pending.current = null; enqueue(n); }
  }, [enqueue]);

  const commit = (next, { rename = null, delay = 0 } = {}) => {
    setList(next); setErr('');
    clearTimeout(timer.current);
    if (delay) {
      pending.current = next;
      timer.current = setTimeout(flushPending, delay);
    } else {
      pending.current = null; // `next` already includes any pending change
      enqueue(next, rename);
    }
  };

  useEffect(() => () => { mounted.current = false; flushPending(); }, [flushPending]);

  // The list finished loading from the server while this was open.
  useEffect(() => {
    if (synced && inflight.current === 0 && !pending.current) {
      setList(systems.map(s => ({ ...s })));
      lastSaved.current = systems;
    }
  }, [synced]);

  const close = () => { flushPending(); onClose(); };

  const addSystem = (e) => {
    e?.preventDefault();
    const name = newName.trim();
    if (!name) { setErr('Enter a system name'); inputRef.current?.focus(); return; }
    if (list.find(s => s.name.toLowerCase() === name.toLowerCase())) {
      setErr(`"${name}" is already in your list`); return;
    }
    commit([...list, { name, color: newColor, custom: true }]);
    setNewName(''); setNewColor('#2563eb');
    setFlash(name);
    setTimeout(() => { if (mounted.current) setFlash(f => (f === name ? null : f)); }, 1800);
    // Keep the keyboard up so several systems can be added in a row, and
    // bring the new one into view at the end of the list.
    requestAnimationFrame(() => {
      const el = bodyRef.current?.querySelector('[data-new="1"]');
      el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    });
  };

  const removeSystem = (idx) => {
    if (!window.confirm(`Remove "${list[idx].name}"? Entries in this system are NOT deleted.`)) return;
    commit(list.filter((_, i) => i !== idx));
  };

  const startEdit = (idx) => {
    setEditIdx(idx); setEditName(list[idx].name); setErr('');
  };

  const saveEditName = (idx) => {
    const name = editName.trim();
    const from = list[idx].name;
    if (!name) { setErr('Name cannot be empty'); return; }
    if (name === from) { setEditIdx(null); return; }
    if (list.find((s, i) => i !== idx && s.name.toLowerCase() === name.toLowerCase())) {
      setErr('Name already taken'); return;
    }
    setEditIdx(null);
    commit(list.map((s, i) => i === idx ? { ...s, name } : s), { rename: { from, to: name } });
  };

  const changeColor = (idx, color) =>
    commit(list.map((s, i) => i === idx ? { ...s, color } : s), { delay: 500 });

  const move = (idx, dir) => {
    const j = idx + dir;
    if (j < 0 || j >= list.length) return;
    const a = [...list]; [a[idx], a[j]] = [a[j], a[idx]];
    commit(a, { delay: 700 });
  };

  const locked = !synced;
  const statusText = locked ? 'Loading your systems…'
    : status === 'saving' ? 'Saving…'
    : status === 'saved' ? 'All changes saved'
    : status === 'error' ? 'Not saved'
    : 'Changes save automatically';

  const field = { flex:1, minWidth:0, border:`1px solid ${t.borderStrong}`, borderRadius:RADIUS.sm, padding:'10px 12px',
    fontSize:fs(16), outline:'none', color:t.text, background:t.surface, fontFamily:'inherit' };

  const addRow = (
    <form className="mb-ms-add" onSubmit={addSystem} style={{ padding:'4px 16px 12px', flexShrink:0 }}>
      <div style={{ display:'flex', gap:8, alignItems:'center' }}>
        <label className="mb-ms-sw" title="Pick any colour" style={{ background:newColor, width:44, height:44, boxShadow:`inset 0 0 0 1px ${t.border}` }}>
          <input type="color" value={newColor} onChange={e=>setNewColor(e.target.value)} aria-label="Colour for the new system" disabled={locked}
            style={{ position:'absolute', opacity:0, inset:0, width:'100%', height:'100%', cursor:'pointer', border:0, padding:0 }} />
        </label>
        <input ref={inputRef} value={newName} onChange={e=>{ setNewName(e.target.value); setErr(''); }}
          aria-label="New system name" placeholder="Add a system" disabled={locked}
          enterKeyHint="done" autoCapitalize="words" autoComplete="off" autoCorrect="off" spellCheck={false}
          style={{ ...field, minHeight:44, boxSizing:'border-box' }} />
        {/* pointerdown is cancelled so the input keeps focus: the keyboard
            stays put and the button doesn't jump away mid-tap. */}
        <button type="submit" className="mb-ms-addbtn" disabled={locked} onPointerDown={e=>e.preventDefault()}
          style={{ display:'inline-flex', alignItems:'center', gap:6, minHeight:44,
          padding:'0 16px', background:newName.trim() ? t.accent : t.surface2, color:newName.trim() ? '#fff' : t.text,
          border:`1px solid ${newName.trim() ? t.accent : t.borderStrong}`, fontSize:fs(15),
          fontWeight:FONT.weight.medium, cursor:locked?'default':'pointer', flexShrink:0, fontFamily:'inherit', opacity:locked?.5:1 }}>
          <IconPlus size={16} /> Add
        </button>
      </div>
      <div role="group" aria-label="Preset colours" style={{ display:'flex', gap:10, marginTop:12, flexWrap:'wrap' }}>
        {PRESET_COLORS.map(c => (
          <button type="button" key={c} className="mb-ms-sw" onClick={()=>setNewColor(c)} onPointerDown={e=>e.preventDefault()}
            aria-label={`Colour ${c}`} aria-pressed={newColor===c}
            style={{ background:c, boxShadow: newColor===c ? `0 0 0 2px ${t.surface}, 0 0 0 4px ${t.text}` : `inset 0 0 0 1px ${t.border}` }} />
        ))}
      </div>
      {err && <div role="alert" style={{ fontSize:fs(14), color:t.danger, marginTop:10 }}>{err}</div>}
    </form>
  );

  return (
    <div className="mb-scrim mb-ms-scrim" style={{ position:'fixed', inset:0, background:t.overlay, zIndex:200,
      display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <style>{`
        .mb-ms { width:100%; max-width:560px; max-height:88vh; border-radius:${RADIUS.xl}px; }
        @media (max-width:767px) {
          .mb-ms-scrim { padding:0 !important; }
          .mb-ms { max-width:none; height:100%; max-height:none; border-radius:0;
            padding-top:env(safe-area-inset-top); }
          .mb-ms-body { padding:0 0 16px !important; }
          .mb-ms-list { border-left:0 !important; border-right:0 !important; border-radius:0 !important; }
          .mb-ms-row { padding-left:16px; padding-right:4px; }
        }
        .mb-ms-body { -webkit-overflow-scrolling:touch; overscroll-behavior:contain; }
        .mb-ms-row { display:flex; align-items:center; gap:4px; min-height:56px; padding:6px 8px 6px 12px;
          border-top:1px solid ${t.border}; }
        .mb-ms-row:first-child { border-top:0; }
        .mb-ms-row[data-new="1"] { animation:mbMsNew 1.6s ${MOTION.ease}; }
        @keyframes mbMsNew { 0%,40% { background:${t.navActiveBg}; } 100% { background:transparent; } }
        .mb-ms-ib { width:32px; height:32px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;
          background:transparent; border:0; color:${t.text3}; cursor:pointer; touch-action:manipulation;
          transition:background-color ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}; }
        .mb-ms-ib:hover:not(:disabled) { background:${t.surface3}; color:${t.text}; }
        .mb-ms-ib.mb-ms-del:hover:not(:disabled) { color:${t.danger}; }
        .mb-ms-ib:disabled { opacity:.3; cursor:default; }
        .mb-ms-ib:focus-visible, .mb-ms-sw:focus-visible, .mb-ms-addbtn:focus-visible { outline:2px solid ${t.accent}; outline-offset:2px; }
        .mb-ms-sw { width:22px; height:22px; border-radius:50%; border:0; padding:0; cursor:pointer; flex-shrink:0; position:relative; touch-action:manipulation; }
        .mb-ms-addbtn { touch-action:manipulation; transition:background-color ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}; }
        @media (pointer:coarse) {
          .mb-ms-ib { width:44px; height:44px; }
          .mb-ms-sw { width:30px; height:30px; }
          .mb-ms-sw::after { content:''; position:absolute; inset:-7px; }
        }
        @media (prefers-reduced-motion:reduce) { .mb-ms-row[data-new="1"] { animation:none; } }
      `}</style>
      <div className="mb-dialog mb-ms" role="dialog" aria-modal="true" aria-labelledby="mb-ms-title" style={{ background:t.surface,
        display:'flex', flexDirection:'column', overflow:'hidden', boxShadow:`0 8px 32px ${t.shadowStrong}` }}>

        <div style={{ padding:'16px 12px 12px 24px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexShrink:0 }}>
          <div style={{ minWidth:0 }}>
            <h2 id="mb-ms-title" style={{ margin:0, fontSize:fs(20), fontWeight:FONT.weight.semibold, color:t.text }}>Manage systems</h2>
            <div aria-live="polite" style={{ fontSize:fs(13), color: status==='error' ? t.danger : t.text3, marginTop:2,
              display:'flex', alignItems:'center', gap:6 }}>
              <span>{list.length} systems</span><span aria-hidden="true">·</span>
              {status === 'saved' && !locked && <IconCheck size={13} style={{ color:t.ok }} />}
              <span>{statusText}</span>
            </div>
          </div>
          <button type="button" className="mb-ms-ib" onClick={close} aria-label="Close" style={{ borderRadius:'50%' }}>
            <IconX size={18} />
          </button>
        </div>

        {addRow}

        <div ref={bodyRef} className="mb-ms-body" style={{ flex:1, overflowY:'auto', padding:'0 16px 16px', borderTop:`1px solid ${t.border}`, paddingTop:12 }}>
          <div className="mb-ms-list" style={{ border:`1px solid ${t.border}`, borderRadius:RADIUS.lg, background:t.surface }}>
            {list.map((sys, idx) => (
                <div key={sys.name} className="mb-ms-row" data-new={flash === sys.name ? '1' : undefined}>
                  <label className="mb-ms-sw" title="Change colour" style={{ background:sys.color, marginRight:10,
                    boxShadow:`inset 0 0 0 1px ${t.border}` }}>
                    <input type="color" value={sys.color} onChange={e=>changeColor(idx,e.target.value)} aria-label={`Colour for ${sys.name}`} disabled={locked}
                      style={{ position:'absolute', opacity:0, inset:0, width:'100%', height:'100%', cursor:'pointer', border:0, padding:0 }} />
                  </label>

                  {editIdx === idx ? (
                    <input value={editName} onChange={e=>setEditName(e.target.value)} aria-label="System name"
                      onKeyDown={e=>{ if(e.key==='Enter')saveEditName(idx); if(e.key==='Escape')setEditIdx(null); }}
                      enterKeyHint="done" autoCapitalize="words"
                      autoFocus style={{ ...field, padding:'6px 10px', borderColor:t.accent, marginRight:4 }} />
                  ) : (
                    <span style={{ flex:1, minWidth:0 }}>
                      <span style={{ display:'block', fontSize:fs(15), color:t.text, fontWeight:FONT.weight.medium, lineHeight:1.3, overflowWrap:'anywhere' }}>
                        {sys.name}
                      </span>
                      {sys.custom && (
                        <span style={{ display:'block', fontSize:fs(12), marginTop:2, color:t.text4 }}>Custom</span>
                      )}
                    </span>
                  )}

                  {editIdx === idx ? (
                    <>
                      <button type="button" className="mb-ms-ib" onPointerDown={e=>e.preventDefault()} onClick={()=>saveEditName(idx)} aria-label="Save name" style={{ borderRadius:'50%', color:t.ok }}>
                        <IconCheck size={18} />
                      </button>
                      <button type="button" className="mb-ms-ib" onPointerDown={e=>e.preventDefault()} onClick={()=>setEditIdx(null)} aria-label="Cancel rename" style={{ borderRadius:'50%' }}>
                        <IconX size={18} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="mb-ms-ib" onClick={()=>move(idx,-1)} disabled={locked || idx===0} aria-label={`Move ${sys.name} up`} style={{ borderRadius:'50%' }}>
                        <IconChevronDown size={18} style={{ transform:'rotate(180deg)' }} />
                      </button>
                      <button type="button" className="mb-ms-ib" onClick={()=>move(idx,1)} disabled={locked || idx===list.length-1} aria-label={`Move ${sys.name} down`} style={{ borderRadius:'50%' }}>
                        <IconChevronDown size={18} />
                      </button>
                      <button type="button" className="mb-ms-ib" onClick={()=>startEdit(idx)} disabled={locked} aria-label={`Rename ${sys.name}`} style={{ borderRadius:'50%' }}>
                        <IconEdit size={16} />
                      </button>
                      <button type="button" className="mb-ms-ib mb-ms-del" onClick={()=>removeSystem(idx)} disabled={locked} aria-label={`Remove ${sys.name}`} style={{ borderRadius:'50%' }}>
                        <IconTrash size={16} />
                      </button>
                    </>
                  )}
                </div>
            ))}
          </div>
        </div>

        <div style={{ padding:'12px 16px', paddingBottom:'max(16px, env(safe-area-inset-bottom))', flexShrink:0, borderTop:`1px solid ${t.border}`,
          display:'flex', justifyContent:'flex-end' }}>
          <button type="button" onClick={close} style={{ minHeight:44, padding:'0 28px', background:t.accent, color:'#fff',
            border:'none', fontSize:fs(15), fontWeight:FONT.weight.semibold, cursor:'pointer', fontFamily:'inherit' }}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
