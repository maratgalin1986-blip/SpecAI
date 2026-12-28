import { expect, test, type Page } from 'playwright/test';

// The owner's rules on every key page: no script errors, the phone is in
// reach, no links to other websites (only WhatsApp, tel: and mailto:), the
// brand is never shortened to «СП16». Nothing is ever sent: every non-GET
// request (leads, photos, chat) is answered here.

const PAGES = [
  '/?intro=0',
  '/pravila',
  '/contacts',
  '/soglasie',
  '/privacy',
  '/arenda/samosval',
  // A city of the all-Russia list (lib/cities.ts); without a database nobody serves it yet.
  '/arenda/ekskavator-pogruzchik/kazan',
  '/kak-polzovatsya',
  '/predlozheniya',
  '/bot',
];

const ALLOWED_EXTERNAL = [
  /^tel:/,
  /^mailto:/,
  /^https:\/\/wa\.me\//,
  /^https:\/\/api\.whatsapp\.com\//,
  // Our own Telegram bot (the funnel, «Добавить бота в чат» on /bot), never another channel.
  /^https:\/\/t\.me\/specplast16_zayavki_bot(\?start=[A-Za-z0-9_-]{1,64}|\?startgroup=1)?$/,
];

async function guard(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 201, contentType: 'application/json', body: '{"ok":true}' });
    }
    // Background footage stalls headless pages; analytics must not count tests.
    if (/\/video\/.+\.(mp4|webm)$/.test(request.url()) || /mc\.yandex\.ru/.test(request.url())) {
      return route.abort();
    }
    return route.continue();
  });
  // Leads, explicitly: never reach the real endpoint.
  await page.route('**/api/leads', (route) =>
    route.fulfill({ status: 201, contentType: 'application/json', body: '{"ok":true}' }),
  );
  return errors;
}

/** Price text with every kind of space (no-break, narrow) as a plain one. */
const spaced = (text: string) => text.replace(/\s/g, ' ');

for (const path of PAGES) {
  test(`smoke ${path}`, async ({ page, baseURL }) => {
    const errors = await guard(page);
    await page.goto(path, { waitUntil: 'load' });
    await page.waitForTimeout(800);

    // The phone call is one tap away.
    await expect(page.locator('a[href^="tel:"]:visible').first()).toBeVisible();

    // No links to other websites.
    const origin = new URL(baseURL!).origin;
    const hrefs = await page.$$eval('a[href]', (links) =>
      links.map((link) => (link as HTMLAnchorElement).href),
    );
    const external = hrefs.filter(
      (href) =>
        !href.startsWith(origin) &&
        !href.startsWith('javascript:') &&
        !ALLOWED_EXTERNAL.some((re) => re.test(href)),
    );
    expect(external, 'external links').toEqual([]);

    // The brand is spelled in full.
    const text = await page.evaluate(() => `${document.title}\n${document.body.innerText}`);
    expect(text).not.toMatch(/СП\s?16/);

    if (path.startsWith('/arenda/samosval')) {
      expect(spaced(await page.title())).toContain('от 3 300 ₽/ч');
      expect(spaced(await page.getByTestId('landing-price').innerText())).toContain('от 3 300 ₽');
    }

    // An honest city page: no providers there yet → no invented machines or prices.
    if (path.endsWith('/kazan')) {
      await expect(page.getByRole('heading', { level: 1 })).toContainText('в Казани');
      await expect(page.getByTestId('city-joining')).toContainText(
        'Исполнители в Казани подключаются — оставьте заявку, мы найдём технику.',
      );
      await expect(page.getByTestId('landing-price')).toHaveCount(0);
      await expect(page.getByTestId('fleet-card-price')).toHaveCount(0);
    }

    expect(errors, 'page errors').toEqual([]);
  });
}

