/** The app's on/off switch. */
export default function Switch({ t, on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} style={{
      width: 50, height: 30, borderRadius: 15, border: 'none', cursor: 'pointer', flexShrink: 0, position: 'relative',
      background: on ? t.accent : t.surface3, transition: 'background 160ms ease' }}>
      <span style={{ position: 'absolute', top: 3, left: 3, width: 24, height: 24, borderRadius: 12, transform: on ? 'translateX(20px)' : 'none',
        background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.25)', transition: 'transform 160ms ease' }} />
    </button>
  );
}
