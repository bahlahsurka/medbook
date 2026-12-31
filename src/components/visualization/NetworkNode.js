// components/visualization/NetworkNode.js
//
// One point of a Knowledge Network: a disc coloured by what the fact is
// about, with its text to the right of it and no box around either. The main topic is
// the hub: a large disc with its text inside. Sizes come from the layout
// (knowledgeNetworkGraph.js); links attach to the disc (NetworkEdge.js).
import { memo } from 'react';
import { AnchorHandles } from './GraphNode';
import { HUB, TEXT, DISC, kindName } from './networkTheme';

const ICONS = {
  flag: <path d="M5 21V4M5 4.5c4-2.5 8 2.5 14 0v10c-6 2.5-10-2.5-14 0" />,
  star: <path d="M12 3.2l2.7 5.5 6 .9-4.35 4.25 1 6L12 17l-5.35 2.85 1-6L3.3 9.6l6-.9z" />,
  test: <path d="M9.5 3h5M10.5 3v6.5L5 19a1.5 1.5 0 0 0 1.3 2.2h11.4A1.5 1.5 0 0 0 19 19l-5.5-9.5V3M7.7 15h8.6" />,
  treat: <><rect x="2.5" y="7.75" width="19" height="8.5" rx="4.25" transform="rotate(-45 12 12)" /><path d="M9 9l6 6" /></>,
  risk: <path d="M12 3l7.5 2.7v5.6c0 4.5-3 8-7.5 9.7-4.5-1.7-7.5-5.2-7.5-9.7V5.7zM12 8.2v4.3M12 15.9v.1" />,
};

const textOf = (spec, color) => ({ display: 'block', fontSize: spec.fontSize, fontWeight: spec.weight, lineHeight: spec.lineHeight, color });

function NetworkNode({ data, selected, isConnectable }) {
  const { label, fact, hub, kind, disc, caption, style, width, height } = data;
  const { r } = disc;
  const ringed = selected ? style.color : style.ring;
  return (
    <div role="button" aria-pressed={!!selected} aria-label={[kindName(kind), label, fact].filter(Boolean).join('. ')}
      className={`mb-viz-node mb-kn-node${data.dimmed ? ' mb-viz-node--dim' : ''}`}
      style={{ position: 'relative', width, height, minHeight: height, cursor: 'pointer', userSelect: 'none', fontFamily: 'Inter,sans-serif',
        transformOrigin: `${disc.x}px ${disc.y}px`, '--kn-i': data.order }}>
      <span className="mb-kn-disc" style={{
        position: 'absolute', left: disc.x - r, top: disc.y - r, width: r * 2, height: r * 2, borderRadius: '50%', boxSizing: 'border-box',
        border: `${selected ? 2 : 1.5}px solid ${ringed}`, padding: (hub ? HUB.ring : DISC.ring) - 2, display: 'flex',
      }}>
        <AnchorHandles connectable={isConnectable} />
        <span style={{ flex: 1, borderRadius: '50%', background: style.fill, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: hub ? 'var(--mb-viz-node-shadow)' : undefined }}>
          {hub ? (
            <span style={{ width: hub.w, textAlign: 'center', overflowWrap: 'anywhere' }}>
              <span style={textOf(HUB.label, '#fff')}>{label}</span>
              {fact && <span style={{ ...textOf(HUB.fact, '#fff'), marginTop: HUB.gap }}>{fact}</span>}
            </span>
          ) : ICONS[kind] ? (
            <svg aria-hidden width={r - 6} height={r - 6} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONS[kind]}</svg>
          ) : <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />}
        </span>
      </span>
      {caption && (
        <span className="mb-kn-text" style={{ position: 'absolute', left: caption.x, top: caption.y, width: caption.w, overflowWrap: 'anywhere' }}>
          <span style={textOf(TEXT.label, style.color)}>{label}</span>
          {fact && <span style={{ ...textOf(TEXT.fact, style.factColor), marginTop: TEXT.gap }}>{fact}</span>}
        </span>
      )}
    </div>
  );
}

export default memo(NetworkNode);
