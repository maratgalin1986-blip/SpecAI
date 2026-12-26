import { describe, expect, it, vi } from 'vitest';
import {
  OUTREACH_SUSPENDED_FROM,
  outreachPausedByOwner,
} from './pause';
import { planOutreach, sendOutreach } from './outreachRun';

describe('Dec 21 outbound campaigns pause guard', () => {
  it('keeps both outbound campaigns paused from 2026-12-21T10:03:23Z onward', () => {
    expect(OUTREACH_SUSPENDED_FROM.toISOString()).toBe('2026-12-21T10:03:23.000Z');
    expect(outreachPausedByOwner(new Date('2026-12-21T10:03:22.999Z'))).toBe(false);
    expect(outreachPausedByOwner(new Date('2026-12-21T10:03:23.000Z'))).toBe(true);
    expect(outreachPausedByOwner(new Date('2026-12-26T04:15:00.000Z'))).toBe(true);
  });

  it('skips sendOutreach and planOutreach with 0 sent emails even if DB outreachPaused=false', async () => {
    const sendMail = vi.fn();
    const settings = vi.fn(async () => ({
      paused: false,
      outreachPaused: false,
      outreachMode: 'auto' as const,
      dailyCap: 20,
      replyTo: 'test@example.invalid',
      whatsappToPhone: null,
      senderName: 'Test',
      senderPhone: '+70000000000',
    }));

    const now = new Date('2026-12-26T08:00:00.000Z');
    const sendRes = await sendOutreach(now, { settings, sendMail } as never);
    const planRes = await planOutreach(now, { settings, sendMail } as never);

    expect(sendRes).toEqual({ email: 0, whatsapp: 0, followUps: 0, skipped: 'paused', errors: 0 });
    expect(planRes).toEqual({ items: [], skipped: 'paused' });
    expect(sendMail).not.toHaveBeenCalled();
  });
});
