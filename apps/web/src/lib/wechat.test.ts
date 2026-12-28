import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { buildWechatTextReply, parseWechatXml, verifyWechatSignature } from './wechat';

const ingestMessage = vi.fn();
const loadChannelOrder = vi.fn();
const callerOwnsOrder = vi.fn();
const formatChannelOffers = vi.fn();
const acceptChannelOffer = vi.fn();

vi.mock('@/lib/ingest', () => ({ ingestMessage }));
vi.mock('@/lib/channelOffers', async () => {
  const actual = await vi.importActual<typeof import('@/lib/channelOffers')>('@/lib/channelOffers');
  return { ...actual, loadChannelOrder, callerOwnsOrder, formatChannelOffers, acceptChannelOffer };
});

function sign(token: string, timestamp: string, nonce: string) {
  return createHash('sha1').update([token, timestamp, nonce].sort().join('')).digest('hex');
}

function xmlMessage(fields: Record<string, string>) {
  const body = Object.entries(fields)
    .map(([key, value]) => `<${key}><![CDATA[${value}]]></${key}>`)
    .join('');
  return `<xml>${body}</xml>`;
}

describe('WeChat SHA-1 and XML', () => {
  it('accepts a valid signature and rejects a bad one', () => {
    const signature = sign('tok', '171000', 'nonce1');
    expect(verifyWechatSignature('tok', '171000', 'nonce1', signature)).toBe(true);
    expect(verifyWechatSignature('tok', '171000', 'nonce1', 'deadbeef')).toBe(false);
  });

  it('parses Official Account XML and builds a text reply', () => {
    const parsed = parseWechatXml(
      xmlMessage({
        ToUserName: 'gh_test',
        FromUserName: 'openid1',
        CreateTime: '171000',
        MsgType: 'text',
        Content: '需要汽车起重机明天在喀山作业',
        MsgId: 'msg-1',
      }),
    );
    expect(parsed).toMatchObject({
      fromUserName: 'openid1',
      content: '需要汽车起重机明天在喀山作业',
      msgId: 'msg-1',
    });
    expect(
      parseWechatXml('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><xml></xml>'),
    ).toBeNull();
    const reply = buildWechatTextReply({
      toUserName: 'openid1',
      fromUserName: 'gh_test',
      content: '订单已收到',
      createTime: 171000,
    });
    expect(reply).toContain('<MsgType><![CDATA[text]]></MsgType>');
    expect(reply).toContain('订单已收到');
  });
});

