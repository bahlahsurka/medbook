// services/ai/noteCompression.js
//
// Turns an entry's stored notes into the compact text sent to the AI, without
// losing meaning:
//   - headings ({{lg}}/{{xl}} lines, or "# " lines) become "## " lines;
//   - bullets ("• ", "- ", "* ") become "- ", keeping their indentation;
//   - **bold** stays **bold**;
//   - highlights (stored separately as {start, end} offsets into the notes)
//     become inline ==…== around the highlighted words — the prompt tells the
//     model these are the student's own high-yield points;
//   - italic/underline/size markers, image URLs/tags and extra whitespace are
//     removed; the highlight offset data itself is never sent.
//
// Only what the AI SEES changes. The stored notes, their content hash and the
// fidelity checks all keep using the original text.

const OPEN = '';  // private-use placeholders for highlight edges while
const CLOSE = ''; // the other markup is rewritten; become "==" at the end

const RICH_TOKEN_RE = /\*\*|\{\{\/?(?:i|u|sm|lg|xl)\}\}/g;
const STYLE_TOKEN_RE = /\{\{\/?(?:i|u|sm|lg|xl)\}\}/g;
const SIZE_TOKEN_RE = /\{\{\/?(?:sm|lg|xl)\}\}/g;
const IMAGE_RE = new RegExp([
  /!\[[^\]]*\]\([^)]*\)/.source,                                         // markdown image
  /<img\b[^>]*>/.source,                                                  // html image
  /data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+/.source,                  // inline image data
  /https?:\/\/\S+?\.(?:png|jpe?g|gif|webp|svg|bmp|heic|avif)(?:\?\S*)?(?=$|[\s)\]>"'])/.source,
  /https?:\/\/\S*\/storage\/v1\/object\/\S+/.source,                      // Supabase storage file
].join('|'), 'gi');

export const HIGHLIGHT_INSTRUCTION =
  'Text wrapped in ==…== is what the student highlighted as their own high-yield points: give those points priority. ' +
  'The == marks are not part of the text; never copy them into your answer.';

