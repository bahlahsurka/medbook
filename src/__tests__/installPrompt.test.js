// lib/installPrompt.js: the browser's install offer is remembered (without
// suppressing the browser's own UI) and can be shown once from the page.
describe('installPrompt', () => {
  let mod;
  beforeEach(() => {
    jest.resetModules();
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    mod = require('../lib/installPrompt');
    mod.initInstallPrompt();
  });

  test('nothing to offer until the browser fires beforeinstallprompt', async () => {
    expect(mod.installState().canPrompt).toBe(false);
    expect(await mod.promptInstall()).toBe('unavailable');
  });

  test('the saved offer is shown once, and the default is not prevented', async () => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = jest.fn(() => Promise.resolve());
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    const seen = jest.fn();
    mod.subscribeInstall(seen);
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(seen).toHaveBeenCalled();
    expect(mod.installState().canPrompt).toBe(true);
    expect(await mod.promptInstall()).toBe('accepted');
    expect(e.prompt).toHaveBeenCalledTimes(1);
    expect(mod.installState()).toEqual({ canPrompt: false, installed: true });
    expect(await mod.promptInstall()).toBe('unavailable');
  });

  test('a browser that refuses the prompt reports unavailable', async () => {
    const e = new Event('beforeinstallprompt');
    e.prompt = () => Promise.reject(new Error('NotAllowedError'));
    e.userChoice = new Promise(() => {});
    window.dispatchEvent(e);
    expect(await mod.promptInstall()).toBe('unavailable');
  });
});
