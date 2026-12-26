import { describe, expect, it } from 'vitest';
import { isMaxMiniAppContext, readMaxInitData } from './max';

describe('MAX Mini App bridge', () => {
  it('no-ops without a WebApp object', () => {
    expect(readMaxInitData({}, 'https://example.test/')).toBe('');
    expect(isMaxMiniAppContext({}, 'https://example.test/')).toBe(false);
  });

  it('reads initData from WebApp and from the URL', () => {
    expect(readMaxInitData({ WebApp: { initData: 'auth_date=1&hash=abc' } })).toBe(
      'auth_date=1&hash=abc',
    );
    expect(readMaxInitData({}, 'https://example.test/?initData=from-query')).toBe('from-query');
  });
});
