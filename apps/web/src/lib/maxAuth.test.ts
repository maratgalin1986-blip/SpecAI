import { describe, expect, it } from 'vitest';
import { signMaxInitData, verifyMaxInitData } from './maxAuth';

const TEST_TOKEN = 'test-max-bot-token-000000000000000000';
const NOW = 1_798_000_000;

describe('verifyMaxInitData', () => {
  it('accepts a validly HMAC-SHA256 signed initData payload', () => {
    const initData = signMaxInitData(
      {
        auth_date: String(NOW - 30),
        query_id: 'q-123',
        start_param: 'order_abc',
        user: JSON.stringify({ id: 777001, first_name: 'Марат', language_code: 'ru' }),
      },
      TEST_TOKEN,
    );
    const res = verifyMaxInitData(initData, { botToken: TEST_TOKEN, nowSeconds: NOW });
    expect(res).toEqual({
      ok: true,
      user: { id: 777001, first_name: 'Марат', language_code: 'ru' },
      authDate: NOW - 30,
      startParam: 'order_abc',
      queryId: 'q-123',
    });
  });

  it('rejects a tampered payload', () => {
    const initData = signMaxInitData(
      {
        auth_date: String(NOW - 10),
        user: JSON.stringify({ id: 777001, first_name: 'Марат' }),
      },
      TEST_TOKEN,
    );
    const tampered = initData.replace('777001', '777002');
    const res = verifyMaxInitData(tampered, { botToken: TEST_TOKEN, nowSeconds: NOW });
    expect(res).toEqual({ ok: false, reason: 'invalid_signature' });
  });

  it('rejects expired auth_date beyond TTL', () => {
    const initData = signMaxInitData(
      {
        auth_date: String(NOW - 90_000),
        user: JSON.stringify({ id: 777001 }),
      },
      TEST_TOKEN,
    );
    const res = verifyMaxInitData(initData, { botToken: TEST_TOKEN, nowSeconds: NOW });
    expect(res).toEqual({ ok: false, reason: 'expired' });
  });

  it('strictly rejects when MAX_BOT_TOKEN is missing (zero dev bypass)', () => {
    const initData = signMaxInitData(
      { auth_date: String(NOW), user: JSON.stringify({ id: 1 }) },
      TEST_TOKEN,
    );
    const res = verifyMaxInitData(initData, { botToken: '', nowSeconds: NOW });
    expect(res).toEqual({ ok: false, reason: 'unconfigured' });
  });
});
