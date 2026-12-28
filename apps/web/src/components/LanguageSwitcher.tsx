'use client';

import { usePathname } from 'next/navigation';
import { LOCALE_LABELS, SUPPORTED_LOCALES } from '@/lib/i18n';
import { useLocale } from '@/components/LocaleProvider';
import { isAdminArea } from '@/components/PublicOnly';

export function LanguageSwitcher({ className = '' }: { className?: string }) {
  const pathname = usePathname();
  const { locale, setLocale } = useLocale();

  // Dispatcher / admin area remains RU.
  if (isAdminArea(pathname)) return null;

  return (
    <div
      role="group"
      aria-label="Выбор языка / Language"
      data-testid="language-switcher"
      className={`inline-flex items-center rounded-full border border-slate-200 bg-white/90 p-0.5 text-[11px] font-semibold text-slate-700 ${className}`}
    >
      {SUPPORTED_LOCALES.map((code) => {
        const active = locale === code;
        return (
          <button
            key={code}
            type="button"
            aria-pressed={active}
            data-locale={code}
            onClick={() => setLocale(code)}
            className={`rounded-full px-2 py-0.5 transition-colors ${
              active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {LOCALE_LABELS[code]}
          </button>
        );
      })}
    </div>
  );
}
