"""End-to-end marketplace smoke check. Run only on a disposable local database."""
from datetime import date, timedelta
from http.cookiejar import CookieJar
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
from urllib.error import HTTPError
import json
import re
from html import unescape
from pathlib import Path
import os
import secrets
import subprocess

if os.environ.get("SPECAI_DISPOSABLE_DB") != "1":
    raise SystemExit("Set SPECAI_DISPOSABLE_DB=1 for a disposable database; never use production.")
EXPECTED_DB = "postgresql://specai_e2e:local_ci_only@127.0.0.1:55432/specai_e2e"
if any(os.environ.get(key) != EXPECTED_DB for key in ("DATABASE_URL", "DIRECT_URL")):
    raise SystemExit("Require the isolated marketplace test database on loopback.")
BASE = "http://127.0.0.1:3461"
RUN = secrets.token_hex(4)
PASSWORD = secrets.token_urlsafe(18)


class Browser:
    def __init__(self):
        self.open = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar())).open

    def request(self, path, body=None, method=None, want=200, form=False, html=False):
        assert path.startswith("/") and not path.startswith("//")
        content = None if body is None else (
            urlencode(body).encode() if form else json.dumps(body).encode()
        )
        req = Request(
            BASE + path, data=content, method=method, headers={
                "Content-Type": "application/x-www-form-urlencoded" if form else "application/json",
            },
        )
        try:
            res = self.open(req, timeout=90)
        except HTTPError as e:
            res = e
        with res:
            data = res.read().decode()
            assert res.status == want, (path, want, res.status, data[:350])
            return (data, res.geturl()) if html else json.loads(data)

    def register(self, key, provider=False):
        email = f"qa-{key}-{RUN}@example.invalid"
        company = (
            dict(companyName=f"Тестовый парк {key} {RUN}", baseLat=55.79, baseLon=49.12,
                 baseAddress="Тестовая точка, Казань", publicConsent=True)
            if provider else {}
        )
        self.request("/api/auth/register", dict(
            accountType="PROVIDER" if provider else "CUSTOMER",
            email=email, password=PASSWORD, name=f"Тест {key}", consent=True, **company,
        ), want=201)
        self.login(email)
        return email

    def login(self, email):
        csrf = self.request("/api/auth/csrf")["csrfToken"]
        result = self.request("/api/auth/callback/credentials", dict(
            email=email, password=PASSWORD, csrfToken=csrf, json="true", callbackUrl=BASE,
        ), form=True)
        assert "error=" not in result["url"], "Login rejected"
        assert self.request("/api/auth/session")["user"]["email"] == email


guest, customer, provider_a, provider_b = (Browser() for _ in range(4))
catalog = guest.request("/api/categories")["categories"]
category = next(c["id"] for c in catalog if c["slug"] == "cranes")
home, _ = guest.request("/", html=True)
assert 'id="catalog"' in home and 'href="/request"' in home and 'tel:+79272428088' in home
for slug in (
    "ekskavator-pogruzchik", "avtokran", "frontalnyj-pogruzchik", "traktor",
    "gusenichnyj-ekskavator", "kolyosnyj-ekskavator-gidromolot", "manipulyator-kmu",
    "avtovyshka-agp", "vibrokatok", "samosval", "buldozer",
):
    assert f'href="/arenda/{slug}"' in home, f"Missing card in the unified catalogue: {slug}"
    card, legacy_url = guest.request(f"/{slug}.html", html=True)
    assert legacy_url.endswith(f"/arenda/{slug}"), f"Existing link did not resolve: {slug}"
    assert f'href="/request?equipment={slug}"' in card
    assert "Получить предложения" in card and "tel:+79272428088" in card
html, _ = guest.request("/request?equipment=avtokran", html=True)
assert "Автокраны" in html and "Создать аккаунт" in html and "/login?callbackUrl=" in html
print("PASS: unified homepage, phone and all 11 live catalog card URLs preserve the machine type", flush=True)

customer.register("customer")
provider_a.register("a", provider=True)
provider_b.register("b", provider=True)
html, url = customer.request("/request?equipment=avtokran", html=True)
assert f"category={category}" in url and "Разместить заявку" in html
provider_a.request("/provider", html=True)
print("PASS: customer and two provider accounts; public link reaches the real form", flush=True)

def add_machine(client, key, rate):
    return client.request("/api/equipment", dict(
        name=f"Тестовый автокран {key}", categoryId=category, dailyRate=rate,
        status="AVAILABLE",
    ), want=201)["equipment"]["id"]

ma, mb = add_machine(provider_a, "А", 24500), add_machine(provider_b, "Б", 23000)
day = (date.today() + timedelta(days=14)).isoformat()
order = customer.request("/api/orders", dict(
    description=f"Тестовая заявка {RUN}: подъём груза",
    categoryId=category, desiredStartDate=day, desiredEndDate=day,
), want=201)["order"]
oid = order["id"]
for worker in (provider_a, provider_b):
    feed = worker.request(f"/api/orders?open=1&categoryId={category}")["orders"]
    assert oid in {x["id"] for x in feed}, "Order not in provider feed"
print("PASS: both providers see the order", flush=True)

