"""End-to-end marketplace smoke check. Run only on a disposable local database."""
from datetime import date, timedelta
from http.cookiejar import CookieJar
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
from urllib.error import HTTPError
import json
import re
from html import unescape
import os
import secrets

if os.environ.get("SPECAI_DISPOSABLE_DB") != "1":
    raise SystemExit("Set SPECAI_DISPOSABLE_DB=1 for a disposable database; never use production.")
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
        csrf = self.request("/api/auth/csrf")["csrfToken"]
        result = self.request("/api/auth/callback/credentials", dict(
            email=email, password=PASSWORD, csrfToken=csrf, json="true", callbackUrl=BASE,
        ), form=True)
        assert "error=" not in result["url"], "Login rejected"
        assert self.request("/api/auth/session")["user"]["email"] == email


guest, customer, provider_a, provider_b = (Browser() for _ in range(4))
catalog = guest.request("/api/categories")["categories"]
category = next(c["id"] for c in catalog if c["slug"] == "cranes")
html, _ = guest.request("/request?equipment=avtokran", html=True)
assert "Автокраны" in html and "Создать аккаунт" in html and "/login?callbackUrl=" in html
_, legacy_url = guest.request("/avtokran.html", html=True)
assert legacy_url.endswith("/arenda/avtokran"), "Existing catalog card link did not resolve"
print("PASS: existing catalog card and order link preserve the machine type", flush=True)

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

def bid(client, machine, shift, delivery):
    return client.request(f"/api/orders/{oid}/bids", dict(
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
