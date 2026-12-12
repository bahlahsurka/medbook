import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { DIFFICULTY, DIFF_COLOR } from '../lib/constants';
import { useTheme, fs } from '../lib/theme';
import { IconCheck } from '../lib/icons';

export default function QuickAdd({ userId, activeSystem, userSystems, color, onSaved, onClose }) {
  const { t } = useTheme();

  // Escape-to-close — DetailView's lightbox, ManageSystems' inline edit,
  // and ImportedDecks/StudySession's lightbox/flag-popover/Focus Mode all
  // support it; this sheet didn't, so a user reaching for the key they'd
  // just used to dismiss another overlay would find it silently did
  // nothing here.
  useEffect(() => {
    const onKeyDown = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  const [title, setTitle]   = useState('');
  const [notes, setNotes]   = useState('');
  const [system, setSystem] = useState(activeSystem);
  const [diff, setDiff]     = useState('Medium');
  const [saving, setSaving] = useState(false);
  const [err, setErr]       = useState('');

  const save = async () => {
    if (!title.trim()) { setErr('Title is required'); return; }
    setSaving(true); setErr('');
    const { data, error } = await supabase.from('entries').insert({
      user_id: userId, system, title: title.trim(),
      notes: notes.trim(), difficulty: diff,
      images: [], highlights: [], pinned: false,
      review_count: 0, last_reviewed: null
    }).select().single();
    if (error) { setErr(error.message); setSaving(false); return; }
    onSaved([data]);
    onClose();
  };

  const sys = userSystems.find(s => s.name === system);
  const sysColor = sys?.color || color;

  const inp = { width:'100%', border:`1px solid ${t.borderStrong}`, borderRadius:14,
    padding:'12px', fontSize:fs(16), outline:'none', boxSizing:'border-box',
    fontFamily:'Inter,sans-serif', color:t.text, background:t.surface2 };

  return (
    <div style={{ position:'fixed', inset:0, zIndex:200,
      display:'flex', flexDirection:'column', justifyContent:'flex-end',
      background:t.overlay, fontFamily:'Inter,sans-serif' }}
      onClick={e => { if(e.target===e.currentTarget) onClose(); }}>

      <div style={{ background:t.surface, borderRadius:'16px 16px 0 0',
        padding:'20px 16px 32px', maxHeight:'85vh', overflowY:'auto' }}>

        <div style={{ width:40, height:4, background:t.border, borderRadius:4,
          margin:'0 auto 20px' }} />

        <div style={{ fontSize:fs(15), fontWeight:700, color:t.text, marginBottom:16 }}>
          Quick add
        </div>

        <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
          <input value={title} onChange={e=>setTitle(e.target.value)}
            placeholder="Title *" autoFocus style={inp} />

          <select value={system} onChange={e=>setSystem(e.target.value)}
            style={{ ...inp, padding:'11px 12px', fontSize:fs(14) }}>
            {userSystems.map(s => (
              <option key={s.name} value={s.name}>{s.name}</option>
            ))}
          </select>

          <div style={{ display:'flex', gap:8 }}>
            {DIFFICULTY.map(d => (
              <button key={d} onClick={()=>setDiff(d)} style={{
                flex:1, minHeight:44, padding:'9px 4px', borderRadius:10, border:`1px solid ${diff===d?DIFF_COLOR[d]:t.border}`,
                background:diff===d?`${DIFF_COLOR[d]}12`:t.surface,
                color:diff===d?DIFF_COLOR[d]:t.text3,
                fontSize:fs(12), fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif'
              }}>{d}</button>
            ))}
          </div>

          <textarea value={notes} onChange={e=>setNotes(e.target.value)}
            placeholder="Notes (optional)" rows={4}
            style={{ ...inp, fontSize:fs(16), resize:'none', lineHeight:1.6 }} />

          {err && <div style={{ fontSize:fs(13), color:t.danger }}>{err}</div>}

          <button onClick={save} disabled={saving} style={{
            background:saving?'#93c5fd':sysColor, color:'#fff', border:'none',
            borderRadius:16, padding:'14px', fontSize:fs(15), fontWeight:600,
            cursor:saving?'not-allowed':'pointer', fontFamily:'Inter,sans-serif',
            display:'flex', alignItems:'center', justifyContent:'center', gap:8
          }}>
            {saving ? 'Saving…' : <><IconCheck size={16} /> Save entry</>}
          </button>
        </div>
      </div>
    </div>
  );
}