describe('WeChat webhook', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    for (const f of [
      ingestMessage,
      loadChannelOrder,
      callerOwnsOrder,
      formatChannelOffers,
      acceptChannelOffer,
    ]) {
      f.mockReset();
    }
  });

  async function loadRoute() {
    return import('@/app/api/integrations/wechat/route');
  }

  it('returns 503 when WECHAT_TOKEN is unset', async () => {
    vi.stubEnv('WECHAT_TOKEN', '');
    const { GET, POST } = await loadRoute();
    const get = await GET(new NextRequest('http://localhost/api/integrations/wechat'));
    expect(get.status).toBe(503);
    const post = await POST(
      new NextRequest('http://localhost/api/integrations/wechat', {
        method: 'POST',
        body: '<xml/>',
      }),
    );
    expect(post.status).toBe(503);
  });

  it('completes the GET handshake and rejects a bad signature', async () => {
    vi.stubEnv('WECHAT_TOKEN', 'tok');
    const { GET } = await loadRoute();
    const timestamp = '171000';
    const nonce = 'n1';
    const signature = sign('tok', timestamp, nonce);
    const ok = await GET(
      new NextRequest(
        `http://localhost/api/integrations/wechat?signature=${signature}&timestamp=${timestamp}&nonce=${nonce}&echostr=ping`,
      ),
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('ping');
    const bad = await GET(
      new NextRequest(
        `http://localhost/api/integrations/wechat?signature=nope&timestamp=${timestamp}&nonce=${nonce}&echostr=ping`,
      ),
    );
    expect(bad.status).toBe(403);
  });

  it('ingests a Chinese order and treats a duplicate MsgId as already processed', async () => {
    vi.stubEnv('WECHAT_TOKEN', 'tok');
    ingestMessage
      .mockResolvedValueOnce({ status: 'created', orderId: 'orderzh1', published: true })
      .mockResolvedValueOnce({ status: 'duplicate' });
    const { POST } = await loadRoute();
    const timestamp = '171000';
    const nonce = 'n2';
    const signature = sign('tok', timestamp, nonce);
    const url = `http://localhost/api/integrations/wechat?signature=${signature}&timestamp=${timestamp}&nonce=${nonce}`;
    const payload = xmlMessage({
      ToUserName: 'gh_test',
      FromUserName: 'openid-zh',
      CreateTime: timestamp,
      MsgType: 'text',
      Content: '需要汽车起重机明天在喀山作业，请报价',
      MsgId: 'msg-dup',
    });
    const first = await POST(new NextRequest(url, { method: 'POST', body: payload }));
    expect(first.status).toBe(200);
    expect(await first.text()).toContain('orderzh1');
    expect(ingestMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'WECHAT',
        externalId: 'wechat:openid-zh:msg-dup',
      }),
    );
    const second = await POST(new NextRequest(url, { method: 'POST', body: payload }));
    expect(await second.text()).toContain('已处理');
  });

  it('returns a masked offers breakdown and books once on retry', async () => {
    vi.stubEnv('WECHAT_TOKEN', 'tok');
    loadChannelOrder.mockResolvedValue({
      id: 'orderzh1',
      status: 'OPEN',
      customerId: 'cust',
      externalId: 'wechat:openid-zh:msg-dup',
    });
    callerOwnsOrder.mockResolvedValue(true);
    formatChannelOffers.mockReturnValue([
      {
        bidId: 'bidAAAA',
        status: 'PENDING',
        companyName: '车队A',
        equipmentName: '汽车起重机',
        currency: 'RUB',
        total: 25500,
        workTotal: 24500,
        deliveryTotal: 1000,
        roadTotal: 0,
        hourly: null,
        message: '电话 +7 917 000-11-22',
      },
    ]);
    acceptChannelOffer
      .mockResolvedValueOnce({ ok: true, status: 'booked', bookingId: 'bookzh' })
      .mockResolvedValueOnce({ ok: true, status: 'already_booked', bookingId: 'bookzh' });
    const { POST } = await loadRoute();
    const timestamp = '171000';
    const nonce = 'n3';
    const signature = sign('tok', timestamp, nonce);
    const url = `http://localhost/api/integrations/wechat?signature=${signature}&timestamp=${timestamp}&nonce=${nonce}`;
    const offers = await POST(
      new NextRequest(url, {
        method: 'POST',
        body: xmlMessage({
          ToUserName: 'gh_test',
          FromUserName: 'openid-zh',
          CreateTime: timestamp,
          MsgType: 'text',
          Content: '报价 orderzh1',
          MsgId: 'msg-off',
        }),
      }),
    );
    const offersXml = await offers.text();
    expect(offersXml).toContain('作业费 24500');
    expect(offersXml).toContain('进出场 1000');
    expect(offersXml).toContain('合计 25500');
    expect(offersXml).not.toContain('+7 917 000-11-22');
    expect(offersXml).not.toContain('000-11-22');
    expect(offersXml).toContain('[контакт скрыт]');

    const acceptBody = xmlMessage({
      ToUserName: 'gh_test',
      FromUserName: 'openid-zh',
      CreateTime: timestamp,
      MsgType: 'text',
      Content: '确认 orderzh1 bidAAAA',
      MsgId: 'msg-acc',
    });
    const first = await POST(new NextRequest(url, { method: 'POST', body: acceptBody }));
    expect(await first.text()).toContain('bookzh');
    const second = await POST(new NextRequest(url, { method: 'POST', body: acceptBody }));
    expect(await second.text()).toContain('bookzh');
    expect(acceptChannelOffer).toHaveBeenCalledTimes(2);
  });

  it('replies to /accept in English, 确认 in Chinese, and принять in Russian', async () => {
    vi.stubEnv('WECHAT_TOKEN', 'tok');
    loadChannelOrder.mockResolvedValue({
      id: 'orderzh1',
      status: 'OPEN',
      customerId: 'cust',
      externalId: 'wechat:openid-zh:msg-dup',
    });
    callerOwnsOrder.mockResolvedValue(true);
    acceptChannelOffer.mockResolvedValue({ ok: true, status: 'booked', bookingId: 'book-i18n' });
    const { POST } = await loadRoute();
    const timestamp = '171000';
    const nonce = 'n4';
    const signature = sign('tok', timestamp, nonce);
    const url = `http://localhost/api/integrations/wechat?signature=${signature}&timestamp=${timestamp}&nonce=${nonce}`;
    const postAccept = (content: string, openId: string) =>
      POST(
        new NextRequest(url, {
          method: 'POST',
          body: xmlMessage({
            ToUserName: 'gh_test',
            FromUserName: openId,
            CreateTime: timestamp,
            MsgType: 'text',
            Content: content,
            MsgId: `msg-${openId}`,
          }),
        }),
      );

    const en = await postAccept('/accept orderzh1 bidAAAA', 'openid-en');
    expect(await en.text()).toContain('Offer accepted. Booking book-i18n');
    const zh = await postAccept('确认 orderzh1 bidAAAA', 'openid-zh');
    expect(await zh.text()).toContain('已接受报价，预订 book-i18n');
    const ru = await postAccept('принять orderzh1 bidAAAA', 'openid-ru');
    expect(await ru.text()).toContain('Предложение принято. Бронь book-i18n');
  });
});
