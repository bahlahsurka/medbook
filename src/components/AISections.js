import { useState, useRef, useLayoutEffect } from 'react';
import { useTheme, fs } from '../lib/theme';
import { STUDY_SCOPE_CLASS, suppressContextMenu } from '../lib/studyInteraction';
import { riseIn, settleIn } from '../lib/anime';
import { IconCheck, IconPlus, IconEdit, IconTrash } from '../lib/icons';

/**
 * FlashcardSection — the entry page's suggested flashcards.
 *
 * The question reads first, then the answer, then (on its own line) the
 * reason. "Edit" opens the card's own Save and Cancel; saving also changes
 * the card in the deck when it is there, so an edit never makes a second one.
 * `deck[i]` says where card i stands: see matchDeck in lib/entryDeck.js.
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

export function FlashcardSection({ cards, deck, onSaveCard, onAskDelete, onDeleteCard, onAddToDeck, onReplaceInDeck, busy, arrived = 0 }) {
  const { t } = useTheme();
  const [adding, setAdding] = useState(false);
  const [working, setWorking] = useState(false);
  const [draft, setDraft] = useState(null); // { i, front, back }
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null); // { card, ids }: waiting for a yes

  // Newly generated cards rise in one after another (`arrived` counts
  // generations); a card settles when it opens for editing or closes again.
  const listRef = useRef(null);
  const seen = useRef(arrived);
  const wasOpen = useRef(null);
  const openCard = draft ? draft.i : null;
  useLayoutEffect(() => {
    if (seen.current === arrived) return;
    seen.current = arrived;
    if (listRef.current) riseIn([...listRef.current.children]);
  }, [arrived]);
  useLayoutEffect(() => {
    if (openCard === wasOpen.current) return;
    settleIn(listRef.current?.children[openCard ?? wasOpen.current]?.firstElementChild);
    wasOpen.current = openCard;
  }, [openCard]);

  const pending = cards.filter((c, i) => !deck[i]?.status && c.front?.trim() && c.back?.trim());
  const locked = busy || adding || saving || working;

  const run = async (work) => { setAdding(true); await work(); setAdding(false); };
  const save = async () => {
    const next = { front: draft.front.trim(), back: draft.back.trim() };
    if (next.front === cards[draft.i].front && next.back === cards[draft.i].back) { setDraft(null); return; }
    setSaving(true);
    const ok = await onSaveCard(draft.i, next);
    setSaving(false);
    if (ok) setDraft(null);
  };

  const askDelete = async (i) => {
    setWorking(true); setDraft(null);
    const ids = await onAskDelete(i);
    setDeleting(ids && { card: cards[i], ids });
    setWorking(false);
  };
  const confirmDelete = async () => {
    setWorking(true);
    await onDeleteCard(deleting.card, deleting.ids);
    setDeleting(null); setWorking(false);
  };

  const label = { display: 'block', fontSize: fs(12), fontWeight: 500, color: t.text3, marginBottom: 6 };
  const ghostBtn = { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: fs(12), fontWeight: 600,
    fontFamily: 'Inter,sans-serif', background: 'none', border: `1px solid ${t.border}`, color: t.text3,
    borderRadius: 14, padding: '0 11px', height: 32, cursor: 'pointer' };
  const accentBtn = { ...ghostBtn, color: t.navActiveText, background: t.navActiveBg, border: `1px solid ${t.navActiveBorder}` };
  const off = { cursor: 'default', opacity: .55 };
  const field = { background: t.surface, border: `1px solid ${t.borderStrong}`, borderRadius: 14, color: t.text,
    padding: '8px 10px', lineHeight: 1.5, outline: 'none', fontFamily: 'Inter,sans-serif' };
  const text = { overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', lineHeight: 1.5 };

  if (!cards.length) return <div style={{ fontSize: fs(12), color: t.text4 }}>No flashcards generated from this Review.</div>;

  return (
    <div className={STUDY_SCOPE_CLASS} onContextMenu={suppressContextMenu} style={{ fontFamily: 'Inter,sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <span style={{ fontSize: fs(12), color: t.text3, flex: 1, minWidth: 0 }}>
          {cards.length} card{cards.length !== 1 ? 's' : ''}
        </span>
        {pending.length > 0 ? (
          <button type="button" onClick={() => run(() => onAddToDeck(cards))} disabled={locked}
            style={{ ...accentBtn, ...(locked ? off : {}) }}>
            {adding ? 'Adding…' : <><IconPlus size={13} /> Add all ({pending.length})</>}
          </button>
        ) : deck.every(d => d.status === 'in') && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: fs(12), fontWeight: 600, color: t.ok }}>
            <IconCheck size={13} /> All in my deck
          </span>
        )}
      </div>

      <ol ref={listRef} style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {cards.map((c, i) => {
          const { status, row } = deck[i] || {};
          const editing = draft?.i === i;
          const complete = !!(c.front?.trim() && c.back?.trim());
          const [answer, ...rest] = String(c.back || '').split('\n');
          const why = rest.join('\n').trim();
          const ready = editing && draft.front.trim() && draft.back.trim();
          const deckHas = status === 'similar' && (
            <div style={{ ...text, fontSize: fs(12), color: t.text3, marginTop: 10 }}>
              In your deck now: {row.question} {String(row.answer).split('\n')[0]}
            </div>
          );
          return (
            <li key={i} style={{ background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 18,
              padding: '14px 16px', minWidth: 0 }}>
              {editing ? (
                <div key="edit">
                  <span style={label}>Question</span>
                  <AutoGrowTextarea value={draft.front} onChange={e => setDraft({ ...draft, front: e.target.value })} placeholder="Question"
                    label={`Question ${i + 1}`} autoFocus style={{ ...field, fontSize: fs(14), fontWeight: 600 }} />
                  <span style={{ ...label, marginTop: 12 }}>Answer</span>
                  <AutoGrowTextarea value={draft.back} onChange={e => setDraft({ ...draft, back: e.target.value })} placeholder="Answer"
                    label={`Answer ${i + 1}`} style={{ ...field, fontSize: fs(14) }} />
                  {deckHas}
                  {status && (
                    <div style={{ fontSize: fs(12), color: t.text3, marginTop: 8, lineHeight: 1.5 }}>
                      Also changes this card in your deck. Its review progress stays.
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                    <button type="button" onClick={() => setDraft(null)} disabled={saving} style={ghostBtn}>Cancel</button>
                    <button type="button" onClick={save} disabled={!ready || locked}
                      style={{ ...accentBtn, ...(!ready || locked ? off : {}) }}>
                      {saving ? 'Saving…' : 'Save card'}
                    </button>
                  </div>
                </div>
              ) : (
                <div key="read">
                  <div data-selectable="true" style={{ ...text, fontSize: fs(14), fontWeight: 600, color: t.text }}>
                    {c.front || <span style={{ color: t.text4, fontWeight: 400 }}>No question</span>}
                  </div>
                  <div style={{ height: 1, background: t.border, margin: '10px 0' }} />
                  <div data-selectable="true">
                    <div style={{ ...text, fontSize: fs(14), color: t.text }}>{answer || <span style={{ color: t.text4 }}>No answer</span>}</div>
                    {why && <div style={{ ...text, fontSize: fs(12), color: t.text3, marginTop: 4 }}>{why}</div>}
                  </div>
                  {deckHas}
                  {deleting?.card === c ? (
                  <div role="alertdialog" aria-label={`Delete card ${i + 1}?`} style={{ marginTop: 12, fontSize: fs(12), lineHeight: 1.5, color: t.text2 }}>
                    {deleting.ids.length > 0
                      ? 'Delete this card? It will be deleted from your deck too, with its review progress.'
                      : 'Delete this card?'}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                      <button type="button" onClick={() => setDeleting(null)} disabled={locked} style={ghostBtn}>Keep card</button>
                      <button type="button" onClick={confirmDelete} disabled={locked}
                        style={{ ...ghostBtn, color: t.danger, background: t.dangerBg, border: `1px solid ${t.dangerBorder}`, ...(locked ? off : {}) }}>
                        Delete card
                      </button>
                    </div>
                  </div>
                  ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                    {status === 'in' ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: fs(12), fontWeight: 600, color: t.ok }}>
                        <IconCheck size={13} /> In my deck
                      </span>
                    ) : (
                      <button type="button" disabled={locked || !complete}
                        onClick={() => run(() => (status === 'similar' ? onReplaceInDeck(i) : onAddToDeck([c])))}
                        title={status === 'similar' ? 'Replaces the wording of the card in your deck. Its review progress stays.' : undefined}
                        style={{ ...accentBtn, ...(locked || !complete ? off : {}) }}>
                        {status === 'similar' ? 'Update my card' : <><IconPlus size={13} /> Add to my deck</>}
                      </button>
                    )}
                    <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
                    <button type="button" onClick={() => setDraft({ i, front: c.front || '', back: c.back || '' })}
                      disabled={locked} style={ghostBtn} aria-label={`Edit card ${i + 1}`}>
                      <IconEdit size={13} /> Edit
                    </button>
                    <button type="button" onClick={() => askDelete(i)}
                      disabled={locked} style={{ ...ghostBtn, padding: 0, width: 32, justifyContent: 'center' }}
                      aria-label={`Delete card ${i + 1}`} title="Delete">
                      <IconTrash size={14} />
                    </button>
                    </div>
                  </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
