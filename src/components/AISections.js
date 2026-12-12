import { useState, useRef, useLayoutEffect } from 'react';
import { useTheme, MOTION, RADIUS, fs } from '../lib/theme';
import { STUDY_SCOPE_CLASS, suppressContextMenu } from '../lib/studyInteraction';
import { IconCheck, IconPlus, IconEdit, IconTrash } from '../lib/icons';

// Animated collapse/expand (batch 6) — a CSS-grid-rows trick rather than a
// JS-measured max-height: the row track animates between 0fr and 1fr, so the
// content never needs its pixel height measured up front and reflows for
// free if it changes (e.g. switching into edit mode) while open. The inner
// wrapper's overflow:hidden is what actually clips it mid-transition.
function Collapse({ open, children }) {
  return (
    <div style={{ display:'grid', gridTemplateRows: open ? '1fr' : '0fr',
      transition:`grid-template-rows ${MOTION.normal} ${MOTION.ease}` }}>
      <div style={{ overflow:'hidden', minHeight:0 }}>{children}</div>
    </div>
  );
}

/**
 * AISections — renders the six Gemini-generated sections beneath the user's Review.
 *
 * Controlled component: the parent owns `sections` and receives edits via onChange.
 * NOTHING here can touch the Review — it never receives it.
 */

const SECTIONS = [
  { key:'keyLearningPoints', label:'Key Learning Points', icon:'🎯', accent:'#2563eb' },
  { key:'highYield',         label:'High Yield',          icon:'⭐', accent:'#d97706' },
  { key:'clinicalPearls',    label:'Clinical Pearls',     icon:'💡', accent:'#0891b2' },
  { key:'redFlags',          label:'Red Flags',           icon:'🚩', accent:'#dc2626' },
  { key:'relatedTopics',     label:'Related Topics',      icon:'🔗', accent:'#7c3aed' },
];

