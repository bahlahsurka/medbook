let updateUser, account;
const load = () => {
  jest.resetModules();
  updateUser = jest.fn(async ({ data }) => { Object.assign(account.user_metadata, data); return {}; });
  jest.doMock('../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: {} } }),
    getUser: async () => (account ? { data: { user: account } } : { data: {}, error: {} }), updateUser } } }));
  return require('../lib/autoFormatSetting');
};
const user = (id, user_metadata = {}) => ({ id, user_metadata });
const offered = async (s) => { await s.offerFormatOnPaste(); const on = s.isOffering(); s.closeFormatOffer(); return on; };
beforeEach(() => { localStorage.clear(); jest.useFakeTimers(); account = user('a'); });
afterEach(() => jest.useRealTimers());

test('formatting on paste is off until switched on, and the choice is kept and sent to the account', async () => {
  let s = load();
  s.syncFormatOnPasteFromUser(account);
  expect(s.getFormatOnPaste()).toBe(false);
  s.setFormatOnPaste(true);
  jest.advanceTimersByTime(700);
  await Promise.resolve(); await Promise.resolve();
  expect(updateUser).toHaveBeenCalledWith({ data: { format_on_paste: true } });
  s = load();
  expect(s.getFormatOnPaste()).toBe(true);
});

test('the setting from before the offer existed does not count as an answer', async () => {
  account = user('a', { auto_format_paste: true });
  const s = load();
  s.syncFormatOnPasteFromUser(account);
  expect(s.getFormatOnPaste()).toBe(false);
  expect(await offered(s)).toBe(true);
});

test('it is offered once per account, on any device, and not while offline', async () => {
  let s = load();
  s.syncFormatOnPasteFromUser(user('a'));
  expect(await offered(s)).toBe(true);
  expect(await offered(s)).toBe(false);
  s = load(); // reload
  expect(await offered(s)).toBe(false);
  // another device, whose stored session predates the answer
  localStorage.clear(); account = user('a', { format_on_paste: true }); s = load();
  s.syncFormatOnPasteFromUser(user('a'));
  expect(await offered(s)).toBe(false);
  expect(s.getFormatOnPaste()).toBe(true);
  localStorage.clear(); account = null; s = load();
  expect(await offered(s)).toBe(false);
});

test('a second account on the same device starts fresh; an unsent change wins for its own account', async () => {
  const s = load();
  s.syncFormatOnPasteFromUser(user('a'));
  s.setFormatOnPaste(true);
  s.syncFormatOnPasteFromUser(user('a', { format_on_paste: false }));
  expect(s.getFormatOnPaste()).toBe(true);
  account = user('b');
  s.syncFormatOnPasteFromUser(account);
  expect(s.getFormatOnPaste()).toBe(false);
  expect(await offered(s)).toBe(true);
  jest.advanceTimersByTime(700); await Promise.resolve();
  expect(updateUser.mock.calls).toEqual([[{ data: { format_on_paste: false } }]]); // a's "on" is never written to b
});
