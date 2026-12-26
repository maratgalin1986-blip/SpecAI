"""MAX / Telegram / WeChat channel flow on a disposable local database."""
from datetime import date, timedelta
from http.cookiejar import CookieJar
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
from urllib.error import HTTPError
import hashlib
import json
import os
import secrets
import subprocess
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

if os.environ.get("SPECAI_DISPOSABLE_DB") != "1":
    raise SystemExit("Set SPECAI_DISPOSABLE_DB=1 for a disposable database; never use production.")
EXPECTED_DB = os.environ.get("CHANNELS_E2E_DB", "")
if not EXPECTED_DB.startswith("postgresql://") or "127.0.0.1" not in EXPECTED_DB:
    raise SystemExit("Require a loopback disposable CHANNELS_E2E_DB.")
if any(os.environ.get(key) != EXPECTED_DB for key in ("DATABASE_URL", "DIRECT_URL")):
    raise SystemExit("DATABASE_URL/DIRECT_URL must match CHANNELS_E2E_DB.")
if os.environ.get("MAX_DISABLE_OUTBOUND") != "1" or os.environ.get("TELEGRAM_DISABLE_OUTBOUND") != "1":
    raise SystemExit("Set MAX_DISABLE_OUTBOUND=1 and TELEGRAM_DISABLE_OUTBOUND=1.")
if os.environ.get("WECHAT_DISABLE_OUTBOUND") != "1":
    raise SystemExit("Set WECHAT_DISABLE_OUTBOUND=1.")

BASE = os.environ.get("CHANNELS_E2E_BASE", "http://127.0.0.1:3462")
NEXTAUTH_SECRET = os.environ["NEXTAUTH_SECRET"]
MAX_SECRET = os.environ.get("MAX_WEBHOOK_SECRET") or hashlib.sha256(
    f"max-webhook:{NEXTAUTH_SECRET}".encode()
).hexdigest()[:40]
TG_SECRET = hashlib.sha256(f"telegram-webhook:{NEXTAUTH_SECRET}".encode()).hexdigest()[:40]
WECHAT_TOKEN = os.environ["WECHAT_TOKEN"]
RUN = secrets.token_hex(4)
PASSWORD = secrets.token_urlsafe(18)
ROOT = Path(__file__).resolve().parents[3]


def booking_count(order_id):
    out = subprocess.check_output(
        [
            "node",
            "-e",
            """
const { PrismaClient } = require('./packages/database/generated/client');
const prisma = new PrismaClient();
prisma.booking.count({ where: { orderId: process.argv[1] } })
  .then((n) => { console.log(n); return prisma.$disconnect(); })
  .catch((e) => { console.error(e); process.exit(1); });
""",
            order_id,
        ],
        cwd=ROOT,
        env=os.environ.copy(),
    )
    return int(out.decode().strip())


def order_count(external_id):
    out = subprocess.check_output(
        [
            "node",
            "-e",
            """
const { PrismaClient } = require('./packages/database/generated/client');
const prisma = new PrismaClient();
prisma.order.count({ where: { externalId: process.argv[1] } })
  .then((n) => { console.log(n); return prisma.$disconnect(); })
  .catch((e) => { console.error(e); process.exit(1); });
""",
            external_id,
        ],
        cwd=ROOT,
        env=os.environ.copy(),
    )
    return int(out.decode().strip())


class Browser:
    def __init__(self):
        self.open = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar())).open

    def request(self, path, body=None, method=None, want=200, form=False, headers=None, raw=False):
        content = None if body is None else (
            body if isinstance(body, (bytes, bytearray)) else (
                urlencode(body).encode() if form else json.dumps(body).encode()
            )
        )
        hdrs = {
            "Content-Type": "application/xml" if isinstance(body, (bytes, bytearray)) and not form else (
                "application/x-www-form-urlencoded" if form else "application/json"
            ),
        }
        if headers:
            hdrs.update(headers)
        req = Request(BASE + path, data=content, method=method, headers=hdrs)
        try:
            res = self.open(req, timeout=90)
        except HTTPError as e:
            res = e
        with res:
            data = res.read().decode()
            assert res.status == want, (path, want, res.status, data[:400])
            if raw:
                return data
            return json.loads(data) if data else {}

    def register(self, key, provider=False):
        email = f"ch-{key}-{RUN}@example.invalid"
        company = (
            dict(companyName=f"Канал парк {key} {RUN}", baseLat=55.79, baseLon=49.12,
                 baseAddress="Тестовая точка, Казань", publicConsent=True)
            if provider else {}
        )
        self.request("/api/auth/register", dict(
            accountType="PROVIDER" if provider else "CUSTOMER",
            email=email, password=PASSWORD, name=f"Канал {key}", consent=True, **company,
        ), want=201)
        csrf = self.request("/api/auth/csrf")["csrfToken"]
        result = self.request("/api/auth/callback/credentials", dict(
            email=email, password=PASSWORD, csrfToken=csrf, json="true", callbackUrl=BASE,
        ), form=True)
        assert "error=" not in result["url"]
        return email


