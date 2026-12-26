import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { useLightboxKeys } from '../lib/useLightboxKeys';

global.IS_REACT_ACT_ENVIRONMENT = true;
let box, root;
beforeEach(() => { box = document.createElement('div'); document.body.append(box); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); });

function Viewer({ count, onClose }) {
  const [idx, setIdx] = useState(0);
  useLightboxKeys(count, setIdx, onClose);
  return <p>{idx}</p>;
}
const press = (key, more) => act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more })); });

test('arrows change image and wrap round, Esc closes, the page behind stays still', () => {
  const close = jest.fn(), behind = jest.fn();
  document.addEventListener('keydown', behind);
  act(() => root.render(<Viewer count={3} onClose={close} />));
  press('ArrowRight'); expect(box.textContent).toBe('1');
  press('ArrowLeft'); press('ArrowLeft'); expect(box.textContent).toBe('2');
  press('ArrowRight'); expect(box.textContent).toBe('0');
  press('ArrowRight', { altKey: true }); expect(box.textContent).toBe('0');
  expect(behind.mock.calls.filter(([e]) => !e.altKey)).toHaveLength(0);
  press('Escape'); expect(close).toHaveBeenCalledTimes(1);
  document.removeEventListener('keydown', behind);
});

test('a single image stays put', () => {
  act(() => root.render(<Viewer count={1} onClose={() => {}} />));
  press('ArrowRight'); expect(box.textContent).toBe('0');
});
