// components/OwnCardsStats.js
//
// Study stats for My Cards: the data (flashcard_review_log and the due
// forecast, via lib/ownCards/api.js) for the shared CardStatsScreen.

import { useEffect, useState } from 'react';
import * as ownCardsApi from '../lib/ownCards/api';
import CardStatsScreen from './CardStatsScreen';

export default function OwnCardsStats({ userId, onExit }) {
  const [stats, setStats] = useState(undefined); // undefined=loading, null=unavailable, else real
  const [forecast, setForecast] = useState(null); // 7 numbers, or null while loading
  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    ownCardsApi.getOwnCardsReviewStats(userId).then(s => { if (!cancelled) setStats(s); });
    ownCardsApi.getDueForecast(userId, 7).then(f => { if (!cancelled) setForecast(f); });
    return () => { cancelled = true; };
  }, [userId]);
  return (
    <CardStatsScreen title="My Cards" stats={stats} forecast={forecast} onExit={onExit}
      emptyHint="Study a folder to see stats here" />
  );
}
