import { afterEach, describe, expect, it, vi } from 'vitest';
import { telegramApi, telegramOutboundDisabled, telegramRequest } from './telegramApi';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('TELEGRAM_DISABLE_OUTBOUND', () => {
  it('skips api.telegram.org when the flag is 1', async () => {
    vi.stubEnv('TELEGRAM_DISABLE_OUTBOUND', '1');
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'token');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(telegramOutboundDisabled()).toBe(true);
    await expect(telegramRequest('sendMessage', { chat_id: 1, text: 'hi' })).resolves.toEqual({
      ok: true,
      skipped: true,
    });
    await expect(telegramApi('sendMessage', { chat_id: 1, text: 'hi' })).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
