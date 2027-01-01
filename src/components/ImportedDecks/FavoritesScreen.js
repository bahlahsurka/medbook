// components/ImportedDecks/FavoritesScreen.js
//
// Batch 4 — the user-facing Favorites experience. Data layer (batch 3,
// lib/importedDecks/favorites.js) already tested and merged; this is the
// screen built on top of it. Styled to match its siblings in this
// directory (BrowseDeck.js/DeckBrowser.js's literal-px, t.* token
// convention) rather than FlashCards.js's own SPACE/RADIUS token scale —
// this lives in the same family as those files, not the My Cards screen.

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useTheme, fs, TYPE, RADIUS } from '../../lib/theme';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import * as api from '../../lib/importedDecks/api';
import * as favoritesApi from '../../lib/importedDecks/favorites';
import { FLAG_COLORS } from '../../lib/importedDecks/flags';
import { IconStar, IconPlay, IconSearch } from '../../lib/icons';
import CardRenderer from './CardRenderer';
import { useCardContent } from '../../lib/importedDecks/cardContent';
import { useBackClose } from '../../lib/backStack';
import ClearInputButton from '../ClearInputButton';

/** Mirrors BrowseDeck.js's own stripHtml — a one-line pure helper, cheaper
 *  to duplicate than to thread through a shared-utils import for. */
function stripHtml(html) { return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }

/** "Tzanki Step 2::Cardiology::Arrhythmias" -> "Tzanki Step 2 › Cardiology
 *  › Arrhythmias" — full_name already IS the deck/subdeck path (Anki's own
 *  "::" nesting), so this is purely a display transform, not a second
 *  hierarchy lookup. */
function deckPath(fullName) {
  return String(fullName || '').split('::').join(' › ');
}