// A link to the order form (header «Заказать технику →», ad visitors) never
// opens the intro film over the form, and marks it seen for the session.
test('intro stays hidden on /#callback', async ({ page }) => {
  const errors = await guard(page);
  await page.goto('/#callback', { waitUntil: 'load' });
  await page.waitForTimeout(500);
  await expect(page.locator('#intro')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('sp16_intro_seen'))).toBe('1');
  expect(errors, 'page errors').toEqual([]);
});

// Only the phone and the consent are required: a lead without a name goes through.
test('callback form sends a lead without a name', async ({ page }) => {
  const errors = await guard(page);
  const sent: { body?: Record<string, unknown> } = {};
  await page.route('**/api/leads', (route) => {
    sent.body = route.request().postDataJSON();
    return route.fulfill({ status: 201, contentType: 'application/json', body: '{"ok":true}' });
  });
  await page.goto('/?intro=0#callback', { waitUntil: 'load' });
  const form = page.locator('#callback form');
  await form.getByLabel('Телефон').fill('+7 927 000-00-00');
  await form.locator('input[name="consent"]').check();
  await form.getByRole('button', { name: 'Жду звонка' }).click();
  await expect(page.getByText(/Заявка у диспетчера/)).toBeVisible();
  expect(sent.body?.phone).toBe('+7 (927) 000-00-00');
  expect(errors, 'page errors').toEqual([]);
});

// «Предложения и партнёрство»: errors under the fields, then the thank-you.
test('proposal form: inline errors, then sent', async ({ page }) => {
  const errors = await guard(page);
  const sent: { body?: Record<string, unknown> } = {};
  await page.route('**/api/proposals', (route) => {
    sent.body = route.request().postDataJSON();
    return route.fulfill({ status: 201, contentType: 'application/json', body: '{"ok":true}' });
  });
  await page.goto('/predlozheniya', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Отправить' }).click();
  await expect(page.getByText('Как к вам обращаться?')).toBeVisible();
  await expect(page.getByText('Нужно согласие на обработку персональных данных')).toBeVisible();
  expect(sent.body).toBeUndefined();

  await page.getByText('Сотрудничество и партнёрство').click();
  await page.getByLabel('Имя').fill('Тест');
  await page.getByLabel('Телефон или e-mail для ответа').fill('test@example.com');
  await page.getByLabel('Расскажите подробнее').fill('Предлагаем совместную рекламу техники.');
  await page.locator('input[name="consent"]').check();
  await page.getByRole('button', { name: 'Отправить' }).click();
  await expect(page.getByText('Спасибо! Мы прочитаем и ответим.')).toBeVisible();
  expect(sent.body).toMatchObject({
    kind: 'PARTNERSHIP',
    contact: 'test@example.com',
    consent: true,
  });
  expect(errors, 'page errors').toEqual([]);
});

// The hero CTA lands on a usable form: within a second the phone field is on
// screen, not under the header, the cookie strip or the chat button, and takes focus.
test('hero CTA: phone field ready within 1 s', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-13', 'phone layout');
  const errors = await guard(page);
  await page.goto('/?intro=0', { waitUntil: 'load' });
  await page.locator('main a[href="#callback"]').first().click();
  const phone = page.locator('#callback').getByLabel('Телефон');
  await expect(phone).toBeInViewport({ timeout: 1000 });
  await expect(phone).toBeVisible();
  const free = await phone.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit === el && r.top > 64 && r.bottom < window.innerHeight) return 'free';
    return `${Math.round(r.top)}..${Math.round(r.bottom)} / ${window.innerHeight}: ${hit?.outerHTML.slice(0, 120)}`;
  });
  expect(free, 'the phone field is not covered').toBe('free');
  await phone.focus();
  await expect(phone).toBeFocused();
  // A repeat tap on the same hash still works (no hashchange).
  await page.mouse.wheel(0, -3000);
  await page.locator('main a[href="#callback"]').first().click();
  await expect(phone).toBeInViewport({ timeout: 1000 });
  expect(errors, 'page errors').toEqual([]);
});

