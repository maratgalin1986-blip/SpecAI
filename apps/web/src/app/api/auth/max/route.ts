import { NextRequest, NextResponse } from 'next/server';
import { INVALID_JSON_MESSAGE, readJson } from '@/lib/apiInput';
import { verifyMaxInitData } from '@/lib/maxAuth';

export async function POST(request: NextRequest) {
  const body = (await readJson(request)) as { initData?: unknown } | null;
  if (body === null) {
    return NextResponse.json({ error: INVALID_JSON_MESSAGE }, { status: 400 });
  }
  const initData = typeof body.initData === 'string' ? body.initData : '';
  const result = verifyMaxInitData(initData);

  if (!result.ok) {
    if (result.reason === 'unconfigured') {
      return NextResponse.json(
        { ok: false, error: 'Авторизация MAX не настроена на сервере', reason: result.reason },
        { status: 503 },
      );
    }
    if (result.reason === 'missing_init_data') {
      return NextResponse.json(
        { ok: false, error: 'Отсутствует параметр initData', reason: result.reason },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { ok: false, error: 'Недействительная или просроченная подпись MAX initData', reason: result.reason },
      { status: 401 },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      channel: 'max',
      user: result.user,
      authDate: result.authDate,
      startParam: result.startParam,
      queryId: result.queryId,
    },
    { status: 200 },
  );
}