export default function FavoritesScreen({ userId, onStudy, onStudyOne }) {
  const { t } = useTheme();
  const [cards, setCards] = useState(null); // null = loading
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const debSearch = useDebouncedValue(search, 200);
  const [deckId, setDeckId] = useState('');
  const [tag, setTag] = useState('');
  const [openCard, setOpenCard] = useState(null);
  useBackClose(!!openCard, () => setOpenCard(null)); // Back closes the open card

  const load = useCallback(async () => {
    setErr('');
    try {
      const rows = await favoritesApi.getFavoriteCards(userId);
      setCards(rows);
    } catch (e) {
      setErr(e.message || 'Could not load favorites');
      setCards([]);
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  // Deck/tag options derived from the loaded favorites themselves — no
  // separate deck-tree or tag-list request. Favorites are a small,
  // already-in-memory set; filtering it client-side (like the options
  // below) is the "existing infrastructure reused, not a second search
  // engine built" this screen calls for, sized to what a favorites list
  // actually is rather than borrowing BrowseDeck's server-side pagination
  // machinery built for a single deck's thousands of cards.
  const deckOptions = useMemo(() => {
    const byId = new Map();
    (cards || []).forEach(c => { if (c.deck) byId.set(c.deck.id, c.deck); });
    return [...byId.values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [cards]);

  const tagOptions = useMemo(() => {
    const set = new Set();
    (cards || []).forEach(c => (c.tags || []).forEach(tg => set.add(tg)));
    return [...set].sort();
  }, [cards]);

  const filtered = useMemo(() => {
    if (!cards) return [];
    const q = debSearch.trim().toLowerCase();
    return cards.filter(c => {
      if (deckId && c.deck_id !== deckId) return false;
      if (tag && !(c.tags || []).includes(tag)) return false;
      if (q && !stripHtml(c.sort_field || (c.fields || [])[0] || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [cards, debSearch, deckId, tag]);

  const removeFavorite = async (card) => {
    // Instant, no reload — drop it from local state right away, restore the
    // exact prior list if the delete fails, same optimistic/rollback
    // contract StudySession's own star toggle follows.
    const prevCards = cards;
    setCards(cs => cs.filter(c => c.id !== card.id));
    try {
      await favoritesApi.removeFavorite(card.id, userId);
    } catch (e) {
      setCards(prevCards);
      setErr(e.message || `Could not remove "${stripHtml(card.sort_field || '').slice(0, 40)}" from favorites`);
    }
  };

  const totalCount = cards?.length ?? 0;
  const filtersActive = !!(debSearch || deckId || tag);

  return (
    <div style={{ maxWidth: 680, margin: '0 auto', fontFamily: 'Inter,sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: TYPE.lg, lineHeight: 1.3, fontWeight: 700, color: t.text, display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconStar size={16} filled style={{ color: '#eab308' }} />
            Favorite cards
          </div>
          <div style={{ fontSize: TYPE.sm, lineHeight: 1.5, color: t.text3, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
            {cards === null ? 'Loading…' : `${totalCount} card${totalCount !== 1 ? 's' : ''}`}
          </div>
        </div>
        {totalCount > 0 && (
          <button className="mb-fav-btn" onClick={() => onStudy(totalCount)} style={{
            background: t.accent, color: '#fff', border: 'none', borderRadius: 14,
            padding: '0 16px', minHeight: 40, fontSize: TYPE.sm, fontWeight: 600, cursor: 'pointer',
            fontFamily: 'Inter,sans-serif', display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconPlay size={12} /> Study Favorites
          </button>
        )}
      </div>

      <style>{`
        .mb-fav-btn { transition: filter .12s ease, transform .12s ease; }
        .mb-fav-btn:hover:not(:disabled) { filter: brightness(0.97); }
        body.medbook-dark .mb-fav-btn:hover:not(:disabled) { filter: brightness(1.2); }
        .mb-fav-btn:active:not(:disabled) { transform: scale(0.95); }
        .mb-fav-row { transition: background-color .12s ease; }
        @media (hover: hover) { .mb-fav-row:hover { background: ${t.surface2}; } .mb-fav-tool:hover { background: ${t.surface3} !important; } }
        .mb-fav-btn:focus-visible, .mb-fav-open:focus-visible { outline: 2px solid ${t.accent}; outline-offset: 2px; }
        .mb-fav-row + .mb-fav-row { border-top: 1px solid ${t.border}; }
        .mb-fav-q { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
        @media (prefers-reduced-motion: reduce) { .mb-fav-btn, .mb-fav-row { transition: none !important; } }
      `}</style>

      {err && <div style={{ background: t.dangerBg, border: `1px solid ${t.dangerBorder}`, borderRadius: 14,
        padding: '10px 14px', fontSize: fs(13), color: t.danger, marginBottom: 14 }}>{err}</div>}

      {totalCount > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          <div style={{ flex: '1 1 200px', minWidth: 160, position: 'relative' }}>
            <IconSearch size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: t.text4 }} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search favorites…"
              onKeyDown={e => { if (e.key === 'Escape' && search) { e.preventDefault(); e.stopPropagation(); setSearch(''); } }}
              style={{ width: '100%', boxSizing: 'border-box', background: t.surface, border: `1px solid ${t.border}`, height: 40,
                borderRadius: 14, color: t.text, padding: '0 40px 0 36px', fontSize: TYPE.sm, outline: 'none',
                fontFamily: 'Inter,sans-serif' }} />
            <ClearInputButton value={search} onClear={() => setSearch('')} />
          </div>
          {deckOptions.length > 1 && (
            <select value={deckId} onChange={e => setDeckId(e.target.value)}
              style={{ flex: '0 1 auto', height: 40, background: t.surface, border: `1px solid ${t.border}`, borderRadius: 14,
                color: t.text2, padding: '0 12px', fontSize: TYPE.sm, fontFamily: 'Inter,sans-serif', maxWidth: 200 }}>
              <option value="">All decks</option>
              {deckOptions.map(d => <option key={d.id} value={d.id}>{d.display_name}</option>)}
            </select>
          )}
          {tagOptions.length > 0 && (
            <select value={tag} onChange={e => setTag(e.target.value)}
              style={{ flex: '0 1 auto', height: 40, background: t.surface, border: `1px solid ${t.border}`, borderRadius: 14,
                color: t.text2, padding: '0 12px', fontSize: TYPE.sm, fontFamily: 'Inter,sans-serif', maxWidth: 200 }}>
              <option value="">All tags</option>
              {tagOptions.map(tg => <option key={tg} value={tg}>{tg}</option>)}
            </select>
          )}
        </div>
      )}

      {cards === null ? (
        <div style={{ textAlign: 'center', padding: '50px 0', color: t.text3, fontSize: TYPE.sm }}>Loading…</div>
      ) : totalCount === 0 ? (
        // Section 6's exact required copy — not a generic "empty database"
        // message, and no dashboard-style illustration/stats around it.
        <div style={{ textAlign: 'center', padding: '60px 20px' }}>
          <div style={{ width: 48, height: 48, borderRadius: RADIUS.circle, background: t.surface2,
            display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
            <IconStar size={20} style={{ color: t.text3 }} />
          </div>
          <div style={{ fontSize: TYPE.md, color: t.text2, lineHeight: 1.5, maxWidth: 400, margin: '0 auto' }}>
            Favorite important cards while studying.<br />They'll appear here for quick review later.
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '50px 20px' }}>
          <IconSearch size={20} style={{ color: t.text3, marginBottom: 8 }} />
          <div style={{ fontSize: TYPE.sm, color: t.text3 }}>
            {filtersActive ? 'No favorites match these filters.' : 'No favorites yet.'}
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', background: t.surface, border: `1px solid ${t.border}`,
          borderRadius: RADIUS.xl, overflow: 'hidden' }}>
          {filtered.map(card => (
            <FavoriteRow key={card.id} card={card} t={t}
              onOpen={() => setOpenCard(card)}
              onStudyOne={() => onStudyOne(card)}
              onRemove={() => removeFavorite(card)} />
          ))}
        </div>
      )}

      {openCard && (
        <FavoritePreviewModal t={t} card={openCard} onClose={() => setOpenCard(null)} />
      )}
    </div>
  );
}

// Compact preview — stripped text, deck/subdeck path, tags, flag dot,
// star (doubles as the remove-favorite action AND the "this is a favorite"
// indicator — one control for both, not two separate pieces of UI for the
// same fact). Deliberately no card HTML/iframe here; that only loads for a
// row that's actually opened (FavoritePreviewModal), same "don't render
// the whole card in the list" restraint BrowseDeck's own CardRow uses.
function FavoriteRow({ card, t, onOpen, onStudyOne, onRemove }) {
  const preview = stripHtml(card.sort_field || (card.fields || [])[0] || '').slice(0, 160);
  return (
    <div className="mb-fav-row" style={{ padding: '12px 8px 12px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
      <button className="mb-fav-open" onClick={onOpen} style={{ flex: 1, minWidth: 0, background: 'none', border: 'none', padding: 0,
        textAlign: 'left', cursor: 'pointer', fontFamily: 'Inter,sans-serif' }}>
        <div className="mb-fav-q" style={{ fontSize: TYPE.md, lineHeight: 1.4, color: t.text }}>{preview || '(empty)'}</div>
        <div style={{ display: 'flex', columnGap: 8, rowGap: 2, marginTop: 4, flexWrap: 'wrap', alignItems: 'center', fontSize: TYPE.xs, lineHeight: 1.5, color: t.text3 }}>
          {!!card.flag && <span aria-label="Flagged" title="Flagged" style={{ width: 8, height: 8, borderRadius: RADIUS.circle, background: FLAG_COLORS[card.flag] }} />}
          {card.deck && (
            <span>{deckPath(card.deck.full_name)}</span>
          )}
          {(card.tags || []).slice(0, 3).map(tg => (
            <span key={tg} style={{ background: t.surface3,
              borderRadius: 14, padding: '0 8px' }}>{tg}</span>
          ))}
        </div>
      </button>
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, flexShrink: 0 }}>
        <button className="mb-fav-btn mb-fav-tool" onClick={onStudyOne} title="Study this card" aria-label="Study this card"
          style={{ background: 'transparent', border: 'none', color: t.text3,
            borderRadius: 16, width: 40, height: 40, padding: 0, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <IconPlay size={14} />
        </button>
        <button className="mb-fav-btn mb-fav-tool" onClick={onRemove} title="Remove favorite" aria-label="Remove favorite"
          style={{ background: 'transparent', border: 'none', color: '#eab308',
            borderRadius: 16, width: 40, height: 40, padding: 0, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <IconStar size={16} filled />
        </button>
      </div>
    </div>
  );
}

// Read-only preview — same shape as BrowseDeck's own CardPreviewModal (full
// CardRenderer loads only once opened), independent copy rather than an
// import from BrowseDeck.js: that component isn't exported, and adding a
// favorites-specific action to a modal another unrelated screen owns would
// entangle two screens that should stay independent.
function FavoritePreviewModal({ t, card, onClose }) {
  const { note, model, media } = useCardContent(card);
  const [revealed, setRevealed] = useState(false);

  return (
    <div className="mb-scrim" onClick={onClose} style={{ position: 'fixed', inset: 0, background: t.overlay, zIndex: 250,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="mb-dialog" onClick={e => e.stopPropagation()} style={{ background: t.surface, borderRadius: 20, padding: 20,
        maxWidth: 520, width: '100%', boxShadow: `0 8px 32px ${t.shadowStrong}`, fontFamily: 'Inter,sans-serif' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: fs(13), fontWeight: 700, color: t.text, display: 'flex', alignItems: 'center', gap: 6 }}>
            <IconStar size={12} filled style={{ color: '#eab308' }} /> Favorite Card
          </span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: t.text3,
            cursor: 'pointer', fontSize: fs(18), lineHeight: 1 }}>×</button>
        </div>
        {card.deck && (
          <div style={{ fontSize: fs(11), color: t.text4, marginBottom: 10 }}>{deckPath(card.deck.full_name)}</div>
        )}
        {note && model
          ? <CardRenderer card={card} note={note} model={model} resolvedMedia={media} revealed={revealed} />
          : <div style={{ padding: '20px 0', textAlign: 'center', color: t.text4, fontSize: fs(13) }}>Loading…</div>}
        <button onClick={() => setRevealed(p => !p)} style={{ marginTop: 12, width: '100%',
          background: t.accent, color: '#fff', border: 'none', borderRadius: 14, padding: '10px 16px',
          fontSize: fs(13), fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter,sans-serif' }}>
          {revealed ? 'Hide answer' : 'Show answer'}
        </button>
      </div>
    </div>
  );
}
