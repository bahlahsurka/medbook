import { runningMainScript, deployedMainScript } from '../lib/appVersion';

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
