// lib/importedDecks/cardContent.js — a card's text and images, ready before
// the card is shown.
//
// Card images are put into the card as data: addresses, not links. The card
// is drawn in a sandboxed frame that is rebuilt on every flip, and a frame
// like that can't reuse the browser's image cache, so a linked image was
// downloaded again each time a card was turned over.
//
// Images come from this device, else the Cloudflare Worker (cloudflare/), and
// if neither has them, from the signed link the server makes, as before.
import { useEffect, useReducer } from 'react';
import { supabase } from '../supabase';
import { imageBase } from '../imageUrl';
import { MOCK_MODE, getNoteAndModel, resolveMedia } from './api';
import { cardMediaFilenames } from '../../components/ImportedDecks/CardRenderer';

export const DECK_IMAGE_CACHE = 'medbook-deck-images'; // also named in public/sw.js and ProfileDialogs.js
const MAX_SAVED = 500;
const AHEAD = 4;                    // cards made ready after the current one
const KEEP = 14;                    // cards held in memory
const FRESH_MS = 45 * 60_000;       // signed links last an hour
const KEY = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f]{64}$/;
const IMAGE_TYPE = /^image\/[\w.+-]+$/;

let workerOffUntil = 0; // after it couldn't be reached at all, don't try every image

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

async function save(cache, url, res) {
  await cache.put(url, res);
  const keys = await cache.keys(); // oldest first
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_SAVED)).map(k => cache.delete(k)));
}

/** One image as a data: address, or null when only the signed link can show it. */
async function imageData(key, token) {
  const url = `${imageBase()}/${key}`; // the name is the content's hash, so a saved copy is never out of date
  const cache = await Promise.resolve(window.caches?.open(DECK_IMAGE_CACHE)).catch(() => null);
  let res = await cache?.match(url).catch(() => null);
  if (!res) {
    if (!token || Date.now() < workerOffUntil) return null;
    try { res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, apikey: process.env.REACT_APP_SUPABASE_ANON_KEY } }); }
    catch { workerOffUntil = Date.now() + 60_000; return null; }
    if (res.status !== 200) return null;
    if (cache) save(cache, url, res.clone()).catch(() => {}); // e.g. storage full
  }
  const blob = await res.blob();
  return IMAGE_TYPE.test(blob.type) ? toDataUrl(blob) : null;
}

/** { filename: address | null }, null meaning it really isn't available. Never throws. */
export async function loadMedia(rootDeckId, filenames) {
  const out = Object.fromEntries(filenames.map(f => [f, null]));
  if (!filenames.length) return out;
  if (!MOCK_MODE && imageBase()) {
    try {
      const [{ data: rows }, { data: { session } }] = await Promise.all([
        supabase.from('imported_media').select('anki_filename, storage_key, content_type')
          .eq('root_deck_id', rootDeckId).in('anki_filename', filenames),
        supabase.auth.getSession(),
      ]);
      await Promise.all((rows || []).filter(r => IMAGE_TYPE.test(r.content_type) && KEY.test(r.storage_key)).map(async r => {
        out[r.anki_filename] = await imageData(r.storage_key, session?.access_token).catch(() => null);
      }));
    } catch { /* the signed links below */ }
  }
  const rest = filenames.filter(f => !out[f]);
  return rest.length ? { ...out, ...await resolveMedia(rootDeckId, rest).catch(() => ({})) } : out;
}

// card id → { note, model, media, text: Promise, done: Promise, at }
const cards = new Map();

function load(card) {
  const old = cards.get(card.id);
  if (old) cards.delete(card.id);
  if (old && Date.now() - old.at < FRESH_MS) { cards.set(card.id, old); return old; } // now the newest
  const entry = { at: Date.now() };
  const forget = () => { if (cards.get(card.id) === entry) cards.delete(card.id); };
  entry.text = getNoteAndModel(card.note_id).then(nm => Object.assign(entry, nm));
  entry.done = entry.text.then(async ({ note, model }) => {
    entry.media = await loadMedia(note.root_deck_id || card.deck_id, cardMediaFilenames({ card, note, model }));
    if (Object.values(entry.media).includes(null)) entry.at -= FRESH_MS - 60_000; // look again in a minute
  });
  entry.done.catch(forget);
  cards.set(card.id, entry);
  for (const id of cards.keys()) { if (cards.size <= KEEP) break; cards.delete(id); }
  return entry;
}

const NOTHING = {};

/**
 * { note, model, media } for `card`; undefined until each is known. When the
 * card was among the `next` of an earlier one, all of it is there on the
 * first render.
 */
export function useCardContent(card, { next = [], onError } = {}) {
  const [, redraw] = useReducer(x => x + 1, 0);
  const ahead = next.slice(0, AHEAD);
  const aheadIds = ahead.map(c => c.id).join();
  useEffect(() => {
    if (!card) return undefined;
    let live = true;
    const show = () => { if (live) redraw(); };
    const entry = load(card);
    entry.text.then(show, e => { if (live) onError?.(e); });
    entry.done.then(show, () => {}).then(() => { if (live) ahead.forEach(c => { load(c).done.catch(() => {}); }); });
    return () => { live = false; };
    // The same card stays loaded when its schedule or flag changes.
  }, [card?.id, aheadIds]);
  return (card && cards.get(card.id)) || NOTHING;
}
