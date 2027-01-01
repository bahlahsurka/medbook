// Rich-paste + bullet-list authoring helpers for the Review Notes editor —
// a contentEditable surface, NOT a plain <textarea>. The storage format
// hasn't changed: `notes` is still a plain string, with the SAME lightweight
// marker syntax a rich paste has always produced — **bold**, {{i}}…{{/i}}
// for italic, {{u}}…{{/u}} for underline, {{sm}}/{{lg}}/{{xl}}…{{/…}} for
// relative size — nothing about the DB column, search, or highlight-offset
// math changed. What changed is
// the EDIT surface itself: it used to be a <textarea> that showed those
// markers as literal "**"/"{{lg}}" characters while editing (a plain
// <textarea> can't render inline formatting at all); it's now a real
// contentEditable div that shows actual bold/italic/resized text WHILE
// YOU TYPE OR PASTE, via the exact same RenderedNotes/RichRuns.js
// rendering the read-only view already uses (through markedTextToHtml, in
// lib/highlights.js) — so there's no more "looks right only after you
// leave edit mode" gap.
//
// Because the DOM now shows rendered (marker-stripped) content instead of
// the raw marker-string, every function in this file that used to read
// `ta.value`/`ta.selectionStart` against that raw string now instead:
//   - serializes the live DOM back into the raw marker-string on demand
//     (inlineTextWithMarks, walking real <strong>/<em>/sized <span>
//     elements the SAME way RenderedNotes produces them — not a second,
//     separate "how do markers work" implementation); and
//   - maps between a raw-string offset and a DOM (node, offset) position
//     in both directions (locateInMarkedText / domPositionAt) wherever it
//     needs to inspect or move the actual caret/selection.
// useHighlight.js's edit-mode highlight capture uses the same two
// functions, for the same reason DetailView.js's view-mode capture needed
// fixing earlier: a selection made in rendered, marker-stripped DOM has to
// be translated back into raw-string coordinates before it's stored,
// or it silently lands on the wrong text once replayed.
//
// handleRichPaste reads the clipboard's HTML flavour (or, lacking that —
// a native chat app rather than a browser tab — markdown syntax directly
// in its plain-text flavour) and reconstructs that marker-string exactly
// as before, then converts it to real HTML (richMarkersToHtml) and inserts
// THAT at the caret via execCommand('insertHTML', …), instead of inserting
// the marker-string as literal text the way the old textarea version did.
//
// The rest of this file is the bullet AUTHORING side: continuing a bullet
// on Enter, indenting a sub-bullet with Tab, and a one-click way to turn
// line(s) into bullets without typing the marker by hand. Unrelated to
// pasting — these fire on user keystrokes/clicks, not clipboard content.
//
// Edits go through document.execCommand('insertText'/'insertHTML', …)
// rather than touching React state directly — the same technique GitHub's
// own markdown-toolbar uses for its list/bold/etc. buttons. It keeps the
// browser's native undo (Ctrl+Z) stack intact and fires a real 'input'
// event, so the editor's own onInput handler (which re-serializes the DOM
// into `notes` state — see AddEntry.js/DetailView.js) picks up the edit
// automatically; nothing here needs to know how that state gets used.
import { richMarkersToHtml } from './highlights';

const BULLET_RE = /^([ \t]*)([•\-*])(\s+)(.*)$/;
const INDENT = '  ';

