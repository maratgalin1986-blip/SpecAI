import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@specai/database', () => ({ prisma: {} }));

const ingestMessage = vi.fn();
const completeMaxLink = vi.fn();
const loadChannelOrder = vi.fn();
const callerOwnsOrder = vi.fn();
const formatChannelOffers = vi.fn();
const acceptChannelOffer = vi.fn();
const notifyMaxCustomer = vi.fn();

vi.mock('@/lib/ingest', () => ({ ingestMessage }));
vi.mock('@/lib/notifications/maxLink', async () => {
  const actual = await vi.importActual<typeof import('@/lib/notifications/maxLink')>(
    '@/lib/notifications/maxLink',
  );
  return { ...actual, completeMaxLink };
});
vi.mock('@/lib/channelOffers', async () => {
  const actual = await vi.importActual<typeof import('@/lib/channelOffers')>('@/lib/channelOffers');
  return { ...actual, loadChannelOrder, callerOwnsOrder, formatChannelOffers, acceptChannelOffer };
});
vi.mock('@/lib/maxApi', () => ({ notifyMaxCustomer }));
vi.mock('@/lib/integrations', () => ({
  maxWebhookSecret: () => 'max-secret',
  bearerToken: (header: string | null) => header?.replace(/^Bearer\s+/i, '') ?? null,
  safeEqual: (a: string | null, b: string | null) => a === b,
}));

const { POST } = await import('./route');

const post = (body: unknown, secret = 'max-secret') =>
  POST(
    new NextRequest('http://localhost/api/integrations/max', {
      method: 'POST',
      headers: { 'x-max-bot-api-secret': secret, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );

const ORDER = {
  id: 'order1234',
  status: 'OPEN',
  customerId: 'cust1',
  externalId: 'max:555:m1',
  category: { name: 'Автокраны' },
  bids: [],
};

describe('MAX webhook', () => {
  beforeEach(() => {
    for (const f of [
      ingestMessage,
      completeMaxLink,
      loadChannelOrder,
      callerOwnsOrder,
      formatChannelOffers,
      acceptChannelOffer,
      notifyMaxCustomer,
    ]) {
      f.mockReset();
    }
    notifyMaxCustomer.mockResolvedValue({ ok: true, skipped: true });
    formatChannelOffers.mockReturnValue([]);
  });

  it('links /start m_<token>', async () => {
    completeMaxLink.mockResolvedValue(true);
    const token = 'abcdefghijklmnopqrstuvwx123456';
    const res = await post({
      update_type: 'message_created',
      message: {
        body: { mid: 'm-link', text: `/start m_${token}` },
        recipient: { chat_id: 555, chat_type: 'dialog' },
      },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, linked: true });
    expect(completeMaxLink).toHaveBeenCalledWith(token, '555');
    expect(ingestMessage).not.toHaveBeenCalled();
  });

  it('rejects offer lookup from a stranger with 403', async () => {
    loadChannelOrder.mockResolvedValue(ORDER);
    callerOwnsOrder.mockResolvedValue(false);
    const res = await post({
      update_type: 'order_offers',
      orderId: 'order1234',
      chatId: '999',
    });
    expect(res.status).toBe(403);
    expect(formatChannelOffers).not.toHaveBeenCalled();
  });

  it('returns already_booked on a duplicate offer_accept', async () => {
    loadChannelOrder.mockResolvedValue(ORDER);
    callerOwnsOrder.mockResolvedValue(true);
    acceptChannelOffer.mockResolvedValue({
      ok: true,
      status: 'already_booked',
      bookingId: 'book1',
    });
    const res = await post({
      update_type: 'message_callback',
      callback: { payload: 'offer_accept:order1234:bidAAAA' },
      message: { recipient: { chat_id: 555 } },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      status: 'already_booked',
      bookingId: 'book1',
    });
  });

  it('returns 409 when another bid already won', async () => {
    loadChannelOrder.mockResolvedValue(ORDER);
    callerOwnsOrder.mockResolvedValue(true);
    acceptChannelOffer.mockResolvedValue({ ok: false, http: 409, error: 'conflict' });
    const res = await post({
      update_type: 'offer_accept',
      orderId: 'order1234',
      bidId: 'bidBBBB',
      chatId: '555',
    });
    expect(res.status).toBe(409);
  });

  it('returns 403 when a stranger tries to accept', async () => {
    loadChannelOrder.mockResolvedValue(ORDER);
    callerOwnsOrder.mockResolvedValue(false);
    const res = await post({
      update_type: 'offer_accept',
      orderId: 'order1234',
      bidId: 'bidAAAA',
      chatId: '999',
    });
    expect(res.status).toBe(403);
    expect(acceptChannelOffer).not.toHaveBeenCalled();
  });
});
