// components/SystemHome.js
//
// The System page. The header's backdrop is generative: contour lines drawn
// from the system's own name and tinted with its colour, plus one line icon
// for the subject (components/systemHeader). It used to be a collage of the
// system's entry photos, but those are question-bank screenshots: the
// collage was noisy, washed out in light mode, put readable question text
// behind the title, and left systems without photos bare. Photos are still
// available as a cover ("Edit cover"), but only blurred and tinted.
//
// All data/behaviour here is exactly what App.js already computed and
// owned before this component existed (sysEntries, activeSystemProgress,
// bulk selection, filters, search) — this file is presentational
// composition + the one derived addition ("Continue Studying", computed
// from next_review/review_count that already exist) and a client-side sort
// mode that doesn't touch persistence.
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { SPACE, RADIUS, FONT, MOTION, fs } from '../lib/theme';
import ShareDialog from './sharing/ShareDialog';
import { IconRepeat, IconPlus, IconChevronRight, IconInbox, IconSearch, IconCheck, IconPin, IconTrash, IconImages, IconShare } from '../lib/icons';
import { readableTint } from '../lib/backdropColor';
import { resolveSystemIcon } from '../lib/systemIcons/keywords';
import { useStillBackdrops } from '../lib/motionPrefs';
import PatternBackdrop from './systemHeader/PatternBackdrop';
import SystemIcon, { SYSTEM_ICON_CSS } from './systemHeader/SystemIcon';
import useAmbientRunning, { useScrolling } from './systemHeader/useAmbientRunning';
import EditCoverSheet, { coverModeOf } from './systemHeader/EditCoverSheet';
import { SYSTEM_BLURBS } from '../lib/systemContent';
import { splitRich } from '../lib/highlights';
import FilterChips from './FilterChips';
import ClearInputButton from './ClearInputButton';
import NearImage from './NearImage';
import { imageSrc } from '../lib/imageUrl';

// One comfortable reading column: wide enough for a thumbnail, a title and a
// line of notes side by side, narrow enough that the eye never travels far.
const CONTENT_MAX_WIDTH = 1040;
// Phone: the icon's distance from the column's right edge (clear of Edit cover).
const PHONE_ICON_RIGHT = 52;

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

// The "My photos" cover: the most recent entry photo. Entry photos are
// question-bank screenshots, so it is only ever shown heavily blurred and
// tinted (see CoverPhoto), never as readable content.
function latestEntryImage(allEntries) {
  let best = null;
  for (const e of allEntries) {
    if (e.images?.length && (!best || new Date(e.created_at) > new Date(best.created_at))) best = e;
  }
  return best?.images[0] || null;
}

// A photo cover: blurred well past legibility (a static filter, drawn once),
// tinted with the system colour, and faded out under the title the same way
// the pattern is, so the text sits on calm, flat colour.
function CoverPhoto({ t, src, tint, isDark, isMobile }) {
  return (
    <div aria-hidden="true" className="mb-bd-fade" style={{ position:'absolute', inset:0, overflow:'hidden', pointerEvents:'none' }}>
      <img src={imageSrc(src)} alt="" decoding="async" style={{ position:'absolute', inset:'-10%', width:'120%', height:'120%', objectFit:'cover',
        filter:'blur(28px) saturate(0.85)', opacity: isDark ? 0.5 : 0.55 }} />
      <div style={{ position:'absolute', inset:0, background:tint, opacity: isDark ? 0.22 : 0.16, mixBlendMode: isDark ? 'normal' : 'multiply' }} />
      <div style={{ position:'absolute', inset:0, background: isMobile
        ? `linear-gradient(180deg, ${t.bg}d9 0%, ${t.bg}f2 45%, ${t.bg} 100%)`
        : `linear-gradient(90deg, ${t.bg} 0%, ${t.bg}f5 38%, ${t.bg}99 62%, ${t.bg}33 100%), linear-gradient(0deg, ${t.bg} 0%, ${t.bg}00 55%)` }} />
    </div>
  );
}