// The consent strip must be seen and tapped on the home page over the hero
// (Metrika waits for it).
test('cookie strip visible and clickable on the home page', async ({ page }) => {
  const errors = await guard(page);
  await page.goto('/?intro=0', { waitUntil: 'load' });
  const strip = page.getByTestId('cookie-strip');
  await expect(strip).toBeVisible({ timeout: 10_000 });
  await expect(strip).toBeInViewport();
  const agree = strip.getByRole('button', { name: 'Согласен' });
  const onTop = await agree.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && el.contains(hit);
  });
  expect(onTop, 'nothing covers «Согласен»').toBe(true);
  const box = (await agree.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await agree.click();
  await expect(strip).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('cookie-consent'))).toBe('yes');
  expect(errors, 'page errors').toEqual([]);
});

// Phones: the main «Заказать технику» is on the first screen, above the bottom bar.
test('hero order button above the fold on a phone', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-13', 'phone layout');
  await guard(page);
  for (const size of [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/?intro=0', { waitUntil: 'load' });
    const cta = page
      .getByRole('main')
      .getByRole('link', { name: 'Заказать технику', exact: true })
      .first();
    await expect(cta).toHaveAttribute('href', '/request');
    await expect(cta).toBeInViewport({ ratio: 1 });
    const box = (await cta.boundingBox())!;
    const bar = (await page.getByRole('navigation', { name: 'Быстрая связь' }).boundingBox())!;
    expect(box.y + box.height, `${size.width}x${size.height}`).toBeLessThanOrEqual(bar.y);
  }
});

// «Вход на стройку», «Смета» and «Дизайн» are gone from the site (owner,
// 2026-10-15): their old addresses land on the home page, nothing else.
test('removed pages redirect to the home page', async ({ page }) => {
  const errors = await guard(page);
  for (const path of ['/stroyka', '/stroyka/kotlovan', '/smeta', '/kalkulyator', '/dizain']) {
    await page.goto(path, { waitUntil: 'load' });
    expect(new URL(page.url()).pathname, path).toBe('/');
  }
  expect(errors, 'page errors').toEqual([]);
});

