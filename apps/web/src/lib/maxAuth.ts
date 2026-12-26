import { createHmac, timingSafeEqual } from 'node:crypto';

export interface MaxUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export type MaxInitDataVerifyResult =
  | {
      ok: true;
      user: MaxUser | null;
      authDate: number;
      startParam: string | null;
      queryId: string | null;
    }
  | {
      ok: false;
      reason: 'unconfigured' | 'missing_init_data' | 'missing_hash' | 'invalid_auth_date' | 'expired' | 'invalid_signature';
    };

export const MAX_INIT_DATA_TTL_SECONDS = 86_400; // 24 hours
const MAX_FUTURE_SKEW_SECONDS = 60;

function deriveSecretKey(botToken: string): Buffer {
  return createHmac('sha256', 'WebAppData').update(botToken).digest();
}

function buildDataCheckString(params: URLSearchParams): string {
  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push(`${key}=${value}`);
  }
  pairs.sort();
  return pairs.join('\n');
}

/**
 * Cryptographic server-side verification of MAX Mini App initData
 * (HMAC-SHA256 with WebAppData key derivation, timing-safe comparison,
 * and strict auth_date TTL enforcement — zero dev bypass).
 */
export function verifyMaxInitData(
  rawInitData: string | null | undefined,
  options?: {
    botToken?: string | null;
    nowSeconds?: number;
    ttlSeconds?: number;
  },
): MaxInitDataVerifyResult {
  const botToken = (options?.botToken !== undefined ? options.botToken : process.env.MAX_BOT_TOKEN)?.trim();
  if (!botToken) {
    return { ok: false, reason: 'unconfigured' };
  }

  const trimmed = rawInitData?.trim();
  if (!trimmed) {
    return { ok: false, reason: 'missing_init_data' };
  }

  const params = new URLSearchParams(trimmed);
  const hash = params.get('hash')?.trim().toLowerCase();
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) {
    return { ok: false, reason: 'missing_hash' };
  }

  const authDateRaw = params.get('auth_date');
  const authDate = authDateRaw ? Number(authDateRaw) : NaN;
  if (!Number.isInteger(authDate) || authDate <= 0) {
    return { ok: false, reason: 'invalid_auth_date' };
  }

  const now = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = options?.ttlSeconds ?? MAX_INIT_DATA_TTL_SECONDS;
  if (now - authDate > ttl || authDate - now > MAX_FUTURE_SKEW_SECONDS) {
    return { ok: false, reason: 'expired' };
  }

  const dataCheckString = buildDataCheckString(params);
  const secretKey = deriveSecretKey(botToken);
  const expectedHex = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const actualBuf = Buffer.from(hash, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, reason: 'invalid_signature' };
  }

  let user: MaxUser | null = null;
  const userRaw = params.get('user');
  if (userRaw) {
    try {
      const parsed = JSON.parse(userRaw) as Partial<MaxUser>;
      if (parsed && typeof parsed.id === 'number' && Number.isFinite(parsed.id)) {
        user = {
          id: parsed.id,
          ...(typeof parsed.first_name === 'string' ? { first_name: parsed.first_name } : {}),
          ...(typeof parsed.last_name === 'string' ? { last_name: parsed.last_name } : {}),
          ...(typeof parsed.username === 'string' ? { username: parsed.username } : {}),
          ...(typeof parsed.language_code === 'string' ? { language_code: parsed.language_code } : {}),
        };
      }
    } catch {
      user = null;
    }
  }

  return {
    ok: true,
    user,
    authDate,
    startParam: params.get('start_param'),
    queryId: params.get('query_id'),
  };
}

/** Deterministic helper for tests: signs a MAX initData payload with the given bot token. */
export function signMaxInitData(
  fields: Record<string, string>,
  botToken: string,
): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'hash') continue;
    params.set(k, v);
  }
  const dataCheckString = buildDataCheckString(params);
  const secretKey = deriveSecretKey(botToken);
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}