guest = Browser()
provider_a, provider_b = Browser(), Browser()
catalog = guest.request("/api/categories")["categories"]
category = next(c["id"] for c in catalog if c["slug"] == "cranes")
provider_a.register("a", provider=True)
provider_b.register("b", provider=True)


def add_machine(client, key, rate):
    return client.request("/api/equipment", dict(
        name=f"Канальный кран {key}", categoryId=category, dailyRate=rate, status="AVAILABLE",
    ), want=201)["equipment"]["id"]


max_ma, max_mb = add_machine(provider_a, "MAX-А", 24500), add_machine(provider_b, "MAX-Б", 23000)
tg_ma, tg_mb = add_machine(provider_a, "TG-А", 24500), add_machine(provider_b, "TG-Б", 23000)
wx_ma, wx_mb = add_machine(provider_a, "WX-А", 24500), add_machine(provider_b, "WX-Б", 23000)


def bid(client, machine, shift, delivery, order_id):
    return client.request(f"/api/orders/{order_id}/bids", dict(
        equipmentId=machine, price=shift + delivery, shiftPrice=shift,
        deliveryPrice=delivery, shifts=1,
        message="Пишите +7 917 000-11-22",
    ), want=201)["bid"]["id"]


def max_post(body, want=200):
    return guest.request(
        "/api/integrations/max", body, want=want,
        headers={"x-max-bot-api-secret": MAX_SECRET},
    )


def tg_post(body, want=200):
    return guest.request(
        "/api/integrations/telegram", body, want=want,
        headers={"x-telegram-bot-api-secret-token": TG_SECRET},
    )


def wechat_sign(timestamp, nonce):
    return hashlib.sha1("".join(sorted([WECHAT_TOKEN, timestamp, nonce])).encode()).hexdigest()


def wechat_xml(open_id, content, msg_id):
    return (
        "<xml>"
        f"<ToUserName><![CDATA[gh_e2e]]></ToUserName>"
        f"<FromUserName><![CDATA[{open_id}]]></FromUserName>"
        "<CreateTime>1710000000</CreateTime>"
        "<MsgType><![CDATA[text]]></MsgType>"
        f"<Content><![CDATA[{content}]]></Content>"
        f"<MsgId><![CDATA[{msg_id}]]></MsgId>"
        "</xml>"
    ).encode()


# --- MAX ---
max_chat = str(910000 + int(RUN[:4], 16) % 10000)
created = max_post({
    "update_type": "message_created",
    "message": {
        "body": {"mid": f"max-{RUN}", "text": f"Нужен автокран завтра в Казани, тест {RUN}"},
        "recipient": {"chat_id": int(max_chat), "chat_type": "dialog"},
        "sender": {"name": "Клиент MAX"},
    },
})
assert created["result"] == "created" and created.get("published") is True, created
max_order = created["orderId"]
dup = max_post({
    "update_type": "message_created",
    "message": {
        "body": {"mid": f"max-{RUN}", "text": f"Нужен автокран завтра в Казани, тест {RUN}"},
        "recipient": {"chat_id": int(max_chat), "chat_type": "dialog"},
    },
})
assert dup["result"] == "duplicate"
ba = bid(provider_a, max_ma, 24500, 1000, max_order)
bb = bid(provider_b, max_mb, 23000, 8000, max_order)
offers = max_post({"update_type": "order_offers", "orderId": max_order, "chatId": max_chat})
assert offers["offersCount"] == 2
assert {o["bidId"] for o in offers["offers"]} == {ba, bb}
assert all("000-11-22" not in json.dumps(o) and "+7 917" not in json.dumps(o) for o in offers["offers"])
assert offers["offers"][0]["workTotal"] and offers["offers"][0]["deliveryTotal"] is not None
stranger = max_post({"update_type": "order_offers", "orderId": max_order, "chatId": "1"}, want=403)
assert stranger["error"] == "forbidden"
first = max_post({
    "update_type": "message_callback",
    "callback": {"payload": f"offer_accept:{max_order}:{ba}"},
    "message": {"recipient": {"chat_id": int(max_chat)}},
})
assert first["status"] == "booked"
second = max_post({
    "update_type": "offer_accept",
    "orderId": max_order, "bidId": ba, "chatId": max_chat,
})
assert second["status"] == "already_booked" and second["bookingId"] == first["bookingId"]
conflict = max_post({
    "update_type": "offer_accept",
    "orderId": max_order, "bidId": bb, "chatId": max_chat,
}, want=409)
assert booking_count(max_order) == 1
print("PASS: MAX order → 2 hidden offers → accept + duplicate = 1 booking", flush=True)

