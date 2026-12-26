import { describe, expect, it, vi } from 'vitest';

vi.mock('@specai/database', () => ({ prisma: {} }));

const { deepLink, hashLinkToken, newLinkToken, parseMaxLinkToken } = await import('./maxLink');

describe('max link tokens', () => {
  it('are url-safe, long enough and unique', () => {
    const a = newLinkToken();
    const b = newLinkToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(a).not.toBe(b);
  });

  it('are stored only as a hash', () => {
    const token = newLinkToken();
    expect(hashLinkToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashLinkToken(token)).not.toContain(token);
  });

  it('build the MAX deep link', () => {
    expect(deepLink('@iistroyka_bot', 'abcdefghijklmnop1234')).toBe(
      'https://max.ru/iistroyka_bot?start=m_abcdefghijklmnop1234',
    );
  });
});

describe('parseMaxLinkToken', () => {
  it('reads /start m_<token> and a bot_started payload', () => {
    const token = newLinkToken();
    expect(parseMaxLinkToken(`/start m_${token}`)).toBe(token);
    expect(parseMaxLinkToken(`/start@my_bot m_${token}`)).toBe(token);
    expect(parseMaxLinkToken(`m_${token}`)).toBe(token);
  });

  it('ignores a plain /start and Telegram n_ tokens', () => {
    expect(parseMaxLinkToken('/start')).toBeNull();
    expect(parseMaxLinkToken('/start n_abcdefghijklmnop')).toBeNull();
    expect(parseMaxLinkToken('Нужен экскаватор завтра')).toBeNull();
  });
});
