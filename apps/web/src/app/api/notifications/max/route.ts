import { NextRequest, NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/requestUser';
import { checkRateLimit } from '@/lib/rateLimit';
import { maxBotUsername, maxLinked, startMaxLink, unlinkMax } from '@/lib/notifications/maxLink';

export const dynamic = 'force-dynamic';

/** Whether this account already has a MAX chat linked. */
export async function GET(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: 'Необходимо войти в аккаунт' }, { status: 401 });
  return NextResponse.json({
    linked: await maxLinked(user.id),
    botConfigured: Boolean(maxBotUsername()),
  });
}

/**
 * One-time link https://max.ru/<bot>?start=m_<token> (15 minutes). The user
 * opens it and the bot webhook stores the chat id.
 */
export async function POST(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: 'Необходимо войти в аккаунт' }, { status: 401 });
  const rate = checkRateLimit(`max-link:${user.id}`, { limit: 10, windowMs: 10 * 60_000 });
  if (!rate.ok) {
    return NextResponse.json(
      { error: 'Слишком много попыток. Попробуйте позже' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } },
    );
  }
  const link = await startMaxLink(user.id);
  if (!link) {
    return NextResponse.json({ error: 'MAX-бот ещё не подключён на сервере' }, { status: 503 });
  }
  return NextResponse.json({ url: link.url, expiresAt: link.expiresAt.toISOString() });
}

/** Unlink MAX. */
export async function DELETE(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: 'Необходимо войти в аккаунт' }, { status: 401 });
  await unlinkMax(user.id);
  return NextResponse.json({ ok: true });
}
