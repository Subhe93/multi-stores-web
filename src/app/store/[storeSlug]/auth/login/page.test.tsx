import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Storefront sign-in (M183 B1): a safe `?next=<store-relative path>` wins
// over the default target after a successful sign-in and rides along to the
// sign-up link; an unsafe or missing one keeps today's target.

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
const auth = vi.hoisted(() => ({ login: vi.fn() }));
const env = vi.hoisted(() => ({ focused: null as null | object, prefix: '' }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => '/auth/login',
}));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'en' }));
vi.mock('@/hooks/useLocalePath', () => ({ useLocalePath: () => (p: string) => `${env.prefix}${p}` }));
vi.mock('@/hooks/useFocusedStorefront', () => ({ useFocusedStorefront: () => env.focused }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => auth,
  isNotCustomerAccountError: () => false,
  isStoreMismatchError: () => false,
}));
vi.mock('@/lib/useApiError', () => ({ useApiError: () => () => 'error' }));

import StoreLoginPage from './page';

const UUID = '6f0c2b1e-1d2a-4c3b-9a8f-0123456789ab';
const NEXT = `/reviews/write?product=${UUID}`;

async function signIn() {
  render(<StoreLoginPage />);
  fireEvent.change(screen.getByLabelText('email'), { target: { value: 'a@b.se' } });
  fireEvent.change(screen.getByLabelText('password'), { target: { value: 'secret123' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'signIn' }));
  });
}

beforeEach(() => {
  nav.search = '';
  nav.push.mockReset();
  auth.login.mockReset().mockResolvedValue(undefined);
  env.focused = null;
  env.prefix = '';
});

describe('StoreLoginPage return path', () => {
  it('a valid next: back to it after sign-in, with the locale prefix', async () => {
    nav.search = `?next=${encodeURIComponent(NEXT)}`;
    env.prefix = '/de';
    await signIn();
    expect(auth.login).toHaveBeenCalledWith('a@b.se', 'secret123');
    expect(nav.push).toHaveBeenCalledWith(`/de${NEXT}`);
  });

  it('the sign-up link carries the valid next', () => {
    nav.search = `?next=${encodeURIComponent(NEXT)}`;
    render(<StoreLoginPage />);
    expect(screen.getByRole('link', { name: 'signUp' }).getAttribute('href')).toBe(
      `/auth/register?next=${encodeURIComponent(NEXT)}`,
    );
  });

  it.each(['//evil.com', 'https://evil.com', '/\\evil.com', '/auth/login', '/store/other/x'])(
    'an unsafe next (%s): today\'s target, plain sign-up link',
    async (bad) => {
      nav.search = `?next=${encodeURIComponent(bad)}`;
      await signIn();
      expect(nav.push).toHaveBeenCalledWith('/');
      expect(screen.getByRole('link', { name: 'signUp' }).getAttribute('href')).toBe('/auth/register');
    },
  );

  it('no next: the store home', async () => {
    await signIn();
    expect(nav.push).toHaveBeenCalledWith('/');
  });

  it('no next on a focused storefront: the account page', async () => {
    env.focused = { externalSiteUrl: 'https://site.example/' };
    await signIn();
    expect(nav.push).toHaveBeenCalledWith('/account');
  });

  it('a failed sign-in does not navigate', async () => {
    nav.search = `?next=${encodeURIComponent(NEXT)}`;
    auth.login.mockRejectedValue(new Error('nope'));
    await signIn();
    expect(nav.push).not.toHaveBeenCalled();
    expect(screen.getByText('error')).toBeTruthy();
  });
});
