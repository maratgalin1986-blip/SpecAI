import { NextRequest, NextResponse } from 'next/server';
import { bearerToken, maxWebhookSecret, safeEqual } from '@/lib/integrations';
import { ingestMessage } from '@/lib/ingest';
import { verifyMaxInitData } from '@/lib/maxAuth';
import { completeMaxLink, parseMaxLinkToken } from '@/lib/notifications/maxLink';
import { notifyMaxCustomer } from '@/lib/maxApi';
import {
  acceptChannelOffer,
  callerOwnsOrder,
  formatChannelOffers,
  loadChannelOrder,
  parseOfferAccept,
} from '@/lib/channelOffers';

export const dynamic = 'force-dynamic';

interface MaxWebhookPayload {
  update_type?: string;
  update_id?: string | number;
  payload?: string;
  chat_id?: string | number;
  chatId?: string | number;
  orderId?: string;
  bidId?: string;
  initData?: string;
  callback?: {
    callback_id?: string;
    payload?: string;
    user?: { user_id?: string | number };
  };
  message?: {
    body?: { mid?: string; text?: string };
    sender?: { user_id?: string | number; name?: string; username?: string };
    recipient?: { chat_id?: string | number; chat_type?: string; user_id?: string | number };
    id?: string | number;
    text?: string;
  };
  user?: { user_id?: string | number };
}

function isAuthorized(request: NextRequest): boolean {
  const expected = maxWebhookSecret();
  if (!expected) return false;
  const headerSecret =
    request.headers.get('x-max-bot-api-secret') ??
    bearerToken(request.headers.get('authorization'));
  return safeEqual(headerSecret, expected);
}

function chatIdOf(update: MaxWebhookPayload): string {
  return String(
    update.chatId ??
      update.chat_id ??
      update.message?.recipient?.chat_id ??
      update.callback?.user?.user_id ??
      update.user?.user_id ??
      update.message?.sender?.user_id ??
      '',
  );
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

async function handleOffers(orderId: string, chatId: string) {
  const order = await loadChannelOrder(orderId);
  if (!order || order.status === 'PENDING_REVIEW') {
    return NextResponse.json({ ok: false, error: 'order_not_found' }, { status: 404 });
  }
  if (!(await callerOwnsOrder({ channel: 'max', chatId, order }))) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  const offers = formatChannelOffers(order);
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

async function handleAccept(orderId: string, bidId: string, chatId: string) {
  const order = await loadChannelOrder(orderId);
  if (!order) {
    return NextResponse.json({ ok: false, error: 'order_not_found' }, { status: 404 });
  }
  if (!(await callerOwnsOrder({ channel: 'max', chatId, order }))) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  const accepted = await acceptChannelOffer(orderId, bidId);
  if (!accepted.ok) {
    return NextResponse.json({ ok: false, error: accepted.error }, { status: accepted.http });
  }
  if (chatId) {
    await notifyMaxCustomer(
      chatId,
      accepted.status === 'already_booked'
        ? 'Это предложение уже принято.'
        : 'Предложение принято, бронь создана.',
    );
  }
  return NextResponse.json({
    ok: true,
    channel: 'max',
    status: accepted.status,
    bookingId: accepted.bookingId,
    orderId,
    bidId,
  });
}

/**
 * Unified MAX bot webhook:
 * - Strict secret check (x-max-bot-api-secret / Bearer)
 * - Account linking via /start m_<token> and bot_started payload
 * - Idempotent order ingestion via externalId = max:<chatId>:<messageId>
 * - Multi-offer lookup with ownership check
 * - offer_accept callback: atomic, idempotent single booking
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
  const chatId = chatIdOf(update);

  if (updateType === 'bot_started') {
    const token = parseMaxLinkToken(update.payload ?? '');
    if (token && chatId) {
      const linked = await completeMaxLink(token, chatId).catch(() => false);
      return NextResponse.json({ ok: true, channel: 'max', result: 'bot_started', linked });
    }
    return NextResponse.json({ ok: true, channel: 'max', result: 'bot_started' });
  }
  if (updateType === 'ping') {
    return NextResponse.json({ ok: true, channel: 'max', result: updateType });
  }

  const callbackPayload =
    update.callback?.payload ?? (typeof update.payload === 'string' ? update.payload : undefined);
  const parsedCallback = parseOfferAccept(callbackPayload);
  if (
    updateType === 'message_callback' ||
    updateType === 'offer_accept' ||
    parsedCallback ||
    (update.orderId && update.bidId)
  ) {
    const orderId = parsedCallback?.orderId ?? update.orderId;
    const bidId = parsedCallback?.bidId ?? update.bidId;
    if (orderId && bidId) {
      return handleAccept(orderId, bidId, chatId);
    }
  }

  const text = (update.message?.body?.text ?? update.message?.text ?? '').trim();
  const offersMatch = text.match(/^\/offers\s+([a-zA-Z0-9_-]{4,64})$/);
  const lookupOrderId = updateType === 'order_offers' ? update.orderId : offersMatch?.[1];
  if (lookupOrderId) {
    return handleOffers(lookupOrderId, chatId);
  }

  const linkToken = parseMaxLinkToken(text);
  if (linkToken && chatId) {
    const linked = await completeMaxLink(linkToken, chatId).catch(() => false);
    if (chatId) {
      await notifyMaxCustomer(
        chatId,
        linked
          ? 'Готово! Уведомления будут приходить сюда.'
          : 'Ссылка устарела или уже использована.',
      );
    }
    return NextResponse.json({ ok: true, channel: 'max', result: 'link', linked });
  }

  if (!text) {
    return NextResponse.json({ ok: true, channel: 'max', result: 'ignored' });
  }

  const ingestChatId = chatId || 'direct';
  const messageId = String(
    update.message?.body?.mid ?? update.message?.id ?? update.update_id ?? '',
  ).trim();
  if (!messageId) {
    return NextResponse.json({ error: 'missing_message_id' }, { status: 400 });
  }

  const externalId = `max:${ingestChatId}:${messageId}`;
  const result = await ingestMessage({
    source: 'MAX',
    externalId,
    text,
    chatTitle:
      update.message?.recipient?.chat_type === 'chat'
        ? `MAX чат ${ingestChatId}`
        : 'Личное сообщение MAX',
    openChat: update.message?.recipient?.chat_type === 'chat',
    authorName: update.message?.sender?.name || update.message?.sender?.username || undefined,
  });

  return NextResponse.json({
    ok: true,
    channel: 'max',
    externalId,
    result: result.status,
    deduplicated: result.status === 'duplicate',
    ...(result.status === 'created'
      ? { orderId: result.orderId, published: result.published }
      : result.status === 'duplicate' && result.orderId
        ? { orderId: result.orderId }
        : {}),
  });
}
