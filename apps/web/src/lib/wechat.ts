// Disabled-by-default WeChat Official Account adapter (sandbox / test
// credentials). Not a live WeChat integration and not a Mini Program.
import { createHash, timingSafeEqual } from 'node:crypto';

export interface WechatInboundMessage {
  toUserName: string;
  fromUserName: string;
  createTime: string;
  msgType: string;
  content: string;
  msgId: string;
}

export function wechatOutboundDisabled(): boolean {
  return process.env.WECHAT_DISABLE_OUTBOUND === '1' || !process.env.WECHAT_TOKEN?.trim();
}

/** SHA-1 signature of a WeChat Official Account callback. */
export function verifyWechatSignature(
  token: string,
  timestamp: string,
  nonce: string,
  signature: string,
): boolean {
  if (!token || !timestamp || !nonce || !signature) return false;
  const digest = createHash('sha1').update([token, timestamp, nonce].sort().join('')).digest('hex');
  const actual = Buffer.from(signature);
  const expected = Buffer.from(digest);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function readTag(xml: string, tag: string): string {
  const cdata = new RegExp(`<${tag}>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tag}>`, 'i').exec(
    xml,
  );
  if (cdata) return cdata[1] ?? '';
  const plain = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  return plain ? decodeXml(plain[1]!.trim()) : '';
}

/**
 * Lightweight Official Account XML reader. Rejects DOCTYPE/ENTITY so a
 * payload cannot pull in external entities.
 */
export function parseWechatXml(xml: string): WechatInboundMessage | null {
  const raw = xml.trim();
  if (!raw.startsWith('<xml') && !raw.startsWith('<XML')) return null;
  if (/<!DOCTYPE/i.test(raw) || /<!ENTITY/i.test(raw) || /SYSTEM\s+/i.test(raw)) return null;
  const fromUserName = readTag(raw, 'FromUserName');
  const toUserName = readTag(raw, 'ToUserName');
  const msgType = readTag(raw, 'MsgType');
  if (!fromUserName || !toUserName || !msgType) return null;
  return {
    toUserName,
    fromUserName,
    createTime: readTag(raw, 'CreateTime'),
    msgType,
    content: readTag(raw, 'Content'),
    msgId: readTag(raw, 'MsgId'),
  };
}

function escapeCdata(text: string): string {
  return text.replace(/]]>/g, ']]]]><![CDATA[>');
}

export function buildWechatTextReply(args: {
  toUserName: string;
  fromUserName: string;
  content: string;
  createTime?: number;
}): string {
  const created = args.createTime ?? Math.floor(Date.now() / 1000);
  return (
    `<xml>` +
    `<ToUserName><![CDATA[${escapeCdata(args.toUserName)}]]></ToUserName>` +
    `<FromUserName><![CDATA[${escapeCdata(args.fromUserName)}]]></FromUserName>` +
    `<CreateTime>${created}</CreateTime>` +
    `<MsgType><![CDATA[text]]></MsgType>` +
    `<Content><![CDATA[${escapeCdata(args.content)}]]></Content>` +
    `</xml>`
  );
}

export function detectWechatLocale(text: string): 'zh' | 'ru' | 'en' {
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
  if (/[а-яё]/i.test(text)) return 'ru';
  return 'en';
}

export function wechatAcceptReply(
  locale: 'zh' | 'ru' | 'en',
  status: 'booked' | 'already_booked',
  bookingId: string,
): string {
  if (status === 'already_booked') {
    if (locale === 'zh') return `已确认该报价，预订 ${bookingId}`;
    if (locale === 'en') return `This offer is already accepted. Booking ${bookingId}`;
    return `Это предложение уже принято. Бронь ${bookingId}`;
  }
  if (locale === 'zh') return `已接受报价，预订 ${bookingId}`;
  if (locale === 'en') return `Offer accepted. Booking ${bookingId}`;
  return `Предложение принято. Бронь ${bookingId}`;
}

/** Placeholder outbound helper: never talks to WeChat unless explicitly enabled. */
export async function sendWechatText(
  _openId: string,
  _text: string,
): Promise<{
  ok: true;
  skipped: true;
}> {
  return { ok: true, skipped: true };
}
