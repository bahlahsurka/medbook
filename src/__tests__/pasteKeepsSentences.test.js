// Copying part of a paragraph from a web page gives bare <span>/<a>/<b> pieces
// with no <p> around them. Each piece used to land on its own line.
import { handleRichPaste, inlineTextWithMarks } from '../lib/bulletList';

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
