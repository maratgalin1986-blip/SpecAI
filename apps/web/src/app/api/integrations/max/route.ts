import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@specai/database';
import { bearerToken, maxWebhookSecret, safeEqual } from '@/lib/integrations';
import { ingestMessage } from '@/lib/ingest';
import { offerBreakdown } from '@/lib/offerBreakdown';
import { maskContactsAndLinks } from '@/lib/privacy';
import { verifyMaxInitData } from '@/lib/maxAuth';

export const dynamic = 'force-dynamic';

interface MaxWebhookPayload {
  update_type?: string;
  update_id?: string | number;
  message?: {
    body?: { mid?: string; text?: string };
    sender?: { user_id?: string | number; name?: string; username?: string };
    recipient?: { chat_id?: string | number; chat_type?: string };
    id?: string | number;
    text?: string;
  };
  orderId?: string;
  initData?: string;
}

function isAuthorized(request: NextRequest): boolean {
  const expected = maxWebhookSecret();
  if (!expected) return false;
  const headerSecret =
    request.headers.get('x-max-bot-api-secret') ??
    bearerToken(request.headers.get('authorization'));
  return safeEqual(headerSecret, expected);
}

/** Non-secret readiness endpoint for MAX channel integration checks. */
export async function GET() {
  return NextResponse.json({
    ok: true,
    channel: 'max',
    webhookConfigured: Boolean(maxWebhookSecret()),
    initDataConfigured: Boolean(process.env.MAX_BOT_TOKEN?.trim()),
    outboundEnabled:
      Boolean(process.env.MAX_BOT_TOKEN?.trim()) && process.env.MAX_DISABLE_OUTBOUND !== '1',
  });
}

/**
 * Unified MAX bot webhook:
 * - Strict secret check (x-max-bot-api-secret / Bearer)
 * - Idempotent order ingestion via externalId = max:<chatId>:<messageId>
 * - Multi-offer lookup (/offers <orderId> or update_type === 'order_offers') with work/delivery/total breakdown
 * - Optional inline initData verification
 * - Zero outbound HTTP calls in isolated/test mode
 */
export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const update = (await request.json().catch(() => null)) as MaxWebhookPayload | null;
  if (!update || typeof update !== 'object') {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  if (update.initData) {
    const auth = verifyMaxInitData(update.initData);
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, error: 'invalid_init_data', reason: auth.reason },
        { status: auth.reason === 'unconfigured' ? 503 : 401 },
      );
    }
  }

  const updateType = update.update_type ?? 'message_created';
  if (updateType === 'bot_started' || updateType === 'ping') {
    return NextResponse.json({ ok: true, channel: 'max', result: updateType });
  }

  const text = (update.message?.body?.text ?? update.message?.text ?? '').trim();
  const offersMatch = text.match(/^\/offers\s+([a-zA-Z0-9_-]{4,64})$/);
  const lookupOrderId = updateType === 'order_offers' ? update.orderId : offersMatch?.[1];

  if (lookupOrderId) {
    const order = await prisma.order.findUnique({
      where: { id: lookupOrderId },
      include: {
        category: { select: { name: true } },
        bids: {
          include: {
            equipment: {
              select: {
                id: true,
                name: true,
                companyId: true,
                hourlyRate: true,
                dailyRate: true,
                company: { select: { name: true } },
                category: { select: { name: true } },
              },
            },
          },
          orderBy: { price: 'asc' },
        },
      },
    });
    if (!order || order.status === 'PENDING_REVIEW') {
      return NextResponse.json({ ok: false, error: 'order_not_found' }, { status: 404 });
    }
    const offers = order.bids.map((bid) => {
      const parts = offerBreakdown(
        bid.price,
        order.desiredStartDate,
        order.desiredEndDate,
        {
          name: bid.equipment.name,
          categoryName: bid.equipment.category.name,
          companyId: bid.equipment.companyId,
          hourlyRate: bid.equipment.hourlyRate,
          dailyRate: bid.equipment.dailyRate,
        },
        bid,
      );
      return {
        bidId: bid.id,
        status: bid.status,
        companyName: bid.equipment.company.name,
        equipmentName: bid.equipment.name,
        currency: bid.currency,
        total: parts.total,
        workTotal: parts.hourly ? parts.hourly.workTotal : parts.shiftPrice && parts.shifts ? parts.shiftPrice * parts.shifts : parts.total,
        deliveryTotal: parts.hourly ? parts.hourly.deliveryTotal : parts.delivery ?? 0,
        hourly: parts.hourly,
        message: bid.message ? maskContactsAndLinks(bid.message) : null,
      };
    });
    return NextResponse.json({
      ok: true,
      channel: 'max',
      result: 'offers',
      orderId: order.id,
      orderStatus: order.status,
      category: order.category?.name ?? null,
      offersCount: offers.length,
      offers,
    });
  }

  if (!text) {
    return NextResponse.json({ ok: true, channel: 'max', result: 'ignored' });
  }

  const chatId = String(update.message?.recipient?.chat_id ?? 'direct');
  const messageId = String(
    update.message?.body?.mid ?? update.message?.id ?? update.update_id ?? '',
  ).trim();
  if (!messageId) {
    return NextResponse.json({ error: 'missing_message_id' }, { status: 400 });
  }

  const externalId = `max:${chatId}:${messageId}`;
  const result = await ingestMessage({
    source: 'MAX',
    externalId,
    text,
    chatTitle:
      update.message?.recipient?.chat_type === 'chat' ? `MAX чат ${chatId}` : 'Личное сообщение MAX',
    openChat: update.message?.recipient?.chat_type === 'chat',
    authorName: update.message?.sender?.name || update.message?.sender?.username || undefined,
  });

  return NextResponse.json({
    ok: true,
    channel: 'max',
    externalId,
    result: result.status,
    deduplicated: result.status === 'duplicate',
    ...('orderId' in result ? { orderId: result.orderId, published: result.published } : {}),
  });
}