/** Highlight ranges, validated, clamped, split per line and trimmed to the words. */
function highlightRanges(text, highlights) {
  if (!Array.isArray(highlights) || !highlights.length) return [];
  // Offsets must never land inside a formatting token like "{{lg}}".
  const tokens = [];
  RICH_TOKEN_RE.lastIndex = 0;
  for (let m; (m = RICH_TOKEN_RE.exec(text));) tokens.push([m.index, m.index + m[0].length]);
  const outOfToken = (pos, isStart) => {
    for (const [a, b] of tokens) if (pos > a && pos < b) return isStart ? b : a;
    return pos;
  };

  const ranges = [];
  for (const h of highlights.slice(0, 500)) {
    let start = Number(h?.start), end = Number(h?.end);
    if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
    start = Math.max(0, Math.min(start, text.length));
    end = Math.max(0, Math.min(end, text.length));
    start = outOfToken(start, true); end = outOfToken(end, false);
    if (end <= start) continue;
    // One range per line, so "==" never spans a line break or swallows a
    // bullet/heading prefix.
    let lineStart = start;
    while (lineStart < end) {
      const nl = text.indexOf('\n', lineStart);
      const lineEnd = nl === -1 || nl >= end ? end : nl;
      let a = lineStart, b = lineEnd;
      while (a < b && /[ \t•]/.test(text[a])) a++;
      // At the start of a line, step over a "- " / "* " bullet marker too.
      const onlyIndentBefore = /^[ \t•]*$/.test(text.slice(text.lastIndexOf('\n', a - 1) + 1, a));
      if (onlyIndentBefore && (text[a] === '-' || (text[a] === '*' && text[a + 1] !== '*')) && /[ \t]/.test(text[a + 1] || '')) {
        a += 2;
        while (a < b && /[ \t]/.test(text[a])) a++;
      }
      while (b > a && /[\s([]/.test(text[b - 1])) b--;
      // Whole words only: a highlight that starts or ends mid-word grows to
      // the word's edge ("in|fants" → "infants").
      const isWord = (c) => !!c && /[\p{L}\p{N}]/u.test(c);
      const lineHead = text.lastIndexOf('\n', lineStart - 1) + 1;
      const lineTail = nl === -1 ? text.length : nl;
      while (a > lineHead && isWord(text[a - 1]) && isWord(text[a])) a--;
      while (b < lineTail && isWord(text[b - 1]) && isWord(text[b])) b++;
      // Keep "**" pairs inside the marks instead of crossing them:
      // "==**bold**==", not "**==bold**==".
      if (text.slice(a - 2, a) === '**' && text[a - 3] !== '*') a -= 2;
      if (text.slice(b, b + 2) === '**' && text[b + 2] !== '*' && /\*\*/.test(text.slice(a, b))) b += 2;
      if (b > a) ranges.push([a, b]);
      lineStart = lineEnd + 1;
    }
  }
  ranges.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

function insertHighlightMarks(text, ranges) {
  if (!ranges.length) return text;
  let out = '';
  let pos = 0;
  for (const [a, b] of ranges) {
    out += text.slice(pos, a) + OPEN + text.slice(a, b) + CLOSE;
    pos = b;
  }
  return out + text.slice(pos);
}

function compressLine(line) {
  const plain = line.replace(/[]/g, '');
  // Heading: a whole line in a large/extra-large size marker (what a pasted
  // heading becomes), optionally bold too, or a markdown "# " line.
  const isSizedHeading = /^\s*(?:\*\*)?\{\{(lg|xl)\}\}[\s\S]*\{\{\/(lg|xl)\}\}(?:\*\*)?\s*$/.test(plain);
  const md = /^\s{0,3}#{1,6}\s+/.exec(line.replace(/^[]+/, ''));
  if (isSizedHeading || md) {
    let body = md ? line.replace(/^([]*)\s{0,3}#{1,6}\s+/, '$1') : line;
    body = body.replace(SIZE_TOKEN_RE, '').replace(STYLE_TOKEN_RE, '');
    // Bold wrapping the whole heading adds nothing to "##".
    const unwrapped = /^([]*)\*\*([\s\S]*)\*\*([]*)$/.exec(body.trim());
    if (unwrapped && !unwrapped[2].includes('**')) body = unwrapped[1] + unwrapped[2] + unwrapped[3];
    body = body.replace(/[ \t]+/g, ' ').trim();
    return body.replace(/[]/g, '') ? `## ${body}` : '';
  }

  const bullet = /^([ \t]*)([•\-*])[ \t]+(.*)$/.exec(line);
  if (bullet && !(bullet[2] === '*' && bullet[3].startsWith('*'))) {
    const depth = Math.floor(bullet[1].replace(/\t/g, '  ').length / 2);
    const body = bullet[3].replace(STYLE_TOKEN_RE, '').replace(/[ \t]+/g, ' ').trim();
    return body ? `${'  '.repeat(depth)}- ${body}` : '';
  }

  return line.replace(STYLE_TOKEN_RE, '').replace(/[ \t]+/g, ' ').trim();
}

/**
 * Compact AI-ready version of `notes`. `highlights` are the entry's stored
 * {start, end} ranges (offsets into `notes` exactly as stored).
 */
export function compressNotesForAI(notes, highlights) {
  const raw = String(notes || '').replace(/\r\n?/g, '\n');
  let text = insertHighlightMarks(raw, highlightRanges(raw, highlights));
  text = text.replace(IMAGE_RE, '');

  text = text.split('\n').map(compressLine).join('\n');

  text = text
    .replace(/\*\*\s*\*\*/g, '')                              // empty bold
    .replace(/([\s]*)/g, '$1')       // empty highlight
    .replace(/={2,}/g, '=')                                    // keep "==" unambiguous
    .replace(//g, '==').replace(//g, '==')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

/** Adds the "==…== are high-yield points" line to a prompt when it has any. */
export function withHighlightInstruction(prompt, compressedNotes) {
  return /==[^=\n]+==/.test(compressedNotes) ? `${HIGHLIGHT_INSTRUCTION}\n\n${prompt}` : prompt;
}

/** Removes "==" highlight marks a model echoed back into its JSON output. */
export function stripHighlightMarks(rawText) {
  return String(rawText || '').replace(/==/g, '');
}