function lineStartOf(text, pos) {
  return text.lastIndexOf('\n', pos - 1) + 1;
}
function lineEndOf(text, pos) {
  const nl = text.indexOf('\n', pos);
  return nl === -1 ? text.length : nl;
}
// execCommand operates on whatever the DOM selection currently is,
// regardless of which element that selection lives in — callers below
// always set it (via setSelectionRange, or it's simply wherever the
// keydown's own caret already was) immediately before calling this.
function insert(str) {
  return !!(document.execCommand && document.execCommand('insertText', false, str));
}
// Builds a Range over [start,end) — marker-string offsets, mapped to DOM
// positions via domPositionAt (see above) — and makes it the live DOM
// selection, so the execCommand call right after actually affects that
// span instead of wherever the selection happened to already be.
function setSelectionRange(root, start, end) {
  const sel = window.getSelection();
  if (!sel) return;
  const a = domPositionAt(root, start);
  const b = start === end ? a : domPositionAt(root, end);
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Keydown handler for the rich editor — wire to the contentEditable's
 * onKeyDown. Handles Enter on EVERY line (not just a bullet one): the
 * browser's own default contentEditable Enter behaviour wraps content in
 * new <div>/<p> elements, which this editor's "\n"-only line-break model
 * (matching the plain-text storage format exactly — the same model a
 * plain <textarea> already gave for free, which is why the old version of
 * this function only ever intervened on an already-recognised bullet line)
 * can't represent, so every Enter press is intercepted and turned into a
 * literal "\n" character — continuing a bullet's indent+marker first, if
 * the current line is one. Tab still only acts on an already-recognised
 * bullet line (indent/outdent); on any other line it's left alone
 * entirely, so Tab-to-move-focus keeps working everywhere else, same as
 * before.
 *
 * Operates on the marker-string serialization of root's current content
 * (inlineTextWithMarks) and maps raw-string positions back to DOM
 * positions via domPositionAt to build the Range execCommand needs —
 * never a second, separate "what's on this line" implementation.
 */
export function handleBulletKeyDown(e) {
  if (e.key !== 'Enter' && e.key !== 'Tab') return;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!range.collapsed) return; // only a collapsed caret
  const root = e.currentTarget;
  if (!root.contains(range.startContainer)) return;

  const text = inlineTextWithMarks(root);
  const pos = locateInMarkedText(root, range.startContainer, range.startOffset);
  if (pos == null) return;
  const lineStart = lineStartOf(text, pos);
  const lineEnd = lineEndOf(text, pos);
  const m = text.slice(lineStart, lineEnd).match(BULLET_RE);

  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (m) {
      const [, indent, marker, , content] = m;
      if (content.trim() === '' && pos === lineEnd) {
        // Second Enter on an empty bullet exits the list — drop the marker
        // (and its indent) and land on a plain blank line, rather than
        // piling up another empty bullet underneath it.
        setSelectionRange(root, lineStart, lineEnd);
        insert('\n');
      } else {
        insert(`\n${indent}${marker} `);
      }
    } else {
      insert('\n');
    }
    return;
  }

  if (e.key === 'Tab') {
    if (!m) return; // not a bullet line — leave Tab (focus-move) alone
    e.preventDefault();
    const [, indent] = m;
    if (e.shiftKey) {
      if (!indent.startsWith(INDENT)) return; // nothing to outdent
      setSelectionRange(root, lineStart, lineStart + INDENT.length);
      insert('');
    } else {
      setSelectionRange(root, lineStart, lineStart);
      insert(INDENT);
    }
  }
}

/**
 * Toolbar action, planned on the stored marker-string — toggle a "• " marker
 * on the current line, or on every line [selStart, selEnd) touches: if every
 * non-blank line there is already a bullet, the markers come off; otherwise
 * lines without one get "• ". Returns the new text, the individual edits
 * (each an insertion or removal of just the marker characters, in
 * DESCENDING position order so applying them one after another never
 * shifts a later one), and where the caret goes (the same place in the text
 * it was, moved along by the markers); or null when nothing changes.
 *
 * Only the markers are touched: a line's bold/italic markers and its
 * highlights stay exactly on their words. (The earlier version replaced the
 * whole block with its raw text through execCommand('insertText'), which
 * showed the **bold** markers as literal asterisks and let the browser pull
 * the whole line into whichever highlight it started in.) useHighlight's
 * toggleBullets() applies the plan: it shifts each highlight per edit and
 * re-renders the editor from the new text.
 */
export function planBulletToggle(text, selStart, selEnd) {
  const start = Math.min(selStart, selEnd), end = Math.max(selStart, selEnd);
  const blockStart = lineStartOf(text, start);
  const blockEnd = lineEndOf(text, Math.max(end - 1, start));
  const lines = text.slice(blockStart, blockEnd).split('\n');
  const contentLines = lines.filter(l => l.trim() !== '');
  if (contentLines.length === 0) return null;
  const allBulleted = contentLines.every(l => BULLET_RE.test(l));

  const edits = [];
  let at = blockStart;
  for (const line of lines) {
    if (line.trim() !== '') {
      const m = line.match(BULLET_RE);
      if (allBulleted) {
        edits.push({ at: at + m[1].length, remove: m[2].length + m[3].length, insert: '' });
      } else if (!m) {
        edits.push({ at, remove: 0, insert: '• ' });
      }
    }
    at += line.length + 1;
  }
  if (edits.length === 0) return null;
  edits.sort((x, y) => y.at - x.at);
  let next = text;
  let caret = end;
  for (const e of edits) {
    next = next.slice(0, e.at) + e.insert + next.slice(e.at + e.remove);
    if (caret >= e.at + e.remove) caret += e.insert.length - e.remove;
    else if (caret > e.at) caret = e.at;
  }
  return { text: next, edits, caret };
}

