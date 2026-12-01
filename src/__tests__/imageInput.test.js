// Images get into an entry by paste or drag-and-drop — never into the text.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { asImageFile, imageFilesFrom, takePastedImages, stripEmbeddedMedia, imageUrlFromHtml, useImageDrop } from '../lib/imageInput';
import { handleRichPaste, handlePlainPaste } from '../lib/bulletList';

global.IS_REACT_ACT_ENVIRONMENT = true;
const png = (name = 'shot.png', type = 'image/png') => new File(['x'], name, { type });
const dt = ({ files = [], text = '', html = '', types } = {}) => ({
  files, items: files.map(f => ({ kind: 'file', type: f.type, getAsFile: () => f })),
  types: types || [...(files.length ? ['Files'] : []), ...(text ? ['text/plain'] : []), ...(html ? ['text/html'] : [])],
  getData: (k) => (k === 'text/plain' ? text : k === 'text/html' ? html : ''),
  dropEffect: 'none',
});

describe('which files count as images', () => {
  test('image MIME types pass; SVG and non-images do not', () => {
    expect(asImageFile(png())).not.toBeNull();
    expect(asImageFile(png('a.jpg', 'image/jpeg'))).not.toBeNull();
    expect(asImageFile(png('a.svg', 'image/svg+xml'))).toBeNull();
    expect(asImageFile(png('a.pdf', 'application/pdf'))).toBeNull();
  });
  test('a HEIC photo with no MIME type gets one from its extension', () => {
    const f = asImageFile(new File(['x'], 'IMG_0001.HEIC', { type: '' }));
    expect(f.type).toBe('image/heic');
    expect(asImageFile(new File(['x'], 'notes.txt', { type: '' }))).toBeNull();
  });
  test('files come from .files, or from .items when .files is empty (clipboard)', () => {
    expect(imageFilesFrom(dt({ files: [png(), png('b.pdf', 'application/pdf')] }))).toHaveLength(1);
    const clip = { files: [], items: [{ kind: 'string' }, { kind: 'file', getAsFile: () => png() }] };
    expect(imageFilesFrom(clip)).toHaveLength(1);
  });
  test('an image dragged from a web page is found in its HTML', () => {
    expect(imageUrlFromHtml('<meta><img alt="x" src="https://a.b/ecg.png">')).toBe('https://a.b/ecg.png');
    expect(imageUrlFromHtml('<p>text</p>')).toBeNull();
  });
});

describe('paste', () => {
  const pasteEvent = (data) => ({ clipboardData: dt(data), preventDefault: jest.fn() });
  test('an image-only paste goes to the images, not the text box', () => {
    const onFiles = jest.fn();
    const e = pasteEvent({ files: [png()] });
    expect(takePastedImages(e, onFiles)).toBe(true);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(onFiles).toHaveBeenCalledWith([expect.any(File)]);
  });
  test('text with a picture of itself (Word/Excel) pastes as text; no stray image', () => {
    const onFiles = jest.fn();
    const e = pasteEvent({ files: [png()], text: 'Digoxin toxicity' });
    expect(takePastedImages(e, onFiles)).toBe(false);
    expect(onFiles).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
  test('rich paste of HTML with no text (only an <img>) never falls through to the browser', () => {
    document.execCommand = jest.fn();
    const e = { clipboardData: dt({ html: '<img src="https://a.b/x.png">' }), preventDefault: jest.fn(), currentTarget: document.body };
    handleRichPaste(e, '#111');
    expect(e.preventDefault).toHaveBeenCalled();
    expect(document.execCommand).not.toHaveBeenCalled();
  });
  test('plain paste with nothing textual inserts nothing (and blocks the default)', () => {
    document.execCommand = jest.fn();
    const e = { clipboardData: dt({}), preventDefault: jest.fn() };
    handlePlainPaste(e);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(document.execCommand).not.toHaveBeenCalled();
  });
  test('any media that reaches the editor is removed; text stays', () => {
    const root = document.createElement('div');
    root.innerHTML = 'Peaked T waves<img src="data:image/png;base64,AAAA"><b>calcium</b><video></video>';
    expect(stripEmbeddedMedia(root)).toBe(true);
    expect(root.innerHTML).toBe('Peaked T waves<b>calcium</b>');
    expect(stripEmbeddedMedia(root)).toBe(false);
  });
});

describe('drag and drop (whole window while the form is open)', () => {
  let container, root, onFiles, api;
  function Harness({ enabled }) { api = useImageDrop(onFiles, { enabled }); return <div data-image-drop>zone</div>; }
  const fire = (type, data, target = document.body) => {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: data });
    act(() => { target.dispatchEvent(ev); });
    return ev;
  };
  beforeEach(() => {
    jest.useFakeTimers(); onFiles = jest.fn();
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); jest.useRealTimers(); });

  test('dragenter AND dragover are cancelled for files (Safari needs dragenter), anywhere on the page', () => {
    act(() => root.render(<Harness enabled />));
    const data = dt({ files: [png()] });
    expect(fire('dragenter', data).defaultPrevented).toBe(true);
    expect(fire('dragover', data).defaultPrevented).toBe(true);
    expect(data.dropEffect).toBe('copy');
    expect(api.dragging).toBe(true);
    act(() => { jest.advanceTimersByTime(500); });
    expect(api.dragging).toBe(false);                     // drag left the window
  });

  test('a dropped image anywhere is added; the browser never opens it', () => {
    act(() => root.render(<Harness enabled />));
    const ev = fire('drop', dt({ files: [png(), png('IMG.HEIC', '')] }));
    expect(ev.defaultPrevented).toBe(true);
    expect(onFiles).toHaveBeenCalledWith([expect.any(File), expect.objectContaining({ type: 'image/heic' })]);
  });

  test('a non-image file gets a short plain message', () => {
    act(() => root.render(<Harness enabled />));
    fire('drop', dt({ files: [png('a.pdf', 'application/pdf')] }));
    expect(onFiles).not.toHaveBeenCalled();
    expect(api.notice).toBe('Only image files can be added here.');
  });

  test('plain text drags keep working normally (not cancelled outside the drop box)', () => {
    act(() => root.render(<Harness enabled />));
    expect(fire('dragover', dt({ text: 'hello' })).defaultPrevented).toBe(false);
    expect(fire('drop', dt({ text: 'hello' })).defaultPrevented).toBe(false);
  });

  test('a web image whose file can\'t be fetched is kept out of the text, with a hint', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('CORS'));
    act(() => root.render(<Harness enabled />));
    const ev = fire('drop', dt({ html: '<img src="https://other.site/ecg.png">' }));
    expect(ev.defaultPrevented).toBe(true);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(api.notice).toMatch(/Copy Image/);
  });

  test('disabled (e.g. not editing, or saving): nothing is intercepted', () => {
    act(() => root.render(<Harness enabled={false} />));
    expect(fire('dragover', dt({ files: [png()] })).defaultPrevented).toBe(false);
    expect(fire('drop', dt({ files: [png()] })).defaultPrevented).toBe(false);
    expect(onFiles).not.toHaveBeenCalled();
  });
});
