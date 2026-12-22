// components/profile/fields.js — one profile question's input, shared by
// onboarding (large, one per screen) and the edit form.
import React from 'react';
import { FONT, fs } from '../../lib/theme';

/** Secondary text that reaches 4.5:1 directly on the page background too. */
export const mutedText = (t) => (t.name === 'dark' ? t.text3 : '#545b66');

export const PROFILE_CSS = (t) => `
  .mb-pf-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 0 18px; border-radius: 16px;
    border: 1px solid ${t.borderStrong}; background: transparent; color: ${t.text2}; font: ${FONT.weight.medium} ${FONT.size.base} Inter, sans-serif; cursor: pointer;
    transition: background-color 160ms ease, transform 160ms cubic-bezier(0.23, 1, 0.32, 1), opacity 160ms ease; }
  .mb-pf-btn:active:not(:disabled), .mb-pf-opt:active { transform: scale(0.97); }
  .mb-pf-btn:disabled { opacity: .5; cursor: default; }
  .mb-pf-btn--primary { background: ${t.accent}; border-color: ${t.accent}; color: #fff; font-weight: ${FONT.weight.semibold}; }
  .mb-pf-btn--danger { color: ${t.danger}; border-color: ${t.dangerBorder}; }
  .mb-pf-btn--quiet { border-color: transparent; padding: 0 8px; color: ${mutedText(t)}; }
  .mb-pf-btn:focus-visible, .mb-pf-opt:focus-visible, .mb-pf-input:focus-visible, .mb-pf-link:focus-visible { outline: 2px solid ${t.accent}; outline-offset: 2px; }
  .mb-pf-input { width: 100%; box-sizing: border-box; min-height: 48px; padding: 0 16px; border-radius: 14px; border: 1px solid ${t.borderStrong};
    background: ${t.surface}; color: ${t.text}; font: ${FONT.weight.regular} ${fs(16)} Inter, sans-serif; color-scheme: ${t.name}; }
  .mb-pf-input::placeholder { color: ${t.text4}; }
  .mb-pf-list > .mb-pf-opt { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 52px; padding: 0 4px; background: none;
    border: none; border-top: 1px solid ${t.border}; border-radius: 0; color: ${t.text}; font: ${FONT.weight.regular} ${fs(16)} Inter, sans-serif; text-align: left; cursor: pointer;
    transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1); }
  .mb-pf-list > .mb-pf-opt[aria-pressed="true"] { font-weight: ${FONT.weight.semibold}; }
  .mb-pf-chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .mb-pf-chips > .mb-pf-opt { min-height: 40px; padding: 0 14px; border-radius: 14px; border: 1px solid ${t.border}; background: transparent; color: ${t.text2};
    font: ${FONT.weight.medium} ${FONT.size.base} Inter, sans-serif; cursor: pointer; transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), background-color 160ms ease; }
  .mb-pf-chips > .mb-pf-opt[aria-pressed="true"] { background: ${t.navActiveBg}; border-color: ${t.navActiveBorder}; color: ${t.navActiveText}; }
  @media (hover: hover) and (pointer: fine) {
    .mb-pf-btn:hover:not(:disabled):not(.mb-pf-btn--primary), .mb-pf-chips > .mb-pf-opt[aria-pressed="false"]:hover { background: ${t.surface2}; }
    .mb-pf-btn--primary:hover:not(:disabled) { filter: brightness(1.07); }
  }
  @media (pointer: coarse) { .mb-pf-chips > .mb-pf-opt { min-height: 44px; } }
`;

export default function FieldInput({ field, id, draft, onChange, onPick, variant = 'chips', check, inputRef, onEnter }) {
  const value = draft[field.key];
  if (field.type === 'choice') {
    return (
      <>
        <div role="group" aria-labelledby={id} className={variant === 'list' ? 'mb-pf-list' : 'mb-pf-chips'}>
          {field.options.map(o => {
            const on = value === o.value;
            return (
              <button key={o.value} type="button" className="mb-pf-opt mb-keep-shape" aria-pressed={on}
                onClick={() => {
                  // In the edit form, tapping the current choice clears it.
                  const next = on && variant === 'chips' ? null : o.value;
                  onChange({ [field.key]: next });
                  if (next !== 'other') onPick?.({ [field.key]: next });
                }}>
                {o.label}{variant === 'list' && on ? check : null}
              </button>
            );
          })}
        </div>
        {field.key === 'exam' && value === 'other' && (
          <input className="mb-pf-input" style={{ marginTop: 12 }} value={draft.exam_other || ''} maxLength={60} aria-label="Name of your exam"
            placeholder="Name of your exam" autoFocus={variant === 'list'} onChange={e => onChange({ exam_other: e.target.value })}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); } }} />
        )}
      </>
    );
  }
  return (
    <input ref={inputRef} className="mb-pf-input" type={field.type} value={value || ''} aria-labelledby={id} maxLength={field.max}
      autoComplete={field.autoComplete || 'off'} enterKeyHint="next" onChange={e => onChange({ [field.key]: e.target.value })}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); } }} />
  );
}