/** planBulletToggle() for the editor's current selection (or caret). */
export function planBulletToggleAtSelection(root) {
  if (!root) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) return null;
  const range = sel.getRangeAt(0);
  const text = inlineTextWithMarks(root);
  const a = locateInMarkedText(root, range.startContainer, range.startOffset);
  const b = locateInMarkedText(root, range.endContainer, range.endOffset);
  if (a == null || b == null) return null;
  return planBulletToggle(text, a, b);
}

// Inline text extraction that keeps formatting as plain-text markers
// instead of flattening it away: <strong>/<b> as **bold**, <em>/<i> as
// {{i}}…{{/i}}, <u>/<ins>/a text-decoration:underline style as {{u}}…{{/u}},
// and a relative font size (from a heading tag or an inline font-size
// style/attribute) as {{sm}}/{{lg}}/{{xl}}…{{/…}}. Colour is
// deliberately NOT captured — a colour authored for the source's light
// background can be unreadable against this app's dark mode (or vice
// versa), so notes always render in the current theme's text colour,
// same as everywhere else. Brackets (not markdown's `_italic_`) are used
// for italic/size so a plain underscore typed in a note (gene names,
// snake_case) is never mistaken for a marker. <ul>/<ol> are skipped here —
// callers that need nested-list handling (liOwnText) strip them beforehand
// and walk them separately via collectLines.
const BOLD_TAGS = /^(strong|b)$/i;
const ITALIC_TAGS = /^(em|i)$/i;
// <u>/<ins> are the HTML tags; text-decoration:underline catches a source
// that encodes it purely as a style instead (e.g. some Word/Docs exports,
// and a <span> written back by richMarkersToHtml itself for a `{{u}}`
// marker — see that function). Checked independently of BOLD_TAGS/
// ITALIC_TAGS below (its own `if`, not chained into their if/else-if)
// since an element can be both, e.g. <u style="font-weight:bold">, or more
// commonly two separately-nested tags — which recursion already handles
// correctly either way.
const UNDERLINE_TAGS = /^(u|ins)$/i;
function isUnderlined(el) {
  if (UNDERLINE_TAGS.test(el.tagName.toLowerCase())) return true;
  const td = el.style && el.style.textDecoration;
  return !!td && /underline/i.test(td);
}

// A size is only recorded as "small/large/extra-large" relative to normal
// body text — never the source's literal pixel value, which could be
// sized for a full-width webpage and look oversized or tiny in the notes
// panel. Headings fall back to their well-known default relative sizes
// (DOMParser's detached document never computes CSS, so h1..h6 carry no
// resolvable style of their own); <small>/<big> are checked the same way.
function fontSizeToPx(value) {
  if (!value) return null;
  const m = /^([\d.]+)(px|pt|em|rem|%)?$/.exec(String(value).trim());
  if (!m) return null;
  const num = parseFloat(m[1]);
  if (Number.isNaN(num)) return null;
  switch (m[2]) {
    case 'pt': return num * (96 / 72);
    case 'em': case 'rem': return num * 16;
    case '%': return num * 16 / 100;
    default: return num; // px, or a bare unitless number
  }
}
const HEADING_SIZE = { h1: 'xl', h2: 'xl', h3: 'lg', h5: 'sm', h6: 'sm', small: 'sm', big: 'lg' };
function detectSize(el) {
  const tag = el.tagName.toLowerCase();
  if (HEADING_SIZE[tag]) return HEADING_SIZE[tag];
  const px = fontSizeToPx(el.style && el.style.fontSize);
  if (px == null) return null;
  const ratio = px / 16;
  if (ratio >= 1.5) return 'xl';
  if (ratio >= 1.15) return 'lg';
  if (ratio <= 0.85) return 'sm';
  return null;
}