def bid(client, machine, shift, delivery, order_id=oid):
    return client.request(f"/api/orders/{order_id}/bids", dict(
        equipmentId=machine, price=shift + delivery, shiftPrice=shift,
        deliveryPrice=delivery, shifts=1,
    ), want=201)["bid"]["id"]

ba, bb = bid(provider_a, ma, 24500, 1000), bid(provider_b, mb, 23000, 8000)
def offers(client):
    data = client.request(f"/api/orders/{oid}")
    return data["order"]["bids"] if "order" in data else data["bids"]
customer_bids = offers(customer)
assert [x["id"] for x in customer_bids] == [ba, bb], "Expected cheapest complete price first"
assert {
    x["id"]: tuple(int(x[key]) for key in ("deliveryPrice", "shiftPrice", "shifts", "price"))
    for x in customer_bids
} == {ba: (1000, 24500, 1, 25500), bb: (8000, 23000, 1, 31000)}
assert {x["id"] for x in offers(provider_a)} == {ba}
assert {x["id"] for x in offers(provider_b)} == {bb}
html, _ = customer.request(f"/orders/{oid}", html=True)
body = re.sub(r"<script\b[^>]*>.*?</script>", "", html, flags=re.S | re.I)
for label in ("Тестовый автокран А", "Тестовый автокран Б", "Подача", "Смены", "Итого"):
    assert label in body, f"Offer missing {label}"
plain = " ".join(unescape(re.sub(r"<[^>]+>", "", body)).split())
assert "25 500" in plain and "31 000" in plain
assert re.search(rf"Тестовый парк a {RUN}\s*</a>\s*<span[^>]*>\s*Лучшая цена", body)
print("PASS: offers compare shift, delivery and total; other bids remain private", flush=True)
booking = customer.request(f"/api/bids/{ba}/accept", {}, want=201)["booking"]
assert booking["equipmentId"] == ma and booking["orderId"] == oid
customer.request(f"/api/bids/{bb}/accept", {}, want=409)
bids = {x["id"]: x["status"] for x in offers(customer)}
assert bids == {ba: "ACCEPTED", bb: "REJECTED"}
provider_a.request(f"/api/bookings/{booking['id']}", {"status": "CONFIRMED"}, method="PATCH")
print("PASS: customer selects one offer and winning provider confirms the booking", flush=True)


# Use a dedicated test manager and the real reserved company ID. Never derive
# ownership from a name and never point this fixture at shared or live data.
test_house = Browser()
house_email = test_house.register("house", provider=True)
subprocess.run(
    ["node", "-e", """
const { PrismaClient } = require('./packages/database/generated/client');
const prisma = new PrismaClient();
(async () => {
  const values = {
    name: 'СпецПласт16 (тестовый парк)', isProvider: true,
    baseLat: 55.7436, baseLon: 52.3959, deliveryRadiusKm: 100,
  };
  await prisma.$transaction([
    prisma.company.upsert({where: {id: 'specplast16-house'},
      create: {id: 'specplast16-house', ...values}, update: values}),
    prisma.user.update({where: {email: process.argv[1]},
      data: {companyId: 'specplast16-house'}}),
  ]);
})().finally(() => prisma.$disconnect()).catch((error) => {
  console.error(error.message); process.exitCode = 1;
});
""", house_email],
    cwd=Path(__file__).resolve().parents[3], check=True,
)
test_house.login(house_email)
mh = add_machine(test_house, "Парк", 48000)

for offset, (town, address, preferred) in enumerate((
    ("Chelny", "Точка на карте: 55.74360, 52.39590", True),
    ("outside", "Точка на карте: 55.79630, 49.10880", False),
    ("unknown", None, False),
)):
    workday = (date.today() + timedelta(days=32 + offset)).isoformat()
    payload = dict(
        description=f"Тест географии {RUN}: подъём груза {town}",
        categoryId=category, desiredStartDate=workday, desiredEndDate=workday,
    )
    if address:
        payload["address"] = address
    order_id = customer.request("/api/orders", payload, want=201)["order"]["id"]
    cheap = bid(provider_b, mb, 24000, 2000, order_id)
    house_bid = bid(test_house, mh, 49000, 1000, order_id)
    stored = customer.request(f"/api/orders/{order_id}")["order"]
    assert stored["housePriority"] is preferred
    assert [offer["id"] for offer in stored["bids"]] == ([house_bid, cheap] if preferred else [cheap, house_bid])
    rendered, _ = customer.request(f"/orders/{order_id}", html=True)
    body = re.sub(r"<script\b[^>]*>.*?</script>", "", rendered, flags=re.S | re.I)
    assert ("приоритет в своей зоне" in body) is preferred
    plain = " ".join(unescape(re.sub(r"<[^>]+>", " ", body)).split())
    assert "Лучшая цена" in plain and "50 000" in plain and "26 000" in plain
    if preferred:
        booking = customer.request(f"/api/bids/{cheap}/accept", {}, want=201)["booking"]
        assert booking["equipmentId"] == mb, "The customer must be able to pick the cheaper competitor"
        provider_b.request(f"/api/bookings/{booking['id']}", {"status": "CONFIRMED"}, method="PATCH")
print("PASS: trusted fleet first only in range, cheapest competing offer visible and selectable", flush=True)
