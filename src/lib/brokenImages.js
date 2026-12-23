// lib/brokenImages.js
//
// An entry image whose file is missing from storage (deleted or never
// finished uploading) showed the browser's broken-image icon wherever
// entry images render: entry page, review screens, cards, dashboard.
// One capture-phase listener swaps any failed entry image for a neutral
// "Image unavailable" placeholder instead, everywhere at once. The saved
// entry is not changed. An image R2 couldn't deliver first gets one try at
// the Supabase address it was saved with (lib/imageUrl.js).
import { fallbackFor, imagePath } from './imageUrl';

const PLACEHOLDER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320">'
  + '<rect width="480" height="320" fill="#8b929c" fill-opacity="0.16"/>'
  + '<g fill="none" stroke="#8b929c" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" transform="translate(204 112)">'
  + '<rect x="0" y="0" width="72" height="56" rx="8"/><circle cx="22" cy="20" r="7"/><path d="M4 50 L28 30 L44 42 L56 32 L70 46"/></g>'
  + '<text x="240" y="214" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="20" fill="#8b929c">Image unavailable</text>'
  + '</svg>',
)}`;

/** True for images that come from MedBook's own storage (entry images, imported media). */
export function isEntryImage(src) {
  return /\/storage\/v1\/object\//.test(String(src || '')) || !!imagePath(src);
}

export function installBrokenImageFallback(doc = document) {
  const onError = (e) => {
    const img = e.target;
    if (!img || img.tagName !== 'IMG' || img.dataset.mbBroken) return;
    if (!isEntryImage(img.currentSrc || img.src)) return;
    const next = fallbackFor(img.currentSrc || img.src);
    if (next) { img.src = next; return; }
    img.dataset.mbBroken = '1';
    img.removeAttribute('srcset');
    img.src = PLACEHOLDER;
    img.alt = img.alt || 'Image unavailable';
  };
  doc.addEventListener('error', onError, true);
  return () => doc.removeEventListener('error', onError, true);
}