# --- Telegram ---
tg_chat = 920000 + int(RUN[:4], 16) % 10000
tg_created = tg_post({
    "message": {
        "message_id": 11,
        "text": f"Нужен автокран завтра в Казани, телеграм {RUN}",
        "chat": {"id": tg_chat, "type": "private"},
        "from": {"id": tg_chat, "first_name": "Клиент"},
    },
})
assert tg_created.get("result") == "created", tg_created
# The private-chat success path currently returns result without orderId; look it up.
tg_order = subprocess.check_output(
    [
        "node", "-e",
        """
const { PrismaClient } = require('./packages/database/generated/client');
const prisma = new PrismaClient();
prisma.order.findFirst({ where: { externalId: process.argv[1] }, select: { id: true } })
  .then((row) => { console.log(row.id); return prisma.$disconnect(); });
""",
        f"telegram:{tg_chat}:11",
    ],
    cwd=ROOT, env=os.environ.copy(),
).decode().strip()
tba = bid(provider_a, tg_ma, 24500, 1000, tg_order)
tbb = bid(provider_b, tg_mb, 23000, 8000, tg_order)
tg_offers = tg_post({
    "message": {
        "message_id": 12, "text": f"/offers {tg_order}",
        "chat": {"id": tg_chat, "type": "private"}, "from": {"id": tg_chat},
    },
})
assert tg_offers["offersCount"] == 2
assert tg_offers["keyboard"]["inline_keyboard"][0][0]["callback_data"].startswith("offer_accept:")
assert all("000-11-22" not in json.dumps(o) and "+7 917" not in json.dumps(o) for o in tg_offers["offers"])
tg_first = tg_post({
    "callback_query": {
        "id": "cb1", "data": f"offer_accept:{tg_order}:{tba}",
        "from": {"id": tg_chat}, "message": {"chat": {"id": tg_chat, "type": "private"}},
    },
})
assert tg_first["status"] == "booked"
tg_second = tg_post({
    "callback_query": {
        "id": "cb2", "data": f"offer_accept:{tg_order}:{tba}",
        "from": {"id": tg_chat}, "message": {"chat": {"id": tg_chat, "type": "private"}},
    },
})
assert tg_second["status"] == "already_booked"
tg_post({
    "callback_query": {
        "id": "cb3", "data": f"offer_accept:{tg_order}:{tbb}",
        "from": {"id": tg_chat}, "message": {"chat": {"id": tg_chat, "type": "private"}},
    },
}, want=409)
assert booking_count(tg_order) == 1
print("PASS: Telegram order → 2 hidden offers → accept + duplicate = 1 booking", flush=True)

