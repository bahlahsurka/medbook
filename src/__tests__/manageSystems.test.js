import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ManageSystems from '../components/ManageSystems';

global.IS_REACT_ACT_ENVIRONMENT = true;
const SYS = [{ name: 'Cardiology', color: '#dc2626' }, { name: 'Surgery', color: '#2563eb' }];
let container, root;
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
const q = (sel) => container.querySelector(sel);
const byLabel = (l) => q(`[aria-label="${l}"]`);
const button = (text) => Array.from(container.querySelectorAll('button')).find(b => b.textContent.trim() === text);
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});

function setup(props = {}) {
  const onPersist = props.onPersist || jest.fn(async () => {});
  const onClose = jest.fn();
  act(() => { root.render(<ManageSystems systems={SYS} onPersist={onPersist} onClose={onClose} {...props} />); });
  return { onPersist, onClose };
}
const add = (name) => { type(byLabel('New system name'), name); act(() => { button('Add').click(); }); };

test('adding a system saves it straight away, with no separate save step', async () => {
  const { onPersist } = setup();
  add('Neurology');
  await flush();
  expect(onPersist).toHaveBeenCalledTimes(1);
  expect(onPersist.mock.calls[0][0].map(s => s.name)).toEqual(['Cardiology', 'Surgery', 'Neurology']);
  expect(byLabel('New system name').value).toBe('');
  expect(container.textContent).toContain('All changes saved');
  expect(container.textContent).not.toContain('Save changes');
});

test('several systems added in a row are all saved, in order', async () => {
  const { onPersist } = setup();
  add('Neurology'); add('Anatomy');
  await flush();
  expect(onPersist).toHaveBeenCalledTimes(2);
  expect(onPersist.mock.calls[1][0].map(s => s.name)).toEqual(['Cardiology', 'Surgery', 'Neurology', 'Anatomy']);
});

test('the Enter / Go key adds too', async () => {
  const { onPersist } = setup();
  type(byLabel('New system name'), 'Renal');
  act(() => { q('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await flush();
  expect(onPersist.mock.calls[0][0].map(s => s.name)).toContain('Renal');
});

test('a failed save rolls back and says why', async () => {
  const onPersist = jest.fn(async () => { throw new Error('Network down'); });
  setup({ onPersist });
  add('Neurology');
  await flush();
  expect(container.textContent).toContain('Network down');
  expect(container.textContent).not.toContain('Neurology');
});

test('duplicates are refused without saving', async () => {
  const { onPersist } = setup();
  add('cardiology');
  await flush();
  expect(onPersist).not.toHaveBeenCalled();
  expect(q('[role="alert"]').textContent).toMatch(/already in your list/);
});

test('renaming passes the old and new names so entries move with it', async () => {
  const { onPersist } = setup();
  act(() => { byLabel('Rename Surgery').click(); });
  const input = byLabel('System name');
  type(input, 'General Surgery');
  act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  await flush();
  expect(onPersist).toHaveBeenCalledWith([SYS[0], { ...SYS[1], name: 'General Surgery' }], { from: 'Surgery', to: 'General Surgery' });
});

test('while the list has not loaded from the server, editing is paused', () => {
  setup({ synced: false });
  expect(byLabel('New system name').disabled).toBe(true);
  expect(container.textContent).toContain('Loading your systems…');
});

test('a pending reorder is saved when the dialog closes', async () => {
  const { onPersist, onClose } = setup();
  act(() => { byLabel('Move Surgery up').click(); });
  expect(onPersist).not.toHaveBeenCalled(); // debounced
  act(() => { button('Done').click(); });
  await flush();
  expect(onClose).toHaveBeenCalled();
  expect(onPersist.mock.calls[0][0].map(s => s.name)).toEqual(['Surgery', 'Cardiology']);
});