// Wraps `inner` (el's already-computed inner text) in whatever markers
// el's OWN tag/style call for — bold/italic/underline from its tag (or,
// for underline, its style), size from either
// its tag (a heading) or its inline style. Used both for an inline child
// (inlineTextWithMarks) and for a block-level element's own text
// (collectLines' BLOCK_TAGS branch) — a block tag's own formatting
// (e.g. a plain <h2>, with no nested <strong> inside it) would otherwise
// never be captured, since nothing else ever looks at that element itself.
//
// The text itself is never changed here, spaces and line breaks included: a
// bold run in the notes can span several lines, and squeezing its "\n"s into
// spaces joined those lines and slid every later highlight along. Messy
// whitespace in PASTED HTML is cleaned by the paste code (collectLines).
function wrapMarks(el, inner) {
  const tag = el.tagName.toLowerCase();
  // Google Docs wraps every copy in <b style="font-weight:normal">: not bold.
  const plainB = /^(normal|400)$/.test((el.style && el.style.fontWeight) || '');
  if (BOLD_TAGS.test(tag) && !plainB) {
    if (inner) inner = `**${inner}**`;
  } else if (ITALIC_TAGS.test(tag)) {
    if (inner) inner = `{{i}}${inner}{{/i}}`;
  }
  if (isUnderlined(el)) {
    if (inner) inner = `{{u}}${inner}{{/u}}`;
  }
  const size = detectSize(el);
  if (size) {
    if (inner) inner = `{{${size}}}${inner}{{/${size}}}`;
  }
  return inner;
}

// Returns this element's own marker opening length — e.g. 2 for a <strong>
// ("**"), 6 for a heading-sized <span> ("{{xl}}"), 8 for both combined
// ("{{xl}}**") — measured with a one-character sentinel, which always sits
// exactly after whatever prefix was added.
const MARKER_SENTINEL = '\u0001';
function openingMarkerLength(el) {
  const idx = wrapMarks(el, MARKER_SENTINEL).indexOf(MARKER_SENTINEL);
  return idx === -1 ? 0 : idx;
}

// The one walk that both inlineTextWithMarks (serialize) and
// locateInMarkedText (locate a DOM position within the serialized result)
// are built from — so there is exactly one place that knows how a marker
// string position corresponds to a DOM position, not two that could drift
// apart from each other. `targetNode`/`targetOffset` are a Range boundary
// (as in Range.startContainer/startOffset — targetOffset is a character
// offset when targetNode is a text node, a CHILD INDEX when it's an
// element, per Range semantics) to locate within this subtree; pass null
// to just serialize. Returns { text, foundAt } — foundAt is the marker-
// string offset of that boundary, or null if it wasn't found here (either
// not passed, or genuinely outside this subtree).
function walkAndLocate(node, targetNode, targetOffset) {
  let text = '';
  let foundAt = null;
  const children = Array.from(node.childNodes);
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (foundAt === null && targetNode === node && targetOffset === i) foundAt = text.length;

    if (child.nodeType === Node.TEXT_NODE) {
      if (foundAt === null && child === targetNode) {
        foundAt = text.length + Math.min(targetOffset, child.textContent.length);
      }
      text += child.textContent;
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = child.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') continue;
    // Despite this editor explicitly inserting "\n" itself for Enter (see
    // handleBulletKeyDown below) and calling preventDefault, real Chrome/
    // Safari normalize that into their OWN idea of a line break instead of
    // keeping a literal "\n" text character: each new line becomes its own
    // <div> (confirmed empirically — a jsdom-mocked execCommand doesn't
    // reproduce this, so this was only caught by testing against a real
    // browser), with a wholly empty line rendered as <div><br></div> (a
    // bare <br> is the only way to make an empty block visible/selectable
    // at all). So a <div>/<p> here is treated as implying a "\n" before its
    // own content — except for the FIRST child overall (nothing precedes
    // it to separate from). The <br> INSIDE such a div is then skipped
    // entirely when it's that div's one and only child: it's pure
    // rendering filler for the empty line the div's own leading "\n"
    // already accounts for, not a second, real line break — counting both
    // would turn one empty line into two. A <br> anywhere else (a genuine
    // embedded soft break, e.g. from Shift+Enter within one block, or a
    // bare <br> this editor never produces itself but a different native
    // mutation path might) still counts as its own "\n".
    if (tag === 'br') {
      const soleChildOfLine = children.length === 1 && node.nodeType === Node.ELEMENT_NODE &&
        /^(div|p)$/i.test(node.tagName);
      if (!soleChildOfLine) text += '\n';
      continue;
    }
    if ((tag === 'div' || tag === 'p') && i > 0) text += '\n';

    const inner = walkAndLocate(child, targetNode, targetOffset);
    const wrapped = wrapMarks(child, inner.text);
    if (foundAt === null && inner.foundAt !== null) {
      foundAt = text.length + openingMarkerLength(child) + inner.foundAt;
    }
    text += wrapped;
  }
  if (foundAt === null && targetNode === node && targetOffset === children.length) foundAt = text.length;
  return { text, foundAt };
}

export function inlineTextWithMarks(node) {
  return walkAndLocate(node, null, -1).text;
}

