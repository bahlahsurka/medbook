// components/SystemHome.js
//
// The System page. Third pass at the hero — the first attempt was an
// artificial full-bleed colour wash plus a blurred, borrowed landing-page
// image; the second replaced that with a small curated mosaic of the
// system's own entry photos sitting beside the title. This version keeps
// "always the system's real content, never stock/generated" but changes
// how that imagery is used: instead of a few clickable foreground tiles,
// the real photos now tile across the FULL hero as a low-opacity
// background collage/texture, faded into the page's flat background via a
// left-to-right and bottom-to-top gradient so it reads as rich texture
// behind the text rather than a distraction competing with it. See
// pickHeroImages()/HeroCollageBackground() below. A system with no
// photographed entries yet still gets a typography-only header — nothing
// is ever generated or substituted to fill the collage.
//
// All data/behaviour here is exactly what App.js already computed and
// owned before this component existed (sysEntries, activeSystemProgress,
// bulk selection, filters, search) — this file is presentational
// composition + the one derived addition ("Continue Studying", computed
// from next_review/review_count that already exist) and a client-side sort
// mode that doesn't touch persistence.
import React, { useState, useMemo, useRef } from 'react';
import { SPACE, RADIUS, FONT, MOTION, fs } from '../lib/theme';
import { IconRepeat, IconPlus, IconChevronRight, IconInbox, IconSearch, IconX, IconCheck, IconPin, IconTrash, IconImages } from '../lib/icons';
import { SYSTEM_BLURBS } from '../lib/systemContent';
import RichRuns from '../lib/RichRuns';
import FilterChips from './FilterChips';

// Wide enough that a laptop or landscape tablet shows four entry tiles per
// row (see TILE_MIN) instead of one long strip with empty margins.
const CONTENT_MAX_WIDTH = 1240;
const TILE_MIN = 240;
const TILE_MIN_PHONE = 148;
const COLLAGE_MAX_IMAGES = 10;

// ── Continue Studying — derived, not fabricated: the entry that's overdue
// soonest, or (nothing due) the most recent entry that's never been
// reviewed at all. Absent entirely when neither exists (a fresh system, or
// one that's fully caught up) rather than showing something meaningless.
function pickContinueEntry(allEntries) {
  const now = Date.now();
  const due = allEntries
    .filter(e => e.next_review && new Date(e.next_review).getTime() <= now)
    .sort((a, b) => new Date(a.next_review) - new Date(b.next_review));
  if (due.length) return { entry: due[0], reason: 'due' };
  const fresh = allEntries
    .filter(e => !e.review_count)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  if (fresh.length) return { entry: fresh[0], reason: 'new' };
  return null;
}

// ── Real imagery, pulled straight from the system's own entries — never
// generated, never stock, never blurred into abstraction. One image per
// entry (most recent entries first) so the mosaic reads as several
// different cases rather than one entry's photos repeated. A system with
// no photographed entries returns an empty array and the hero simply runs
// typography-only across the full width — nothing stands in for a missing
// image.
function pickHeroImages(allEntries, max) {
  return allEntries
    .filter(e => e.images?.length > 0)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, max)
    .map(e => ({ src: e.images[0], entry: e }));
}

// The real-photo background texture. Non-interactive (it's a backdrop, not
// a set of featured cases) and deliberately low-opacity — a CSS grid tiles
// as many of the system's own recent entry photos as exist (auto-fit, so
// one image simply fills the whole strip rather than the grid looking
// sparse), then two gradients on top fade it into the flat page colour:
// left-to-right so the text side stays fully legible while the far side
// shows more texture, and bottom-to-top so the collage doesn't end in a
// hard seam where the notes section begins. Absent entirely (not even a
// faded rectangle) when the system has no photographed entries.
function HeroCollageBackground({ t, isDark, images, isMobile }) {
  if (!images.length) return null;
  const tileMin = isMobile ? 110 : 170;
  const imgOpacity = isDark ? 0.18 : 0.1;

  return (
    <div aria-hidden="true" style={{ position:'absolute', inset:0, overflow:'hidden', pointerEvents:'none' }}>
      <div style={{ position:'absolute', inset:0, display:'grid',
        gridTemplateColumns:`repeat(auto-fit, minmax(${tileMin}px, 1fr))` }}>
        {images.map(img => (
          <div key={img.entry.id} style={{ overflow:'hidden' }}>
            <img src={img.src} alt="" loading="lazy" decoding="async" style={{
              width:'100%', height:'100%', objectFit:'cover', display:'block', opacity:imgOpacity }} />
          </div>
        ))}
      </div>
      <div style={{ position:'absolute', inset:0, background:
        `linear-gradient(90deg, ${t.bg} 0%, ${t.bg}cc 40%, ${t.bg}66 66%, transparent 100%),` +
        `linear-gradient(0deg, ${t.bg} 0%, ${t.bg}00 46%)` }} />
    </div>
  );
}

