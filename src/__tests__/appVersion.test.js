import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { runningMainScript, deployedMainScript, useNewVersionAvailable, holdReload } from '../lib/appVersion';

test('reads the running main script from the page', () => {
  document.body.innerHTML = '<script defer src="/static/js/main.abc123.js"></script>';
  expect(runningMainScript()).toBe('/static/js/main.abc123.js');
  document.body.innerHTML = '';
  expect(runningMainScript()).toBeNull();
});

test('reads the deployed main script from asset-manifest.json without the cache', async () => {
  const f = jest.fn(async () => ({ ok: true, json: async () => ({ files: { 'main.js': '/static/js/main.def456.js' } }) }));
  await expect(deployedMainScript(f)).resolves.toBe('/static/js/main.def456.js');
  expect(f).toHaveBeenCalledWith('/asset-manifest.json', { cache: 'no-store' });
});

global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
const cleanup = () => { act(() => root.unmount()); document.body.innerHTML = ''; };
const render = (el) => {
  const container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  act(() => root.render(el));
  return { container };
};

describe('reloading into a new version', () => {
  let visible, now;
  const see = async (state) => { visible = state; await act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); };
  const leaveAndReturn = async () => { await see('hidden'); now += 10 * 60 * 1000; await see('visible'); };
  const Probe = ({ idle, reload }) => <p>{useNewVersionAvailable(idle, reload) ? 'banner' : 'none'}</p>;
  const setup = (idle = true, deployed = 'new') => {
    document.body.innerHTML = '<script src="/static/js/main.old.js"></script>';
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ files: { 'main.js': `/static/js/main.${deployed}.js` } }) }));
    const reload = jest.fn();
    return { reload, ...render(<Probe idle={idle} reload={reload} />) };
  };
  beforeEach(() => {
    visible = 'visible'; now = 1e12; sessionStorage.clear(); window.history.replaceState(null, '');
    jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => { cleanup(); jest.restoreAllMocks(); });

  test('coming back to an idle screen reloads, once per version', async () => {
    const { reload, container } = setup();
    await leaveAndReturn();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('none');
    await leaveAndReturn(); // still the old build
    expect(reload).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('banner');
  });

  test('nothing happens when the version is current, or offline', async () => {
    const same = setup(true, 'old');
    await leaveAndReturn();
    expect(same.reload).not.toHaveBeenCalled();
    cleanup();
    const off = setup();
    fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await leaveAndReturn();
    expect(off.reload).not.toHaveBeenCalled();
    expect(off.container.textContent).toBe('none');
  });

  test('only on return: someone using the app gets the banner', async () => {
    const { reload, container } = setup();
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(reload).not.toHaveBeenCalled();
    expect(container.textContent).toBe('banner');
    await leaveAndReturn(); // the next return updates
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['a screen that may hold unsaved work', () => setup(false)],
    ['an open dialog', () => { const s = setup(); const d = document.createElement('div'); d.setAttribute('aria-modal', 'true'); document.body.append(d); return s; }],
    ['something Back would close', () => { const s = setup(); window.history.replaceState({ usr: { mbOverlays: ['o1'] } }, ''); return s; }],
    ['a tap while it was checking', () => { const s = setup(); const f = fetch.getMockImplementation(); fetch.mockImplementation(async (...a) => { window.dispatchEvent(new Event('pointerdown')); return f(...a); }); return s; }],
  ])('%s: the banner instead', async (_, prepare) => {
    const { reload, container } = prepare();
    await leaveAndReturn();
    expect(reload).not.toHaveBeenCalled();
    expect(container.textContent).toBe('banner');
  });

  test('waits for background work, then updates on the next return', async () => {
    const { reload } = setup();
    let done; const held = holdReload(new Promise(r => { done = r; }));
    await leaveAndReturn();
    expect(reload).not.toHaveBeenCalled();
    done('cards'); expect(await held).toBe('cards');
    await leaveAndReturn();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
