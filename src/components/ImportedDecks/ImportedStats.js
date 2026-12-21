// components/ImportedDecks/ImportedStats.js
//
// Study stats for Imported Decks: the data (imported_review_log, one row
// per rating, written by api.rateCard()) for the shared CardStatsScreen.

import { useEffect, useState } from 'react';
import * as api from '../../lib/importedDecks/api';
import CardStatsScreen from '../CardStatsScreen';

const UNAVAILABLE = {
  text: "Stats aren't set up on this database yet",
  sub: 'Run SUPABASE_MIGRATION_IMPORTED_REVIEW_LOG.sql in Supabase, then rate a few cards to see this fill in.',
};

export default function ImportedStats({ userId, onExit }) {
  const [stats, setStats] = useState(undefined); // undefined=loading, null=unavailable, else real
  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    api.getImportedReviewStats(userId).then(s => { if (!cancelled) setStats(s); });
    return () => { cancelled = true; };
  }, [userId]);
  return (
    <CardStatsScreen title="Imported Decks" stats={stats} onExit={onExit}
      emptyHint="Study a deck to see stats here" unavailable={UNAVAILABLE} />
  );
}
