// lib/profile.js
//
// The signed-in user's private profile (table: profiles, one row per user,
// owner-only by RLS; see SUPABASE_MIGRATION_PROFILES.sql). One small store,
// so the avatar, Dashboard greeting and Profile page always agree.
//
// Nothing here is ever sent to an AI provider or shown to another user.
//
// status: 'idle' | 'loading' | 'ready' | 'unavailable' (the migration hasn't
// been run) | 'error' (couldn't load). `profile` is null when the user has no
// row yet. Everything that asks questions or saves waits for 'ready', so a
// failed load can never look like a new user.
import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { squarePhoto } from './imageCompress';

export const EXAMS = [
  ['step1', 'Step 1'], ['step2ck', 'Step 2 CK'], ['step3', 'Step 3'], ['neetpg', 'NEET-PG'], ['inicet', 'INI-CET'],
  ['plab', 'PLAB'], ['dental', 'Dental'], ['university', 'University exams'], ['other', 'Other'],
].map(([value, label]) => ({ value, label }));

export const YEARS = ['1st year', '2nd year', '3rd year', '4th year', 'Final year', 'Intern', 'Graduate', 'Resident']
  .map(v => ({ value: v, label: v }));
export const DAILY_GOALS = [30, 60, 90, 120, 180, 240, 360, 480].map(m => ({ value: m, label: goalLabel(m) }));

export function goalLabel(min) {
  if (!min) return '';
  const h = Math.floor(min / 60), m = min % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ');
}

// The questions, shared by onboarding (one per screen) and the edit form.
export const FIELDS = [
  { key: 'exam', type: 'choice', options: EXAMS, label: 'Exam', question: 'Which exam are you studying for?', hint: 'You can change this any time' },
  { key: 'display_name', type: 'text', max: 80, label: 'Name', question: 'What should we call you?', autoComplete: 'given-name' },
  { key: 'exam_date', type: 'date', label: 'Exam date', question: 'When is your exam?', hint: 'A rough date is fine' },
  { key: 'college', type: 'text', max: 120, label: 'College', question: 'Where do you study?', autoComplete: 'organization' },
  { key: 'year_of_study', type: 'choice', options: YEARS, label: 'Year of study', question: 'What year are you in?' },
  { key: 'country', type: 'text', max: 60, label: 'Country', question: 'Which country are you in?', autoComplete: 'country-name' },
  { key: 'target_specialty', type: 'text', max: 80, label: 'Target specialty', question: 'Which specialty are you aiming for?' },
  { key: 'end_goal', type: 'text', max: 160, label: 'End goal', question: 'What are you working towards?', hint: 'One line, in your own words' },
  { key: 'daily_goal_minutes', type: 'choice', options: DAILY_GOALS, label: 'Daily study time', question: 'How long do you want to study each day?' },
];

const COLUMNS = [...FIELDS.map(f => f.key), 'exam_other', 'avatar_path', 'onboarded_at'];

/** Only known columns, trimmed; empty answers become null. */
export function cleanProfile(patch) {
  const out = {};
  for (const k of COLUMNS) {
    if (!(k in patch)) continue;
    const v = typeof patch[k] === 'string' ? patch[k].trim() : patch[k];
    out[k] = v === '' || v === undefined ? null : v;
  }
  if ('exam' in out && out.exam !== 'other') out.exam_other = null;
  return out;
}

export function examLabel(p) {
  if (!p?.exam) return '';
  if (p.exam === 'other') return p.exam_other || 'your exam';
  return EXAMS.find(e => e.value === p.exam)?.label || '';
}

/** The exam mid-sentence: "Step 2 CK", "your dental exam", "your exam". */
export function examPhrase(p) {
  return { dental: 'your dental exam', university: 'your university exams' }[p?.exam] || examLabel(p) || 'your exam';
}