// The header. Not an enclosing card: the backdrop (generative contour
// pattern, or a blurred photo if the user chose one) fills the block and the
// text sits on top of it like the opening of a chapter: a small label, the
// system name, a one-line description, the review-state line, then actions.
// The icon sits to the right, never behind the text.
function SystemHero({ t, system, systemObj, color, total, progress, onAdd, onReview, onShare, continueInfo, onOpen, allEntries, isDark, isMobile, onEditCover }) {
  const blurb = SYSTEM_BLURBS[system];
  const heroRef = useRef(null);
  const still = useStillBackdrops();
  const running = useAmbientRunning(heroRef, still);
  const scrolling = useScrolling();
  const mode = coverModeOf(systemObj);
  const photo = mode === 'photos' ? latestEntryImage(allEntries) : mode === 'upload' ? systemObj?.coverImage : null;
  const showIcon = mode === 'animated';
  const icon = resolveSystemIcon(systemObj || { name: system });
  const tint = readableTint(color, t.bg, isDark, 3);
  // Secondary text on the backdrop: the page's muted grey is ~3.9:1 on the
  // light background, so the header uses a darker step there (≥4.5:1).
  const muted = isDark ? t.text3 : '#545b66';
  const iconSize = isMobile ? 52 : 128;

  return (
    <div ref={heroRef} className="mb-sh-hero" style={{ position:'relative', minHeight: isMobile ? 240 : 300, overflow:'hidden' }}>
      {photo
        ? <CoverPhoto t={t} src={photo} tint={tint} isDark={isDark} isMobile={isMobile} />
        : <div className="mb-bd-fade" style={{ position:'absolute', inset:0 }}>
            <PatternBackdrop name={system} tint={tint} isDark={isDark} isMobile={isMobile} running={running && !scrolling} heroRef={heroRef} />
          </div>}
      <div className="mb-stagger" style={{ position:'relative', maxWidth:CONTENT_MAX_WIDTH, margin:'0 auto', boxSizing:'border-box',
        padding: isMobile ? `${SPACE.xl2}px ${SPACE.lg}px 0` : `${SPACE.xl4}px ${SPACE.xl3}px 0` }}>
        <div style={{ display:'flex', alignItems:'center', gap:SPACE.sm, marginBottom:SPACE.md, minHeight:20 }}>
          <span data-bd-text="" style={{ display:'inline-flex', alignItems:'center', gap:SPACE.sm }}>
            <span style={{ width:8, height:8, borderRadius:RADIUS.circle, background:color, flexShrink:0 }} />
            <span style={{ fontSize:FONT.size.sm, fontWeight:FONT.weight.medium, color:muted }}>System</span>
          </span>
        </div>

        <h1 style={{ margin:0, fontSize: isMobile?fs(28):fs(40), fontWeight:FONT.weight.semibold,
          color:t.text, letterSpacing:'-0.02em', lineHeight:1.1,
          paddingRight: showIcon ? (isMobile ? PHONE_ICON_RIGHT + iconSize - SPACE.lg + SPACE.sm : iconSize + SPACE.xl3) : 0 }}>
          <span data-bd-text="">{system}</span>
        </h1>

        {blurb && (
          <p data-bd-text="" style={{ margin:`${SPACE.md}px 0 0`, fontSize:FONT.size.md, color:muted,
            lineHeight:FONT.leading.relaxed, maxWidth:480 }}>
            {blurb}
          </p>
        )}

        <div style={{ marginTop:SPACE.lg, fontSize:FONT.size.sm, color:muted, fontVariantNumeric:'tabular-nums' }}>
          <span data-bd-text="">
            {total} {total===1?'entry':'entries'}
            {total > 0 && (<>
              {progress.due > 0 && <span style={{ color:t.text, fontWeight:FONT.weight.medium }}> · {progress.due} due</span>}
              {' · '}{progress.reviewed} of {total} reviewed
            </>)}
          </span>
        </div>
        {total > 0 && (
          <div aria-hidden style={{ marginTop:SPACE.sm, maxWidth:360, height:6, borderRadius:3, background:t.surface3, overflow:'hidden' }}>
            <div className="mb-grow-x" style={{ height:'100%', width:`${Math.round(100 * progress.reviewed / total)}%`, background:color, borderRadius:3 }} />
          </div>
        )}

        <div style={{ marginTop: isMobile ? SPACE.lg : SPACE.xl, display:'flex', alignItems:'center', gap:SPACE.sm, flexWrap:'wrap' }}>
          <button data-bd-text="" className="mb-sh-primary" onClick={onAdd} style={{
            height:40, padding:'0 16px', background:color, color:'#fff', border:'none', borderRadius:RADIUS.lg,
            fontSize:FONT.size.base, fontWeight:FONT.weight.semibold, cursor:'pointer',
            display:'inline-flex', alignItems:'center', gap:SPACE.sm }}>
            <IconPlus size={16} /> Add entry
          </button>
          {total > 0 && (
            <button data-bd-text="" className="mb-sh-btn" onClick={onReview} style={{
              height:40, padding:'0 16px', background:t.surface, color:t.text2, border:`1px solid ${t.border}`,
              borderRadius:RADIUS.lg, fontSize:FONT.size.base, fontWeight:FONT.weight.medium, cursor:'pointer',
              display:'inline-flex', alignItems:'center', gap:SPACE.sm }}>
              <IconRepeat size={16} /> Review
            </button>
          )}
          {total > 0 && (
            <button data-bd-text="" className="mb-sh-btn" onClick={onShare} style={{
              height:40, padding:'0 16px', background:t.surface, color:t.text2, border:`1px solid ${t.border}`,
              borderRadius:RADIUS.lg, fontSize:FONT.size.base, fontWeight:FONT.weight.medium, cursor:'pointer',
              display:'inline-flex', alignItems:'center', gap:SPACE.sm }}>
              <IconShare size={16} /> Share
            </button>
          )}
          {continueInfo && (
            <button data-bd-text="" className="mb-sh-continue" onClick={()=>onOpen(continueInfo.entry)} style={{
              height:40, background:'none', border:'none', padding:'0 4px', cursor:'pointer', minWidth:0,
              display:'inline-flex', alignItems:'center', gap:6, fontSize:FONT.size.base, color:muted }}>
              <span style={{ flexShrink:0 }}>{continueInfo.reason==='due' ? 'Continue' : 'Pick up next'}</span>
              <span className="mb-sh-continue-title" style={{ color:t.text, fontWeight:FONT.weight.medium,
                maxWidth: isMobile ? 200 : 240, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                {continueInfo.entry.title}
              </span>
              <IconChevronRight size={14} style={{ flexShrink:0, color:t.text4 }} />
            </button>
          )}
        </div>

        {showIcon && (
          // Phone: up on the label row, left of the Edit cover button, so it
          // sits beside the title only (never beside the description).
          <div style={{ position:'absolute', right: isMobile ? PHONE_ICON_RIGHT : SPACE.xl3,
            top: isMobile ? SPACE.lg : '50%', transform: isMobile ? 'none' : 'translateY(-38%)' }}>
            <SystemIcon id={icon.id} color={tint} size={iconSize} still={still} running={running} label="" />
          </div>
        )}

        <button type="button" className="mb-sh-cover" onClick={onEditCover} aria-label="Edit cover" title="Edit cover"
          style={{ position:'absolute', top: isMobile ? SPACE.lg : SPACE.xl2, right: isMobile ? SPACE.sm : SPACE.lg,
            width:36, height:36, borderRadius:RADIUS.circle, border:'none', background:'transparent', color:t.text4,
            cursor:'pointer', display:'grid', placeItems:'center' }}>
          <IconImages size={16} />
        </button>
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
// Only the first screenful of cards staggers in; anything further down just
// fades, so a long list never makes you wait for it.
const STAGGER_MAX = 14;
const STAGGER_MS = 20;

// One entry as a compact card in a single list: a small thumbnail (the
// whole image, over a soft blurred fill of itself), the title, one line of
// notes, and on the right only the date and whether it's due. Entries
// without a photo simply have no thumbnail, as before.
//
// Long-press (touch) / right-click (desktop) enters bulk-select mode —
// verbatim behaviour from the earlier card version, memoised for the same
// reason it was before: with hundreds of entries, this stops every card
// re-rendering on each keystroke/selection change. Parent must keep passing
// stable callback props.
const EntryCard = React.memo(function EntryCard({ t, entry, color, isDark, index, bulkMode, isSelected, onOpen, onToggleSelect, onStartBulk, isMobile }) {
  const timer = useRef(null);
  const moved = useRef(false);
  const fired = useRef(false);
  const startXY = useRef({ x:0, y:0 });
  const [pressed, setPressed] = useState(false);

  const HOLD_MS = 650;
  const MOVE_TOLERANCE_PX = 10;

  // The pressed look waits a beat: a finger that lands and moves is a
  // scroll, and shrinking the card under it made scrolling feel sticky.
  const pressTimer = useRef(null);
  const clearTimers = () => { clearTimeout(timer.current); clearTimeout(pressTimer.current); };
  useEffect(() => clearTimers, []);
  const startPress = (e) => {
    const t0 = e.touches?.[0];
    startXY.current = t0 ? { x:t0.clientX, y:t0.clientY } : { x:0, y:0 };
    moved.current = false; fired.current = false;
    clearTimers();
    pressTimer.current = setTimeout(() => { if (!moved.current) setPressed(true); }, 110);
    timer.current = setTimeout(() => { if (!moved.current) { fired.current = true; onStartBulk(entry.id); } }, HOLD_MS);
  };
  const endPress = () => { clearTimers(); setPressed(false); };
  const cancelPress = () => { clearTimers(); setPressed(false); };
  const trackMove = (e) => {
    if (moved.current) return;
    const t0 = e.touches?.[0];
    if (!t0) return;
    const dx = t0.clientX - startXY.current.x, dy = t0.clientY - startXY.current.y;
    if (Math.hypot(dx, dy) > MOVE_TOLERANCE_PX) { moved.current = true; clearTimers(); setPressed(false); }
  };

  const tap = () => { if (bulkMode) onToggleSelect(entry.id); else onOpen(entry); };
  const handleClick = () => { if (fired.current) { fired.current = false; return; } tap(); };
  const onKeyDown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } };

  const isDue = entry.next_review && new Date(entry.next_review) <= new Date();
  const img = entry.images?.[0];
  const thumbW = isMobile ? 64 : 80;

  return (
    <div data-bulk-card role="button" tabIndex={0} aria-pressed={bulkMode ? isSelected : undefined}
      aria-label={`${entry.title}${isDue ? ', due for review' : ''}${entry.pinned ? ', pinned' : ''}`}
      className={`mb-sh-card${isSelected ? ' mb-sh-card--sel' : ''}${pressed ? ' mb-sh-card--pressed' : ''}`}
      style={{ '--mb-i': Math.min(index, STAGGER_MAX),
        // Rows with and without a photo are the same height.
        padding: isMobile ? 12 : '12px 16px', gap: isMobile ? 12 : 16, minHeight: Math.round(thumbW * 0.75) + 24 }}
      onClick={handleClick} onKeyDown={onKeyDown}
      onContextMenu={e=>{e.preventDefault();fired.current=true;onStartBulk(entry.id);}}
      onMouseDown={()=>setPressed(true)} onMouseUp={()=>setPressed(false)} onMouseLeave={()=>setPressed(false)}
      onTouchStart={startPress} onTouchEnd={endPress} onTouchMove={trackMove} onTouchCancel={cancelPress}>

      {bulkMode && (
        <span aria-hidden style={{ width:20, height:20, flexShrink:0, alignSelf:'center', borderRadius:RADIUS.sm, boxSizing:'border-box',
          background:isSelected ? t.accent : t.surface, border:`1.5px solid ${isSelected ? t.accent : t.borderStrong}`,
          color:'#fff', display:'flex', alignItems:'center', justifyContent:'center',
          transition:`background ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}` }}>
          {isSelected && <IconCheck size={13} />}
        </span>
      )}

      {img && (
        <div className="mb-sh-thumb" style={{ width:thumbW, height:Math.round(thumbW * 0.75) }}>
          {/* The same image, blurred, fills whatever space the whole
              (uncropped) image leaves at its sides. */}
          <NearImage className="mb-sh-img" src={img} />
        </div>
      )}

      <div style={{ flex:1, minWidth:0, alignSelf:'center' }}>
        <div className="mb-sh-title" style={{ WebkitLineClamp: isMobile ? 2 : 1, color:t.text }}>
          {entry.title}
          {entry.pinned && <IconPin size={13} aria-hidden style={{ color:t.text4, marginLeft:6, verticalAlign:'-1px' }} />}
        </div>
        {entry.notes && (
          <div className="mb-sh-notes" style={{ color:t.text3 }}>
            {/* Plain words only: a note that opens with a heading or bold
                text must not make its row louder or taller than the rest. */}
            {splitRich(entry.notes.slice(0, 400)).map(r => r.t).join('').replace(/\s+/g, ' ').trim()}
          </div>
        )}
      </div>

      <div style={{ flexShrink:0, alignSelf:'flex-start', display:'flex', flexDirection:'column', alignItems:'flex-end', gap:6,
        paddingTop:2, fontSize:FONT.size.xs, color:t.text4, fontVariantNumeric:'tabular-nums', lineHeight:1.3 }}>
        <span>{fmtDay(entry.created_at)}</span>
        {isDue && (
          <span style={{ display:'inline-flex', alignItems:'center', gap:5, color:t.accentText, fontWeight:FONT.weight.medium }}>
            <span aria-hidden style={{ width:6, height:6, borderRadius:'50%', background:t.accent }} />Due
          </span>
        )}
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
  onAdd, onReview, userSystems, bulkPin, bulkMove, bulkDelete, isMobile, userId, onSaveSystemCover,
}) {
  const [sortMode, setSortMode] = useState('recent');
  const total = allEntries.length;

  const continueInfo = useMemo(() => (total > 0 ? pickContinueEntry(allEntries) : null), [allEntries, total]);
  const shown = useMemo(() => sortEntries(sysEntries, sortMode), [sysEntries, sortMode]);
  const [coverOpen, setCoverOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const systemObj = useMemo(() => userSystems?.find(s => s.name === system) || { name: system, color }, [userSystems, system, color]);
  const filtered = shown.length !== total;
  const pad = isMobile ? SPACE.lg : SPACE.xl3;

  const control = { height:40, boxSizing:'border-box', borderRadius:RADIUS.lg, border:`1px solid ${t.border}`,
    background:t.surface, color:t.text2, fontSize:FONT.size.base, fontFamily:'inherit' };
  const bulkBtn = (danger) => ({ ...control, height:36, padding:'0 12px', cursor:'pointer', flexShrink:0,
    display:'inline-flex', alignItems:'center', gap:6, fontWeight:FONT.weight.medium,
    color: danger ? t.danger : t.text2 });

  return (
    <div className="mb-sh-root">
      <style>{`
        .mb-sh-primary { transition: filter ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
        .mb-sh-primary:hover { filter: brightness(${isDark ? 1.1 : 0.94}); }
        .mb-sh-primary:active, .mb-sh-btn:active { transform: scale(0.97); }
        .mb-sh-btn { transition: background ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
        .mb-sh-btn:hover { background: ${t.surface2} !important; border-color: ${t.borderStrong} !important; color: ${t.text} !important; }
        .mb-sh-btn[aria-pressed="true"] { background: ${t.navActiveBg} !important; border-color: ${t.navActiveBorder} !important; color: ${t.navActiveText} !important; }
        .mb-sh-continue:hover .mb-sh-continue-title { text-decoration: underline; text-underline-offset: 3px; }
        /* Header backdrop: arrives with a plain fade (no movement), then the
           pattern drifts on its own. Opacity only, so it also runs in still mode. */
        @keyframes mb-bd-in { from { opacity: 0; } }
        .mb-bd-fade { animation: mb-bd-in 700ms cubic-bezier(0.23, 1, 0.32, 1) backwards; }
        ${SYSTEM_ICON_CSS}
        .mb-sh-cover { transition: background ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}, transform 160ms cubic-bezier(0.23, 1, 0.32, 1); }
        .mb-sh-cover:active { transform: scale(0.94); }
        @media (hover: hover) and (pointer: fine) { .mb-sh-cover:hover { background: ${t.surface2}; color: ${t.text2}; } }
        .mb-sh-cover:focus-visible { outline: 2px solid ${t.accent}; outline-offset: 2px; color: ${t.text2}; }
        .mb-sh-primary:focus-visible, .mb-sh-btn:focus-visible, .mb-sh-continue:focus-visible, .mb-sh-field:focus-visible {
          outline: 2px solid ${t.accent}; outline-offset: 2px; }
        .mb-sh-search { transition: border-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-sh-search:focus { border-color: ${t.navActiveBorder} !important; outline: none; }
        .mb-sh-search::placeholder { color: ${t.text4}; }
        @keyframes mb-sh-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
        .mb-sh-card { position: relative; display: flex; align-items: center; min-width: 0; cursor: pointer; outline: none;
          background: ${t.surface}; border: 1px solid ${t.border}; border-radius: 18px;
          -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent;
          animation: mb-sh-in 380ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
          animation-delay: calc(var(--mb-i, 0) * ${STAGGER_MS}ms);
          transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 200ms cubic-bezier(0.22, 1, 0.36, 1), border-color ${MOTION.fast} ${MOTION.ease}; }
        .mb-sh-thumb { position: relative; flex-shrink: 0; border-radius: 14px; overflow: hidden; background: ${t.surface2};
          box-shadow: inset 0 0 0 1px ${t.border}; }
        .mb-sh-img { position: relative; width: 100%; height: 100%; object-fit: contain; display: block; }
        .mb-sh-title { font-size: ${fs(15)}; font-weight: ${FONT.weight.medium}; line-height: 1.35;
          display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
        .mb-sh-notes { margin-top: 4px; font-size: ${FONT.size.base}; line-height: 1.45;
          overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        @media (hover: hover) {
          .mb-sh-card:hover { transform: translateY(-1px); border-color: ${t.borderStrong};
            box-shadow: 0 8px 20px -12px ${t.shadowStrong}; }
        }
        /* Entries are rows of one list panel, split by hairlines. */
        .mb-sh-list .mb-sh-card { border: none; border-radius: 0; background: transparent; }
        .mb-sh-list .mb-sh-card + .mb-sh-card { border-top: 1px solid ${t.border}; }
        @media (hover: hover) {
          .mb-sh-list .mb-sh-card:hover { transform: none; box-shadow: none; background: ${t.surface2}; border-color: ${t.border}; }
        }
        .mb-sh-list .mb-sh-card--sel { box-shadow: inset 0 0 0 2px ${t.accent}; }
        .mb-sh-card--pressed { transform: scale(0.99) !important; }
        .mb-sh-card--sel { border-color: ${t.accent}; box-shadow: 0 0 0 1px ${t.accent}; }
        .mb-sh-card:focus-visible { box-shadow: 0 0 0 2px ${t.bg}, 0 0 0 4px ${t.accent}; }
        @media (pointer: coarse) {
          .mb-sh-root button:not(.mb-sh-card), .mb-sh-root select { min-height: 44px; }
          .mb-sh-root .mb-sh-cover { min-width: 44px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .mb-sh-card { animation: none; transition: none; }
          .mb-sh-card:hover { transform: none; }
        }
      `}</style>

      <SystemHero t={t} isDark={isDark} system={system} color={color} total={total} progress={progress}
        onAdd={onAdd} onReview={onReview} onShare={() => setSharing(true)} continueInfo={continueInfo} onOpen={onOpen}
        allEntries={allEntries} systemObj={systemObj} isMobile={isMobile} onEditCover={() => setCoverOpen(true)} />
      {coverOpen && (
        <EditCoverSheet t={t} system={systemObj} color={color} userId={userId}
          onSave={(patch) => onSaveSystemCover(system, patch)} onClose={() => setCoverOpen(false)} />
      )}

      {sharing && <ShareDialog what={{ kind:'system', name:system, entries:allEntries }} onClose={() => setSharing(false)} />}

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
                <ClearInputButton value={search} onClear={()=>setSearch('')} right={8} />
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
          // One list, one card per entry. Re-keyed on every filter/sort
          // change so the cards settle in again from the top.
          <div key={`${search}-${difficultyFilter}-${pinnedOnly}-${sortMode}`}
            className="mb-sh-list"
            style={{ display:'flex', flexDirection:'column', marginTop:SPACE.xs, background:t.surface,
              border:`1px solid ${t.border}`, borderRadius:20, overflow:'hidden' }}>
            {shown.map((entry, i) => (
              <EntryCard key={entry.id} t={t} entry={entry} color={color} isDark={isDark} index={i} bulkMode={bulkMode} isMobile={isMobile}
                isSelected={selected2.has(entry.id)} onOpen={onOpen}
                onToggleSelect={toggleSelect} onStartBulk={onStartBulk} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
