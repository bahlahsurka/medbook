let updateUser;
const load = () => {
  jest.resetModules();
  updateUser = jest.fn(async () => ({}));
  jest.doMock('../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: {} } }), updateUser } } }));
  return require('../lib/autoFormatSetting');
};
beforeEach(() => { localStorage.clear(); jest.useFakeTimers(); });
afterEach(() => jest.useRealTimers());

test('formatting on paste is on until switched off, and the choice is kept and sent to the account', async () => {
  let s = load();
  expect(s.getFormatOnPaste()).toBe(true);
  s.setFormatOnPaste(false);
  jest.advanceTimersByTime(700);
  await Promise.resolve(); await Promise.resolve();
  expect(updateUser).toHaveBeenCalledWith({ data: { auto_format_paste: false } });
  s = load();
  expect(s.getFormatOnPaste()).toBe(false);
});

test('the account’s choice is adopted, unless one made here is still being sent', () => {
  const s = load();
  s.syncFormatOnPasteFromUser({ user_metadata: {} });
  expect(s.getFormatOnPaste()).toBe(true);
  s.syncFormatOnPasteFromUser({ user_metadata: { auto_format_paste: false } });
  expect(s.getFormatOnPaste()).toBe(false);
  s.setFormatOnPaste(true);
  s.syncFormatOnPasteFromUser({ user_metadata: { auto_format_paste: false } });
  expect(s.getFormatOnPaste()).toBe(true);
});
