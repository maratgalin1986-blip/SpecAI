'use client';

import { useEffect } from 'react';
import { LOCALE_COOKIE, LOCALE_STORAGE_KEY, resolveLocale } from '@/lib/i18n';
import {
  isMaxMiniAppContext,
  maxMiniAppLocale,
  readMaxInitData,
  readMaxWebApp,
} from '@/components/miniapp/max';

// When the site is opened inside the MAX Mini App (including iPhone WebView),
// verify initData with /api/auth/max, expand the view, and pick RU/ZH/EN.
// A normal browser has no WebApp object and no initData: this is a no-op.
export function MaxMiniApp() {
  useEffect(() => {
    if (!isMaxMiniAppContext()) return;
    const app = readMaxWebApp();
    app?.ready?.();
    app?.expand?.();

    const localeHint = maxMiniAppLocale();
    if (localeHint) {
      const locale = resolveLocale(localeHint);
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      } catch {
        // ignore storage errors
      }
      document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; SameSite=Lax`;
      document.documentElement.lang = locale;
    }

    const initData = readMaxInitData();
    if (!initData) return;
    void fetch('/api/auth/max', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData }),
    }).catch(() => undefined);
  }, []);
  return null;
}
