'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useLocalePath } from '@/hooks/useLocalePath';
import { useAuth } from '@/hooks/useAuth';
import { User, Package, MapPin, LogOut, Handshake } from 'lucide-react';
import { useStoreApp } from '@/hooks/useStoreApps';
import { affiliateApi } from '@/lib/affiliate/api';
import { FlowMotionProvider } from '@/components/cart/FlowMotion';
import { surface, type MotionProp } from '@/themes/creative/recipes';

// This layout is a client component without a server parent of its own, so
// the store motion switch is read from the store root (never on the server).
const noSubscribe = () => () => {};
const readStoreMotion = (): MotionProp =>
  document.querySelector('.store-root[data-creative]') ? 'scroll' : undefined;
const noStoreMotion = (): MotionProp => undefined;

export default function StoreAccountLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations('account');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const lp = useLocalePath();
  const { token, loading, logout } = useAuth();
  const [ready, setReady] = useState(false);
  // Store motion style, read from the store root after hydration (see below);
  // the account content never renders before that (it waits for the session).
  const motion = useSyncExternalStore(noSubscribe, readStoreMotion, noStoreMotion);
  const params = useParams();
  const storeSlug = typeof params?.storeSlug === 'string' ? params.storeSlug : '';
  // Affiliates app: the tab is shown only to a customer with a link in this
  // store (the summary answers 200); any other answer keeps it hidden.
  const affiliatesOn = useStoreApp('affiliates') !== null;
  const [affiliate, setAffiliate] = useState<{ key: string; linked: boolean } | null>(null);
  const affiliateKey = affiliatesOn && token && storeSlug ? `${storeSlug}|${token}` : null;
  const hasAffiliate = affiliateKey !== null && affiliate?.key === affiliateKey && affiliate.linked;

  useEffect(() => {
    if (!loading) {
      if (!token) {
        router.replace(lp('/auth/login'));
      } else {
        setReady(true);
      }
    }
  }, [loading, token, router, lp]);

  useEffect(() => {
    if (!affiliateKey || !token) return;
    let alive = true;
    affiliateApi
      .summary(storeSlug, token)
      .then(() => alive && setAffiliate({ key: affiliateKey, linked: true }))
      .catch(() => alive && setAffiliate({ key: affiliateKey, linked: false }));
    return () => {
      alive = false;
    };
  }, [affiliateKey, storeSlug, token]);

  const handleLogout = async () => {
    await logout();
    router.push(lp('/'));
  };

  if (!ready) {
    return (
      <div className="flex items-center justify-center h-64" data-clarity-mask="True">
        <p className="text-sm text-gray-400 animate-pulse">{tCommon('loading')}</p>
      </div>
    );
  }

  const navItems = [
    { href: lp('/account'), icon: User, label: t('profile') },
    { href: lp('/account/orders'), icon: Package, label: t('orders') },
    { href: lp('/account/addresses'), icon: MapPin, label: t('addresses') },
    ...(hasAffiliate ? [{ href: lp('/account/affiliate'), icon: Handshake, label: t('affiliate.nav') }] : []),
  ];

  // Customer data (profile, orders, addresses): masked in Clarity recordings
  // in case Clarity loaded on an earlier page and the visitor navigated here
  // client-side (Clarity itself is not loaded on account routes).
  return (
    <div className="container mx-auto px-4 py-8" data-clarity-mask="True" {...surface(motion, 'account', true)}>
      <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-6">
        {/* Sidebar */}
        <aside className="space-y-1">
          <h2 className="text-sm font-semibold text-gray-900 px-3 mb-3">{t('title')}</h2>
          {navItems.map(({ href, icon: Icon, label }) => (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors"
            >
              <Icon className="w-4 h-4" />
              {label}
            </Link>
          ))}
          <button
            onClick={handleLogout}
            className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-red-500 hover:bg-red-50 transition-colors w-full"
          >
            <LogOut className="w-4 h-4" />
            {tCommon('logout')}
          </button>
        </aside>

        {/* Main content */}
        <main>{motion ? <FlowMotionProvider>{children}</FlowMotionProvider> : children}</main>
      </div>
    </div>
  );
}
