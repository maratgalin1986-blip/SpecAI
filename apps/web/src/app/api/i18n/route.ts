import { NextRequest, NextResponse } from 'next/server';
import { DICTIONARIES, LOCALE_COOKIE, SUPPORTED_LOCALES, resolveLocale } from '@/lib/i18n';

export async function GET(request: NextRequest) {
  const param = request.nextUrl.searchParams.get('locale');
  const cookieVal = request.cookies.get(LOCALE_COOKIE)?.value;
  const locale = resolveLocale(param ?? cookieVal);

  return NextResponse.json({
    ok: true,
    locale,
    supported: SUPPORTED_LOCALES,
    messages: DICTIONARIES[locale],
  });
}
