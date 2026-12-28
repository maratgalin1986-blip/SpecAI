import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const loadChannelOrder = vi.fn();
const callerOwnsOrder = vi.fn();
const formatChannelOffers = vi.fn();
const acceptChannelOffer = vi.fn();

vi.mock('@specai/database', () => ({ prisma: { lead: { create: vi.fn() } } }));
vi.mock('@/lib/notify', () => ({ notifyTelegram: vi.fn() }));
vi.mock('@/lib/ingest', () => ({ ingestMessage: vi.fn() }));
vi.mock('@/lib/botDrafts', () => ({
  sendDueReminders: async () => undefined,
  attachPhone: vi.fn(),
  findDraft: vi.fn(),
  saveDraft: vi.fn(),
  unsubscribe: vi.fn(),
}));
vi.mock('@/lib/deferredOrderNotices', () => ({ tickDeferredOrderNotices: async () => undefined }));
vi.mock('@/lib/integrations', () => ({
  telegramWebhookSecret: () => 'secret',
  safeEqual: (a: string | null, b: string | null) => a === b,
}));
vi.mock('@/lib/channelOffers', async () => {
  const actual = await vi.importActual<typeof import('@/lib/channelOffers')>('@/lib/channelOffers');
  return { ...actual, loadChannelOrder, callerOwnsOrder, formatChannelOffers, acceptChannelOffer };
});

process.env.TELEGRAM_BOT_TOKEN = 'token';

const sent: unknown[] = [];
vi.stubGlobal(
  'fetch',
  vi.fn(async () => {
    sent.push('outbound');
    return new Response('{"ok":true}');
  }),
);

const { POST } = await import('./route');

const post = (update: unknown) =>
  POST(
    new NextRequest('http://localhost/api/integrations/telegram', {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'secret' },
      body: JSON.stringify(update),
    }),
  );

const chat = { id: 777, type: 'private' };
const ORDER = {
  id: 'order1234',
  status: 'OPEN',
  customerId: 'cust1',
  externalId: 'telegram:777:1',
  bids: [],
};
const OFFERS = [
  {
    bidId: 'bidAAAA',
    status: 'PENDING',
    companyName: 'Парк А',
    equipmentName: 'Кран А',
    currency: 'RUB',
    total: 25500,
    workTotal: 24500,
    deliveryTotal: 1000,
    roadTotal: 0,
    hourly: null,
    message: 'тел скрыт',
  },
  {
    bidId: 'bidBBBB',
    status: 'PENDING',
    companyName: 'Парк Б',
    equipmentName: 'Кран Б',
    currency: 'RUB',
    total: 31000,
    workTotal: 23000,
    deliveryTotal: 8000,
    roadTotal: 0,
    hourly: null,
    message: null,
  },
];

describe('Telegram /offers and offer_accept', () => {
  beforeEach(() => {
    vi.stubEnv('TELEGRAM_DISABLE_OUTBOUND', '1');
    sent.length = 0;
    for (const f of [loadChannelOrder, callerOwnsOrder, formatChannelOffers, acceptChannelOffer]) {
      f.mockReset();
    }
  });

  it('lists offers with work/delivery/total and masked contacts', async () => {
    loadChannelOrder.mockResolvedValue(ORDER);
    callerOwnsOrder.mockResolvedValue(true);
    formatChannelOffers.mockReturnValue(OFFERS);
    const res = await post({
      message: { message_id: 2, text: '/offers order1234', chat, from: { id: 777 } },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBe('offers');
    expect(body.offers).toHaveLength(2);
    expect(body.offers[0].workTotal).toBe(24500);
    expect(body.offers[0].deliveryTotal).toBe(1000);
    expect(body.keyboard.inline_keyboard[0][0].callback_data).toBe(
      'offer_accept:order1234:bidAAAA',
    );
    expect(JSON.stringify(body)).not.toMatch(/\+7|телефон|phone/i);
    expect(sent).toHaveLength(0);
  });

  it('accepts a callback and treats a duplicate as already_booked', async () => {
    loadChannelOrder.mockResolvedValue(ORDER);
    callerOwnsOrder.mockResolvedValue(true);
    acceptChannelOffer
      .mockResolvedValueOnce({ ok: true, status: 'booked', bookingId: 'book1' })
      .mockResolvedValueOnce({ ok: true, status: 'already_booked', bookingId: 'book1' });
    const first = await post({
      callback_query: {
        id: 'q1',
        data: 'offer_accept:order1234:bidAAAA',
        from: { id: 777 },
        message: { chat },
      },
    });
    expect(await first.json()).toMatchObject({ status: 'booked', bookingId: 'book1' });
    const second = await post({
      callback_query: {
        id: 'q2',
        data: 'offer_accept:order1234:bidAAAA',
        from: { id: 777 },
        message: { chat },
      },
    });
    expect(await second.json()).toMatchObject({ status: 'already_booked', bookingId: 'book1' });
    expect(sent).toHaveLength(0);
  });

  it('forbids /offers from a chat that does not own the order', async () => {
    loadChannelOrder.mockResolvedValue(ORDER);
    callerOwnsOrder.mockResolvedValue(false);
    const res = await post({
      message: { message_id: 3, text: '/offers order1234', chat, from: { id: 777 } },
    });
    expect(res.status).toBe(403);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });
});
