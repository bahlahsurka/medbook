// components/StatsCharts.js
//
// The numbers behind the two card stats screens (My Cards and Imported
// Decks, see CardStatsScreen.js). Pure functions, so both screens compute
// streak, weekly counts and retention exactly the same way.

/** Consecutive days with >=1 review, walking back from today. Today not
 *  having a review yet doesn't zero an in-progress streak (the day isn't
 *  over) — it only breaks once yesterday is also missing. */
export function computeStreak(activeDaySet, now = new Date()) {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const cursor = new Date(today);
  if (!activeDaySet.has(cursor.getTime())) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (activeDaySet.has(cursor.getTime())) { streak++; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}

export const RATINGS = ['again', 'hard', 'good', 'easy'];

const goodShare = (list) => list.length
  ? Math.round((list.filter(r => r.rating === 'good' || r.rating === 'easy').length / list.length) * 100)
  : null;

/**
 * Everything the stats screen shows, from review-log rows
 * ({ rating, reviewed_at }, last 90 days) and the all-time total.
 * "This week" is the last 7 calendar days including today (as on Insights);
 * "last week" is the 7 days before that.
 */
export function deriveCardStats(rows, totalAllTime, now = new Date()) {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const days = [];
  for (let i = 6; i >= 0; i--) { const d = new Date(today); d.setDate(d.getDate() - i); days.push(d); }
  const weekStart = days[0].getTime();
  const lastWeekStart = weekStart - 7 * 86400_000;

  const byDay = days.map(() => ({ total: 0, again: 0, hard: 0, good: 0, easy: 0 }));
  const breakdown = { again: 0, hard: 0, good: 0, easy: 0 };
  const activeDaySet = new Set();
  const thisWeek = [], lastWeek = [];
  for (const r of rows) {
    const at = new Date(r.reviewed_at);
    const day = new Date(at); day.setHours(0, 0, 0, 0);
    activeDaySet.add(day.getTime());
    if (breakdown[r.rating] != null) breakdown[r.rating]++;
    const t = at.getTime();
    if (t >= weekStart) {
      thisWeek.push(r);
      const idx = Math.round((day.getTime() - weekStart) / 86400_000);
      if (idx >= 0 && idx < 7) { byDay[idx].total++; if (byDay[idx][r.rating] != null) byDay[idx][r.rating]++; }
    } else if (t >= lastWeekStart) lastWeek.push(r);
  }

  const retentionPct = goodShare(thisWeek);
  const lastRetentionPct = goodShare(lastWeek);
  return {
    days, byDay, breakdown,
    totalAllTime,
    hasAnyData: rows.length > 0 || totalAllTime > 0,
    streak: computeStreak(activeDaySet, now),
    studiedToday: activeDaySet.has(today.getTime()),
    weekCount: thisWeek.length,
    weekChange: thisWeek.length - lastWeek.length,
    retentionPct,
    retentionChange: retentionPct != null && lastRetentionPct != null ? retentionPct - lastRetentionPct : null,
  };
}