// The header itself. Deliberately not one enclosing card/panel — the real-
// photo collage (if any) is a background layer filling this whole block,
// faded low so it reads as texture; the text sits on top of it like the
// opening of a chapter: a small label, the system name, a one-line
// description, the review-state line, then actions.
function SystemHero({ t, system, color, total, progress, onAdd, onReview, continueInfo, onOpen, heroImages, isDark, isMobile }) {
  const blurb = SYSTEM_BLURBS[system];
  const hasCollage = heroImages.length > 0;

  return (
    <div style={{ position:'relative', minHeight: hasCollage ? (isMobile?240:300) : 'auto' }}>
      <HeroCollageBackground t={t} isDark={isDark} images={heroImages} isMobile={isMobile} />
      <div style={{ position:'relative', maxWidth:CONTENT_MAX_WIDTH, margin:'0 auto',
        padding: isMobile ? `${SPACE.xl2}px ${SPACE.lg}px 0` : `${SPACE.xl4}px ${SPACE.xl3}px 0` }}>
        <div style={{ display:'flex', alignItems:'center', gap:SPACE.sm, marginBottom:SPACE.md }}>
          <span style={{ width:8, height:8, borderRadius:RADIUS.circle, background:color, flexShrink:0 }} />
          <span style={{ fontSize:FONT.size.sm, fontWeight:FONT.weight.medium, color:t.text3 }}>System</span>
        </div>

        <h1 style={{ margin:0, fontSize: isMobile?fs(28):fs(40), fontWeight:FONT.weight.semibold,
          color:t.text, letterSpacing:'-0.02em', lineHeight:1.1 }}>
          {system}
        </h1>

        {blurb && (
          <p style={{ margin:`${SPACE.md}px 0 0`, fontSize:FONT.size.md, color:t.text3,
            lineHeight:FONT.leading.relaxed, maxWidth:480 }}>
            {blurb}
          </p>
        )}

        <div style={{ marginTop:SPACE.lg, fontSize:FONT.size.sm, color:t.text3, fontVariantNumeric:'tabular-nums' }}>
          {total} {total===1?'entry':'entries'}
          {total > 0 && (<>
            {progress.due > 0 && <span style={{ color:t.text, fontWeight:FONT.weight.medium }}> · {progress.due} due</span>}
            {' · '}{progress.reviewed} of {total} reviewed
          </>)}
        </div>

        <div style={{ marginTop: isMobile ? SPACE.lg : SPACE.xl, display:'flex', alignItems:'center', gap:SPACE.sm, flexWrap:'wrap' }}>
          <button className="mb-sh-primary" onClick={onAdd} style={{
            height:40, padding:'0 16px', background:color, color:'#fff', border:'none', borderRadius:RADIUS.lg,
            fontSize:FONT.size.base, fontWeight:FONT.weight.semibold, cursor:'pointer',
            display:'inline-flex', alignItems:'center', gap:SPACE.sm }}>
            <IconPlus size={16} /> Add entry
          </button>
          {total > 0 && (
            <button className="mb-sh-btn" onClick={onReview} style={{
              height:40, padding:'0 16px', background:t.surface, color:t.text2, border:`1px solid ${t.border}`,
              borderRadius:RADIUS.lg, fontSize:FONT.size.base, fontWeight:FONT.weight.medium, cursor:'pointer',
              display:'inline-flex', alignItems:'center', gap:SPACE.sm }}>
              <IconRepeat size={16} /> Review
            </button>
          )}
          {continueInfo && (
            <button className="mb-sh-continue" onClick={()=>onOpen(continueInfo.entry)} style={{
              height:40, background:'none', border:'none', padding:'0 4px', cursor:'pointer', minWidth:0,
              display:'inline-flex', alignItems:'center', gap:6, fontSize:FONT.size.base, color:t.text3 }}>
              <span style={{ flexShrink:0 }}>{continueInfo.reason==='due' ? 'Continue' : 'Pick up next'}</span>
              <span className="mb-sh-continue-title" style={{ color:t.text, fontWeight:FONT.weight.medium,
                maxWidth: isMobile ? 200 : 240, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                {continueInfo.entry.title}
              </span>
              <IconChevronRight size={14} style={{ flexShrink:0, color:t.text4 }} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const SORT_OPTIONS = [
  { key:'recent', label:'Recent' },
  { key:'title',  label:'Title A–Z' },
  { key:'due',    label:'Due first' },
];

function sortEntries(list, sortMode) {
  if (sortMode === 'recent') return list; // already pinned-first/insertion order from the parent
  const arr = [...list];
  if (sortMode === 'title') {
    arr.sort((a, b) => (a.pinned !== b.pinned) ? (a.pinned ? -1 : 1) : a.title.localeCompare(b.title));
  } else if (sortMode === 'due') {
    arr.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      const ad = a.next_review ? new Date(a.next_review).getTime() : Infinity;
      const bd = b.next_review ? new Date(b.next_review).getTime() : Infinity;
      return ad - bd;
    });
  }
  return arr;
}

const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { day:'2-digit', month:'short' });
// Only the first screenful of tiles staggers in; anything further down just
// fades, so a long list never makes you wait for it.
const STAGGER_MAX = 16;
const STAGGER_MS = 28;

// One entry as a gallery tile: a cover on top and only the title plus one
// quiet line below. The cover is the entry's first image, shown whole on
// white. An entry without a photo gets its own notes as the cover, set
// small and fading out like the top of a notebook page, so every tile has
// the same shape and the grid stays calm.
//
// Long-press (touch) / right-click (desktop) enters bulk-select mode —
// verbatim behaviour from the earlier card version, memoised for the same
// reason it was before: with hundreds of entries, this stops every tile
// re-rendering on each keystroke/selection change. Parent must keep passing
// stable callback props.
const EntryTile = React.memo(function EntryTile({ t, entry, color, index, bulkMode, isSelected, onOpen, onToggleSelect, onStartBulk }) {
  const timer = useRef(null);
  const moved = useRef(false);
  const fired = useRef(false);
  const startXY = useRef({ x:0, y:0 });
  const [pressed, setPressed] = useState(false);

  const HOLD_MS = 650;
  const MOVE_TOLERANCE_PX = 10;

  const startPress = (e) => {
    const t0 = e.touches?.[0];
    startXY.current = t0 ? { x:t0.clientX, y:t0.clientY } : { x:0, y:0 };
    moved.current = false; fired.current = false; setPressed(true);
    timer.current = setTimeout(() => { if (!moved.current) { fired.current = true; onStartBulk(entry.id); } }, HOLD_MS);
  };
  const endPress = () => { clearTimeout(timer.current); setPressed(false); };
  const cancelPress = () => { clearTimeout(timer.current); setPressed(false); };
  const trackMove = (e) => {
    const t0 = e.touches?.[0];
    if (!t0) return;
    const dx = t0.clientX - startXY.current.x, dy = t0.clientY - startXY.current.y;
    if (Math.hypot(dx, dy) > MOVE_TOLERANCE_PX) { moved.current = true; clearTimeout(timer.current); setPressed(false); }
  };

  const tap = () => { if (bulkMode) onToggleSelect(entry.id); else onOpen(entry); };
  const handleClick = () => { if (fired.current) { fired.current = false; return; } tap(); };
  const onKeyDown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } };

  const isDue = entry.next_review && new Date(entry.next_review) <= new Date();
  const imgCount = entry.images?.length || 0;
  const badge = { position:'absolute', height:24, minWidth:24, boxSizing:'border-box', padding:'0 6px', borderRadius:RADIUS.md,
    background:t.surface, color:t.text2, border:`1px solid ${t.border}`, display:'inline-flex', alignItems:'center',
    justifyContent:'center', gap:4, fontSize:FONT.size.xs, fontWeight:FONT.weight.medium, fontVariantNumeric:'tabular-nums' };

  return (
    <div data-bulk-card role="button" tabIndex={0} aria-pressed={bulkMode ? isSelected : undefined}
      aria-label={`${entry.title}${isDue ? ', due for review' : ''}${entry.pinned ? ', pinned' : ''}`}
      className={`mb-sh-tile${isSelected ? ' mb-sh-tile--sel' : ''}${pressed ? ' mb-sh-tile--pressed' : ''}`}
      style={{ animationDelay:`${Math.min(index, STAGGER_MAX) * STAGGER_MS}ms` }}
      onClick={handleClick} onKeyDown={onKeyDown}
      onContextMenu={e=>{e.preventDefault();fired.current=true;onStartBulk(entry.id);}}
      onMouseDown={()=>setPressed(true)} onMouseUp={()=>setPressed(false)} onMouseLeave={()=>setPressed(false)}
      onTouchStart={startPress} onTouchEnd={endPress} onTouchMove={trackMove} onTouchCancel={cancelPress}>

      <div className="mb-sh-cover" style={{ background: imgCount ? '#fff' : t.surface2 }}>
        {imgCount > 0 ? (<>
          {/* The same image, blurred and enlarged, fills whatever space the
              whole (uncropped) image leaves at its sides — no hard white
              bars when its shape doesn't match the tile's. */}
          <img className="mb-sh-ambient" src={entry.images[0]} alt="" aria-hidden loading="lazy" decoding="async" />
          <img className="mb-sh-img" src={entry.images[0]} alt="" loading="lazy" decoding="async" />
        </>) : (
          <div className="mb-sh-page" style={{ color:t.text3, paddingRight: entry.pinned ? 40 : 14,
            backgroundImage:`linear-gradient(180deg, ${color}14, ${color}00 70%)` }}>
            {entry.notes ? <RichRuns text={entry.notes} /> : <span style={{ color:t.text4 }}>No notes yet</span>}
          </div>
        )}

        {bulkMode && (
          <span aria-hidden style={{ ...badge, top:8, left:8, padding:0, width:24,
            background:isSelected ? t.accent : t.surface, borderColor:isSelected ? t.accent : t.borderStrong, color:'#fff' }}>
            {isSelected && <IconCheck size={14} />}
          </span>
        )}
        {entry.pinned && (
          <span style={{ ...badge, top:8, right:8, padding:0, width:24 }} title="Pinned"><IconPin size={13} /></span>
        )}
        {imgCount > 1 && (
          <span style={{ ...badge, bottom:8, right:8 }} title={`${imgCount} images`}><IconImages size={12} /> {imgCount}</span>
        )}
      </div>

      <div style={{ padding:`${SPACE.md}px ${SPACE.md}px ${SPACE.md}px` }}>
        <div className="mb-sh-title" style={{ color:t.text }}>{entry.title}</div>
        <div style={{ marginTop:6, display:'flex', alignItems:'center', gap:6, fontSize:FONT.size.xs, color:t.text4,
          fontVariantNumeric:'tabular-nums', lineHeight:1.4 }}>
          {isDue && (<>
            <span style={{ display:'inline-flex', alignItems:'center', gap:5, color:t.accent, fontWeight:FONT.weight.medium }}>
              <span aria-hidden className="mb-sh-duedot" style={{ background:t.accent }} />Due
            </span>
            <span aria-hidden>·</span>
          </>)}
          <span>{fmtDay(entry.created_at)}</span>
        </div>
      </div>
    </div>
  );
});

function EmptyState({ t, text, children }) {
  return (
    <div style={{ textAlign:'center', padding:`${SPACE.xl6}px ${SPACE.xl}px`, animation:`medbook-fade-in ${MOTION.normal} ${MOTION.ease}` }}>
      <div style={{ width:48, height:48, borderRadius:RADIUS.xl, background:t.surface2, border:`1px solid ${t.border}`,
        display:'flex', alignItems:'center', justifyContent:'center', margin:`0 auto ${SPACE.md}px` }}>
        <IconInbox size={20} style={{ color:t.text3 }} />
      </div>
      <div style={{ fontSize:FONT.size.md, color:t.text2 }}>{text}</div>
      {children}
    </div>
  );
}

export default function SystemHome({
  t, isDark, system, color, allEntries, sysEntries, progress,
  search, setSearch, difficultyFilter, setDifficultyFilter, pinnedOnly, setPinnedOnly,
  bulkMode, setBulkMode, selected2, toggleSelect, onOpen, onStartBulk,
  onAdd, onReview, userSystems, bulkPin, bulkMove, bulkDelete, isMobile,
}) {
  const [sortMode, setSortMode] = useState('recent');
  const total = allEntries.length;

  const continueInfo = useMemo(() => (total > 0 ? pickContinueEntry(allEntries) : null), [allEntries, total]);
  const shown = useMemo(() => sortEntries(sysEntries, sortMode), [sysEntries, sortMode]);
  const heroImages = useMemo(() => pickHeroImages(allEntries, COLLAGE_MAX_IMAGES), [allEntries]);
  const filtered = shown.length !== total;
  const pad = isMobile ? SPACE.lg : SPACE.xl3;

  const control = { height:40, boxSizing:'border-box', borderRadius:RADIUS.lg, border:`1px solid ${t.border}`,
    background:t.surface, color:t.text2, fontSize:FONT.size.base, fontFamily:'inherit' };
  const bulkBtn = (danger) => ({ ...control, height:36, padding:'0 12px', cursor:'pointer', flexShrink:0,
    display:'inline-flex', alignItems:'center', gap:6, fontWeight:FONT.weight.medium,
    color: danger ? t.danger : t.text2 });

  return (
    <div>
      <style>{`
        .mb-sh-primary { transition: filter ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
        .mb-sh-primary:hover { filter: brightness(${isDark ? 1.1 : 0.94}); }
        .mb-sh-primary:active, .mb-sh-btn:active { transform: scale(0.97); }
        .mb-sh-btn { transition: background ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
        .mb-sh-btn:hover { background: ${t.surface2} !important; border-color: ${t.borderStrong} !important; color: ${t.text} !important; }
        .mb-sh-btn[aria-pressed="true"] { background: ${t.navActiveBg} !important; border-color: ${t.navActiveBorder} !important; color: ${t.navActiveText} !important; }
        .mb-sh-continue:hover .mb-sh-continue-title { text-decoration: underline; text-underline-offset: 3px; }
        .mb-sh-primary:focus-visible, .mb-sh-btn:focus-visible, .mb-sh-continue:focus-visible, .mb-sh-field:focus-visible {
          outline: 2px solid ${t.accent}; outline-offset: 2px; }
        .mb-sh-search { transition: border-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-sh-search:focus { border-color: ${t.navActiveBorder} !important; outline: none; }
        .mb-sh-search::placeholder { color: ${t.text4}; }
        @keyframes mb-sh-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
        .mb-sh-tile { position: relative; display: flex; flex-direction: column; min-width: 0; cursor: pointer; outline: none;
          background: ${t.surface}; border: 1px solid ${t.border}; border-radius: ${RADIUS.xl}px; overflow: hidden;
          -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent;
          animation: mb-sh-in 420ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
          transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 220ms cubic-bezier(0.22, 1, 0.36, 1), border-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-sh-cover { position: relative; aspect-ratio: 4 / 3; overflow: hidden; border-bottom: 1px solid ${t.border}; }
        .mb-sh-img { position: relative; width: 100%; height: 100%; object-fit: contain; display: block;
          transition: transform 500ms cubic-bezier(0.22, 1, 0.36, 1); }
        .mb-sh-ambient { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
          filter: blur(18px) saturate(1.1); transform: scale(1.25); opacity: .55; pointer-events: none; }
        .mb-sh-page { position: absolute; inset: 0; padding: 14px 14px 0; font-size: ${FONT.size.xs}; line-height: 1.6;
          overflow: hidden; overflow-wrap: anywhere;
          -webkit-mask-image: linear-gradient(180deg, #000 45%, transparent 96%); mask-image: linear-gradient(180deg, #000 45%, transparent 96%); }
        .mb-sh-title { font-size: ${FONT.size.md}; font-weight: ${FONT.weight.medium}; line-height: 1.35; min-height: 2.7em;
          display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
        .mb-sh-duedot { width: 6px; height: 6px; border-radius: 50%; }
        @media (hover: hover) {
          .mb-sh-tile:hover { transform: translateY(-3px); border-color: ${t.borderStrong};
            box-shadow: 0 14px 32px -16px ${t.shadowStrong}, 0 2px 6px -2px ${t.shadow}; }
          .mb-sh-tile:hover .mb-sh-img { transform: scale(1.04); }
        }
        .mb-sh-tile--pressed { transform: scale(0.98) !important; }
        .mb-sh-tile--sel { border-color: ${t.accent}; box-shadow: 0 0 0 1px ${t.accent}; }
        .mb-sh-tile:focus-visible { box-shadow: 0 0 0 2px ${t.bg}, 0 0 0 4px ${t.accent}; }
        @media (prefers-reduced-motion: reduce) {
          .mb-sh-tile { animation: none; transition: none; }
          .mb-sh-img { transition: none; }
          .mb-sh-tile:hover, .mb-sh-tile:hover .mb-sh-img { transform: none; }
        }
      `}</style>

      <SystemHero t={t} isDark={isDark} system={system} color={color} total={total} progress={progress}
        onAdd={onAdd} onReview={onReview} continueInfo={continueInfo} onOpen={onOpen}
        heroImages={heroImages} isMobile={isMobile} />

      <div style={{ maxWidth:CONTENT_MAX_WIDTH, margin:'0 auto', boxSizing:'border-box',
        padding:`0 ${pad}px ${SPACE.xl3}px` }}>

        {total > 0 && (
          <>
            <div style={{ height:1, background:t.border, margin:`${isMobile ? SPACE.xl2 : SPACE.xl3}px 0 ${SPACE.xl}px` }} />

            <div style={{ display:'flex', alignItems:'baseline', gap:SPACE.sm, marginBottom:SPACE.md }}>
              <h2 style={{ margin:0, fontSize:FONT.size.lg, fontWeight:FONT.weight.semibold, color:t.text }}>Entries</h2>
              <span style={{ fontSize:FONT.size.sm, color:t.text4, fontVariantNumeric:'tabular-nums' }}>
                {filtered ? `${shown.length} of ${total}` : total}
              </span>
            </div>

            <div style={{ display:'flex', alignItems:'center', gap:SPACE.sm, marginBottom:SPACE.md, flexWrap:'wrap' }}>
              <label style={{ position:'relative', flex:'1 1 240px', minWidth:0, display:'block' }}>
                <span className="mb-sr-only">Search {system}</span>
                <IconSearch size={16} style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)',
                  color:t.text4, pointerEvents:'none' }} />
                <input className="mb-sh-search" value={search} onChange={e=>setSearch(e.target.value)}
                  onKeyDown={e=>{ if (e.key==='Escape' && search) { e.preventDefault(); setSearch(''); } }}
                  placeholder={`Search ${system}`} type="search" autoComplete="off" enterKeyHint="search"
                  style={{ ...control, width:'100%', padding:'0 36px 0 38px', color:t.text, outline:'none' }} />
                {search && (
                  <button type="button" onClick={()=>setSearch('')} aria-label="Clear search"
                    style={{ position:'absolute', right:4, top:'50%', transform:'translateY(-50%)', width:32, height:32,
                      border:'none', background:'none', color:t.text4, cursor:'pointer', borderRadius:RADIUS.md,
                      display:'flex', alignItems:'center', justifyContent:'center' }}>
                    <IconX size={14} />
                  </button>
                )}
              </label>

              {!bulkMode && !isMobile && (
                <select className="mb-sh-field" value={sortMode} onChange={e=>setSortMode(e.target.value)} aria-label="Sort entries"
                  style={{ ...control, padding:'0 8px 0 12px', cursor:'pointer', flexShrink:0 }}>
                  {SORT_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              )}

              <button type="button" className="mb-sh-btn" onClick={()=>setBulkMode(p=>!p)} aria-pressed={bulkMode}
                style={{ ...control, padding:'0 14px', cursor:'pointer', flexShrink:0, fontWeight:FONT.weight.medium,
                  display:'inline-flex', alignItems:'center', gap:6 }}>
                <IconCheck size={15} /> {bulkMode ? 'Done' : 'Select'}
              </button>
            </div>

            {bulkMode && (
              <div style={{ display:'flex', alignItems:'center', gap:SPACE.sm, flexWrap:'wrap', marginBottom:SPACE.md, minHeight:36 }}>
                {selected2.size > 0 ? (<>
                  <span style={{ fontSize:FONT.size.base, color:t.text, fontWeight:FONT.weight.medium,
                    fontVariantNumeric:'tabular-nums', marginRight:SPACE.xs }}>{selected2.size} selected</span>
                  <button className="mb-sh-btn" onClick={()=>bulkPin(true)} style={bulkBtn(false)}><IconPin size={14} /> Pin</button>
                  <button className="mb-sh-btn" onClick={()=>bulkPin(false)} style={bulkBtn(false)}>Unpin</button>
                  <select className="mb-sh-field" onChange={e=>{ if (e.target.value) { bulkMove(e.target.value); e.target.value=''; } }}
                    defaultValue="" aria-label="Move selected entries to another system"
                    style={{ ...bulkBtn(false), padding:'0 8px 0 12px' }}>
                    <option value="" disabled>Move to…</option>
                    {userSystems.filter(s=>s.name!==system).map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
                  </select>
                  <button className="mb-sh-btn" onClick={bulkDelete} style={bulkBtn(true)}><IconTrash size={14} /> Delete</button>
                </>) : (
                  <span style={{ fontSize:FONT.size.base, color:t.text3 }}>
                    {isMobile ? 'Tap entries to select them' : 'Click or right-click entries to select them'}
                  </span>
                )}
              </div>
            )}

            <FilterChips t={t} difficultyFilter={difficultyFilter} setDifficultyFilter={setDifficultyFilter}
              pinnedOnly={pinnedOnly} setPinnedOnly={setPinnedOnly} disabled={bulkMode} />
            <div style={{ height:SPACE.sm }} />
          </>
        )}

        {total === 0 ? (
          <EmptyState t={t} text={`No entries yet for ${system}`}>
            <button className="mb-sh-primary" onClick={onAdd} style={{ marginTop:SPACE.lg, height:40, padding:'0 16px',
              background:color, color:'#fff', border:'none', borderRadius:RADIUS.lg,
              fontSize:FONT.size.base, fontWeight:FONT.weight.semibold, cursor:'pointer',
              display:'inline-flex', alignItems:'center', gap:SPACE.sm }}>
              <IconPlus size={16} /> Add first entry
            </button>
          </EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState t={t} text="No entries match your search and filters" />
        ) : (
          // A gallery: one cover and one title per entry, four to a row on a
          // laptop, two on a phone. Re-keyed on every filter/sort change so
          // the tiles settle in again from the top.
          <div key={`${search}-${difficultyFilter}-${pinnedOnly}-${sortMode}`}
            style={{ display:'grid', gap: isMobile ? SPACE.md : SPACE.lg, paddingTop:SPACE.sm,
              gridTemplateColumns:`repeat(auto-fill, minmax(min(100%, ${isMobile ? TILE_MIN_PHONE : TILE_MIN}px), 1fr))` }}>
            {shown.map((entry, i) => (
              <EntryTile key={entry.id} t={t} entry={entry} color={color} index={i} bulkMode={bulkMode}
                isSelected={selected2.has(entry.id)} onOpen={onOpen}
                onToggleSelect={toggleSelect} onStartBulk={onStartBulk} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
