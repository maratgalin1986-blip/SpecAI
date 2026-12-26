import { NextRequest, NextResponse } from 'next/server';
import { ingestMessage } from '@/lib/ingest';
import { wechatToken, wechatWebhookEnabled } from '@/lib/integrations';
import {
  acceptChannelOffer,
  callerOwnsOrder,
  formatChannelOffers,
  formatOffersText,
  loadChannelOrder,
} from '@/lib/channelOffers';
import {
  buildWechatTextReply,
  detectWechatLocale,
  parseWechatXml,
  verifyWechatSignature,
} from '@/lib/wechat';

export const dynamic = 'force-dynamic';

function disabled() {
  return NextResponse.json(
    {
      error: 'wechat_disabled',
      detail: 'Official Account adapter is off until WECHAT_TOKEN is set',
    },
    { status: 503 },
  );
}

function signatureParams(request: NextRequest) {
  const url = new URL(request.url);
  return {
    signature: url.searchParams.get('signature') ?? '',
    timestamp: url.searchParams.get('timestamp') ?? '',
    nonce: url.searchParams.get('nonce') ?? '',
    echostr: url.searchParams.get('echostr') ?? '',
  };
}

function checkSignature(request: NextRequest): boolean {
  const token = wechatToken();
  if (!token) return false;
  const { signature, timestamp, nonce } = signatureParams(request);
  return verifyWechatSignature(token, timestamp, nonce, signature);
}

function xmlReply(toOpenId: string, fromAccount: string, content: string, status = 200) {
  return new NextResponse(
    buildWechatTextReply({ toUserName: toOpenId, fromUserName: fromAccount, content }),
    {
      status,
      headers: { 'Content-Type': 'application/xml; charset=utf-8' },
    },
  );
}

const OFFERS_CMD = /^(?:\/offers|报价)\s+([a-zA-Z0-9_-]{4,64})$/;
const ACCEPT_CMD = /^(?:\/accept|确认)\s+([a-zA-Z0-9_-]{4,64})\s+([a-zA-Z0-9_-]{4,64})$/;

/**
 * Disabled-by-default WeChat Official Account webhook (sandbox / test).
 * Not a live WeChat integration and not a Mini Program.
 */
export async function GET(request: NextRequest) {
  if (!wechatWebhookEnabled()) return disabled();
  if (!checkSignature(request)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }
  const { echostr } = signatureParams(request);
  return new NextResponse(echostr, {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

export async function POST(request: NextRequest) {
  if (!wechatWebhookEnabled()) return disabled();
  if (!checkSignature(request)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const raw = await request.text();
  const message = parseWechatXml(raw);
  if (!message) {
    return NextResponse.json({ error: 'malformed_xml' }, { status: 400 });
  }

  const openId = message.fromUserName;
  const account = message.toUserName;
  const text = message.content.trim();
  const locale = detectWechatLocale(text);

  const offersMatch = OFFERS_CMD.exec(text);
  if (offersMatch) {
    const order = await loadChannelOrder(offersMatch[1]!);
    if (!order || order.status === 'PENDING_REVIEW') {
      return xmlReply(
        openId,
        account,
        locale === 'zh' ? '未找到订单' : locale === 'en' ? 'Order not found' : 'Заявка не найдена.',
      );
    }
    if (!(await callerOwnsOrder({ channel: 'wechat', chatId: openId, order }))) {
      return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
    }
    const offers = formatChannelOffers(order);
    const body = formatOffersText(offers, locale);
    return new NextResponse(
      buildWechatTextReply({ toUserName: openId, fromUserName: account, content: body }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'X-Channel-Offers': String(offers.length),
        },
      },
    );
  }

  const acceptMatch = ACCEPT_CMD.exec(text);
  if (acceptMatch) {
    const orderId = acceptMatch[1]!;
    const bidId = acceptMatch[2]!;
    const order = await loadChannelOrder(orderId);
    if (!order) {
      return xmlReply(openId, account, locale === 'zh' ? '未找到订单' : 'Заявка не найдена.');
    }
    if (!(await callerOwnsOrder({ channel: 'wechat', chatId: openId, order }))) {
      return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
    }
    const accepted = await acceptChannelOffer(orderId, bidId);
    if (!accepted.ok) {
      return NextResponse.json({ ok: false, error: accepted.error }, { status: accepted.http });
    }
    const content =
      accepted.status === 'already_booked'
        ? locale === 'zh'
          ? `已确认该报价，预订 ${accepted.bookingId}`
          : `Это предложение уже принято. Бронь ${accepted.bookingId}`
        : locale === 'zh'
          ? `已接受报价，预订 ${accepted.bookingId}`
          : `Предложение принято. Бронь ${accepted.bookingId}`;
    return xmlReply(openId, account, content);
  }

  if (message.msgType !== 'text' || !text) {
    return xmlReply(openId, account, locale === 'zh' ? '已收到' : 'Принято');
  }

  const msgId = message.msgId || `${message.createTime}:${text.slice(0, 24)}`;
  const result = await ingestMessage({
    source: 'WECHAT',
    externalId: `wechat:${openId}:${msgId}`,
    text,
    chatTitle: 'Личное сообщение WeChat',
    openChat: false,
  });

  const reply =
    result.status === 'created'
      ? locale === 'zh'
        ? `订单已收到${result.orderId ? `：${result.orderId}` : ''}`
        : locale === 'en'
          ? `Order received${result.orderId ? `: ${result.orderId}` : ''}`
          : `Заявка принята${result.orderId ? `: ${result.orderId}` : ''}`
      : result.status === 'duplicate'
        ? locale === 'zh'
          ? '该消息已处理'
          : 'Это сообщение уже обработано'
        : locale === 'zh'
          ? '请描述所需设备和日期'
          : 'Опишите нужную технику и даты';

  return xmlReply(openId, account, reply);
}
