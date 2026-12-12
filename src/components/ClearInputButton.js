import { useTheme } from '../lib/theme';
import { IconX } from '../lib/icons';

// The round × inside every search box. Shows only while the box has text;
// one tap empties it and puts the cursor back in the box. The parent must be
// position:relative and the input needs ~36px of right padding.
export default function ClearInputButton({ value, onClear, right = 6, size = 26, label = 'Clear search' }) {
  const { t } = useTheme();
  if (!value) return null;
  return (
    <button type="button" className="mb-clear-input mb-pop" aria-label={label} title={label}
      // Keep focus in the field so the on-screen keyboard stays open.
      onMouseDown={e => e.preventDefault()}
      onClick={e => {
        onClear();
        const input = e.currentTarget.parentElement?.querySelector('input');
        if (input) input.focus();
      }}
      style={{ position: 'absolute', right, top: 0, bottom: 0, margin: 'auto 0', width: size, height: size, padding: 0,
        border: 'none', borderRadius: '50%', background: t.surface3, color: t.text2, cursor: 'pointer', zIndex: 1,
        display: 'flex', alignItems: 'center', justifyContent: 'center', '--d': '0ms' }}>
      <IconX size={Math.round(size * 0.5)} />
    </button>
  );
}
