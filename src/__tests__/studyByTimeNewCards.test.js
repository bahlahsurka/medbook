// "Study by time" said "Only 28 cards available" for 30 and 45 minutes with
// 946 new cards waiting: it filled the time with due cards (8) plus new
// cards under the daily new-card limit (20). The chosen duration is now the
// limit — due cards first, then as many new cards as fit.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import StudyByTimePicker from '../components/StudyByTimePicker';
import { LIGHT } from '../lib/theme';

jest.mock('../lib/ownCards/api', () => ({ getSessionCards: jest.fn() }));
const api = require('../lib/ownCards/api');

global.IS_REACT_ACT_ENVIRONMENT = true;
let container, root;
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });

test('fills each duration with due cards then new cards, not capped at the daily new-card limit', async () => {
  // What the query returns without the daily cap: 8 due + plenty of new.
  const due = Array.from({ length: 8 }, (_, i) => ({ id: `d${i}`, state: 'review' }));
  const fresh = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, state: 'new' }));
  api.getSessionCards.mockImplementation(async ({ limit }) => [...due, ...fresh].slice(0, limit));

  await act(async () => {
    root.render(<StudyByTimePicker t={LIGHT} userId="u1" system={null} scopeLabel="All folders" onStart={() => {}} onClose={() => {}} />);
  });
  await act(async () => { await Promise.resolve(); });

  expect(api.getSessionCards).toHaveBeenCalledWith(expect.objectContaining({ newCardsPerDay: null }));
  const text = container.textContent;
  expect(text).toContain('≈ 22 cards · 15 min');
  expect(text).toContain('≈ 45 cards · 30 min');
  expect(text).toContain('≈ 67 cards · 45 min');
  expect(text).not.toMatch(/Only \d+ cards? available/);
});

test('still says how many are available when there genuinely are fewer cards', async () => {
  api.getSessionCards.mockResolvedValue(Array.from({ length: 30 }, (_, i) => ({ id: `c${i}` })));
  await act(async () => {
    root.render(<StudyByTimePicker t={LIGHT} userId="u1" system={null} scopeLabel="All folders" onStart={() => {}} onClose={() => {}} />);
  });
  await act(async () => { await Promise.resolve(); });
  expect(container.textContent).toContain('Only 30 cards available');
});
