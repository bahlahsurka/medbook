import React from 'react';
import { SYS_COLOR } from '../lib/constants';
import { useTheme, RADIUS, FONT, fs } from '../lib/theme';
import { splitRich } from '../lib/highlights';
import { IconPin, IconImages } from '../lib/icons';
import NearImage from './NearImage';

// Global Search result: one row of a list panel (see App.js). The words you
// searched for are marked the way you'd mark them on paper — a highlighter
// stroke — in the title and in a snippet of the notes around the first match.
const plain = (text) => splitRich(text || '').map(r => r.t).join('');

function Marked({ text, query, isDark }) {
  const q = (query || '').trim();
  if (!q) return text;
  const lower = text.toLowerCase(); const ql = q.toLowerCase();
  const out = []; let i = 0; let k = 0;
  for (let at = lower.indexOf(ql); at !== -1; at = lower.indexOf(ql, i)) {
    if (at > i) out.push(text.slice(i, at));
    out.push(<mark key={k++} style={{ background: isDark ? 'rgba(250,204,21,.28)' : 'rgba(250,204,21,.5)', color: 'inherit',
      borderRadius: 3, padding: '0 1px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{text.slice(at, at + q.length)}</mark>);
    i = at + q.length;
  }
  if (i < text.length) out.push(text.slice(i));
  return out;
}

// The notes around the first match (or their start), on one or two lines.
function snippet(notes, query) {
  const text = plain(notes).replace(/\s+/g, ' ').trim();
  const at = query ? text.toLowerCase().indexOf(query.trim().toLowerCase()) : -1;
  if (at <= 40) return text.slice(0, 180);
  return '…' + text.slice(at - 40, at + 140);
}

function EntryCard({ entry, color, onClick, showSystem, query }) {
  const { t, isDark } = useTheme();
  const sc = showSystem ? (SYS_COLOR[entry.system] || color) : color;
  const isDue = entry.next_review && new Date(entry.next_review) <= new Date();
  // Called with THIS row's entry, so the parent can pass one stable
  // callback and React.memo below still skips untouched rows.
  const handleClick = () => onClick?.(entry);

  return (
    <div onClick={handleClick} className="mb-entrycard mb-gs-row" role="button" tabIndex={0}
      onKeyDown={e => { if (e.key === 'Enter') handleClick(); }}
      style={{ display:'flex', gap:14, alignItems:'flex-start', padding:'14px 16px', cursor:'pointer', minHeight:64 }}>

      {entry.images?.length > 0 && (
        <div style={{ width:72, height:54, borderRadius:RADIUS.sm, flexShrink:0,
          background:t.surface3, overflow:'hidden', border:`1px solid ${t.border}` }}>
          <NearImage src={entry.images[0]}
            style={{ width:'100%', height:'100%', objectFit:'cover' }} />
        </div>
      )}

      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ display:'flex', alignItems:'center', gap:6, fontSize:FONT.size.sm, color:t.text3, marginBottom:3 }}>
          {showSystem && <>
            <span aria-hidden style={{ width:7, height:7, borderRadius:4, background:sc, flexShrink:0 }} />
            <span style={{ color:sc, fontWeight:FONT.weight.semibold }}>{entry.system}</span>
          </>}
          {isDue && <span style={{ color:t.accentText, fontWeight:FONT.weight.semibold }}>{showSystem ? '· ' : ''}Due</span>}
          {entry.review_count > 0 && <span style={{ color:t.text4 }}>· Reviewed {entry.review_count}×</span>}
        </div>
        <div style={{ display:'flex', alignItems:'flex-start', gap:6 }}>
          <div style={{ fontSize:fs(16), fontWeight:FONT.weight.semibold, color:t.text, lineHeight:1.3, flex:1, overflowWrap:'anywhere' }}>
            <Marked text={entry.title || ''} query={query} isDark={isDark} />
          </div>
          {entry.pinned && <IconPin size={14} aria-label="Pinned" style={{ color:t.warn, flexShrink:0, marginTop:2 }} />}
        </div>
        {entry.notes && (
          <div style={{ fontSize:FONT.size.base, color:t.text3, marginTop:4, lineHeight:1.5,
            display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>
            <Marked text={snippet(entry.notes, query)} query={query} isDark={isDark} />
          </div>
        )}
      </div>

      <div style={{ flexShrink:0, display:'flex', flexDirection:'column', alignItems:'flex-end', gap:6, paddingTop:2,
        fontSize:FONT.size.xs, color:t.text4, fontVariantNumeric:'tabular-nums' }}>
        <span>{new Date(entry.created_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}</span>
        {entry.images?.length > 0 && (
          <span style={{ display:'inline-flex', alignItems:'center', gap:4 }}><IconImages size={12} /> {entry.images.length}</span>
        )}
      </div>
    </div>
  );
}

// Memoised: with ~250+ rows, this stops every row re-rendering on each
// keystroke. Parent must pass stable props (see App.js).
export default React.memo(EntryCard);