// «Установить на экран»: not on the first visit, from the second one on; it
// never covers the call bar, has 44 px buttons, and ✕ closes it for good.
test('install hint on the second visit, closed for good', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'iphone-13';
  const errors = await guard(page);
  await page.addInitScript((native) => {
    // Automated browsers never get the hint; this test plays a person.
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    try {
      localStorage.setItem('cookie-consent', 'yes');
      if (!localStorage.getItem('specai:visits')) {
        localStorage.setItem(
          'specai:visits',
          JSON.stringify({ count: 1, last: Date.now() - 2 * 3_600_000 }),
        );
      }
    } catch {
      /* storage blocked */
    }
    if (native) {
      // Chrome on a computer (headless Chromium says «HeadlessChrome», a bot):
      // the browser offers installation.
      const ua = navigator.userAgent.replace('HeadlessChrome', 'Chrome');
      Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ua });
      addEventListener('DOMContentLoaded', () => {
        const event = new Event('beforeinstallprompt', { cancelable: true });
        Object.assign(event, {
          prompt: () => Promise.resolve(),
          userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
        });
        dispatchEvent(event);
      });
    }
  }, !phone);
  await page.goto('/?intro=0', { waitUntil: 'load' });
  const hint = page.getByTestId('install-hint');
  await expect(hint).toBeVisible({ timeout: 15_000 });
  await expect(hint).toBeInViewport();
  if (phone) {
    // Chromium with the iPhone's user agent: Safari's two taps.
    await expect(hint).toContainText('Установить ИИСтройка24 на телефон');
    await expect(hint).toContainText('«На экран „Домой“»');
    const bar = page.getByRole('navigation', { name: 'Быстрая связь' });
    const barBox = (await bar.boundingBox())!;
    const hintBox = (await hint.boundingBox())!;
    expect(hintBox.y + hintBox.height, 'the hint sits above the call bar').toBeLessThanOrEqual(
      barBox.y,
    );
    const callFree = await bar.locator('a[href^="tel:"]').evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && el.contains(hit);
    });
    expect(callFree, 'nothing covers «Позвонить»').toBe(true);
  } else {
    const install = hint.getByRole('button', { name: 'Установить' });
    await expect(install).toBeVisible();
    expect((await install.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  const close = hint.getByRole('button', { name: 'Закрыть подсказку об установке' });
  expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await close.click();
  await expect(hint).toHaveCount(0);
  const dismissed = await page.evaluate(() =>
    localStorage.getItem('specai:install-hint-dismissed'),
  );
  expect(dismissed).toBe('1');
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(8_000);
  await expect(hint).toHaveCount(0);
  expect(errors, 'page errors').toEqual([]);
});

// The owner, 2026-10-18: «Манипулятор вездеход» typed into «Что нужно» picks
// «Краны-манипуляторы (КМУ)» by itself, and the type is found by typing.
test.describe('order form finds the machinery from the words', () => {
  // The site's service worker would answer /api/* itself, past the mock.
  test.use({ serviceWorkers: 'block' });

  test('«Манипулятор вездеход» → КМУ; «вездеход» in the type field finds it', async ({ page }) => {
    await guard(page);
    await page.route('**/api/categories', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          categories: [
            { id: 'c-cranes', name: 'Автокраны', slug: 'cranes', group: 'Подъёмная техника' },
            {
              id: 'c-kmu',
              name: 'Краны-манипуляторы (КМУ)',
              slug: 'crane-trucks',
              group: 'Подъёмная техника',
            },
          ],
        }),
      }),
    );
    await page.goto('/orders#new', { waitUntil: 'networkidle' });
    const form = page.locator('#new');
    // The task is under «Уточнить детали» since the first step became short.
    await form.locator('[data-order-details] summary').click();
    const description = form.locator('textarea').first();
    const combo = form.getByRole('combobox', { name: 'Техника' });
    await expect(combo).toBeVisible();
    await description.click();
    await description.pressSequentially('Манипулятор вездеход');
    await expect(form.locator('[data-auto-category]')).toContainText(
      'Техника: Краны-манипуляторы (КМУ) — определили по описанию',
    );
    await expect(combo).toHaveValue(/Краны-манипуляторы \(КМУ\)/);

    // Picked by hand: the description no longer changes it.
    await combo.click();
    await combo.pressSequentially('автокран');
    await form.getByRole('option', { name: /Автокраны/ }).click();
    await expect(combo).toHaveValue(/Автокраны/);
    await description.pressSequentially(' самогруз');
    await expect(combo).toHaveValue(/Автокраны/);
    await expect(form.locator('[data-auto-category]')).toHaveCount(0);

    // Typing finds the type by a word that is not in its name.
    await combo.click();
    await combo.pressSequentially('вездеход');
    await expect(form.getByRole('option', { name: /Краны-манипуляторы/ })).toBeVisible();
    await combo.press('Enter');
    await expect(combo).toHaveValue(/Краны-манипуляторы \(КМУ\)/);
  });
});

