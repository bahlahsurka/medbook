// lib/imageInput.js
//
// Getting images INTO an entry by drag-and-drop or paste, the same way on
// the Add Entry screen and in an entry's edit mode.
//
// Why drag-and-drop used to do nothing:
//   - Only `dragover` was cancelled, never `dragenter`. Per the HTML spec an
//     uncancelled dragenter makes the browser treat <body> as the drop
//     target, so the drop zone never received the drop. Chrome is lenient
//     about this; Safari (macOS) follows the spec — hence "worse on a Mac".
//   - Only the small dashed box accepted drops. A file dropped anywhere else
//     made the browser open the image itself, navigating away from the app.
//   - Files with no MIME type (HEIC photos in some browsers) were ignored.
// Now the whole screen accepts image files while it is open, and the drop
// is never handed to the browser's default "open this file" behaviour.
//
// Why a pasted image wrecked the notes box: with only an image on the
// clipboard (no text), the paste handlers did nothing, so the browser's own
// paste inserted the raw <img> into the text editor. Image-only pastes now
// go to the entry's images instead, and the editor drops any embedded media
// that still slips in.
import { useEffect, useRef, useState } from 'react';

const EXT_TYPE = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp',
  tif: 'image/tiff', tiff: 'image/tiff', avif: 'image/avif',
};

/** The file as an image File (MIME type filled in from the extension when missing), or null. */
export function asImageFile(file) {
  if (!file) return null;
  const type = String(file.type || '').toLowerCase();
  // SVG can carry scripts and is never a screenshot/photo; keep it out.
  if (type === 'image/svg+xml') return null;
  if (type.startsWith('image/')) return file;
  if (type) return null;
  const ext = String(file.name || '').split('.').pop().toLowerCase();
  const inferred = EXT_TYPE[ext];
  if (!inferred) return null;
  try { return new File([file], file.name, { type: inferred, lastModified: file.lastModified }); }
  catch { return null; }
}

/** Image files carried by a DataTransfer (drop or clipboard). */
export function imageFilesFrom(dt) {
  if (!dt) return [];
  let files = Array.from(dt.files || []);
  if (!files.length && dt.items) {
    files = Array.from(dt.items).filter(i => i.kind === 'file').map(i => i.getAsFile()).filter(Boolean);
  }
  return files.map(asImageFile).filter(Boolean);
}

export function dragHasFiles(dt) {
  return !!dt && Array.from(dt.types || []).includes('Files');
}

/** First <img src> in an HTML fragment (an image dragged from another web page). */
export function imageUrlFromHtml(html) {
  const m = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(String(html || ''));
  return m ? m[1] : null;
}

/**
 * onPaste helper for the notes editors. When the clipboard holds image(s)
 * and no text, the images go to the entry's attachments instead of into the
 * text box. Returns true when it handled the paste.
 */
export function takePastedImages(e, onFiles) {
  const cd = e.clipboardData;
  if (!cd) return false;
  const files = imageFilesFrom(cd);
  if (!files.length) return false;
  // Text wins when there is any: some apps (Word, Excel) also put a picture
  // of the copied text on the clipboard, which must not become an image.
  if ((cd.getData('text/plain') || '').trim()) return false;
  e.preventDefault();
  onFiles(files);
  return true;
}

const MEDIA_SELECTOR = 'img, picture, video, audio, iframe, object, embed, svg, canvas';
/** Removes any embedded media from the editor. Returns true if something was removed. */
export function stripEmbeddedMedia(root) {
  if (!root) return false;
  const found = root.querySelectorAll(MEDIA_SELECTOR);
  found.forEach(n => n.remove());
  return found.length > 0;
}

async function fetchAsImageFile(url) {
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error('fetch failed');
  const blob = await res.blob();
  const type = blob.type || '';
  const ext = (type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*/, '');
  return asImageFile(new File([blob], `image.${ext}`, { type }));
}

export const WEB_IMAGE_HINT =
  'That image is on another website and can’t be copied directly. Right-click it → Copy Image, then paste here — or save it and drag the file in.';

/**
 * While `enabled`, the whole window accepts dropped image files and passes
 * them to `onFiles`. Returns `{ dragging, notice }`: `dragging` is true while
 * files are dragged over the window (for a drop overlay); `notice` is a
 * short plain message when a drop couldn't be used (cleared after a while).
 */
export function useImageDrop(onFiles, { enabled = true } = {}) {
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState('');
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;

  useEffect(() => {
    if (!enabled) { setDragging(false); return undefined; }
    let hideTimer = null;
    let noticeTimer = null;
    const say = (msg) => {
      setNotice(msg);
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => setNotice(''), 8000);
    };
    const overDropZone = (target) => !!(target && target.closest && target.closest('[data-image-drop]'));

    const onEnterOrOver = (e) => {
      const files = dragHasFiles(e.dataTransfer);
      // Files: accept anywhere on the screen. Anything else (text, links)
      // keeps its normal behaviour, except over the image drop zone.
      if (!files && !overDropZone(e.target)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'copy'; } catch { /* read-only in some browsers */ }
      if (files) {
        setDragging(true);
        clearTimeout(hideTimer);
        // dragover repeats every ~50–350 ms while a drag is over the page;
        // when it stops, the drag has left the window. (dragleave isn't used:
        // Safari reports it with no relatedTarget even inside the page.)
        hideTimer = setTimeout(() => setDragging(false), 450);
      }
    };
    const onDrop = async (e) => {
      const dt = e.dataTransfer;
      clearTimeout(hideTimer);
      setDragging(false);
      if (dragHasFiles(dt)) {
        e.preventDefault();
        const images = imageFilesFrom(dt);
        if (images.length) onFilesRef.current(images);
        else say('Only image files can be added here.');
        return;
      }
      // An image dragged from another web page arrives as HTML/a link, not a
      // file. Never let it land inside the text; try to fetch it instead.
      const url = imageUrlFromHtml(dt?.getData?.('text/html'));
      if (!url) return;
      e.preventDefault();
      try {
        const file = await fetchAsImageFile(url);
        if (file) onFilesRef.current([file]); else say(WEB_IMAGE_HINT);
      } catch {
        say(WEB_IMAGE_HINT);
      }
    };
    const onEnd = () => { clearTimeout(hideTimer); setDragging(false); };

    window.addEventListener('dragenter', onEnterOrOver);
    window.addEventListener('dragover', onEnterOrOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', onEnd);
    return () => {
      clearTimeout(hideTimer); clearTimeout(noticeTimer);
      window.removeEventListener('dragenter', onEnterOrOver);
      window.removeEventListener('dragover', onEnterOrOver);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', onEnd);
    };
  }, [enabled]);

  return { dragging, notice, setNotice };
}
