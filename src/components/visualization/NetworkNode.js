// components/visualization/NetworkNode.js
//
// One point of any diagram: a disc coloured by what the fact is about (a
// diamond for a decision, a dot for a mind map's facts), with its text to
// the right of it and no box around either. The main topic is the hub: a
// large disc with its text inside. Sizes come from the layouts; links
// attach to the disc (NetworkEdge.js).
import { memo } from 'react';
import { AnchorHandles } from './AnchorHandles';
import { HUB, TEXT, DISC, LEVELS, PRE, kindName, linkSpec } from './networkTheme';

export const ICONS = {
  flag: <path d="M5 21V4M5 4.5c4-2.5 8 2.5 14 0v10c-6 2.5-10-2.5-14 0" />,
  star: <path d="M12 3.2l2.7 5.5 6 .9-4.35 4.25 1 6L12 17l-5.35 2.85 1-6L3.3 9.6l6-.9z" />,
  test: <path d="M9.5 3h5M10.5 3v6.5L5 19a1.5 1.5 0 0 0 1.3 2.2h11.4A1.5 1.5 0 0 0 19 19l-5.5-9.5V3M7.7 15h8.6" />,
  treat: <><rect x="2.5" y="7.75" width="19" height="8.5" rx="4.25" transform="rotate(-45 12 12)" /><path d="M9 9l6 6" /></>,
  risk: <path d="M12 3l7.5 2.7v5.6c0 4.5-3 8-7.5 9.7-4.5-1.7-7.5-5.2-7.5-9.7V5.7zM12 8.2v4.3M12 15.9v.1" />,
  process: <path d="M4 8.5h13M13.5 5l3.5 3.5-3.5 3.5M20 15.5H7M10.5 12L7 15.5l3.5 3.5" />,
  sign: <path d="M2.5 12.5h4l2.6-7 4.8 13 2.7-6h4.9" />,
  effect: <path d="M3.5 6.5l6 6 4-4 7 8M20.5 11.5v5h-5" />,
  start: <path d="M8 5.2v13.6L19 12z" />,
  ask: <path d="M8.7 8.9a3.4 3.4 0 1 1 4.9 3.1c-1 .5-1.6 1.2-1.6 2.3M12 18v.1" />,
  done: <path d="M5 12.5l4.7 4.7L19.2 7.6" />,
  number: <path d="M9.5 4L7.5 20M16.5 4l-2 16M4.5 9h16M3.5 15h16" />,
};

const textOf = (spec, color) => ({ display: 'block', fontSize: spec.fontSize, fontWeight: spec.weight, lineHeight: spec.lineHeight, color });

function Diamond({ r, style, selected }) {
  const pts = (d) => `${r},${r - d} ${r + d},${r} ${r},${r + d} ${r - d},${r}`;
  return (
    <svg aria-hidden width={r * 2} height={r * 2} style={{ position: 'absolute', inset: 0, overflow: 'visible' }} strokeLinejoin="round">
      <polygon points={pts(r - 2)} fill="none" stroke={selected ? style.color : style.ring} strokeWidth={selected ? 2.5 : 2} />
      <polygon points={pts(r - 10)} fill={style.fill} stroke={style.fill} strokeWidth={6} />
    </svg>
  );
}

function Caption({ caption, label, fact, style }) {
  const spec = LEVELS[caption.level || 'row'];
  const { pre, preStyle, links = [] } = caption;
  return (
    <span className="mb-kn-text" style={{ position: 'absolute', left: caption.x, top: caption.y, width: caption.w, overflowWrap: 'anywhere' }}>
      {pre && (
        <span style={{ display: 'table', maxWidth: '100%', boxSizing: 'border-box', marginBottom: PRE.gap, fontSize: PRE[preStyle].fontSize, fontWeight: PRE[preStyle].weight, lineHeight: PRE[preStyle].lineHeight,
          ...(preStyle === 'condition' ? { padding: `${PRE.condition.padY}px ${PRE.condition.padX}px`, borderRadius: 12, color: style.color, background: style.condition } : { color: style.factColor }) }}>{pre}</span>
      )}
      <span style={textOf(spec.label, style.color)}>{label}</span>
      {fact && <span style={{ ...textOf(spec.fact, style.factColor), marginTop: TEXT.gap }}>{fact}</span>}
      {links.map(line => <span key={line} style={{ ...textOf(linkSpec(spec), style.color), marginTop: TEXT.gap }}>{line}</span>)}
    </span>
  );
}

function NetworkNode({ data, selected, isConnectable }) {
  const { label, fact, hub, kind, disc, caption, style, width, height } = data;
  const { r } = disc;
  const diamond = kind === 'ask';
  const ringed = selected ? style.color : style.ring;
  return (
    <div role="button" aria-pressed={!!selected} aria-label={[caption?.pre, kindName(kind), label, fact, ...(caption?.links || [])].filter(Boolean).join('. ')}
      className={`mb-viz-node mb-kn-node${data.dimmed ? ' mb-viz-node--dim' : ''}`}
      style={{ position: 'relative', width, height, minHeight: height, cursor: 'pointer', userSelect: 'none', fontFamily: 'Inter,sans-serif',
        transformOrigin: `${disc.x}px ${disc.y}px`, '--kn-i': data.order }}>
      <span className="mb-kn-disc" style={{
        position: 'absolute', left: disc.x - r, top: disc.y - r, width: r * 2, height: r * 2, borderRadius: '50%', boxSizing: 'border-box',
        border: diamond || disc.dot ? 'none' : `${selected ? 2 : 1.5}px solid ${ringed}`, padding: diamond || disc.dot ? 0 : (hub ? HUB.ring : DISC.ring) - 2, display: 'flex',
        boxShadow: disc.dot && selected ? `0 0 0 2px ${style.color}` : undefined,
      }}>
        <AnchorHandles connectable={isConnectable} />
        {diamond && <Diamond r={r} style={style} selected={selected} />}
        <span style={{ flex: 1, position: 'relative', borderRadius: '50%', background: diamond ? 'none' : style.fill, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: hub ? 'var(--mb-viz-node-shadow)' : undefined }}>
          {hub ? (
            <span style={{ width: hub.w, textAlign: 'center', overflowWrap: 'anywhere' }}>
              <span style={textOf(HUB.label, '#fff')}>{label}</span>
              {fact && <span style={{ ...textOf(HUB.fact, '#fff'), marginTop: HUB.gap }}>{fact}</span>}
            </span>
          ) : disc.dot && !ICONS[kind] ? null : ICONS[kind] ? (
            <svg aria-hidden width={disc.dot ? r + 3 : r - 6} height={disc.dot ? r + 3 : r - 6} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONS[kind]}</svg>
          ) : <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />}
        </span>
      </span>
      {caption && <Caption caption={caption} label={label} fact={fact} style={style} />}
    </div>
  );
}

export default memo(NetworkNode);
