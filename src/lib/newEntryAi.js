import { supabase } from './supabase';
import AIService from '../services/ai';
import { keyPointsRecord } from './keyPoints';

// "Save + Flashcards" on the New Entry screen. The entry is already saved
// and the user has moved on; this runs in the background (it outlives the
// Add Entry screen), so it reports through callbacks instead of state:
//   1. Key Points and flashcards are generated at the same time.
//   2. Whatever succeeded is written to every system's copy of the entry.
//   3. The cards go straight into the deck, filed under the first system
//      (one set of cards, not a duplicate per system), skipping any
//      question already there.
//   4. One toast says how it went.
// Never touches `notes`: a failure leaves the saved entry exactly as it is.
// `keyPoints` / `flashcards` choose what is made (the Save + AI menu);
// nothing unticked is ever requested.
export async function generateForNewEntry({ rows, notes, highlights, userId, onPatched, notify, keyPoints = true, flashcards = true }) {
  if (!keyPoints && !flashcards) return;
  if (!rows?.length) return;
  const [kpRes, fcRes] = await Promise.allSettled([
    keyPoints ? AIService.generateKeyPoints(rows[0].id) : Promise.resolve(null),
    flashcards ? AIService.analyzeReview(notes, highlights) : Promise.resolve(null),
  ]);

  const ai_sections = {};
  const extra = {};
  if (keyPoints && kpRes.status === 'fulfilled') ai_sections.keyPoints = keyPointsRecord(kpRes.value);
  const cards = fcRes.status === 'fulfilled' ? (fcRes.value?.flashcards || []) : [];
  if (flashcards && fcRes.status === 'fulfilled') {
    Object.assign(ai_sections, fcRes.value);
    extra.ai_generated_at = new Date().toISOString();
    extra.ai_model = AIService.activeModel();
    extra.ai_provider = AIService.activeProvider();
  }

  let saveFailed = false;
  if (Object.keys(ai_sections).length) {
    const fields = { ai_sections, ...extra };
    const ids = rows.map(r => r.id);
    const { error } = await supabase.from('entries').update(fields).in('id', ids);
    if (error) saveFailed = true;
  }

  let added = 0;
  let deckFailed = false;
  const good = cards.filter(c => c.front?.trim() && c.back?.trim());
  if (good.length) {
    const system = rows[0].system;
    const fronts = good.map(c => c.front.trim());
    const { data: existing, error: checkErr } = await supabase.from('flashcards')
      .select('question').eq('user_id', userId).eq('system', system).in('question', fronts);
    if (checkErr) deckFailed = true;
    else {
      const have = new Set((existing || []).map(r => r.question));
      const seen = new Set();
      const toInsert = good.filter(c => {
        const q = c.front.trim();
        if (have.has(q) || seen.has(q)) return false;
        seen.add(q); return true;
      });
      if (toInsert.length) {
        const { error } = await supabase.from('flashcards').insert(toInsert.map(c => ({
          user_id: userId, question: c.front.trim(), answer: c.back.trim(),
          system, source_entry_id: rows[0].id,
        })));
        if (error) deckFailed = true; else added = toInsert.length;
      }
    }
  }

  // Only now tell the app (after the deck insert), so an open entry that
  // checks which cards are in the deck sees the new ones.
  if (Object.keys(ai_sections).length && !saveFailed) {
    const fields = { ai_sections, ...extra };
    onPatched?.(rows.map(r => ({ id: r.id, system: r.system, fields })));
  }

  if (!notify) return;
  const done = [], failed = [];
  if (!keyPoints) { /* not requested */ }
  else if (kpRes.status === 'fulfilled' && !saveFailed) done.push('Key Points ready');
  else failed.push('Key Points');
  if (!flashcards) { /* Key Points only */ }
  else if (fcRes.status === 'rejected' || deckFailed || saveFailed) failed.push('flashcards');
  else if (added) done.push(`${added} flashcard${added === 1 ? '' : 's'} added to your deck`);
  else if (!good.length) done.push('No flashcards could be made from this Review');
  const title = rows[0].title ? `“${rows[0].title}”: ` : '';
  if (failed.length) {
    notify(`${title}${done.length ? `${done.join(' · ')}. ` : ''}Couldn't make ${failed.join(' or ')}. Open the entry to try again`, 'warn');
  } else {
    notify(`${title}${done.join(' · ')}`);
  }
}
