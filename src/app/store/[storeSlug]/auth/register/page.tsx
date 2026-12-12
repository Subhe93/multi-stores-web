'use client';

import { enter, useFlowMotion } from '@/components/cart/FlowMotion';
import { hover } from '@/themes/creative/recipes';
import { Suspense, useState, FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { useLocalePath } from '@/hooks/useLocalePath';
import { useAuth } from '@/hooks/useAuth';
import { useApiError } from '@/lib/useApiError';
import { RETURN_PATH_PARAM, safeStoreReturnPath, withReturnPath } from '@/lib/safeReturnPath';
import { CUSTOMER_CAPTCHA_ON, CustomerCaptcha } from '@/components/auth/CustomerCaptcha';

function StoreRegisterContent() {
  const motion = useFlowMotion();
  const t = useTranslations('auth');
  const router = useRouter();
  const lp = useLocalePath();
  const apiError = useApiError();
  const locale = useLocale();
  // The provider adds this store's context (store_slug + hostname), so the
  // account is created in this store only.
  const { register } = useAuth();
  // M183 B1: `?next=<store-relative path>` (e.g. the review write page)
  // wins over the account page when it is a safe path of this store.
  const searchParams = useSearchParams();
  const next = safeStoreReturnPath(searchParams?.get(RETURN_PATH_PARAM));

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  // The email already has an account in this store, possibly one made by a
  // guest order (no password was ever sent): offer "choose a password".
  const [emailExists, setEmailExists] = useState(false);
  const [loading, setLoading] = useState(false);
  // Turnstile (only when switched on for storefront customers).
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setEmailExists(false);

    if (password !== confirmPassword) {
      setError(t('passwordsNoMatch'));
      return;
    }
    if (password.length < 8) {
      setError(t('passwordMinLength'));
      return;
    }
    if (CUSTOMER_CAPTCHA_ON && !captchaToken) {
      setError(t('captchaRequired'));
      return;
    }

    setLoading(true);

    try {
      await register({
        email,
        password,
        role: 'CUSTOMER',
        first_name: firstName,
        last_name: lastName,
        locale,
        ...(captchaToken ? { turnstile_token: captchaToken } : {}),
      });
      // Signed in right away: back to the return path, else the account page.
      router.push(lp(next ?? '/account'));
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code;
      setError(code === 'AUTH_EMAIL_EXISTS' ? t('emailExistsInStore') : apiError(err));
      setEmailExists(code === 'AUTH_EMAIL_EXISTS');
      // The token was spent by this attempt.
      if (CUSTOMER_CAPTCHA_ON) setCaptchaReset((n) => n + 1);
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    'w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-400 transition';

  // Icon inside the field (decorative) + the shared input style.
  const iconClass = 'pointer-events-none absolute inset-s-3.5 top-1/2 size-4 -translate-y-1/2 text-gray-400';
  const withIcon = inputClass.replace('px-4', 'ps-10 pe-4');
  const passwordToggle = (
    <button
      type="button"
      onClick={() => setShowPassword((v) => !v)}
      aria-label={showPassword ? t('hidePassword') : t('showPassword')}
      className="absolute inset-e-2 top-1/2 -translate-y-1/2 inline-flex size-8 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800 transition"
    >
      {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
    </button>
  );

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
      <h1 className="text-3xl font-bold text-gray-900 text-center mb-2" {...enter(motion)}>
        {t('registerTitle')}
      </h1>
      <p className="text-gray-500 text-center text-sm mb-8" {...enter(motion, 1)}>{t('registerSubtitle')}</p>

      {error && (
        <div className="mb-6 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
          {emailExists && (
            <Link href={lp('/auth/forgot-password')} className="mt-1 block font-medium underline underline-offset-2 hover:opacity-80">
              {t('emailExistsChoosePasswordLink')}
            </Link>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="firstName" className="block text-sm font-medium text-gray-700 mb-1.5">
              {t('firstName')}
            </label>
            <div className="relative">
              <User className={iconClass} aria-hidden="true" />
              <input id="firstName" name="firstName" type="text" required autoComplete="given-name" value={firstName}
                onChange={(e) => setFirstName(e.target.value)} className={withIcon} />
            </div>
          </div>
          <div>
            <label htmlFor="lastName" className="block text-sm font-medium text-gray-700 mb-1.5">
              {t('lastName')}
            </label>
            <div className="relative">
              <User className={iconClass} aria-hidden="true" />
              <input id="lastName" name="lastName" type="text" required autoComplete="family-name" value={lastName}
                onChange={(e) => setLastName(e.target.value)} className={withIcon} />
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1.5">
            {t('email')}
          </label>
          <div className="relative">
            <Mail className={iconClass} aria-hidden="true" />
            <input id="email" name="email" type="email" required autoComplete="email" value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={withIcon} />
          </div>
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1.5">
            {t('password')}
          </label>
          <div className="relative">
            <Lock className={iconClass} aria-hidden="true" />
            <input id="password" name="password" type={showPassword ? 'text' : 'password'} required autoComplete="new-password" value={password}
              onChange={(e) => setPassword(e.target.value)} placeholder={t('newPasswordPlaceholder')} className={withIcon.replace('pe-4', 'pe-11')} />
            {passwordToggle}
          </div>
        </div>

        <div>
          <label htmlFor="confirmPassword" className="block text-sm font-medium text-gray-700 mb-1.5">
            {t('confirmPassword')}
          </label>
          <div className="relative">
            <Lock className={iconClass} aria-hidden="true" />
            <input id="confirmPassword" name="confirmPassword" type={showPassword ? 'text' : 'password'} required autoComplete="new-password" value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)} placeholder={t('confirmPasswordPlaceholder')} className={withIcon} />
          </div>
        </div>

        <CustomerCaptcha onToken={setCaptchaToken} resetSignal={captchaReset} />

        <button
          type="submit"
          {...hover(motion, 'press')}
          disabled={loading}
          className="w-full rounded-xl px-4 py-3 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
        >
          {loading ? `${t('signUp')}...` : t('signUp')}
        </button>
      </form>

      <p className="mt-6 border-t border-gray-200 pt-6 text-center text-sm text-gray-500">
        {t('hasAccount')}{' '}
        <Link
          href={lp(next ? withReturnPath('/auth/login', next) : '/auth/login')}
          className="font-semibold underline underline-offset-2 hover:opacity-80"
          style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
        >
          {t('signIn')}
        </Link>
      </p>
    </div>
  );
}

export default function StoreRegisterPage() {
  // useSearchParams needs a Suspense boundary on client pages so a static
  // shell can render before the query string is known.
  return (
    <Suspense fallback={null}>
      <StoreRegisterContent />
    </Suspense>
  );
}
