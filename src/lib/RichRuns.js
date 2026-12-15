// Renders text containing rich-paste markers (bold/italic/underline/size —
// see lib/bulletList.js and lib/highlights.js's splitRich) as real inline
// elements: <strong>/<em>/<u>/a resized <span>. The ONE implementation of this,
// shared by every place a note's text is displayed — DetailView.js (both
// its view-mode render and, via rawStart, its highlight-offset mapping),
// ReviewQueue.js, SystemReview.js, and EntryCard.js's list-preview snippet
// — so none of them can quietly drift from how the others render the exact
// same marker syntax.
//
// Bold and a lg/xl size bump up to the theme's full-contrast text colour
// (surrounding note text is often a dimmer theme colour) — on a small base
// font, bold/bigger text in that SAME dim colour barely reads as different
// at all; sm (fine print) stays the surrounding colour, since it's meant to
// read smaller, not louder.
//
// `highlights`, if given, renders highlight colour bands TOGETHER with
// marker formatting via buildFormattedParts — never by slicing `text` at
// highlight boundaries before calling this component (the bug that used to
// cause a highlight landing inside a **bold** run to either drop that run's
// own bold styling or "leak" it onto adjacent, unrelated text — see
// buildFormattedParts' own comment in lib/highlights.js for the mechanism).
// Every RenderedNotes caller passes the FULL note text plus its highlights
// array here, not a pre-sliced fragment. `isDark` resolves each highlight's
// colour the same way (resolveHL) — only meaningful alongside `highlights`.
//
// `rawStart` is this text's own offset into the full RAW stored string
// (markers included) — 0 for every current caller now that none of them
// pre-slice `text` any more, kept only so a future caller that genuinely
// does pass a fragment still gets correct data-raw-start values. Every run
// gets a data-raw-start attribute carrying its absolute raw offset; only
// DetailView.js's view-mode highlight capture (readSelection/rawOffsetAt)
// actually reads it back, to translate a selection made in the rendered,
// marker-stripped DOM into the same raw-string coordinates storage and
// every other render already use. Harmless, and free, for every other
// caller that never queries it.
import { Fragment } from 'react';
import { useTheme } from './theme';
import { splitRich, buildFormattedParts, resolveHL, RICH_SIZE_STYLE } from './highlights';

// buildFormattedParts correctly splits ONE highlighted phrase into separate
// runs wherever it crosses a bold/italic/size boundary (so the bold/italic
// styling itself never leaks or vanishes — see highlights.js). But each of
// those runs sharing the SAME highlight is still visually one continuous
// highlighted phrase, not several — rendering every run as its own <mark>
// (each carrying its own `padding: 0 2px`) put a visible gap at every such
// boundary, e.g. highlighting "**bold** word" rendered as two adjacent
// padded marks with a gap between them, reading as an extra inserted space.
// Grouping consecutive runs that share the same highlight (buildFormattedParts
// reuses the same highlight's own `color` object across every run it covers,
// so reference equality is exactly "same highlight") into one <mark> keeps
// the correct underlying run split while rendering it as the single
// contiguous mark it visually is.
function groupByHighlight(runs) {
  const groups = [];
  for (const r of runs) {
    const prev = groups[groups.length - 1];
    if (prev && r.hl && prev.hl === r.hl) prev.runs.push(r);
    else groups.push({ hl: r.hl, runs: [r] });
  }
  return groups;
}

export default function RichRuns({ text, rawStart = 0, highlights, isDark }) {
  const { t } = useTheme();
  const runs = (highlights && highlights.length)
    ? buildFormattedParts(text, highlights)
    : splitRich(text).map(r => ({ ...r, hl: null }));
  const groups = groupByHighlight(runs);
  return groups.map((g, gi) => {
    const children = g.runs.map((r, j) => {
      let el = r.t;
      if (r.bold) el = <strong style={{ color: t.text }}>{el}</strong>;
      if (r.italic) el = <em>{el}</em>;
      if (r.underline) el = <u>{el}</u>;
      if (r.size) {
        const strong = r.size === 'lg' || r.size === 'xl';
        el = <span style={{ ...RICH_SIZE_STYLE[r.size], color: strong ? t.text : undefined }}>{el}</span>;
      }
      return <span key={j} data-raw-start={rawStart + r.start}>{el}</span>;
    });
    if (!g.hl) return <Fragment key={gi}>{children}</Fragment>;
    const c = resolveHL(g.hl, isDark);
    return (
      // Light mode: the highlight is the background only and the words keep
      // the normal full-contrast text colour (the tinted brown/navy/green
      // read as faded next to plain text). Dark mode keeps its soft tinted
      // text, which is easier on the eyes there.
      <mark key={gi} style={{ background: c.bg, color: isDark ? c.text : t.text, borderRadius: 2, padding: '0 2px' }}>
        {children}
      </mark>
    );
  });
}