/** Date-only strings are local calendar days, never UTC midnights. */
export function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
/** Whole calendar days until the exam (0 = today, negative = passed), or null. */
export function daysUntilExam(p, now = new Date()) {
  const d = parseDay(p?.exam_date);
  if (!d) return null;
  return Math.round((d - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
/** "84 days to Step 2 CK", "Step 2 CK is today", or '' without an upcoming date. */
export function countdownText(p, now) {
  const n = daysUntilExam(p, now);
  if (n === null || n < 0) return '';
  const exam = examPhrase(p);
  return n === 0 ? `Today is ${exam}` : `${n} day${n === 1 ? '' : 's'} to ${exam}`;
}

/** Their chosen name, else the one from Google sign-in, else ''. */
export function displayName(p, user) {
  return p?.display_name || user?.user_metadata?.full_name || user?.user_metadata?.name || '';
}
export function initials(name, email) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  const chars = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return (chars.map(w => Array.from(w)[0]).join('') || (email || '').charAt(0) || '·').toUpperCase();
}

// ── Store ───────────────────────────────────────────────────────────────────
const EMPTY = { userId: null, status: 'idle', profile: null, avatarUrl: null };
let state = EMPTY;
const listeners = new Set();
const set = (patch) => { state = { ...state, ...patch }; listeners.forEach(fn => fn()); };
const dropAvatar = () => { if (state.avatarUrl) URL.revokeObjectURL(state.avatarUrl); };

export const getProfileState = () => state;
export function useProfile() {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => listeners.delete(fn); }, getProfileState, getProfileState);
}

const missingTable = (e) => e?.code === 'PGRST205' || e?.code === '42P01' || /could not find the table/i.test(e?.message || '');

export async function loadProfile(userId) {
  if (state.userId !== userId) { dropAvatar(); state = EMPTY; }
  if (!userId) { set({}); return; }
  set({ userId, status: 'loading' });
  let res;
  try { res = await supabase.from('profiles').select('*').eq('user_id', userId).maybeSingle(); }
  catch (e) { res = { error: e }; }
  if (state.userId !== userId) return; // signed out or switched meanwhile
  if (res.error) { set({ status: missingTable(res.error) ? 'unavailable' : 'error' }); return; }
  set({ status: 'ready', profile: res.data || null });
  loadAvatar(userId, res.data?.avatar_path);
}

// Private bucket: the file is downloaded with the user's own session, so no
// link to the photo exists that anyone else could open.
async function loadAvatar(userId, path) {
  if (!path) return;
  const { data } = await supabase.storage.from('avatars').download(path).catch(() => ({ data: null }));
  if (!data || state.userId !== userId || state.profile?.avatar_path !== path) return;
  dropAvatar();
  set({ avatarUrl: URL.createObjectURL(data) });
}

/** Saves only the given fields. Throws with a readable message. */
export async function saveProfile(userId, patch) {
  const row = { user_id: userId, ...cleanProfile(patch), updated_at: new Date().toISOString() };
  const { data, error } = await supabase.from('profiles').upsert(row, { onConflict: 'user_id' }).select().single();
  if (error) throw new Error("Couldn't save your profile. Check your connection and try again.");
  if (state.userId === userId) set({ status: 'ready', profile: data });
  return data;
}

/** Resized and re-encoded here first (which also strips location data), then uploaded. */
export async function saveAvatar(userId, file) {
  const old = state.profile?.avatar_path;
  const photo = await squarePhoto(file);
  const path = `${userId}/${Date.now()}.jpg`;
  const { error } = await supabase.storage.from('avatars').upload(path, photo, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw new Error("Couldn't upload the photo. Check your connection and try again.");
  await saveProfile(userId, { avatar_path: path });
  dropAvatar();
  set({ avatarUrl: URL.createObjectURL(photo) });
  if (old) supabase.storage.from('avatars').remove([old]).catch(() => {});
}
export async function removeAvatar(userId) {
  const old = state.profile?.avatar_path;
  await saveProfile(userId, { avatar_path: null });
  dropAvatar();
  set({ avatarUrl: null });
  if (old) supabase.storage.from('avatars').remove([old]).catch(() => {});
}
