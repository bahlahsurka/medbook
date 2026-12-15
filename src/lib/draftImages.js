// lib/draftImages.js
//
// An Add Entry draft's images, kept in IndexedDB next to the text draft
// (which lives in localStorage, too small for images). Keyed the same way,
// by system. Each image is stored as { preview, name, type } — the data: URL
// attachment from lib/imageUpload.js — so a restored draft can be saved
// straight away. Every call degrades to a no-op if IndexedDB isn't there.
const DB = 'medbook-drafts';
const STORE = 'images';

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export async function loadDraftImages(key) {
  try {
    const v = await run('readonly', s => s.get(String(key)));
    return Array.isArray(v) ? v.filter(i => i && typeof i.preview === 'string') : [];
  } catch { return []; }
}

export async function saveDraftImages(key, images) {
  try {
    const list = (images || []).map(({ preview, name, type }) => ({ preview, name, type }));
    if (!list.length) { await run('readwrite', s => s.delete(String(key))); return; }
    await run('readwrite', s => s.put(list, String(key)));
  } catch { /* draft images are best-effort */ }
}

export function clearDraftImages(key) { return saveDraftImages(key, []); }
