import { useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useTheme, RADIUS, FONT, MOTION, fs } from '../lib/theme';
import { IconX, IconChevronDown, IconEdit, IconTrash, IconCheck, IconPlus } from '../lib/icons';

const PRESET_COLORS = [
  '#2563eb','#dc2626','#16a34a','#d97706','#7c3aed',
  '#db2777','#0891b2','#ea580c','#15803d','#be123c',
  '#0369a1','#92400e','#4338ca','#0f766e','#374151','#6d28d9'
];

export default function ManageSystems({ systems, onSave, onClose, userId }) {
  const { t } = useTheme();
  const [list, setList]         = useState(systems.map(s => ({ ...s })));
  const [newName, setNewName]   = useState('');
  const [newColor, setNewColor] = useState('#2563eb');
  const [editIdx, setEditIdx]   = useState(null);
  const [editName, setEditName] = useState('');
  const [err, setErr]           = useState('');
  const [saving, setSaving]     = useState(false);
  const bodyRef = useRef(null);

  const addSystem = () => {
    const name = newName.trim();
    if (!name) { setErr('Enter a system name'); return; }
    if (list.find(s => s.name.toLowerCase() === name.toLowerCase())) {
      setErr('System already exists'); return;
    }
    setList(p => [...p, { name, color: newColor, custom: true }]);
    setNewName(''); setNewColor('#2563eb'); setErr('');
    // The new system lands at the end of the list; bring it into view.
    requestAnimationFrame(() => { const el = bodyRef.current; if (el) el.scrollTop = el.scrollHeight; });
  };

  const removeSystem = (idx) => {
    if (!window.confirm(`Remove "${list[idx].name}"? Entries in this system are NOT deleted.`)) return;
    setList(p => p.filter((_, i) => i !== idx));
  };

  const startEdit = (idx) => {
    setEditIdx(idx); setEditName(list[idx].name); setErr('');
  };

  const saveEditName = (idx) => {
    const name = editName.trim();
    if (!name) { setErr('Name cannot be empty'); return; }
    if (list.find((s, i) => i !== idx && s.name.toLowerCase() === name.toLowerCase())) {
      setErr('Name already taken'); return;
    }
    setList(p => p.map((s, i) => i === idx
      ? { ...s, name, _oldName: s._oldName || s.name }
      : s
    ));
    setEditIdx(null); setErr('');
  };

  const changeColor = (idx, color) =>
    setList(p => p.map((s, i) => i === idx ? { ...s, color } : s));

  const moveUp = (idx) => {
    if (idx === 0) return;
    setList(p => { const a=[...p]; [a[idx-1],a[idx]]=[a[idx],a[idx-1]]; return a; });
  };
  const moveDown = (idx) => {
    if (idx === list.length-1) return;
    setList(p => { const a=[...p]; [a[idx],a[idx+1]]=[a[idx+1],a[idx]]; return a; });
  };

  const handleSave = async () => {
    setSaving(true); setErr('');
    try {
      const renamed = list.filter(s => s._oldName && s._oldName !== s.name);
      for (const sys of renamed) {
        const { error } = await supabase.from('entries')
          .update({ system: sys.name })
          .eq('system', sys._oldName)
          .eq('user_id', userId);
        if (error) throw new Error(`Failed updating entries for "${sys._oldName}": ${error.message}`);
      }
      const clean = list.map(({ _oldName, ...rest }) => rest);
      await onSave(clean);
    } catch(e) {
      setErr(e.message); setSaving(false);
    }
  };

  const field = { flex:1, minWidth:0, border:`1px solid ${t.borderStrong}`, borderRadius:RADIUS.sm, padding:'10px 12px',
    fontSize:fs(16), outline:'none', color:t.text, background:t.surface, fontFamily:'inherit' };

  return (
    <div className="mb-scrim mb-ms-scrim" style={{ position:'fixed', inset:0, background:t.overlay, zIndex:200,
      display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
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
        .mb-ms-row { display:flex; align-items:center; gap:4px; min-height:56px; padding:6px 8px 6px 12px;
          border-top:1px solid ${t.border}; }
        .mb-ms-row:first-child { border-top:0; }
        .mb-ms-ib { width:32px; height:32px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;
          background:transparent; border:0; color:${t.text3}; cursor:pointer;
          transition:background-color ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}; }
        .mb-ms-ib:hover:not(:disabled) { background:${t.surface3}; color:${t.text}; }
        .mb-ms-ib.mb-ms-del:hover:not(:disabled) { color:${t.danger}; }
        .mb-ms-ib:disabled { opacity:.3; cursor:default; }
        .mb-ms-ib:focus-visible, .mb-ms-sw:focus-visible { outline:2px solid ${t.accent}; outline-offset:2px; }
        .mb-ms-sw { width:22px; height:22px; border-radius:50%; border:0; padding:0; cursor:pointer; flex-shrink:0; position:relative; }
        @media (pointer:coarse) {
          .mb-ms-ib { width:44px; height:44px; }
          .mb-ms-sw { width:30px; height:30px; }
          .mb-ms-sw::after { content:''; position:absolute; inset:-7px; }
        }
      `}</style>
      <div className="mb-dialog mb-ms" role="dialog" aria-modal="true" aria-labelledby="mb-ms-title" style={{ background:t.surface,
        display:'flex', flexDirection:'column', overflow:'hidden', boxShadow:`0 8px 32px ${t.shadowStrong}` }}>

        <div style={{ padding:'16px 12px 14px 24px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexShrink:0 }}>
          <div style={{ minWidth:0 }}>
            <h2 id="mb-ms-title" style={{ margin:0, fontSize:fs(20), fontWeight:FONT.weight.semibold, color:t.text }}>Manage systems</h2>
            <div style={{ fontSize:fs(13), color:t.text3, marginTop:2 }}>
              {list.length} systems · syncs across your devices
            </div>
          </div>
          <button type="button" className="mb-ms-ib" onClick={onClose} aria-label="Close" style={{ borderRadius:'50%' }}>
            <IconX size={18} />
          </button>
        </div>

        <div ref={bodyRef} className="mb-ms-body" style={{ flex:1, overflowY:'auto', padding:'0 16px 16px' }}>
          <div className="mb-ms-list" style={{ border:`1px solid ${t.border}`, borderRadius:RADIUS.lg, background:t.surface }}>
            {list.map((sys, idx) => {
              const renamed = sys._oldName && sys._oldName !== sys.name;
              return (
                <div key={idx} className="mb-ms-row">
                  <label className="mb-ms-sw" title="Change colour" style={{ background:sys.color, marginRight:10,
                    boxShadow:`inset 0 0 0 1px ${t.border}` }}>
                    <input type="color" value={sys.color} onChange={e=>changeColor(idx,e.target.value)} aria-label={`Colour for ${sys.name}`}
                      style={{ position:'absolute', opacity:0, inset:0, width:'100%', height:'100%', cursor:'pointer', border:0, padding:0 }} />
                  </label>

                  {editIdx === idx ? (
                    <input value={editName} onChange={e=>setEditName(e.target.value)} aria-label="System name"
                      onKeyDown={e=>{ if(e.key==='Enter')saveEditName(idx); if(e.key==='Escape')setEditIdx(null); }}
                      autoFocus style={{ ...field, padding:'6px 10px', borderColor:t.accent, marginRight:4 }} />
                  ) : (
                    <span style={{ flex:1, minWidth:0 }}>
                      <span style={{ display:'block', fontSize:fs(15), color:t.text, fontWeight:FONT.weight.medium, lineHeight:1.3, overflowWrap:'anywhere' }}>
                        {sys.name}
                      </span>
                      {(renamed || sys.custom) && (
                        <span style={{ display:'block', fontSize:fs(12), marginTop:2, color: renamed ? t.warn : t.text4 }}>
                          {renamed ? `Renamed from ${sys._oldName} · entries will move on save` : 'Custom'}
                        </span>
                      )}
                    </span>
                  )}

                  {editIdx === idx ? (
                    <>
                      <button type="button" className="mb-ms-ib" onClick={()=>saveEditName(idx)} aria-label="Save name" style={{ borderRadius:'50%', color:t.ok }}>
                        <IconCheck size={18} />
                      </button>
                      <button type="button" className="mb-ms-ib" onClick={()=>setEditIdx(null)} aria-label="Cancel rename" style={{ borderRadius:'50%' }}>
                        <IconX size={18} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="mb-ms-ib" onClick={()=>moveUp(idx)} disabled={idx===0} aria-label={`Move ${sys.name} up`} style={{ borderRadius:'50%' }}>
                        <IconChevronDown size={18} style={{ transform:'rotate(180deg)' }} />
                      </button>
                      <button type="button" className="mb-ms-ib" onClick={()=>moveDown(idx)} disabled={idx===list.length-1} aria-label={`Move ${sys.name} down`} style={{ borderRadius:'50%' }}>
                        <IconChevronDown size={18} />
                      </button>
                      <button type="button" className="mb-ms-ib" onClick={()=>startEdit(idx)} aria-label={`Rename ${sys.name}`} style={{ borderRadius:'50%' }}>
                        <IconEdit size={16} />
                      </button>
                      <button type="button" className="mb-ms-ib mb-ms-del" onClick={()=>removeSystem(idx)} aria-label={`Remove ${sys.name}`} style={{ borderRadius:'50%' }}>
                        <IconTrash size={16} />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="mb-ms-add" style={{ padding:'12px 16px 4px', borderTop:`1px solid ${t.border}`, flexShrink:0 }}>
          <div style={{ display:'flex', gap:8, alignItems:'center' }}>
            <label className="mb-ms-sw" title="Pick any colour" style={{ background:newColor, width:44, height:44, boxShadow:`inset 0 0 0 1px ${t.border}` }}>
              <input type="color" value={newColor} onChange={e=>setNewColor(e.target.value)} aria-label="Colour for the new system"
                style={{ position:'absolute', opacity:0, inset:0, width:'100%', height:'100%', cursor:'pointer', border:0, padding:0 }} />
            </label>
            <input value={newName} onChange={e=>{ setNewName(e.target.value); setErr(''); }}
              onKeyDown={e=>e.key==='Enter'&&addSystem()} aria-label="New system name"
              placeholder="Add a system" style={{ ...field, minHeight:44, boxSizing:'border-box' }} />
            <button type="button" onClick={addSystem} style={{ display:'inline-flex', alignItems:'center', gap:6, minHeight:44,
              padding:'0 16px', background:t.surface2, color:t.text, border:`1px solid ${t.borderStrong}`, fontSize:fs(15),
              fontWeight:FONT.weight.medium, cursor:'pointer', flexShrink:0, fontFamily:'inherit' }}>
              <IconPlus size={16} /> Add
            </button>
          </div>
          <div role="group" aria-label="Preset colours" style={{ display:'flex', gap:10, marginTop:12, flexWrap:'wrap' }}>
            {PRESET_COLORS.map(c => (
              <button type="button" key={c} className="mb-ms-sw" onClick={()=>setNewColor(c)} aria-label={`Colour ${c}`} aria-pressed={newColor===c}
                style={{ background:c, boxShadow: newColor===c ? `0 0 0 2px ${t.surface}, 0 0 0 4px ${t.text}` : `inset 0 0 0 1px ${t.border}` }} />
            ))}
          </div>
        </div>

        <div style={{ padding:'12px 16px', paddingBottom:'max(16px, env(safe-area-inset-bottom))', flexShrink:0 }}>
          {err && <div role="alert" style={{ fontSize:fs(14), color:t.danger, marginBottom:10 }}>{err}</div>}
          <div style={{ display:'flex', gap:10, justifyContent:'flex-end' }}>
            <button type="button" onClick={onClose} style={{ minHeight:44, padding:'0 20px', background:'transparent', color:t.text2,
              border:`1px solid ${t.borderStrong}`, fontSize:fs(15), fontWeight:FONT.weight.medium, cursor:'pointer', fontFamily:'inherit' }}>
              Cancel
            </button>
            <button type="button" onClick={handleSave} disabled={saving} style={{ minHeight:44, padding:'0 24px', background:t.accent, color:'#fff',
              border:'none', fontSize:fs(15), fontWeight:FONT.weight.semibold, cursor:saving?'not-allowed':'pointer', opacity:saving?.6:1,
              fontFamily:'inherit' }}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
