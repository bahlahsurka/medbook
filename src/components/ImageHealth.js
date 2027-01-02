// components/ImageHealth.js — /owner/image-health
//
// Read-only: how many images the notes use, and which notes point at a file
// that R2 doesn't have. Counts and note IDs only. The server decides who may
// see it (api/owner-images.mjs).
import React, { useEffect, useState } from 'react';
import { useTheme, FONT, SPACE, RADIUS } from '../lib/theme';
import { ask } from './OwnerImages';

export default function ImageHealth() {
  const { t } = useTheme();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { ask({ action: 'health' }).then(setData, e => setError(e.message)); }, []);

  if (error) return <p role="alert" style={{ padding: SPACE.xl, color: t.danger }}>{error}</p>;
  if (!data) return <p role="status" style={{ padding: SPACE.xl, color: t.text2 }}>Counting images…</p>;

  const num = { margin: 0, fontSize: FONT.size.xl2, fontWeight: FONT.weight.semibold, fontVariantNumeric: 'tabular-nums' };
  const list = (title, ids) => ids.length > 0 && (
    <section style={{ marginTop: SPACE.xl }}>
      <h2 style={{ margin: 0, fontSize: FONT.size.md, fontWeight: FONT.weight.semibold, color: t.text }}>{title}</h2>
      <ul style={{ margin: `${SPACE.sm}px 0 0`, paddingLeft: SPACE.xl, fontSize: FONT.size.sm, overflowWrap: 'anywhere' }}>
        {ids.map(id => <li key={id}>{id}</li>)}
      </ul>
    </section>
  );
  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: SPACE.lg, color: t.text2, fontSize: FONT.size.md, lineHeight: 1.5 }}>
      <p style={{ margin: 0 }}>Every image your users’ notes show, compared with the files in R2. This page only reads.</p>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: SPACE.lg, margin: `${SPACE.lg}px 0 0`, padding: SPACE.xl, background: t.surface, border: `1px solid ${t.border}`, borderRadius: RADIUS.lg }}>
        {[['Notes with images', data.notes], ['Images used', data.used], ['Missing from R2', data.missing], ['Gone everywhere', data.lost.images], ['In the trash', data.inTrash]].map(([k, n]) => (
          <div key={k}><dt style={{ fontSize: FONT.size.sm, color: t.text3 }}>{k}</dt>
            <dd style={{ ...num, color: n && /Missing|Gone/.test(k) ? t.danger : t.text }}>{n === null ? 'Not set up' : n.toLocaleString()}</dd></div>
        ))}
      </dl>
      {data.missing === 0 && <p style={{ color: t.text, fontWeight: FONT.weight.semibold }}>Every image your notes use is in R2.</p>}
      {list('Gone from R2 and Supabase, in these notes', data.lost.noteIds)}
      {list('Missing from R2 but still shown from Supabase, in these notes', data.onlyInSupabase.noteIds)}
      {list('Images with an address that isn’t ours, in these notes', data.unknownAddress)}
    </div>
  );
}
