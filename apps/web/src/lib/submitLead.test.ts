import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/marketing', () => ({
  currentChannel: () => 'direct',
  withChannel: (source: string) => source,
  reachGoal: vi.fn(),
  analyticsRefused: () => false,
  currentYclid: () => '',
}));

const { submitLead, messageWithYclid } = await import('./submitLead');
const { reachGoal } = await import('./marketing');
const payload = { phone: '+79270000000', source: 'home', consent: true };

describe('submitLead', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('retries once after a network failure', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ ok: true }, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    const done = submitLead(payload);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(done).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('fails after the retry fails too', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const done = submitLead(payload);
    const check = expect(done).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(2000);
    await check;
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not retry a rejected form', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ error: 'Проверьте телефон' }), { status: 400 }),
      );
    vi.stubGlobal('fetch', fetch);
    await expect(submitLead(payload)).rejects.toThrow('Проверьте телефон');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('lead acknowledgement', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([
    [200, '<html>Hosting</html>'],
    [201, '{}'],
    [202, '{"ok":false}'],
    [429, '{"error":"лимит","alreadyReceived":true}'],
  ] as const)('retains the draft without counting a conversion for %i %s', async (status, body) => {
    const storage = { setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status })));
    await expect(submitLead(payload)).rejects.toThrow();
    expect(storage.setItem).toHaveBeenCalledWith(
      'lead-draft',
      expect.stringContaining(payload.phone),
    );
    expect(storage.removeItem).not.toHaveBeenCalledWith('lead-draft');
    expect(reachGoal).not.toHaveBeenCalledWith('lead');
  });

  it.each([201, 202])('clears the draft after an explicit acknowledgement (%i)', async (status) => {
    const storage = { setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ok: true }, { status })));
    await expect(submitLead(payload)).resolves.toBeUndefined();
    expect(storage.removeItem).toHaveBeenCalledWith('lead-draft');
    expect(reachGoal).toHaveBeenCalledWith('lead');
  });
});

describe('messageWithYclid', () => {
  it('appends the Direct click id within the 1000-character limit', () => {
    expect(messageWithYclid('Нужен самосвал', '123')).toBe('Нужен самосвал\nyclid: 123');
    expect(messageWithYclid('', '123')).toBe('yclid: 123');
    expect(messageWithYclid('а'.repeat(1200), '123')!.length).toBeLessThanOrEqual(1000);
    expect(messageWithYclid('текст', '')).toBe('текст');
  });
});
