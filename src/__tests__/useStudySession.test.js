// The app-wide study timer: no time lost, none counted twice, few requests.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useStudySession, flushStudySessionNow } from '../lib/useStudySession';

global.IS_REACT_ACT_ENVIRONMENT = true;

function mockFetch(answer = () => ({ ok: true, status: 201 })) {
  const calls = [];
  global.fetch = jest.fn((url, opts) => {
    calls.push({ url, opts, row: JSON.parse(opts.body)[0] });
    try { return Promise.resolve(answer(calls.length)); } catch (e) { return Promise.reject(e); }
  });
  return calls;
}

function Harness({ active = true, userId = 'u1', token = 'fake-access-token' }) {
  useStudySession(active, userId, 'app', token);
  return null;
}

let container, root, unmounted;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  unmounted = false;
  localStorage.clear();
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 5, 10, 12));
  setHidden(false);
});
afterEach(async () => {
  // Unmounting runs the hook's own cleanup (removes its visibilitychange/
  // pagehide listeners) — without this, a still-mounted instance from an
  // earlier test keeps reacting to the NEXT test's dispatched events too,
  // since they're both listening on the same global `document`/`window`.
  // Guarded since the unmount test below already unmounts itself.
  if (!unmounted) await act(async () => { root.unmount(); });
  jest.useRealTimers();
  document.body.removeChild(container);
  container = null;
});

function setHidden(hidden) {
  Object.defineProperty(document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

const show = (props) => act(() => { root.render(<Harness {...props} />); });
const pass = (s) => act(async () => { jest.advanceTimersByTime(s * 1000); });
const hide = () => act(async () => { setHidden(true); });
const back = () => act(async () => { setHidden(false); });
const total = (calls) => [...new Map(calls.map(c => [c.row.id, c.row.duration_seconds])).values()].reduce((a, b) => a + b, 0);

test('ten minutes of studying is two requests, sent so they survive a closing page', async () => {
  const calls = mockFetch();
  show();
  await pass(600);
  expect(calls.map(c => c.row.duration_seconds)).toEqual([300, 300]);
  expect(calls[0].row).toMatchObject({ user_id: 'u1', context: 'app', started_at: new Date(2026, 5, 10, 12).toISOString() });
  expect(calls[0].opts.keepalive).toBe(true);
  expect(calls[0].opts.headers.Authorization).toBe('Bearer fake-access-token');
});

test('quick app switches cost no requests and lose no time', async () => {
  const calls = mockFetch();
  show();
  for (let i = 0; i < 5; i++) { await pass(11); await hide(); await pass(40); await back(); }
  expect(calls).toHaveLength(0);
  await pass(6); await hide();
  expect(calls.map(c => c.row.duration_seconds)).toEqual([61]);
});

test('stretches under half a second add up instead of rounding to zero', async () => {
  const calls = mockFetch();
  show();
  for (let i = 0; i < 15; i++) { await pass(0.3); await hide(); await pass(0.2); await back(); }
  await pass(1);
  await act(async () => { await flushStudySessionNow(); });
  expect(calls.map(c => c.row.duration_seconds)).toEqual([6]);
});

test('time left on the device is counted the next time the app opens', async () => {
  const calls = mockFetch();
  show();
  await pass(40);
  await act(async () => { root.unmount(); });
  root = createRoot(container);
  show();
  await pass(20); await hide();
  expect(calls.map(c => c.row.duration_seconds)).toEqual([60]);
});

test('a sudden kill loses less than one 30-second step', async () => {
  mockFetch();
  show();
  await pass(95);
  expect(JSON.parse(localStorage.getItem('medbook_study_time_u1')).ms).toBe(90000);
});

test('time left over from yesterday stays on yesterday', async () => {
  const calls = mockFetch();
  show();
  await pass(45); await hide();
  jest.setSystemTime(new Date(2026, 5, 11, 9));
  await back();
  expect(calls.map(c => [c.row.duration_seconds, new Date(c.row.started_at).getDate()])).toEqual([[45, 10]]);
  await pass(60); await hide();
  expect(new Date(calls[1].row.started_at).getDate()).toBe(11);
});

test('offline: kept, then sent once when the connection is back', async () => {
  let online = false;
  const calls = mockFetch(() => { if (!online) throw new Error('offline'); return { ok: true, status: 201 }; });
  show();
  await pass(420);
  const failed = calls.length;
  online = true;
  await pass(30);
  const sent = calls.slice(failed);
  expect(sent.map(c => c.row.duration_seconds)).toEqual([300]);
  expect(sent[0].row.id).toBe(calls[0].row.id);
  await pass(60);
  expect(calls).toHaveLength(failed + 1);
});

test('an answer that got lost is not counted twice, and an expired sign-in is tried again', async () => {
  const answers = [{ ok: false, status: 401 }, { ok: false, status: 409 }];
  const calls = mockFetch((n) => answers[n - 1] || { ok: true, status: 201 });
  show();
  await pass(300);
  await pass(30);
  expect(calls[1].row.id).toBe(calls[0].row.id);
  await pass(240);
  expect(calls).toHaveLength(2);
  await pass(60);
  expect(total(calls)).toBe(600);
});

test('asked for now: sends at once, keeps counting, ignores under five seconds', async () => {
  const calls = mockFetch();
  show();
  await pass(3);
  await act(async () => { await flushStudySessionNow(); });
  expect(calls).toHaveLength(0);
  await pass(9);
  await act(async () => { await flushStudySessionNow(); });
  await pass(8);
  await act(async () => { await flushStudySessionNow(); });
  expect(calls.map(c => c.row.duration_seconds)).toEqual([12, 8]);
});

test('signed out: nothing is sent, and another account never gets the time', async () => {
  const calls = mockFetch();
  show({ token: null });
  await pass(400);
  expect(calls).toHaveLength(0);
  show({ active: false, token: null });
  show({ userId: 'u2' });
  await pass(300);
  expect(calls.map(c => [c.row.user_id, c.row.duration_seconds])).toEqual([['u2', 300]]);
});

test('with no timer running, asking is safe', async () => {
  const calls = mockFetch();
  await flushStudySessionNow();
  expect(calls).toHaveLength(0);
});
