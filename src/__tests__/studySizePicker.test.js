import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import StudySizePicker from '../components/StudySizePicker';
import { LIGHT } from '../lib/theme';
import { getCardStudy, updateCardStudy, DEFAULT_CARD_STUDY } from '../lib/cardStudySettings';

jest.mock('../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: {} }) } } }));

global.IS_REACT_ACT_ENVIRONMENT = true;
let container, root;
beforeEach(() => {
  updateCardStudy(DEFAULT_CARD_STUDY);
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const btn = (label) => Array.from(container.querySelectorAll('button')).find(b => b.textContent.trim() === label);
const startBtn = () => Array.from(container.querySelectorAll('button')).find(b => b.textContent.includes('Start') || b.textContent.includes('Nothing'));

test('offers 10/20/50/100/All/Custom, pre-selects the saved size and starts with the chosen one', () => {
  const onStart = jest.fn();
  act(() => { root.render(<StudySizePicker t={LIGHT} scopeLabel="All folders" available={{ due: 12, new: 300 }} onStart={onStart} onClose={() => {}} />); });
  for (const l of ['10', '20', '50', '100', 'All', 'Custom']) expect(btn(l)).toBeTruthy();
  expect(btn('50').getAttribute('aria-pressed')).toBe('true');
  expect(container.textContent).toContain('12 due · 300 new ready');
  expect(startBtn().textContent).toContain('Start · 50 cards');

  act(() => { btn('100').click(); });
  act(() => { startBtn().click(); });
  expect(onStart).toHaveBeenCalledWith(100);
  expect(getCardStudy().sessionSize).toBe(100); // remembered for next time
});

test('All and Custom', () => {
  const onStart = jest.fn();
  act(() => { root.render(<StudySizePicker t={LIGHT} available={{ due: 12, new: 300 }} onStart={onStart} onClose={() => {}} />); });
  act(() => { btn('All').click(); });
  expect(startBtn().textContent).toContain('Start · 312 cards');
  act(() => { startBtn().click(); });
  expect(onStart).toHaveBeenLastCalledWith(1000);
  expect(getCardStudy().sessionSize).toBe('all');

  act(() => { btn('Custom').click(); });
  const input = container.querySelector('input[aria-label="Number of cards"]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  act(() => { setter.call(input, '75'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(startBtn().textContent).toContain('Start · 75 cards');
  act(() => { startBtn().click(); });
  expect(onStart).toHaveBeenLastCalledWith(75);
});

test('shows only what is ready when fewer cards exist', () => {
  act(() => { root.render(<StudySizePicker t={LIGHT} available={{ total: 7 }} onStart={() => {}} onClose={() => {}} />); });
  expect(startBtn().textContent).toContain('Start · 7 cards');
});