export default function AISections({
  sections, onChange, onAddToDeck, onAddAllToDeck, deckAdded = {}, generatedAt, model, busy,
}) {
  const { t } = useTheme();
  // Expanded by default — the whole point is to see the output at a glance.
  const [collapsed, setCollapsed] = useState({});
  const [editing, setEditing]     = useState({});

  const toggle = key => setCollapsed(p => ({ ...p, [key]: !p[key] }));
  const toggleEdit = key => setEditing(p => ({ ...p, [key]: !p[key] }));

  const setList = (key, list) => onChange({ ...sections, [key]: list });

  const fmtDate = iso => {
    try {
      return new Date(iso).toLocaleString('en-GB',
        { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
    } catch { return ''; }
  };

  return (
    // mb-study-scope: native-app selection feel for the read-only AI text
    // below (no browser right-click menu / OS callout on it), while the
    // section headers, buttons and the editable front/back <input>s stay
    // exactly as interactive as before — see lib/studyInteraction.js.
    <div className={STUDY_SCOPE_CLASS} onContextMenu={suppressContextMenu} style={{ fontFamily:'Inter,sans-serif' }}>
      {SECTIONS.map(s => {
        const list = Array.isArray(sections?.[s.key]) ? sections[s.key] : [];
        const isOpen = !collapsed[s.key];
        const isEditing = !!editing[s.key];

        return (
          <div key={s.key} style={{
            background:t.surface, border:`1px solid ${t.border}`,
            borderLeft:`3px solid ${s.accent}`, borderRadius:16,
            marginBottom:10, overflow:'hidden'
          }}>
            {/* Header */}
            <div style={{ display:'flex', alignItems:'center', gap:8, padding:'11px 14px',
              cursor:'pointer', userSelect:'none' }} onClick={()=>toggle(s.key)}>
              <span style={{ fontSize:fs(14) }}>{s.icon}</span>
              <span style={{ fontSize:fs(12.5), fontWeight:700, color:t.text, flex:1 }}>{s.label}</span>
              <span style={{ fontSize:fs(11), color:t.text4, background:t.surface3,
                borderRadius:16, padding:'1px 7px', fontWeight:600 }}>{list.length}</span>
              <button
                onClick={e=>{ e.stopPropagation(); toggleEdit(s.key); if(collapsed[s.key]) toggle(s.key); }}
                style={{ background:'none', border:'none', cursor:'pointer',
                  fontSize:fs(11), color:isEditing?s.accent:t.text4, fontWeight:600,
                  fontFamily:'Inter,sans-serif', padding:'2px 4px' }}>
                {isEditing ? 'Done' : 'Edit'}
              </button>
              <span style={{ fontSize:fs(11), color:t.text4, transform:isOpen?'rotate(90deg)':'none',
                transition:`transform ${MOTION.fast} ${MOTION.ease}` }}>▶</span>
            </div>

            {/* Body — always mounted so Collapse can animate between the two
                states; previously this was `isOpen && (...)`, unmounting the
                content instantly instead of animating it. */}
            <Collapse open={isOpen}>
              <div style={{ padding:'0 14px 12px' }}>
                {isEditing ? (
                  <>
                    <textarea
                      value={list.join('\n')}
                      onChange={e=>setList(s.key, e.target.value.split('\n'))}
                      onBlur={e=>setList(s.key,
                        e.target.value.split('\n').map(x=>x.trim()).filter(Boolean))}
                      rows={Math.max(3, list.length + 1)}
                      placeholder="One point per line…"
                      style={{ width:'100%', background:t.surface2,
                        border:`1px solid ${t.borderStrong}`, borderRadius:RADIUS.sm,
                        color:t.text, padding:'8px 10px', fontSize:fs(13), lineHeight:1.6,
                        outline:'none', boxSizing:'border-box', resize:'vertical',
                        fontFamily:'Inter,sans-serif' }} />
                    <div style={{ fontSize:fs(10.5), color:t.text4, marginTop:4 }}>
                      One point per line. These are yours to edit; Gemini won't overwrite
                      them unless you Re-analyze.
                    </div>
                  </>
                ) : list.length === 0 ? (
                  <div style={{ fontSize:fs(12), color:t.text4, fontStyle:'italic' }}>
                    Nothing here. Your Review didn't support this section.
                  </div>
                ) : (
                  <ul data-selectable="true" style={{ margin:0, paddingLeft:18 }}>
                    {list.map((item,i)=>(
                      <li key={i} style={{ fontSize:fs(13), color:t.text2, lineHeight:1.65,
                        marginBottom:4 }}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            </Collapse>
          </div>
        );
      })}

      {/* Flashcards — separate because of the front/back shape + deck button */}
      <FlashcardSection
        cards={Array.isArray(sections?.flashcards) ? sections.flashcards : []}
        onChange={list => setList('flashcards', list)}
        onAddToDeck={onAddToDeck}
        onAddAllToDeck={onAddAllToDeck}
        deckAdded={deckAdded}
        busy={busy}
      />

      {generatedAt && (
        <div style={{ fontSize:fs(10.5), color:t.text4, textAlign:'right', marginTop:8 }}>
          Generated {fmtDate(generatedAt)}{model ? ` · ${model}` : ''}
        </div>
      )}
    </div>
  );
}

// Named export (Phase 5) so DetailView.js can render just the Flashcards
// block on its own — the old High Yield/Clinical Pearls/Red Flags/Related
// Topics loop above is no longer shown there (superseded by the new
// KeyPointsPanel.js), but flashcard SUGGESTIONS (generated by the same
// unchanged six-section Groq call, since flashcards is one of its six
// fields — see KeyPointsPromptBuilder.js's header on why that pipeline is
// left untouched) and the "Add to my deck" workflow are not part of what
// Phase 5 asked to remove, so this component itself is untouched, just
// now independently reachable. The default export (the full AISections
// component, 5-section loop included) stays exactly as it was, still
// usable if ever needed again.
/**
 * FlashcardSection — the entry page's suggested flashcards.
 *
 * Each card reads as a card: the question and answer wrap over as many lines
 * as they need (they were single-line inputs that cut long text off), with
 * the card's actions underneath. Editing is per card and on demand ("Edit"),
 * using auto-growing text areas; edits go up through onChange exactly as
 * before, so saving and "Add to my deck" are unchanged.
 */
function AutoGrowTextarea({ value, onChange, placeholder, style, autoFocus, label }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea ref={ref} value={value} onChange={onChange} placeholder={placeholder} rows={1} autoFocus={autoFocus}
      aria-label={label}
      style={{ display: 'block', width: '100%', boxSizing: 'border-box', resize: 'none', overflow: 'hidden', ...style }} />
  );
}

export function FlashcardSection({ cards, onChange, onAddToDeck, onAddAllToDeck, deckAdded, busy }) {
  const { t } = useTheme();
  const [addingAll, setAddingAll] = useState(false);
  const [editingIdx, setEditingIdx] = useState(null);

  const update = (i, field, value) =>
    onChange(cards.map((c,j)=> j===i ? { ...c, [field]: value } : c));
  const remove = i => { setEditingIdx(null); onChange(cards.filter((_,j)=>j!==i)); };

  const withIndex = cards.map((c,i)=>({ c, i }));
  const pendingCount = withIndex.filter(({c,i}) =>
    !deckAdded[`${i}:${c.front}`] && c.front?.trim() && c.back?.trim()).length;

  const handleAddAll = async () => {
    if (!onAddAllToDeck || pendingCount === 0) return;
    setAddingAll(true);
    await onAddAllToDeck(withIndex);
    setAddingAll(false);
  };

  const label = { fontSize: fs(10.5), fontWeight: 600, letterSpacing: .6, textTransform: 'uppercase', color: t.text4 };
  const ghostBtn = { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: fs(12), fontWeight: 600,
    fontFamily: 'Inter,sans-serif', background: 'none', border: `1px solid ${t.border}`, color: t.text3,
    borderRadius: 14, padding: '0 11px', height: 32, cursor: 'pointer' };
  const field = { background: t.surface, border: `1px solid ${t.borderStrong}`, borderRadius: 14, color: t.text,
    padding: '8px 10px', lineHeight: 1.5, outline: 'none', fontFamily: 'Inter,sans-serif' };

  return (
    <div className={STUDY_SCOPE_CLASS} onContextMenu={suppressContextMenu} style={{ fontFamily: 'Inter,sans-serif' }}>
      {cards.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: fs(12.5), color: t.text3, flex: 1, minWidth: 0 }}>
            {cards.length} suggested card{cards.length !== 1 ? 's' : ''}
          </span>
          {onAddAllToDeck && (
            <button type="button" onClick={handleAddAll} disabled={busy || addingAll || pendingCount === 0}
              title={pendingCount === 0 ? 'All cards are already in your deck' : `Add all ${pendingCount} to your deck`}
              style={{ ...ghostBtn,
                color: pendingCount === 0 ? t.ok : t.navActiveText,
                background: pendingCount === 0 ? 'none' : t.navActiveBg,
                borderColor: pendingCount === 0 ? t.border : t.navActiveBorder,
                cursor: (busy || addingAll || pendingCount === 0) ? 'default' : 'pointer' }}>
              {addingAll ? 'Adding…' : pendingCount === 0 ? <><IconCheck size={13} /> All in deck</> : <><IconPlus size={13} /> Add all ({pendingCount})</>}
            </button>
          )}
        </div>
      )}

      {cards.length === 0 ? (
        <div style={{ fontSize: fs(12.5), color: t.text4 }}>No flashcards generated from this Review.</div>
      ) : (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {cards.map((c, i) => {
            const added = !!deckAdded[`${i}:${c.front}`];
            const editing = editingIdx === i;
            const complete = !!(c.front?.trim() && c.back?.trim());
            return (
              <li key={i} style={{ background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 18,
                padding: '14px 16px', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
                  <span style={label}>Question</span>
                  <span style={{ ...label, marginLeft: 'auto', letterSpacing: 0, textTransform: 'none', fontWeight: 500 }}>
                    {i + 1} / {cards.length}
                  </span>
                </div>
                {editing ? (
                  <AutoGrowTextarea value={c.front} onChange={e => update(i, 'front', e.target.value)} placeholder="Question"
                    label={`Question ${i + 1}`} autoFocus style={{ ...field, fontSize: fs(14), fontWeight: 600 }} />
                ) : (
                  <div data-selectable="true" style={{ fontSize: fs(14), fontWeight: 600, color: t.text, lineHeight: 1.5,
                    overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{c.front || <span style={{ color: t.text4, fontWeight: 400 }}>No question</span>}</div>
                )}

                <div style={{ height: 1, background: t.border, margin: '12px 0 10px' }} />

                <div style={{ ...label, marginBottom: 6 }}>Answer</div>
                {editing ? (
                  <AutoGrowTextarea value={c.back} onChange={e => update(i, 'back', e.target.value)} placeholder="Answer"
                    label={`Answer ${i + 1}`} style={{ ...field, fontSize: fs(13.5) }} />
                ) : (
                  <div data-selectable="true" style={{ fontSize: fs(13.5), color: t.text2, lineHeight: 1.6,
                    overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{c.back || <span style={{ color: t.text4 }}>No answer</span>}</div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => onAddToDeck(c, i)} disabled={busy || added || !complete}
                    style={{ ...ghostBtn,
                      color: added ? t.ok : t.navActiveText,
                      background: added ? 'none' : t.navActiveBg,
                      borderColor: added ? t.okBorder : t.navActiveBorder,
                      cursor: (busy || added || !complete) ? 'default' : 'pointer', opacity: complete ? 1 : .5 }}>
                    {added ? <><IconCheck size={13} /> In my deck</> : <><IconPlus size={13} /> Add to my deck</>}
                  </button>
                  <span style={{ flex: 1 }} />
                  <button type="button" onClick={() => setEditingIdx(editing ? null : i)} style={ghostBtn}
                    aria-pressed={editing}>
                    {editing ? <><IconCheck size={13} /> Done</> : <><IconEdit size={13} /> Edit</>}
                  </button>
                  <button type="button" onClick={() => remove(i)} style={{ ...ghostBtn, padding: 0, width: 32, justifyContent: 'center' }}
                    aria-label={`Remove card ${i + 1}`} title="Remove card">
                    <IconTrash size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {cards.length > 0 && (
        <div style={{ fontSize: fs(11.5), color: t.text4, marginTop: 12, lineHeight: 1.5 }}>
          "Add to my deck" copies a card into your permanent Flashcards. Copies are yours; Re-generate never touches them.
        </div>
      )}
    </div>
  );
}