/**
 * Locates a Range boundary (container, offset — e.g. from
 * range.startContainer/range.startOffset) within the marker-string that
 * `root`'s current DOM content would serialize to, returning that marker-
 * string offset (or null if the boundary isn't inside root at all). Used
 * below (the editable keydown/paste handlers) and by useHighlight.js to
 * translate a live selection made in the EDITABLE, already-formatted DOM —
 * which has every marker already rendered away into real <strong>/<em>/
 * sized <span> elements, exactly like the read-only view — into the same
 * raw marker-string coordinates storage and every other render already
 * use. Unlike DetailView.js's rawOffsetAt (which reads a data-raw-start
 * annotation stamped once at render time, valid because that DOM is
 * read-only and never changes underneath it), this re-walks the DOM fresh
 * on every call: an editable surface's DOM mutates on every keystroke, so
 * a stamped annotation would go stale immediately — recomputing from
 * scratch is the only way to stay correct, and notes are short enough
 * that this is cheap.
 */
export function locateInMarkedText(root, targetNode, targetOffset) {
  return walkAndLocate(root, targetNode, targetOffset).foundAt;
}

// The inverse of locateInMarkedText — given a marker-string offset, finds
// the (node, offset) DOM position it corresponds to in root's current
// content. Used for bullet indent/outdent (line starts/ends), by
// useHighlight.js to restore the caret after it rebuilds root's DOM (after a
// highlight change or the Bullets button), and to place a selection before
// execCommand. A position inside a formatted run (a <strong>, <em>, sized
// <span> or highlight <mark>, possibly nested) lands on the exact character
// inside it: the run's opening marker ("**", "{{i}}"…) is skipped and the
// walk continues into the run's own content; a position on the markers
// themselves snaps to the nearest edge of the run's text.
export function domPositionAt(root, targetOffset) {
  let acc = 0;
  // Returns a position, or null if `target` isn't within this particular
  // subtree — by which point `acc` has already been advanced by this whole
  // subtree's length, so the caller's own loop accounting stays correct
  // either way. See walkAndLocate above for why div/p and the sole-child
  // <br> case need this handling: real Chrome/Safari wrap each new line in
  // its own <div> instead of using a literal "\n" character.
  function walk(node, target) {
    const children = Array.from(node.childNodes);
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.nodeType === Node.TEXT_NODE) {
        const len = child.textContent.length;
        if (acc + len >= target) return { node: child, offset: Math.max(0, target - acc) };
        acc += len;
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') continue;
      if (tag === 'br') {
        const soleChildOfLine = children.length === 1 && node.nodeType === Node.ELEMENT_NODE &&
          /^(div|p)$/i.test(node.tagName);
        if (soleChildOfLine) continue; // pure rendering filler — see walkAndLocate
        if (acc + 1 >= target) return { node, offset: i + 1 };
        acc += 1;
        continue;
      }
      if (tag === 'div' || tag === 'p') {
        if (i > 0) acc += 1; // the implicit "\n" this line boundary represents
        const found = walk(child, target);
        if (found) return found;
        continue;
      }
      const inner = inlineTextWithMarks(child);
      const wrapped = wrapMarks(child, inner);
      // Exactly at this run's end (the common case right after applying a
      // highlight that ends here) points AFTER the element, in the parent —
      // not inside it.
      if (acc + wrapped.length === target) return { node, offset: i + 1 };
      if (acc + wrapped.length > target) {
        // Inside this run: skip its opening marker and continue into its own
        // content, clamped to the content (a position on a marker itself
        // snaps to the nearest edge of the run's text).
        const open = openingMarkerLength(child);
        const contentStart = acc + open;
        const innerTarget = Math.min(Math.max(target, contentStart), contentStart + inner.length);
        acc = contentStart;
        const found = walk(child, innerTarget);
        return found || { node: child, offset: child.childNodes.length };
      }
      acc += wrapped.length;
    }
    return null;
  }
  return walk(root, targetOffset) || { node: root, offset: root.childNodes.length };
}

// A <li>'s "own" text — everything inside it EXCEPT a nested <ul>/<ol>
// (those get walked separately as their own indented lines below), with
// formatting preserved (inlineTextWithMarks) and everything else (spans, a
// Google-Docs-style wrapper <p> — Docs nests a <p> inside every <li>)
// flattened to plain text.
function liOwnText(li) {
  const clone = li.cloneNode(true);
  clone.querySelectorAll('ul, ol').forEach(n => n.remove());
  return wrapMarks(clone, inlineTextWithMarks(clone)).replace(/\s+/g, ' ').trim();
}

const BLOCK_TAGS = /^(p|div|h[1-6]|blockquote|section|article|li)$/;

