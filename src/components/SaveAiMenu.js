import { useEffect, useRef, useState } from 'react';
import { RADIUS, FONT, Z, elevation } from '../lib/theme';
import { IconSparkle, IconChevronDown } from '../lib/icons';

// "Save + AI ▾" on the New Entry screen: tick what the AI should make —
// Key Points, Flashcards or both — then save. Only what's ticked is ever
// requested. The last choice is remembered on this device; the first time
// nothing is ticked, so nothing is generated without being asked for.
const KEY = 'mb_save_ai_choice';
const readChoice = () => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object') return { keyPoints: !!v.keyPoints, flashcards: !!v.flashcards };
  } catch { /* storage unavailable */ }
  return { keyPoints: false, flashcards: false };
};

const OPTIONS = [
  ['keyPoints', 'Key Points', 'A short summary of your Review'],
  ['flashcards', 'Flashcards', 'Added straight to your deck'],
];

export default function SaveAiMenu({ t, color, onSave }) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(readChoice);
  const wrap = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const any = choice.keyPoints || choice.flashcards;
  const go = () => {
    if (!any) return;
    try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* storage unavailable */ }
    setOpen(false);
    onSave(choice);
  };

  return (
    <div ref={wrap} style={{ position: 'relative' }}>
      <button type="button" className="mb-ae-btn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(o => !o)}
        title="Save, then choose what the AI makes in the background"
        style={{ background: t.navActiveBg, color: t.navActiveText, border: `1px solid ${t.navActiveBorder}`,
          borderRadius: RADIUS.md, padding: '12px 16px 12px 20px', fontSize: FONT.size.md, fontWeight: FONT.weight.semibold,
          cursor: 'pointer', fontFamily: 'Inter,sans-serif', display: 'flex', alignItems: 'center', gap: 7,
          boxShadow: `0 4px 14px -4px ${t.navActiveText}40` }}>
        <IconSparkle size={13} /> Save + AI
        <IconChevronDown size={14} style={{ transition: 'transform 200ms ease', transform: open ? 'rotate(180deg)' : 'none' }} />
      </button>

      {open && (
        <div role="dialog" aria-label="What should the AI make?" className="mb-ae-fade"
          style={{ position: 'absolute', bottom: 'calc(100% + 8px)', left: 0, zIndex: Z.dropdown,
            width: 'min(288px, calc(100vw - 32px))', boxSizing: 'border-box', padding: 8,
            background: t.surface, border: `1px solid ${t.border}`, borderRadius: 16, boxShadow: elevation(t, 'lg') }}>
          <div style={{ fontSize: FONT.size.xs, color: t.text3, padding: '6px 10px 4px' }}>Generate after saving</div>
          {OPTIONS.map(([key, label, hint]) => (
            <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px', borderRadius: 10,
              cursor: 'pointer', background: choice[key] ? t.surface2 : 'transparent', transition: 'background 160ms ease' }}>
              <input type="checkbox" checked={choice[key]} onChange={e => setChoice(c => ({ ...c, [key]: e.target.checked }))}
                style={{ width: 18, height: 18, margin: 0, accentColor: color, flexShrink: 0, cursor: 'pointer' }} />
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: FONT.size.base, fontWeight: FONT.weight.semibold, color: t.text }}>{label}</span>
                <span style={{ display: 'block', fontSize: FONT.size.xs, color: t.text3, marginTop: 2 }}>{hint}</span>
              </span>
            </label>
          ))}
          <button type="button" onClick={go} disabled={!any}
            style={{ width: '100%', marginTop: 6, minHeight: 42, border: 'none', borderRadius: 10, cursor: any ? 'pointer' : 'not-allowed',
              background: any ? color : t.surface3, color: any ? '#fff' : t.text4, fontFamily: 'Inter,sans-serif',
              fontSize: FONT.size.base, fontWeight: FONT.weight.semibold }}>
            {any ? 'Save and generate' : 'Tick at least one'}
          </button>
        </div>
      )}
    </div>
  );
}
