import { useTheme, RADIUS, FONT } from '../lib/theme';
import { IconSparkle } from '../lib/icons';

/** The "Auto format" pill beside Bullets, its Undo, and a short status line. */
export default function AutoFormatControl({ fmt, className, disabled, pillStyle }) {
  const { t } = useTheme();
  if (!fmt.available) return null;
  const keepFocus = e => e.preventDefault();
  const pill = {
    fontSize: FONT.size.xs, background: t.surface2, border: 'none', borderRadius: RADIUS.pill,
    padding: '5px 11px', color: t.text3, fontWeight: FONT.weight.semibold, fontFamily: 'Inter,sans-serif',
    display: 'flex', alignItems: 'center', gap: 5, ...pillStyle,
  };
  const off = disabled || fmt.busy;
  return (
    <>
      <button type="button" className={className} onMouseDown={keepFocus} disabled={off} onClick={fmt.run}
        title="Bold the key terms and highlight the most important sentences. Your words are not changed."
        style={{ ...pill, cursor: off ? 'default' : 'pointer', opacity: off ? 0.6 : 1 }}>
        <IconSparkle size={pillStyle ? 14 : 11} /> {fmt.busy ? 'Formatting…' : 'Auto format'}
      </button>
      {fmt.canUndo && (
        <button type="button" className={className} onMouseDown={keepFocus} disabled={disabled} onClick={fmt.undo}
          title="Remove the bold and highlights auto format just added"
          style={{ ...pill, cursor: 'pointer', background: t.hlBtnBg, color: t.hlBtnText }}>
          Undo format
        </button>
      )}
      <span role="status" style={{ fontSize: FONT.size.xs, color: t.text4 }}>{fmt.message}</span>
    </>
  );
}