# --- WeChat ---
ts, nonce = "1710000000", "n-e2e"
sig = wechat_sign(ts, nonce)
echo = guest.request(
    f"/api/integrations/wechat?signature={sig}&timestamp={ts}&nonce={nonce}&echostr=hello-wechat",
    raw=True,
)
assert echo == "hello-wechat"
open_id = f"openid{RUN}"
msg_id = f"wx-{RUN}"
zh = f"需要汽车起重机明天在喀山作业，测试{RUN}"
wx = guest.request(
    f"/api/integrations/wechat?signature={sig}&timestamp={ts}&nonce={nonce}",
    wechat_xml(open_id, zh, msg_id), want=200, raw=True,
)
assert "订单已收到" in wx, wx
wx_dup = guest.request(
    f"/api/integrations/wechat?signature={sig}&timestamp={ts}&nonce={nonce}",
    wechat_xml(open_id, zh, msg_id), want=200, raw=True,
)
assert "已处理" in wx_dup
wx_order = subprocess.check_output(
    [
        "node", "-e",
        """
const { PrismaClient } = require('./packages/database/generated/client');
const prisma = new PrismaClient();
prisma.order.findFirst({ where: { externalId: process.argv[1] }, select: { id: true, status: true } })
  .then((row) => { console.log(row.id + ' ' + row.status); return prisma.$disconnect(); });
""",
        f"wechat:{open_id}:{msg_id}",
    ],
    cwd=ROOT, env=os.environ.copy(),
).decode().strip()
wx_oid, wx_status = wx_order.split()
assert wx_status == "OPEN", wx_order
wba = bid(provider_a, wx_ma, 24500, 1000, wx_oid)
wbb = bid(provider_b, wx_mb, 23000, 8000, wx_oid)
wx_offers = guest.request(
    f"/api/integrations/wechat?signature={sig}&timestamp={ts}&nonce={nonce}",
    wechat_xml(open_id, f"报价 {wx_oid}", f"wx-off-{RUN}"), want=200, raw=True,
)
assert "作业费" in wx_offers and "进出场" in wx_offers and "合计" in wx_offers
assert "+7 917 000-11-22" not in wx_offers and "000-11-22" not in wx_offers
wx_accept = guest.request(
    f"/api/integrations/wechat?signature={sig}&timestamp={ts}&nonce={nonce}",
    wechat_xml(open_id, f"确认 {wx_oid} {wba}", f"wx-acc-{RUN}"), want=200, raw=True,
)
assert "预订" in wx_accept or "已接受" in wx_accept or "已确认" in wx_accept
wx_again = guest.request(
    f"/api/integrations/wechat?signature={sig}&timestamp={ts}&nonce={nonce}",
    wechat_xml(open_id, f"确认 {wx_oid} {wba}", f"wx-acc2-{RUN}"), want=200, raw=True,
)
assert "已确认" in wx_again or "预订" in wx_again
guest.request(
    f"/api/integrations/wechat?signature={sig}&timestamp={ts}&nonce={nonce}",
    wechat_xml(open_id, f"确认 {wx_oid} {wbb}", f"wx-acc3-{RUN}"), want=409, raw=True,
)
assert booking_count(wx_oid) == 1
print("PASS: WeChat zh order → duplicate MsgId → 报价 → 确认 = 1 booking", flush=True)

# Concurrent duplicate webhook delivery of the same MAX message.
race_chat = str(930000 + int(RUN[:4], 16) % 10000)
race_mid = f"max-race-{RUN}"
race_body = {
    "update_type": "message_created",
    "message": {
        "body": {"mid": race_mid, "text": f"Нужен автокран завтра в Казани, race {RUN}"},
        "recipient": {"chat_id": int(race_chat), "chat_type": "dialog"},
        "sender": {"name": "Клиент MAX"},
    },
}

def post_max_race():
    client = Browser()
    return client.request(
        "/api/integrations/max", race_body, want=200,
        headers={"x-max-bot-api-secret": MAX_SECRET},
    )

with ThreadPoolExecutor(max_workers=2) as pool:
    raced = list(pool.map(lambda _: post_max_race(), range(2)))
assert all(item.get("ok") is True for item in raced), raced
assert {item.get("result") for item in raced} <= {"created", "duplicate"}
assert order_count(f"max:{race_chat}:{race_mid}") == 1
print("PASS: concurrent MAX webhook deliveries create strictly 1 order", flush=True)

# Concurrent confirmations of the same offer.
race_ma = add_machine(provider_a, "RACE-А", 24500)
race_mb = add_machine(provider_b, "RACE-Б", 23000)
race_created = max_post({
    "update_type": "message_created",
    "message": {
        "body": {"mid": f"max-accept-{RUN}", "text": f"Нужен автокран завтра в Казани, accept {RUN}"},
        "recipient": {"chat_id": 940000 + int(RUN[:4], 16) % 10000, "chat_type": "dialog"},
        "sender": {"name": "Клиент MAX"},
    },
})
assert race_created["result"] == "created", race_created
race_oid = race_created["orderId"]
race_bid = bid(provider_a, race_ma, 24500, 1000, race_oid)
bid(provider_b, race_mb, 23000, 8000, race_oid)
accept_body = {
    "update_type": "offer_accept",
    "orderId": race_oid, "bidId": race_bid, "chatId": str(940000 + int(RUN[:4], 16) % 10000),
}

def post_accept_race():
    client = Browser()
    return client.request(
        "/api/integrations/max", accept_body, want=200,
        headers={"x-max-bot-api-secret": MAX_SECRET},
    )

with ThreadPoolExecutor(max_workers=2) as pool:
    accepted = list(pool.map(lambda _: post_accept_race(), range(2)))
assert all(item.get("ok") is True for item in accepted), accepted
assert accepted[0]["bookingId"] == accepted[1]["bookingId"]
assert {item.get("status") for item in accepted} <= {"booked", "already_booked"}
assert booking_count(race_oid) == 1
print("PASS: concurrent same-offer accepts return one bookingId and 1 Booking", flush=True)
print("PASS: outbound disabled (MAX/TELEGRAM/WECHAT_DISABLE_OUTBOUND=1)", flush=True)