// A blank line between paragraph-level blocks, so pasted prose still reads
// in paragraphs instead of every block running together — but never a
// leading blank, and never two in a row (a wrapper div around a single
// paragraph would otherwise double up).
function pushParagraphBreak(lines) {
  if (lines.length > 0 && lines[lines.length - 1] !== '') lines.push('');
}

// Everything that starts a new line of its own in a web page. Anything else
// (span, a, b, em, sup…) is part of the sentence around it.
const LINE_TAGS = 'p,div,h1,h2,h3,h4,h5,h6,blockquote,section,article,li,ul,ol,table,tr,td,th,dl,dt,dd,pre,header,footer,main,figure,figcaption,br,hr';
const LINE_TAG_SET = new Set(LINE_TAGS.split(','));

// Walk a parsed clipboard fragment, emitting one plain-text line per list
// item (bulleted, indented by nesting depth) and per paragraph/block —
// mirrors how the source actually reads, not a soup of inline tags. Text and
// inline tags sitting side by side are ONE line: copying part of a paragraph
// gives a row of bare <span>s and <a>s with no <p> around them, and a line
// per tag broke the sentence at every link.
function collectLines(node, depth, lines) {
  let run = ''; // the sentence being gathered from side-by-side inline pieces
  const endRun = () => {
    const t = run.replace(/\s+/g, ' ').trim();
    run = '';
    if (t) lines.push(t);
    return !!t;
  };
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      run += child.textContent;
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = child.tagName.toLowerCase();

    if (!LINE_TAG_SET.has(tag) && !child.querySelector(LINE_TAGS)) {
      // A copied <span> carries the source page's own font size; that is the
      // page's normal text, not a heading, so it isn't recorded as a size.
      const piece = child.cloneNode(true);
      piece.style.fontSize = '';
      run += wrapMarks(piece, inlineTextWithMarks(piece));
      continue;
    }

    // An empty box (a page's invisible pop-up anchor in front of a linked
    // term) shows nothing, so it must not cut the sentence it sits in.
    if (tag !== 'br' && tag !== 'hr' && !child.textContent.trim() && !child.querySelector('br,hr')) {
      run += child.textContent;
      continue;
    }

    const hadText = endRun();
    if (tag === 'br') {
      if (!hadText) pushParagraphBreak(lines); // two in a row = a blank line
    } else if (tag === 'li') {
      const text = liOwnText(child);
      if (text) lines.push(`${INDENT.repeat(depth)}• ${text}`);
      Array.from(child.children)
        .filter(c => /^(ul|ol)$/i.test(c.tagName))
        .forEach(list => collectLines(list, depth + 1, lines));
    } else if (tag === 'ul' || tag === 'ol') {
      // Only a genuinely top-level list (depth 0) gets paragraph spacing
      // before it — a NESTED sub-list (reached via the `li` branch above,
      // which recurses with depth + 1) stays tight under its parent bullet.
      if (depth === 0) pushParagraphBreak(lines);
      collectLines(child, depth, lines);
    } else if (BLOCK_TAGS.test(tag)) {
      if (child.querySelector('li')) {
        collectLines(child, depth, lines); // a wrapper div/p around a list
      } else {
        const t = wrapMarks(child, inlineTextWithMarks(child)).replace(/\s+/g, ' ').trim();
        if (t) { pushParagraphBreak(lines); lines.push(t); }
      }
    } else {
      collectLines(child, depth, lines); // a wrapper around blocks (span, table…)
    }
  }
  endRun();
}

