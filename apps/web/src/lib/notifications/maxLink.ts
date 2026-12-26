// Linking a user's MAX chat to their account: the site gives a deep link
// https://max.ru/<bot>?start=m_<one-time token>; the bot webhook receives
// "/start m_<token>" or bot_started payload "m_<token>" and stores the chat id.
// Only the sha256 of the token is kept, and it expires after LINK_TTL_MS.
import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '@specai/database';

export const LINK_TTL_MS = 15 * 60_000;

const LINK_PREFIX = 'm_';

export function newLinkToken(): string {
  return randomBytes(24).toString('base64url');
}

export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * The token of "/start m_<token>" (also "/start@bot m_<token>"), a bare
 * "m_<token>" payload from bot_started, or null.
 */
export function parseMaxLinkToken(text: string): string | null {
  const trimmed = text.trim();
  const start = /^\/start(?:@\w+)?\s+m_([A-Za-z0-9_-]{16,62})\s*$/.exec(trimmed);
  if (start) return start[1]!;
  const payload = /^m_([A-Za-z0-9_-]{16,62})$/.exec(trimmed);
  return payload ? payload[1]! : null;
}

export function deepLink(botUsername: string, token: string): string {
  return `https://max.ru/${botUsername.replace(/^@/, '')}?start=${LINK_PREFIX}${token}`;
}

export function maxBotUsername(): string | null {
  const configured = process.env.NEXT_PUBLIC_MAX_BOT?.trim().replace(/^@/, '');
  return configured || null;
}

/** Creates a one-time link for the user; null when the bot is not set up. */
export async function startMaxLink(userId: string) {
  const username = maxBotUsername();
  if (!username) return null;
  const token = newLinkToken();
  const expiresAt = new Date(Date.now() + LINK_TTL_MS);
  await prisma.notificationSettings.upsert({
    where: { userId },
    update: { maxLinkHash: hashLinkToken(token), maxLinkExpiresAt: expiresAt },
    create: { userId, maxLinkHash: hashLinkToken(token), maxLinkExpiresAt: expiresAt },
  });
  return { url: deepLink(username, token), expiresAt };
}

/** "/start m_<token>" or bot_started payload arrived from `chatId`. */
export async function completeMaxLink(token: string, chatId: number | string) {
  const { count } = await prisma.notificationSettings.updateMany({
    where: { maxLinkHash: hashLinkToken(token), maxLinkExpiresAt: { gt: new Date() } },
    data: {
      maxChatId: String(chatId),
      maxLinkHash: null,
      maxLinkExpiresAt: null,
    },
  });
  return count > 0;
}

export async function unlinkMax(userId: string) {
  await prisma.notificationSettings.updateMany({
    where: { userId },
    data: { maxChatId: null, maxLinkHash: null, maxLinkExpiresAt: null },
  });
}

export async function maxLinked(userId: string): Promise<boolean> {
  const row = await prisma.notificationSettings.findUnique({
    where: { userId },
    select: { maxChatId: true },
  });
  return Boolean(row?.maxChatId);
}
