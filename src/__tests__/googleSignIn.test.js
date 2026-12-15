// Google Identity Services is only used where it's configured; everywhere
// else Auth.js keeps the Supabase redirect flow.
function load(env) {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  let mod;
  jest.isolateModules(() => { mod = require('../lib/googleSignIn'); });
  process.env = saved;
  return mod;
}

test('off without a client ID', () => {
  const { gisAvailable } = load({ REACT_APP_GOOGLE_CLIENT_ID: '' });
  expect(gisAvailable('https://medbook-six.vercel.app')).toBe(false);
});

test('on for the production origin once a client ID is set', () => {
  const { gisAvailable } = load({ REACT_APP_GOOGLE_CLIENT_ID: 'abc.apps.googleusercontent.com' });
  expect(gisAvailable('https://medbook-six.vercel.app')).toBe(true);
});

test('off on preview deployments that are not listed', () => {
  const { gisAvailable } = load({ REACT_APP_GOOGLE_CLIENT_ID: 'abc.apps.googleusercontent.com' });
  expect(gisAvailable('https://medbook-abc123-bahlah-s-projects.vercel.app')).toBe(false);
});

test('REACT_APP_GOOGLE_GIS_ORIGINS overrides the list', () => {
  const { gisAvailable } = load({ REACT_APP_GOOGLE_CLIENT_ID: 'abc', REACT_APP_GOOGLE_GIS_ORIGINS: 'https://medbook.example/, http://localhost:3000' });
  expect(gisAvailable('https://medbook.example')).toBe(true);
  expect(gisAvailable('https://medbook-six.vercel.app')).toBe(false);
});
