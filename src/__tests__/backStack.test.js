// Back closes an overlay (on the same URL) before it leaves the screen, and
// closing the overlay any other way takes its history entry back off.
import { useState } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { BackStackProvider, useBackClose } from '../lib/backStack';

let api;
function Page() {
  const [open, setOpen] = useState(false);
  useBackClose(open, () => setOpen(false));
  const loc = useLocation();
  api = { open: () => setOpen(true), close: () => setOpen(false), isOpen: open, path: loc.pathname };
  return null;
}

let root; let el;
function setup() {
  const router = createMemoryRouter(
    [{ path: '*', element: <BackStackProvider><Page /></BackStackProvider> }],
    { initialEntries: ['/dashboard', '/system/A'], initialIndex: 1 },
  );
  el = document.createElement('div'); document.body.appendChild(el);
  root = createRoot(el);
  act(() => { root.render(<RouterProvider router={router} />); });
  return router;
}
afterEach(() => { act(() => root.unmount()); el.remove(); });

const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

test('Back closes the overlay and stays on the screen', async () => {
  const router = setup();
  act(() => api.open());
  await settle();
  expect(api.isOpen).toBe(true);
  await act(async () => { await router.navigate(-1); });
  await settle();
  expect(api.isOpen).toBe(false);
  expect(api.path).toBe('/system/A');
  // The next Back leaves the screen, as normal.
  await act(async () => { await router.navigate(-1); });
  await settle();
  expect(api.path).toBe('/dashboard');
});

test('closing by the UI removes its history entry, so one Back leaves', async () => {
  const router = setup();
  act(() => api.open());
  await settle();
  act(() => api.close());
  await settle();
  expect(api.path).toBe('/system/A');
  await act(async () => { await router.navigate(-1); });
  await settle();
  expect(api.path).toBe('/dashboard');
});

test('outside the provider the hook does nothing', () => {
  function Lone() { useBackClose(true, () => {}); return <p>ok</p>; }
  const host = document.createElement('div');
  const r = createRoot(host);
  act(() => { r.render(<Lone />); });
  expect(host.textContent).toBe('ok');
  act(() => r.unmount());
});