test('3D city: poster first, machine chips open the order card', async ({ page }) => {
  const errors = await guard(page);
  await page.goto('/?intro=0', { waitUntil: 'load' });
  const block = page.locator('section[aria-labelledby="world3d-title"]');
  await block.scrollIntoViewIfNeeded();
  await expect(block.getByRole('img')).toHaveAttribute('src', '/images/world3d-poster.jpg');
  await block.getByRole('button', { name: 'Автовышка' }).click();
  const card = block.getByRole('dialog', { name: 'Автовышка' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('link', { name: 'Заказать' })).toHaveAttribute('href', /^\/orders/);
  await expect(card.getByRole('link', { name: 'Встать на линию' })).toHaveAttribute(
    'href',
    '/register?role=provider',
  );
  expect(errors).toEqual([]);
});

// «Сторож» (owner, 2026-11-08): on a desktop the mouse leaving through the top
// edge after 20 s brings Иван's card (not a modal), and «Позвоните мне» sends a
// lead with source «storozh». The clock is faked: the test takes no 20 s.
test('storozh: desktop exit brings the card and sends a lead', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop trigger');
  const errors = await guard(page);
  const sent: { body?: Record<string, unknown> } = {};
  await page.route('**/api/leads', (route) => {
    sent.body = route.request().postDataJSON();
    return route.fulfill({ status: 201, contentType: 'application/json', body: '{"ok":true}' });
  });
  await page.clock.install();
  await page.goto('/?intro=0', { waitUntil: 'load' });
  // The cookie strip takes the corner first: answer it.
  await page.getByTestId('cookie-strip').getByRole('button', { name: 'Согласен' }).click();
  const leave = () =>
    page.evaluate(() =>
      document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientY: -3 })),
    );
  // Too early: nothing.
  await page.clock.fastForward(10_000);
  await leave();
  await expect(page.getByTestId('storozh')).toHaveCount(0);
  await page.clock.fastForward(11_000);
  await leave();
  const card = page.getByTestId('storozh');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Подобрать технику и цену за минуту?');
  await expect(card).toContainText('Иван');
  // The page stays usable: nothing covers the header phone link.
  await expect(page.locator('a[href^="tel:"]:visible').first()).toBeVisible();
  await card.getByRole('button', { name: 'Позвоните мне' }).click();
  await card.getByLabel('Телефон').fill('+7 927 000-00-01');
  await card.locator('input[name="consent"]').check();
  await card.getByRole('button', { name: 'Жду звонка' }).click();
  await expect(card).toContainText('Заявка у Ивана');
  expect(sent.body?.phone).toBe('+7 (927) 000-00-01');
  expect(String(sent.body?.source)).toMatch(/^storozh/);
  expect(await page.evaluate(() => localStorage.getItem('lead-sent'))).toBeTruthy();
  expect(errors, 'page errors').toEqual([]);
});

// Legal pages are left alone: no card on /privacy however the visitor leaves.
test('storozh stays quiet on /privacy', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop trigger');
  const errors = await guard(page);
  await page.clock.install();
  await page.goto('/privacy', { waitUntil: 'load' });
  await page.clock.fastForward(40_000);
  await page.evaluate(() =>
    document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientY: -3 })),
  );
  await page.waitForTimeout(300);
  await expect(page.getByTestId('storozh')).toHaveCount(0);
  expect(errors, 'page errors').toEqual([]);
});

