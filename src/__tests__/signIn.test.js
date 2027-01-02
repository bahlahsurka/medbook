// The sign-in screen: each form calls the right thing and shows what went wrong.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '../lib/theme';
import Auth from '../components/Auth';
import { supabase } from '../lib/supabase';

jest.mock('../lib/supabase', () => ({ supabase: { auth: {
  signInWithPassword: jest.fn(), signUp: jest.fn(), resetPasswordForEmail: jest.fn(), signInWithOAuth: jest.fn(), updateUser: jest.fn() } } }));
global.IS_REACT_ACT_ENVIRONMENT = true;

let root, box;
const show = () => act(() => { root.render(<ThemeProvider><Auth /></ThemeProvider>); });
beforeEach(() => {
  Object.values(supabase.auth).forEach(f => f.mockReset().mockResolvedValue({ error: null }));
  window.location.hash = '';
  box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const type = (sel, value) => act(() => {
  const i = box.querySelector(sel);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, value);
  i.dispatchEvent(new Event('input', { bubbles: true }));
});
const submit = () => act(async () => { box.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
const press = (text) => act(async () => { [...box.querySelectorAll('button')].find(b => b.textContent.includes(text)).click(); });

test('signs in, and a wrong password is explained with the form still usable', async () => {
  supabase.auth.signInWithPassword.mockResolvedValueOnce({ error: new Error('Invalid login credentials') });
  show(); type('#mb-auth-email', 'a@example.com'); type('#mb-auth-pw', 'secret1'); await submit();
  expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@example.com', password: 'secret1' });
  expect(box.querySelector('[role=alert]').textContent).toBe('Invalid login credentials');
  expect(box.querySelector('button[type=submit]').disabled).toBe(false);
  await submit();
  expect(box.querySelector('[role=alert]')).toBeNull();
});

test('creates an account, then asks to confirm the email', async () => {
  show(); await press('Create one'); type('#mb-auth-email', 'a@example.com'); type('#mb-auth-pw', 'secret1'); await submit();
  expect(supabase.auth.signUp).toHaveBeenCalledWith({ email: 'a@example.com', password: 'secret1' });
  expect(box.querySelector('[role=status]').textContent).toMatch(/Check your email/);
});

test('a password reset comes back to this site, where a new one can be set', async () => {
  show(); await press('Forgot password?'); type('#mb-auth-email', 'a@example.com'); await submit();
  expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith('a@example.com', { redirectTo: window.location.origin });
  act(() => root.unmount()); root = createRoot(box);
  window.location.hash = '#access_token=x&type=recovery';
  show(); type('#mb-auth-newpw', 'short'); await submit();
  expect(supabase.auth.updateUser).not.toHaveBeenCalled();
  type('#mb-auth-newpw', 'long enough'); await submit();
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'long enough' });
});
