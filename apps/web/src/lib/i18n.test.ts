import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  DICTIONARIES,
  SUPPORTED_LOCALES,
  resolveLocale,
  t,
  type I18nKey,
} from './i18n';

describe('i18n RU/ZH/EN dictionary', () => {
  it('uses Russian (ru) as default locale', () => {
    expect(DEFAULT_LOCALE).toBe('ru');
    expect(resolveLocale(undefined)).toBe('ru');
    expect(resolveLocale('')).toBe('ru');
    expect(resolveLocale('fr')).toBe('ru');
  });

  it('resolves supported locales ru, zh, en', () => {
    expect(resolveLocale('ru-RU')).toBe('ru');
    expect(resolveLocale('zh-CN')).toBe('zh');
    expect(resolveLocale('en-US')).toBe('en');
  });

  it('has complete, non-empty keys across all 3 locales with zero gaps', () => {
    const baseKeys = Object.keys(DICTIONARIES.ru).sort() as I18nKey[];
    expect(baseKeys.length).toBeGreaterThan(20);
    for (const locale of SUPPORTED_LOCALES) {
      const keys = Object.keys(DICTIONARIES[locale]).sort();
      expect(keys).toEqual(baseKeys);
      for (const key of baseKeys) {
        const val = t(locale, key);
        expect(typeof val).toBe('string');
        expect(val.trim().length, `empty translation for ${locale}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('explicitly distinguishes SELF (Самозанятый без ИП) from IP', () => {
    expect(t('ru', 'legal.SELF')).toBe('Самозанятый без ИП');
    expect(t('ru', 'legal.IP')).toBe('ИП');
    expect(t('en', 'legal.SELF')).toContain('non-IP');
    expect(t('zh', 'legal.SELF')).toContain('非个体户');
  });
});