// «Все всех всегда должны видеть на карте в режиме офлайн и навсегда» (owner,
// 2026-11-08): a provider that is not on the line is on /map anyway, its card
// has the phone as a tap-to-call link, and a tap lists who is around. The map
// API is answered here, so the test needs no database and no network.
test.describe('map: everyone sees everyone', () => {
  // The visitor stands a few kilometres from the pin, so the tap always moves the map.
  // The service worker would answer the map API itself, past the routes below.
  test.use({
    geolocation: { latitude: 55.7, longitude: 52.3 },
    permissions: ['geolocation'],
    serviceWorkers: 'block',
  });

  const PNG_1X1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
  );
  const pins = {
    providers: [
      {
        id: 'p-offline',
        name: 'Стройтех Челны',
        lat: 55.745,
        lon: 52.4,
        note: 'Работаем без выходных',
        imageUrl: null,
        equipmentCount: 4,
        isHouse: false,
        catalogUrl: '/providers/p-offline',
        machines: ['Экскаваторы-погрузчики', 'Самосвалы'],
        machinesMore: 0,
        city: 'Набережные Челны',
        priceText: 'от 18\u00a0000\u00a0₽/смена',
        phone: '+7 927 100-00-00',
        phoneHref: 'tel:+79271000000',
        onLine: false,
        orderUrl: '/orders?provider=p-offline',
      },
      {
        id: 'p-online',
        name: 'Казань-Экскаватор',
        lat: 55.79,
        lon: 49.12,
        note: null,
        imageUrl: null,
        equipmentCount: 2,
        isHouse: false,
        catalogUrl: '/providers/p-online',
        machines: ['Экскаваторы'],
        machinesMore: 0,
        city: 'Казань',
        priceText: null,
        phone: null,
        phoneHref: null,
        onLine: true,
        orderUrl: '/orders?provider=p-online',
      },
    ],
    customers: [
      {
        id: 'o1',
        lat: 55.76,
        lon: 52.45,
        title: 'Заказчик рядом',
        sub: 'нужно: Автокраны · Анна П.',
        machinery: 'Автокраны',
        customer: 'Анна П.',
        orderUrl: '/orders/o1',
        approximate: true,
      },
    ],
    intake: [],
  };

  test('an offline provider is on the map with a tap-to-call phone, and the neighbours are listed', async ({
    page,
  }, testInfo) => {
    const errors = await guard(page);
    const asked: string[] = [];
    await page.route('**/api/tiles/**', (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }),
    );
    await page.route('**/api/line/nearby**', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"login"}' }),
    );
    // A regex, not a glob: the viewport query («?bbox=…») must be caught too.
    await page.route(/\/api\/providers\/map(\?.*)?$/, (route) => {
      asked.push(new URL(route.request().url()).search);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(pins),
      });
    });
    await page.goto('/map', { waitUntil: 'load' });

    const offline = page.locator('.leaflet-marker-icon.provider-pin-offline');
    await expect(offline).toHaveCount(1);
    await expect(page.locator('.leaflet-marker-icon.provider-pin-online')).toHaveCount(1);
    await expect(page.locator('.leaflet-marker-icon.customer-pin')).toHaveCount(1);

    await offline.click();
    const popup = page.locator('.leaflet-popup-content');
    await expect(popup).toContainText('Стройтех Челны');
    await expect(popup).toContainText('Не на линии');
    await expect(popup).toContainText(/от 18.000.₽\/смена/);
    await expect(popup.locator('a[href="tel:+79271000000"]')).toHaveText(/\+7 927 100-00-00/);
    await expect(popup).not.toContainText(/20\d\d-\d\d-\d\d/); // no registration date

    // The tap centred the map: the viewport query went out with a box, and the
    // tapped pin with its open card survived the reload.
    await expect.poll(() => asked.some((query) => query.includes('bbox='))).toBe(true);
    await expect(popup).toContainText('Стройтех Челны');

    const nearby = page.getByTestId('map-nearby');
    await expect(nearby).toContainText('Стройтех Челны');
    await expect(nearby).toContainText('рядом: 1 экскаватор, 1 заказчик');
    await expect(nearby.getByRole('link', { name: /Заказчик рядом/ })).toHaveAttribute(
      'href',
      '/orders/o1',
    );

    if (process.env.MAP_SHOT_DIR && testInfo.project.name === 'iphone-13') {
      await page.screenshot({ path: `${process.env.MAP_SHOT_DIR}/offline-pin-popup.png` });
      await nearby.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1000); // smooth scrolling and the reveal animation
      await page.screenshot({ path: `${process.env.MAP_SHOT_DIR}/offline-pin-nearby.png` });
    }
    // With service workers blocked the site's own registration finds none
    // («reading 'waiting'»); that is the test's doing, not the map's.
    expect(
      errors.filter((message) => !message.includes("'waiting'")),
      'page errors',
    ).toEqual([]);
  });
});
