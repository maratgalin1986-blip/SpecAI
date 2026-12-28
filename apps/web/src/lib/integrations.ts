import { createHash, timingSafeEqual } from 'node:crypto';

// Secrets for incoming messenger webhooks are derived from NEXTAUTH_SECRET, so
// the owner doesn't have to invent and store extra passwords: the admin page
// shows the ready-made values to paste into Telegram / Green API / n8n.

function derive(purpose: string) {
  const base = process.env.NEXTAUTH_SECRET;
  if (!base) return null;
  return createHash('sha256').update(`${purpose}:${base}`).digest('hex').slice(0, 40);
}

export const telegramWebhookSecret = () => derive('telegram-webhook');
export const maxWebhookSecret = () =>
  process.env.MAX_WEBHOOK_SECRET?.trim() || derive('max-webhook');
export const whatsappWebhookToken = () => derive('whatsapp-webhook');
export const inboundApiToken = () => derive('inbound-api');

/** Official Account token; empty means the WeChat webhook stays off (503). */
export const wechatToken = () => process.env.WECHAT_TOKEN?.trim() || null;
export const wechatWebhookEnabled = () => Boolean(wechatToken());

export function safeEqual(a: string | null | undefined, b: string | null | undefined) {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Reads "Authorization: Bearer <token>" (also accepts the raw token). */
export function bearerToken(header: string | null) {
  if (!header) return null;
  return header.replace(/^Bearer\s+/i, '').trim();
}
