// components/visualization/VisualSummaryRenderer.js
//
// Visual Summary (no React Flow): what to remember, most important first,
// on one line that thins as importance falls. Critical facts come largest,
// then important ones, then the rest, keeping the model's order within each.
// The disc says what a fact is (red flag, number, pearl, key point) and every
// fact is shown whole.
import { useTheme, SPACE, FONT, TYPE, fs } from '../../lib/theme';
import { DISC, kindColor, kindName, kindOf } from './networkTheme';
import { ICONS } from './NetworkNode';
import ContentDiagramFrame from './ContentDiagramFrame';

const KIND = { red_flag: 'flag', number: 'number', pearl: 'star' };
/** A key point about a test or a treatment says so, as in the other diagrams. */
function kindFor(h) {
  const kind = KIND[h.category] || kindOf('', h.headline);
  return kind === 'idea' ? 'key' : kind;
}
const RAIL = 56; // the column the line and discs stand in

// thick: the line at the top and bottom of the group.
const GROUPS = [
  { key: 'critical', title: 'Critical', r: 28, headline: TYPE.lg, detail: TYPE.md, gap: 28, thick: [9, 6] },
  { key: 'high', title: 'Important', r: 23, headline: TYPE.md, detail: fs(15), gap: 22, thick: [6, 3.5] },
  { key: 'standard', title: 'Also worth knowing', r: 17, headline: fs(15), detail: TYPE.sm, gap: 16, thick: [3.5, 1.5] },
];

function Mark({ kind, r, color, page }) {
  return (
    <span aria-hidden style={{ position: 'relative', boxSizing: 'border-box', width: r * 2, height: r * 2, borderRadius: '50%', border: `1.5px solid ${color}73`, padding: DISC.ring - 2, display: 'flex', background: page }}>
      <span style={{ flex: 1, borderRadius: '50%', background: color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {ICONS[kind]
          ? <svg width={r - 6} height={r - 6} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONS[kind]}</svg>
          : <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />}
      </span>
    </span>
  );
}

/** @param {{diagram:{topic,highlights}}} props — a validated Visual Summary diagram. */
export default function VisualSummaryRenderer({ diagram }) {
  const { t, isDark } = useTheme();
  const page = isDark ? t.bg : t.surface2;
  const line = isDark ? '#3b4d78' : '#a9b8d9';
  const levelOf = (h) => (h.importance === 'critical' || h.importance === 'high' ? h.importance : 'standard');
  const groups = GROUPS.map(g => ({ ...g, items: (diagram?.highlights || []).filter(h => levelOf(h) === g.key) })).filter(g => g.items.length);
  const last = groups.length - 1;

  return (
    <ContentDiagramFrame title={diagram?.topic || 'Visual summary'}>
      <div style={{ maxWidth: 760, padding: `${SPACE.sm}px 20px ${SPACE.xl}px 14px`, fontFamily: 'Inter,sans-serif' }}>
        {groups.map((g, gi) => (
          <section key={g.key}>
            <h4 style={{ position: 'relative', margin: 0, padding: `${gi ? 26 : 4}px 0 12px ${RAIL + 14}px`, fontSize: TYPE.sm, fontWeight: FONT.weight.medium, color: t.text2, lineHeight: 1.4 }}>
              {gi > 0 && <span aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, left: RAIL / 2 - 4.5, width: 9, background: line, clipPath: `inset(0 ${(9 - g.thick[0]) / 2}px)` }} />}
              {g.title}
            </h4>
            {g.items.map((h, i) => {
              const kind = kindFor(h), end = gi === last && i === g.items.length - 1;
              const at = (k) => g.thick[0] + (g.thick[1] - g.thick[0]) * (k / g.items.length);
              const [top, bottom] = [at(i), at(i + 1)].map(w => (w / 9) * 50);
              return (
                <div key={h.id} className="mb-vs-item" style={{ position: 'relative', display: 'flex', gap: 14, paddingBottom: end ? 0 : g.gap }}>
                  {!end && (
                    <span aria-hidden style={{ position: 'absolute', top: g.r, bottom: 0, left: RAIL / 2 - 4.5, width: 9, background: line,
                      clipPath: `polygon(${50 - top}% 0, ${50 + top}% 0, ${50 + bottom}% 100%, ${50 - bottom}% 100%)` }} />
                  )}
                  <span style={{ width: RAIL, flexShrink: 0, display: 'flex', justifyContent: 'center', alignItems: 'flex-start' }}>
                    <Mark kind={kind} r={g.r} color={kindColor(kind, isDark)} page={page} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0, paddingTop: g.r > 25 ? 0 : g.r - 14, overflowWrap: 'anywhere' }}>
                    {g.key === 'critical' && <div style={{ fontSize: TYPE.xs, fontWeight: FONT.weight.medium, color: t.text2, lineHeight: 1.4 }}>{kindName(kind)}</div>}
                    <div style={{ fontSize: g.headline, fontWeight: FONT.weight.semibold, color: t.text, lineHeight: 1.3, fontVariantNumeric: kind === 'number' ? 'tabular-nums' : undefined }}>{h.headline}</div>
                    {h.detail && <div style={{ fontSize: g.detail, color: t.text2, lineHeight: 1.55, marginTop: 4 }}>{h.detail}</div>}
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </ContentDiagramFrame>
  );
}
