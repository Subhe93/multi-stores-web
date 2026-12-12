import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Storefront sign-up (M183 B1): a safe `?next=<store-relative path>` wins
// over the account page after sign-up and rides along to the sign-in link;
// an unsafe or missing one keeps today's target.

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
const auth = vi.hoisted(() => ({ register: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => '/auth/register',
}));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'sv' }));
vi.mock('@/hooks/useLocalePath', () => ({ useLocalePath: () => (p: string) => p }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/lib/useApiError', () => ({ useApiError: () => () => 'error' }));
vi.mock('@/components/auth/CustomerCaptcha', () => ({ CUSTOMER_CAPTCHA_ON: false, CustomerCaptcha: () => null }));

import StoreRegisterPage from './page';

const UUID = '6f0c2b1e-1d2a-4c3b-9a8f-0123456789ab';
const NEXT = `/reviews/write?product=${UUID}`;

async function signUp() {
  render(<StoreRegisterPage />);
  fireEvent.change(screen.getByLabelText('firstName'), { target: { value: 'Anna' } });
  fireEvent.change(screen.getByLabelText('lastName'), { target: { value: 'S' } });
  fireEvent.change(screen.getByLabelText('email'), { target: { value: 'a@b.se' } });
  fireEvent.change(screen.getByLabelText('password'), { target: { value: 'secret123' } });
  fireEvent.change(screen.getByLabelText('confirmPassword'), { target: { value: 'secret123' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'signUp' }));
  });
}

beforeEach(() => {
  nav.search = '';
  nav.push.mockReset();
  auth.register.mockReset().mockResolvedValue(undefined);
});

describe('StoreRegisterPage return path', () => {
  it('a valid next: back to it after sign-up', async () => {
    nav.search = `?next=${encodeURIComponent(NEXT)}`;
    await signUp();
    expect(auth.register).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith(NEXT);
  });

  it('the sign-in link carries the valid next', () => {
    nav.search = `?next=${encodeURIComponent(NEXT)}`;
    render(<StoreRegisterPage />);
    expect(screen.getByRole('link', { name: 'signIn' }).getAttribute('href')).toBe(
      `/auth/login?next=${encodeURIComponent(NEXT)}`,
    );
  });

  it.each(['//evil.com', 'javascript:alert(1)', '/auth/register'])('an unsafe next (%s): the account page', async (bad) => {
    nav.search = `?next=${encodeURIComponent(bad)}`;
    await signUp();
    expect(nav.push).toHaveBeenCalledWith('/account');
    expect(screen.getByRole('link', { name: 'signIn' }).getAttribute('href')).toBe('/auth/login');
  });

  it('no next: the account page', async () => {
    await signUp();
    expect(nav.push).toHaveBeenCalledWith('/account');
  });
});