// --- Sentences cut by stray line breaks ------------------------------------
// Some apps copy a line break in front of every linked term, so a sentence
// arrives as "...anti-inflammatory drug (\nNSAID), such as\nindomethacin".
// A line can't end on an open bracket or a word like "of", so that proves the
// block is a broken sentence; only then are its other unfinished lines joined
// too. Blank lines, bullets, numbered items and headings are never touched,
// and neither is a plain list of short lines.
const bare = (l) => l.replace(/\*\*|\{\{[^}]*\}\}/g, '').trim();
const OWN_LINE = /^\s*(?:\{\{(?:xl|lg|sm)\}\}|#{1,6} |[-*•–] |\d+[.)] )/;
const CUT_OFF = /(?:[([]|\S\s+(?:a|an|the|of|as|or|and|with|without|to|in|on|by|for|from|after|before|between|than|is|are|was|were|has|have|that|which|who|such|can|may|should|be))$/;
const SENTENCE_END = /[.!?:;]["'”’)\]]*$/;

export function joinBrokenSentences(text) {
  const lines = text.split('\n');
  const canJoin = (i) => !!bare(lines[i - 1]) && !!bare(lines[i]) && !OWN_LINE.test(lines[i - 1]) && !OWN_LINE.test(lines[i]);
  const cutAt = (i) => canJoin(i) && (CUT_OFF.test(bare(lines[i - 1])) || /^[),.;\]]/.test(bare(lines[i])));
  const out = [lines[0]];
  let broken = false; // does the block around line i hold a proven cut?
  for (let i = 1; i < lines.length; i++) {
    if (i === 1 || !bare(lines[i - 1])) {
      broken = false;
      for (let j = i; j < lines.length && bare(lines[j]); j++) if (cutAt(j)) { broken = true; break; }
    }
    const prev = bare(lines[i - 1]);
    const join = cutAt(i) || (broken && canJoin(i) && !SENTENCE_END.test(prev) && prev.split(/\s+/).length >= 5);
    if (!join) { out.push(lines[i]); continue; }
    const before = out[out.length - 1].trimEnd();
    const after = lines[i].trimStart();
    const gap = /[([]$/.test(bare(before)) || /^[),.;\]]/.test(bare(after)) ? '' : ' ';
    out[out.length - 1] = before + gap + after;
  }
  return out.join('\n');
}

// --- Plain-text markdown fallback ----------------------------------------
// Some sources put ONLY their raw markdown source on the clipboard, with no
// "text/html" flavour at all — notably native chat apps (the iOS/iPadOS
// Claude app, among others) rather than a browser tab. Without this
// fallback, collectLines above never runs (nothing to parse as HTML) and
// the markdown's own "# "/"## "/"- " syntax pastes in completely
// literally; **bold** happens to "work" only by coincidence, since it's
// already our own marker syntax. This recognizes that same markdown
// syntax directly in the plain-text clipboard flavour and converts it to
// the exact same **/{{…}}/• marker scheme the HTML path produces above, so
// both paths render identically afterward.
const MD_HEADING_SIZE = { 1: 'xl', 2: 'xl', 3: 'lg', 4: null, 5: 'sm', 6: 'sm' };

function mdInlineToMarks(text) {
  // __bold__ is CommonMark's other bold syntax — normalise it to **bold**,
  // our own native marker, so splitRich doesn't need to know about it.
  let t = text.replace(/__([^_]+)__/g, '**$1**');
  // Italic: a single * or _, not part of a **/__ pair. The "no space right
  // after the opening marker" rule (and, for *, "preceded by a non-* char
  // or line start") means a bare "3 * 4" or a **bold** pair is never
  // mistaken for emphasis. No lookbehind (older WebKit on a tablet may not
  // support it) — the preceding character is captured and put back instead.
  t = t.replace(/(^|[^*])\*([^\s*][^*]*?)\*(?!\*)/g, '$1{{i}}$2{{/i}}');
  // '_' counts as a word character for \b, so \b never sits between two
  // underscore-adjacent word chars — "snake_case"/"beta_2" are untouched.
  t = t.replace(/\b_([^\s_][^_]*?)_\b/g, '{{i}}$1{{/i}}');
  return t;
}

// Only engage this fallback for clipboard text that actually looks like
// markdown — an ordinary plain-text paste (a stray "-" or "*" in normal
// prose) must never be rewritten.
function looksLikeMarkdown(text) {
  return /(^|\n) {0,3}#{1,6} /.test(text) ||
    /\*\*[^*]+\*\*/.test(text) ||
    /(^|\n) *[-*•] /.test(text) ||
    /\b_[^\s_][^_]*_\b/.test(text);
}

function markdownPlainTextToMarked(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return lines.map(raw => {
    const heading = /^ {0,3}(#{1,6}) +(.*)$/.exec(raw);
    if (heading) {
      const size = MD_HEADING_SIZE[heading[1].length];
      const content = mdInlineToMarks(heading[2].trim());
      return size ? `{{${size}}}${content}{{/${size}}}` : content;
    }
    const bullet = /^( *)[-*•] +(.*)$/.exec(raw) || /^( *)\d+\. +(.*)$/.exec(raw);
    if (bullet) {
      const depth = Math.floor(bullet[1].length / 2);
      return `${INDENT.repeat(depth)}• ${mdInlineToMarks(bullet[2].trim())}`;
    }
    return mdInlineToMarks(raw);
  }).join('\n');
}

/**
 * Paste handler — wire to the contentEditable's onPaste. Reconstructs
 * bold/italic/relative size, paragraph spacing, and "• " bullets either
 * from the clipboard's real HTML structure, or — when a source (e.g. a
 * native chat app) carries no HTML flavour at all — from markdown syntax
 * recognized directly in its plain-text flavour. Never touches an
 * ordinary plain-text paste that is neither of those.
 *
 * Builds the SAME marker-string the old textarea version inserted as
 * literal text, but — since this editor shows real formatting, not raw
 * markers — converts it to real HTML (richMarkersToHtml, the exact same
 * conversion RenderedNotes' RichRuns.js and PDF export use) and inserts
 * that via execCommand('insertHTML', …) instead, so bold/headings/etc.
 * appear immediately, formatted, right where you pasted — not as literal
 * "**"/"{{lg}}" characters you'd otherwise only see once you left edit
 * mode. `textColor`, if given, matches it to the active theme (see
 * richMarkersToHtml) the same way the read-only view already does.
 */
export function handleRichPaste(e, textColor) {
  const html = e.clipboardData && e.clipboardData.getData('text/html');
  let block;

  if (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const lines = [];
    collectLines(doc.body, 0, lines);
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    if (lines.length === 0) {
      // No text in the HTML (e.g. only an <img>): never let the browser's
      // default paste drop the raw HTML/image into the editor. Insert the
      // plain-text flavour, if any, instead.
      e.preventDefault();
      const plain = e.clipboardData.getData('text/plain');
      if (plain && document.execCommand) document.execCommand('insertText', false, plain);
      return;
    }
    block = joinBrokenSentences(lines.join('\n'));
  } else {
    const plain = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!plain) return;
    const text = plain.replace(/\r\n?/g, '\n');
    const joined = joinBrokenSentences(text);
    if (!looksLikeMarkdown(plain)) {
      if (joined === text) return; // ordinary text: the browser's own paste is right
      e.preventDefault();
      document.execCommand && document.execCommand('insertText', false, joined);
      return;
    }
    block = markdownPlainTextToMarked(joined);
  }

  const root = e.currentTarget;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;

  const text = inlineTextWithMarks(root);
  const start = locateInMarkedText(root, range.startContainer, range.startOffset);
  const end = locateInMarkedText(root, range.endContainer, range.endOffset);
  if (start == null || end == null) return;
  // Keep the pasted content on its own line(s) instead of fusing into
  // whatever text sits right before/after the cursor — without this,
  // pasting mid-sentence runs the last line straight into the following
  // text ("• Yafter") instead of a new line ("• Y\nafter").
  if (start > 0 && text[start - 1] !== '\n') block = '\n' + block;
  if (end < text.length && text[end] !== '\n') block += '\n';

  e.preventDefault();
  document.execCommand && document.execCommand('insertHTML', false, richMarkersToHtml(block, textColor));
}

// "Paste as plain text" — the opt-in escape hatch from handleRichPaste's
// auto-formatting, for a source whose structure/markdown-like punctuation
// you don't want carried over (e.g. a PDF/slide export full of stray
// asterisks or odd line breaks). Takes only the clipboard's plain-text
// flavour and inserts it completely literally — no HTML-structure
// reconstruction, no markdown-marker detection, no bullet auto-conversion
// — so it lands exactly like the old plain-textarea editor's paste did,
// leaving the user to format/bullet it manually afterward if they want to.
export function handlePlainPaste(e) {
  const plain = e.clipboardData && e.clipboardData.getData('text/plain');
  e.preventDefault(); // plain paste never inserts anything but text (no images/HTML)
  if (!plain) return;
  document.execCommand && document.execCommand('insertText', false, plain);
}

// Strips the two things that make Supabase/PostgREST reject an otherwise-
// fine insert/update with "unsupported Unicode escape sequence": a literal
// NUL character (Postgres text columns reject it outright, in any
// encoding) and a lone/unpaired UTF-16 surrogate (common fallout from
// copy-pasting out of a PDF whose text layer was built with a broken
// font/ligature mapping — the pasted string ends up with half of a
// surrogate pair with no partner). Call this on any free-text field
// (title/notes) right before it's sent to Supabase, regardless of how it
// got into that field (typed, rich-pasted, plain-pasted) — this is the
// backstop, not a replacement for sanitizing at paste time.
// Each alternative is zero-width outside the single surrogate char itself
// (lookahead/lookbehind, never consumed), so adjacent lone surrogates are
// each matched independently — no cross-match consumption bugs from a
// naive "consume the neighbour too" approach.
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export function sanitizeForStorage(str) {
  if (!str) return str;
  return str.replace(/\u0000/g, '').replace(LONE_SURROGATE_RE, '');
}
