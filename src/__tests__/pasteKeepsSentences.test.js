// Copying part of a paragraph from a web page gives bare <span>/<a>/<b> pieces
// with no <p> around them. Each piece used to land on its own line.
import { handleRichPaste, inlineTextWithMarks, joinBrokenSentences } from '../lib/bulletList';

function paste(html) {
  const div = document.createElement('div');
  document.body.appendChild(div);
  const range = document.createRange();
  range.setStart(div, 0);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
  document.execCommand = (cmd, ui, value) => { div.innerHTML = value; return true; };
  handleRichPaste({ clipboardData: { getData: (t) => (t === 'text/html' ? html : '') }, currentTarget: div, preventDefault() {} });
  div.remove();
  return inlineTextWithMarks(div);
}

test('a sentence made of links and spans stays one line', () => {
  expect(paste('<meta charset="utf-8"><span style="font-size:20px">It presents with</span><span> </span><a href="#">postmenopausal bleeding</a><span>, and an endometrial </span><a href="#">biopsy,</a> as well as <b>a scan</b>.'))
    .toBe('It presents with postmenopausal bleeding, and an endometrial biopsy, as well as **a scan**.');
  expect(paste('<span>One <a href="#">two</a> three</span>')).toBe('One two three');
});

test('real line breaks, paragraphs, lists and table cells still separate lines', () => {
  expect(paste('<span>one</span><br><span>two</span><br><br>three<br>')).toBe('one\ntwo\n\nthree');
  expect(paste('Intro <i>text</i><p>para</p><ul><li>a <b>b</b></li></ul>')).toBe('Intro {{i}}text{{/i}}\n\npara\n\n• a **b**');
  expect(paste('<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>')).toBe('a\nb');
});

test('the Google Docs wrapper does not turn a paste bold', () => {
  expect(paste('<b style="font-weight:normal" id="docs-internal-guid-1"><span>plain </span><span>text</span></b>')).toBe('plain text');
  expect(paste('<b style="font-weight:normal"><p>one</p><p>two</p></b>')).toBe('one\n\ntwo');
});

const WHOLE = 'Administration of a **single dose** of a **rectal nonsteroidal anti-inflammatory drug** (NSAID), such as indomethacin, immediately before or after ERCP has been shown to significantly **reduce the incidence and severity** of post-ERCP pancreatitis.';

test('an invisible empty box in front of a linked term does not cut the sentence', () => {
  const link = (w) => `<div class="tip"></div><a href="#">${w}</a>`;
  expect(paste(`<span>Administration of a </span><b>single dose</b><span> of a </span><b>rectal nonsteroidal anti-inflammatory drug</b><span> (</span>${link('NSAID')}<span>), such as </span>${link('indomethacin')}<span>, immediately before or after </span>${link('ERCP')}<span> has been shown to significantly </span><b>reduce the incidence and severity</b><span> of </span>${link('post-ERCP pancreatitis')}<span>.</span>`))
    .toBe(WHOLE);
});

test('a line break copied in front of every linked term is joined back', () => {
  const br = (w) => `<br><a href="#">${w}</a>`;
  expect(paste(`<span>Administration of a </span><b>single dose</b><span> of a </span><b>rectal nonsteroidal anti-inflammatory drug</b><span> (</span>${br('NSAID')}<span>), such as </span>${br('indomethacin')}<span>, immediately before or after </span>${br('ERCP')}<span> has been shown to significantly </span><b>reduce the incidence and severity</b><span> of </span>${br('post-ERCP pancreatitis')}<span>.</span>`))
    .toBe(WHOLE);
});

test('plain text with the same breaks is joined, and its real breaks stay', () => {
  const cut = 'a nonsteroidal anti-inflammatory drug (\nNSAID), such as\nindomethacin, immediately before or after\nERCP has been shown to reduce the severity of\npost-ERCP pancreatitis.\nNSAIDs are safe, and administration is recommended for all patients who are undergoing\nERCP.\n\nOther strategies include stenting.';
  expect(joinBrokenSentences(cut)).toBe('a nonsteroidal anti-inflammatory drug (NSAID), such as indomethacin, immediately before or after ERCP has been shown to reduce the severity of post-ERCP pancreatitis.\nNSAIDs are safe, and administration is recommended for all patients who are undergoing ERCP.\n\nOther strategies include stenting.');
});

test('lists, headings and short lines are left exactly as they were', () => {
  for (const same of [
    'Causes\nfever\nchills\nrash',
    'Causes:\nVitamin A\nVitamin D\nHepatitis B',
    '• pain of\n• fever and\n• rash',
    '1. Start the\n2. Stop the',
    '{{xl}}Signs of{{/xl}}\nElevation',
    'Most common cause of pancreatitis in adults\nGallstones are the most common cause overall',
    'one\n\ntwo of\n\nthree',
    '',
  ]) expect(joinBrokenSentences(same)).toBe(same);
});
