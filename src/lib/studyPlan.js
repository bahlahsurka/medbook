// lib/studyPlan.js
//
// Today's plan, worked out in one place so the Dashboard and My Profile always
// show the same number, the same days and the same finish date.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useProfile, loadProfile, examPhrase } from './profile';
import { buildPlan, parse, todayDay } from './examRoad';
import { useExamRoad } from './examRoadStore';

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, v) => { try { if (v) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); } catch { /* blocked */ } };
// The finish date the user dragged to, kept on this device.
const goalKey = (userId) => `medbook_road_goal_${userId}`;
// The exam, kept on this device so the plan still opens without a connection.
const EXAM_KEYS = ['exam', 'exam_other', 'exam_date'];
const examKey = (userId) => `medbook_road_exam_${userId}`;

/** Today, kept right when a page is left open past midnight. */
function useToday(onNewDay) {
  const [today, setToday] = useState(() => todayDay());
  useEffect(() => {
    const look = () => { const d = todayDay(); if (d !== today) { setToday(d); onNewDay(); } };
    const timer = setInterval(look, 60000);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [today, onNewDay]);
  return today;
}

/**
 * `examOnly`: ask the database for the plan only when there is an exam ahead
 * (the Dashboard; My Profile shows other things without one).
 */
export function useStudyPlan({ userId, entries, onNotify, examOnly = false }) {
  const live = useProfile();
  // Only until the real profile arrives, or while it can't be reached.
  const saved = useMemo(() => (live.profile || live.status === 'ready' ? null : read(examKey(userId))), [live.status, live.profile, userId]);
  const kept = live.status === 'error' || examOnly ? saved : null;
  const profile = live.profile || kept, profileStatus = kept ? 'ready' : live.status;
  useEffect(() => {
    if (live.status === 'ready') write(examKey(userId), Object.fromEntries(EXAM_KEYS.map(k => [k, live.profile?.[k] ?? null])));
  }, [live.status, live.profile, userId]);
  const offline = !!kept && live.status === 'error';
  useEffect(() => {
    if (!offline) return undefined;
    const again = () => loadProfile(userId);
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [offline, userId]);

  const exam = profile?.exam_date ? parse(profile.exam_date) : null;
  const api = useExamRoad(userId, onNotify, !examOnly || (exam !== null && exam > todayDay()));
  const { data: sum, load } = api;
  const today = useToday(useCallback(() => { if (!examOnly || sum) load(); }, [examOnly, sum, load]));
  const upcoming = exam !== null && exam > today;

  // Notes rated on this device today, which the summary may not have yet.
  const reviewedToday = useMemo(() => {
    const ids = new Set();
    Object.values(entries).flat().forEach(e => { if (e.last_reviewed && todayDay(new Date(e.last_reviewed)) === today) ids.add(e.id); });
    return ids;
  }, [entries, today]);

  const [picked, setPicked] = useState(() => read(goalKey(userId))); // { exam, day }: only for the exam date it was picked for
  const goal = picked && upcoming && picked.exam === exam && picked.day > today && picked.day < exam ? picked.day : null;
  const setGoal = (day) => { const v = day === null ? null : { exam, day }; setPicked(v); write(goalKey(userId), v); };
  const plan = useMemo(() => {
    if (!sum || !upcoming || !sum.systems.length) return null;
    const p = buildPlan(sum, exam, today, reviewedToday, goal);
    return p.stuck && goal !== null ? buildPlan(sum, exam, today, reviewedToday) : p; // every day before that date is off
  }, [sum, exam, upcoming, today, reviewedToday, goal]);
  const examId = profile?.exam || 'other';
  const tests = useMemo(() => (sum ? sum.tests.filter(x => x.exam === examId) : []), [sum, examId]);

  return { profile, profileStatus, api, sum, status: api.status, today, exam, examId, upcoming, name: examPhrase(profile), reviewedToday, setGoal, plan, tests };
}
