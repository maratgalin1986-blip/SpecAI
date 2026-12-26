import { afterEach, describe, expect, it, vi } from 'vitest';
import { maxOutboundDisabled, sendMaxMessage } from './maxApi';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('maxApi outbound gate', () => {
  it('is a no-op when MAX_BOT_TOKEN is missing', async () => {
    vi.stubEnv('MAX_BOT_TOKEN', '');
    vi.stubEnv('MAX_DISABLE_OUTBOUND', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(maxOutboundDisabled()).toBe(true);
    await expect(sendMaxMessage({ chatId: '1', text: 'hi' })).resolves.toEqual({
      ok: true,
      skipped: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is a no-op when MAX_DISABLE_OUTBOUND=1 even with a token', async () => {
    vi.stubEnv('MAX_BOT_TOKEN', 'token');
    vi.stubEnv('MAX_DISABLE_OUTBOUND', '1');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(sendMaxMessage({ userId: '9', text: 'hi' })).resolves.toEqual({
      ok: true,
      skipped: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never throws when the network fails', async () => {
    vi.stubEnv('MAX_BOT_TOKEN', 'token');
    vi.stubEnv('MAX_DISABLE_OUTBOUND', '');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    await expect(sendMaxMessage({ chatId: '1', text: 'hi' })).resolves.toMatchObject({ ok: false });
  });
});
