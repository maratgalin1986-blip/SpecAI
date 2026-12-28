import dynamic from 'next/dynamic';
import { prisma } from '@specai/database';
import { PUBLIC_AGENT_PROFILES } from '@specai/shared';
import { ActivityBlock } from '@/components/ActivityBlock';
import { CallbackForm } from '@/components/CallbackForm';
import { CallbackIris } from '@/components/CallbackIris';
import { TelegramButton } from '@/components/TelegramButton';
import { CinemaBand } from '@/components/CinemaBand';
import { CountUp } from '@/components/CountUp';
import { Faq } from '@/components/Faq';
import { ObjectPhotos } from '@/components/ObjectPhotos';
import { HeroPhotos } from '@/components/HeroPhotos';
import { HowItWorks } from '@/components/HowItWorks';
import { Icon, type IconName } from '@/components/Icon';
import { ShowOrbs } from '@/components/ShowOrbs';
import { SnegHomeLink } from '@/components/SnegHomeLink';
import { isSnowSeason } from '@/lib/sneg';
import { IntroSplash } from '@/components/IntroSplash';
import { MachinePhoto } from '@/components/MachinePhoto';
import { MarketplaceBlock } from '@/components/MarketplaceBlock';
import { OfferNow } from '@/components/OfferNow';
import { Reveal } from '@/components/Reveal';
import { TiltCard } from '@/components/TiltCard';
import { World3D } from '@/components/world3d/World3D';
import { WORLD_KINDS } from '@/components/world3d/kinds';
import type { Metadata } from 'next';
import type { MachineType } from '@/lib/machinePhotos';
import { pluralizeRu } from '@/lib/pluralize';
import { loadActivity } from '@/lib/activityData';
import { loadOfferNow } from '@/lib/offerNowData';
import { CALLBACK_IN, CALLBACK_MINUTES, SHIFT, SITE } from '@/lib/site';
import {
  CRANE_HEAVY_RATE,
  fromPerHour,
  fromPrice,
  HAMMER_RATE,
  MIN_ORDER_HOURS,
  MIN_ORDER_TEXT,
  MIN_RATE,
  priceFaqAnswer,
} from '@/lib/prices';
import { pageMeta } from '@/lib/pageMeta';
import { PHONE_VISIBILITY } from '@/lib/phoneVisibility';

// Big interactive blocks below the fold: separate chunks, so the browser
// hydrates them in their own short tasks instead of one long one.
const SiteJourney = dynamic(() => import('@/components/SiteJourney').then((m) => m.SiteJourney));
const ShiftStory = dynamic(() => import('@/components/ShiftStory').then((m) => m.ShiftStory));
const TaskWizard = dynamic(() => import('@/components/TaskWizard').then((m) => m.TaskWizard));

const SERVICES: {
  icon: IconName;
  title: string;
  text: string;
  price?: string;
  photo: MachineType;
}[] = [
  {
    icon: 'excavator',
    title: 'Экскаваторы-погрузчики',
    photo: 'backhoe',
    text: 'JCB 4CX, CASE 570, Hidromek 102B, LGCE B877F — траншеи, котлованы, планировка.',
    price: fromPerHour('backhoe'),
  },
  {
    icon: 'excavator',
    title: 'Гусеничные экскаваторы',
    photo: 'excavator',
    text: 'Котлованы, карьеры и большие объёмы грунта — ковш под задачу.',
    price: fromPerHour('excavator'),
  },
  {
    icon: 'hammer',
    title: 'Гидромолот',
    photo: 'trench',
    text: 'Демонтаж, вскрытие асфальта и бетона, работа по мёрзлому грунту.',
    price: fromPerHour(HAMMER_RATE),
  },
  {
    icon: 'hammer',
    title: 'Колёсный экскаватор с гидромолотом',
    photo: 'wheeled-excavator',
    text: 'Дробление бетона и асфальта в городе — своим ходом, без трала.',
    // «С гидромолотом» is the hammer rate, not the bare machine's.
    price: fromPerHour(HAMMER_RATE),
  },
  {
    icon: 'crane',
    title: 'Автокраны',
    photo: 'crane',
    // Both rates on the card: one «от 4 500» next to «32 т» read as the 32-tonne price.
    text: `Подбор автокранов до 250 т (25 т — ${fromPrice('crane')}, 32 т — ${fromPrice(CRANE_HEAVY_RATE)}): монтаж конструкций, погрузка и подъём грузов.`,
    price: fromPerHour('crane'),
  },
  {
    icon: 'crane',
    title: 'Манипулятор КМУ 7 т',
    photo: 'kmu',
    text: 'Погрузка, перевозка и разгрузка одной машиной: блоки, плиты, бытовки.',
    price: fromPerHour('kmu'),
  },
  {
    icon: 'lift',
    title: 'Автовышка АГП',
    photo: 'agp',
    text: 'FAW АГП-25 и партнёрские автовышки — работы на высоте: фасады, кровля, освещение, вывески, обрезка деревьев.',
    price: fromPerHour('agp'),
  },
  {
    icon: 'loader',
    title: 'Фронтальные погрузчики',
    photo: 'loader',
    text: 'Погрузка грунта, щебня и песка, уборка снега на объектах.',
    price: fromPerHour('loader'),
  },
  {
    icon: 'roller',
    title: 'Виброкаток',
    photo: 'roller',
    text: 'Уплотнение грунта, щебня и асфальта на дорогах и благоустройстве.',
    price: fromPerHour('roller'),
  },
  {
    icon: 'tractor',
    title: 'Тракторы',
    photo: 'tractor',
    text: 'МТЗ «Беларус» для вспомогательных и коммунальных работ.',
    price: fromPerHour('tractor'),
  },
  {
    icon: 'loader',
    title: 'Самосвалы',
    photo: 'truck',
    text: 'Перевозка грунта, песка и щебня, вывоз снега.',
    price: fromPerHour('truck'),
  },
  {
    icon: 'loader',
    title: 'Бульдозеры',
    photo: 'dozer',
    text: 'Планировка площадок, перемещение и разравнивание грунта.',
    price: fromPerHour('dozer'),
  },
];

const MARQUEE = [
  'Экскаваторы-погрузчики',
  'Автокраны до 250 т',
  'Гидромолот',
  'Фронтальные погрузчики',
  'Тракторы МТЗ',
  'Самосвалы',
  'Работа с НДС',
  MIN_ORDER_TEXT,
];

const ADVANTAGES = [
  {
    title: 'С машинистом',
    text: 'Опытный машинист на каждой машине — вам не нужно искать своего.',
  },
  {
    title: 'Цена видна сразу',
    text: `Почасовая ставка на каждой карточке. ${MIN_ORDER_TEXT}. Стоимость подачи назовём до заказа.`,
  },
  {
    title: 'Несколько предложений',
    text: `Заявку видят исполнители со своей техникой, включая парк ${SITE.name}: каждый называет цену, вы выбираете. Сервис бесплатный.`,
  },
  {
    title: 'Заявка в любое время',
    text: 'Помощник на сайте примет заявку в любое время — диспетчер перезвонит в рабочие часы.',
  },
];

const STEPS = [
  { title: 'Опишите задачу', text: 'Своими словами — помощнику в чате или в форме заявки.' },
  {
    title: 'Получите варианты',
    text: 'Исполнители, включая парк СпецПласт16, пришлют цены; помощник покажет технику из каталога.',
  },
  {
    title: 'Забронируйте',
    text: 'Примите предложение — исполнитель подтвердит бронь и закрепит машину и машиниста.',
  },
  { title: 'Работайте', text: `Диспетчер на связи. ${MIN_ORDER_TEXT}.` },
];

// Owner, 2026-11-02: the house fleet reaches a site in Набережные Челны within
// two hours of the order; other providers name their own delivery time.
const HOUSE_CITY = 'Челнам';
const HOUSE_DELIVERY = '2 часа';

// Title and description come from the root layout; the home page adds the
// canonical (UTM and ?agent= variants of «/» otherwise count as duplicates).
export const metadata: Metadata = pageMeta('/');

// Service cards link to their catalog category (matched by slug) and show how
// much equipment is listed there. Falls back to plain cards without a database.
// A minute, not five: «Сейчас на линии» (OfferNow) must not offer a machine
// whose driver left the line long ago.
export const revalidate = 60;

async function loadCategoryLinks() {
  try {
    const categories = await prisma.equipmentCategory.findMany({
      include: { _count: { select: { equipment: { where: { status: 'AVAILABLE' } } } } },
    });
    const links = new Map(
      categories.map((category) => [
        category.slug,
        { id: category.id, available: category._count.equipment },
      ]),
    );
    const available = categories.reduce((sum, category) => sum + category._count.equipment, 0);
    return { links, available };
  } catch (error) {
    console.error('Failed to load categories for the home page', error);
    return { links: new Map<string, { id: string; available: number }>(), available: 0 };
  }
}

/** Catalog category (slug, packages/shared/src/categories.ts) of each service card. */
const SERVICE_CATEGORY: Record<string, string> = {
  'Экскаваторы-погрузчики': 'backhoe-loaders',
  Гидромолот: 'backhoe-loaders',
  'Гусеничные экскаваторы': 'excavators',
  'Колёсный экскаватор с гидромолотом': 'wheeled-excavators',
  Автокраны: 'cranes',
  'Манипулятор КМУ 7 т': 'crane-trucks',
  'Автовышка АГП': 'aerial-platforms',
  'Фронтальные погрузчики': 'loaders',
  Виброкаток: 'rollers',
  Тракторы: 'tractors',
  Самосвалы: 'dump-trucks',
  Бульдозеры: 'bulldozers',
};

/**
 * Two cards share the backhoe category (one shows the hydraulic hammer):
 * the category's free count goes on its
 * first card only, so the cards add up to the headline's «единиц техники
 * свободно» instead of counting the same machines twice.
 */
const FREE_COUNT_ON = new Set(
  SERVICES.filter(
    (service, index) =>
      SERVICES.findIndex(
        (other) => SERVICE_CATEGORY[other.title] === SERVICE_CATEGORY[service.title],
      ) === index,
  ).map((service) => service.title),
);

const SERVICE_LANDING: Record<string, string> = {
  'Экскаваторы-погрузчики': 'ekskavator-pogruzchik',
  Гидромолот: 'ekskavator-pogruzchik',
  Автокраны: 'avtokran',
  'Фронтальные погрузчики': 'frontalnyj-pogruzchik',
  Тракторы: 'traktor',
  'Гусеничные экскаваторы': 'gusenichnyj-ekskavator',
  'Колёсный экскаватор с гидромолотом': 'kolyosnyj-ekskavator-gidromolot',
  'Манипулятор КМУ 7 т': 'manipulyator-kmu',
  'Автовышка АГП': 'avtovyshka-agp',
  Виброкаток: 'vibrokatok',
  Самосвалы: 'samosval',
  Бульдозеры: 'buldozer',
};

/** After «Парк СпецПласт16:» the list goes on in lower case. */
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const HOME_FAQ = [
  {
    q: 'Сколько стоит аренда спецтехники?',
    a: `Парк ${SITE.name}: ${lowerFirst(priceFaqAnswer())} У других исполнителей — свои цены на карточках.`,
  },
  {
    q: 'Как быстро приедет техника?',
    a: `Парк ${SITE.name} по Набережным Челнам — обычно за ${HOUSE_DELIVERY}, если машина свободна. У других исполнителей и в других городах — зависит от загрузки техники и адреса: оставьте заявку или позвоните, время подачи назовём заранее.`,
  },
  {
    q: 'Кто выполняет работы?',
    a: `Исполнители со своей техникой и машинистами, включая парк ${SITE.name} — он первый в списке. Заявку видят все, каждый называет свою цену, вы выбираете. Для заказчика сервис бесплатный.`,
  },
  {
    q: 'Сколько берёт площадка?',
    a: `Ничего: ${SITE.promise.toLowerCase()}. ${SITE.promiseDetail} ${SITE.name} зарабатывает как любой исполнитель — работой своей техники, а ещё продаёт строительные материалы.`,
  },
  {
    q: 'Работаете с юридическими лицами?',
    a: `${SITE.name} — да: договор, оплата по безналу с НДС, закрывающие документы, в том числе через ЭДО. Условия других исполнителей — в их предложениях.`,
  },
  {
    q: 'Где вы работаете?',
    a: `${SITE.reach}: заявку видят исполнители площадки, которые выезжают к вашему объекту. Парк ${SITE.name} — в Набережных Челнах и окрестностях. Там, где исполнители ещё подключаются, оставьте заявку — мы найдём технику. Стоимость подачи зависит от расстояния до объекта.`,
  },
  {
    q: 'Можно оставить заявку ночью или в выходной?',
    a: 'Да. Помощник на сайте примет заявку в любое время — диспетчер перезвонит в рабочие часы. Он же подскажет технику под задачу и цены из каталога.',
  },
];

export default async function HomePage() {
  const [{ links: categoryLinks, available }, activity, offer] = await Promise.all([
    loadCategoryLinks(),
    loadActivity(),
    loadOfferNow(),
  ]);
  const stats = [
    ...(available > 0
      ? [{ prefix: '', value: available, suffix: '', label: 'единиц техники свободно' }]
      : []),
    { prefix: 'от ', value: MIN_RATE, suffix: ' ₽', label: 'час работы с машинистом' },
    {
      prefix: '',
      value: MIN_ORDER_HOURS,
      suffix: ' ч',
      label: 'минимальный заказ, дальше по часам',
    },
    { prefix: '', value: CALLBACK_MINUTES, suffix: ' мин', label: 'перезвоним в рабочее время' },
  ];

  return (
    <div className="flex flex-col gap-24">
      <IntroSplash />
      <section className="hero-short depth-exit relative -mt-2 min-h-[520px] overflow-hidden rounded-[2rem] sm:min-h-[640px] bg-slate-950 text-white shadow-2xl lg:min-h-[680px]">
        <HeroPhotos />
        <div className="hero-parallax-text relative grid lg:grid-cols-2">
          <div className="hero-copy z-10 flex flex-col justify-center px-5 pb-16 pt-7 sm:px-10 sm:pb-20 sm:pt-14 lg:py-12">
            <div className="float-in inline-flex w-fit items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 ring-1 ring-white/15">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              {/* Narrower letter-spacing than other eyebrows: one line at 360 px. */}
              <span className="eyebrow text-slate-200 max-sm:!tracking-[0.06em]">
                {SITE.platform} от {SITE.name}
              </span>
            </div>
            <h1
              className="float-in mt-4 text-[2.25rem] font-extrabold leading-[1.02] tracking-[-0.04em] sm:mt-6 sm:text-6xl"
              style={{ animationDelay: '120ms' }}
            >
              Аренда <span className="marker text-white">спецтехники</span> с машинистом
            </h1>
            {/* Phones and ordinary laptops get the short line, so «Заказать
                технику» and the phone are on the first screen (360x740 above
                the bottom bar, 1280x720, 1440x900); a tall window gets the
                long paragraph (globals.css, .hero-brief / .hero-long). */}
            <p
              className="hero-brief float-in mt-3 max-w-xl text-base leading-snug text-slate-300"
              style={{ animationDelay: '240ms' }}
            >
              Одна заявка — цены исполнителей. Парк {SITE.name}: {fromPerHour(MIN_RATE)}, с НДС,
              подача по {HOUSE_CITY} за {HOUSE_DELIVERY}. {SITE.promise}.
            </p>
            <p
              className="hero-long float-in mt-6 max-w-xl text-lg leading-relaxed text-slate-300"
              style={{ animationDelay: '240ms' }}
            >
              Экскаваторы-погрузчики, автокраны и погрузчики с машинистами. {SITE.reach}: разместите
              заявку — исполнители пришлют цены, вы выберете подходящее; или оставьте телефон —
              подберёт диспетчер. Парк {SITE.name} в Набережных Челнах — {fromPerHour(MIN_RATE)}, с
              НДС, подача по городу за {HOUSE_DELIVERY}. {SITE.promiseLine}
            </p>
            {/* Owner, 2026-10-03: «Заказать технику» the biggest and brightest;
                2026-10-18: «Встать на линию» the second big button, then the
                phone; the other ways in stay quiet links. */}
            <div
              className="float-in mt-5 flex max-w-xl flex-col gap-3 sm:mt-8"
              style={{ animationDelay: '360ms' }}
            >
              <a
                href="/request"
                data-magnet
                className="group relative inline-flex w-full items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500 px-4 py-4 text-lg font-extrabold sm:gap-3 sm:px-7 sm:py-5 text-slate-950 shadow-2xl shadow-amber-500/40 ring-2 ring-amber-200/70 transition hover:brightness-110 sm:text-2xl"
              >
                <span className="cta-shine pointer-events-none absolute inset-0" aria-hidden />
                <span aria-hidden className="text-xl sm:text-3xl">
                  🚜
                </span>
                Заказать технику
                <span className="nudge">
                  <Icon name="arrow" className="h-5 w-5" />
                </span>
              </a>
              {/* Owner, 2026-10-18: the second big button is for providers,
                  same size and shape, graphite instead of amber. */}
              <a
                href="/register?type=provider"
                className="show-cta group relative inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-2xl shadow-black/40 ring-2 ring-emerald-400/70 transition hover:bg-slate-800 sm:gap-3 sm:px-7 sm:py-4"
              >
                <span aria-hidden className="text-xl sm:text-3xl">
                  🚛
                </span>
                <span className="flex flex-col items-start leading-tight">
                  <span className="whitespace-nowrap text-lg font-extrabold sm:text-2xl">
                    Встать на линию
                  </span>
                  <span className="text-xs font-semibold text-emerald-300 sm:text-sm">
                    бесплатно, заявки рядом приходят сами
                  </span>
                </span>
                <span className="nudge">
                  <Icon name="arrow" className="h-5 w-5" />
                </span>
              </a>
              <div className="flex flex-wrap gap-3">
                <a
                  href={SITE.phoneHref}
                  className="show-cta inline-flex flex-1 basis-full items-center justify-center gap-2.5 whitespace-nowrap rounded-full bg-white px-5 py-3 font-mono text-base font-bold tabular-nums text-slate-950 shadow-lg transition hover:bg-amber-100 sm:flex-none sm:basis-auto"
                >
                  <Icon name="phone" className="h-5 w-5" />
                  {SITE.phone}
                </a>
                {/* Owner, 2026-11-11: the way into the 3D city was too deep on the page. */}
                <a
                  href="/?walk=1"
                  data-testid="hero-walk"
                  className="show-cta inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-white/10 px-5 py-3 text-base font-bold text-white ring-2 ring-sky-300/70 backdrop-blur transition hover:bg-white/20 sm:flex-none"
                >
                  <Icon name="crane" className="h-5 w-5" />
                  Прогуляться по 3D-городу
                </a>
              </div>
            </div>
            <nav
              aria-label="Ещё на сайте"
              className="float-in mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold text-slate-200"
              style={{ animationDelay: '420ms' }}
            >
              <a
                href="#catalog"
                className="link-draw inline-flex min-h-[44px] items-center hover:text-white"
              >
                Каталог техники
              </a>
              <a
                href="#podbor"
                className="link-draw group inline-flex min-h-[44px] items-center hover:text-white"
              >
                Подобрать технику&nbsp;<span className="nudge">→</span>
              </a>
              <a
                href="/providers"
                className="link-draw group inline-flex min-h-[44px] items-center hover:text-white"
              >
                Все исполнители&nbsp;<span className="nudge">→</span>
              </a>
            </nav>
            <p className="float-in mt-5 text-sm text-slate-400" style={{ animationDelay: '480ms' }}>
              Цены исполнителей · Машинист на каждой машине ·{' '}
              <a
                href={SITE.promiseHref}
                className="underline-offset-2 hover:text-white hover:underline"
              >
                Расчёт напрямую с исполнителем
              </a>
            </p>
          </div>
        </div>
      </section>

      {/* The short way in, right under the hero: a phone and the consent
          (the full form with a comment and a map point is #callback below). */}
      <section
        id="quick-callback"
        aria-label="Заявка на звонок"
        data-fab-avoid
        className="-mt-12 rounded-3xl border border-slate-200 bg-white p-4 shadow-xl sm:p-6"
      >
        <div className="mx-auto max-w-xl">
          <CallbackForm
            source="home-hero"
            compact
            title="Перезвоним и назовём цену"
            subtitle="Оставьте телефон — диспетчер подберёт технику под задачу."
          />
        </div>
      </section>

      {/* The numbers themselves count up; no entrance effect, they read at rest. */}
      <section className="grid grid-cols-2 overflow-hidden rounded-3xl border border-slate-200 bg-white lg:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="border-slate-200 p-5 sm:p-7 [&:not(:last-child)]:border-r max-lg:[&:nth-child(2)]:border-r-0 max-lg:[&:nth-child(-n+2)]:border-b"
          >
            <div className="whitespace-nowrap text-2xl font-extrabold tracking-tight sm:text-4xl">
              {stat.prefix}
              <CountUp value={stat.value} />
              {stat.suffix}
            </div>
            <div className="mt-1 text-sm text-slate-500">{stat.label}</div>
          </div>
        ))}
      </section>

      {/* November–March by the Moscow date: the seasonal page (roadmap № 4). */}
      {isSnowSeason() && <SnegHomeLink />}

      {/* «Сейчас на площадке»: today's real counts and anonymous events (lib/activity.ts). */}
      <ActivityBlock initial={activity} />

      {/* Owner, 2026-10-11: the marketplace itself — two doors and the live board. */}
      <div className="depth">
        <MarketplaceBlock />
      </div>

      {/* Owner, 2026-10-28: the 3D city is back — machines «на линии», tap one to order. */}
      <div className="depth">
        <World3D
          categoryIds={Object.fromEntries(
            WORLD_KINDS.flatMap((k) => {
              const id = categoryLinks.get(k.slug)?.id;
              return id ? [[k.kind, id]] : [];
            }),
          )}
        />
      </div>

      <div
        className="marquee-mask depth -my-10 overflow-hidden border-y border-slate-200 py-4"
        aria-hidden
      >
        <div className="marquee">
          {[...MARQUEE, ...MARQUEE].map((item, index) => (
            <span key={index} className="eyebrow flex items-center gap-8 pr-8 text-slate-500">
              {item}
              <span className="text-amber-500">✦</span>
            </span>
          ))}
        </div>
      </div>

      <SiteJourney />

      <div className="depth">
        <TaskWizard />
      </div>

      <section id="catalog" className="depth show-stage">
        <ShowOrbs />
        <Reveal>
          <div className="eyebrow text-amber-700">Техника и цены</div>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <h2 className="max-w-2xl text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl">
              Цена видна сразу. Стоимость подачи назовём до заказа
            </h2>
            <a
              href="/equipment"
              className="group inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold transition hover:border-slate-900"
            >
              Весь каталог
              <span className="nudge">
                <Icon name="arrow" className="h-4 w-4" />
              </span>
            </a>
            <a
              href="/map"
              className="group inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold transition hover:border-slate-900"
            >
              Заказать на карте
              <span className="nudge">
                <Icon name="arrow" className="h-4 w-4" />
              </span>
            </a>
          </div>
          <p className="mt-3 text-slate-600">
            Цены парка {SITE.name} — с машинистом, {lowerFirst(MIN_ORDER_TEXT)}; у других
            исполнителей — свои ставки на карточках. Подача зависит от расстояния до объекта.
          </p>
        </Reveal>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {SERVICES.map((service, index) => {
            const category = categoryLinks.get(SERVICE_CATEGORY[service.title] ?? '');
            return (
              <Reveal key={service.title} delay={(index % 3) * 60} className="h-full">
                <TiltCard max={8} className="rounded-3xl border border-slate-200 bg-white">
                  <a
                    href={
                      SERVICE_LANDING[service.title]
                        ? `/arenda/${SERVICE_LANDING[service.title]}`
                        : category
                          ? `/equipment?category=${category.id}`
                          : '#callback'
                    }
                    className="group flex h-full flex-col"
                  >
                    <div className="cine-frame relative aspect-[16/9] overflow-hidden">
                      <MachinePhoto
                        type={service.photo}
                        slot="services"
                        alt={service.title}
                        sizes="(min-width: 1024px) 380px, (min-width: 640px) 50vw, 100vw"
                        className="tilt-zoom absolute inset-0"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/50 to-transparent" />
                      <span className="absolute bottom-4 left-5 flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-950/80 text-amber-400 ring-1 ring-white/10 backdrop-blur transition group-hover:bg-amber-500 group-hover:text-slate-950">
                        <Icon name={service.icon} className="h-6 w-6" live />
                      </span>
                      {category && category.available > 0 && FREE_COUNT_ON.has(service.title) && (
                        <span className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-emerald-700 backdrop-blur">
                          <span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          {pluralizeRu(category.available, ['единица', 'единицы', 'единиц'])}{' '}
                          свободно
                        </span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col p-6">
                      <h3 className="text-xl font-bold tracking-tight">{service.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600">{service.text}</p>
                      <div className="mt-auto flex items-center justify-between pt-6">
                        <span className="font-mono text-sm font-semibold text-slate-900">
                          {service.price ?? 'по договору'}
                        </span>
                        <span className="nudge text-amber-700">
                          <Icon name="arrow" className="h-5 w-5" />
                        </span>
                      </div>
                    </div>
                  </a>
                </TiltCard>
              </Reveal>
            );
          })}
          <Reveal delay={120} className="h-full">
            <TiltCard max={8} dark className="rounded-3xl border border-slate-800 bg-slate-950">
              <a href="#podbor" className="group flex h-full min-h-[18rem] flex-col p-6 sm:p-8">
                <div className="hero-grid opacity-30" aria-hidden />
                <div className="eyebrow relative text-amber-400">Не нашли свою?</div>
                <h3 className="relative mt-3 text-2xl font-extrabold tracking-tight text-white">
                  Подберём технику под задачу
                </h3>
                <p className="relative mt-2 text-sm leading-relaxed text-slate-400">
                  Три вопроса — и вы увидите подходящую машину и ориентир по цене.
                </p>
                <span className="relative mt-auto inline-flex w-fit items-center gap-2 rounded-full bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition group-hover:bg-amber-400">
                  Подобрать технику
                  <span className="nudge">
                    <Icon name="arrow" className="h-4 w-4" />
                  </span>
                </span>
              </a>
            </TiltCard>
          </Reveal>
        </div>
      </section>

      <CinemaBand
        machine="excavator"
        clip="excavator-gold"
        eyebrow="Как такси для спецтехники"
        phrase="Котлован к утру начинается с принятой заявки"
      />

      <ShiftStory />

      <section className="grid gap-10 lg:grid-cols-12">
        <div className="lg:sticky lg:top-28 lg:col-span-5 lg:self-start">
          <Reveal>
            <div className="eyebrow text-amber-700">Почему мы</div>
            <h2 className="mt-3 text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl">
              Исполнители с техникой и машинистами
            </h2>
            <p className="mt-4 text-slate-600">
              {SITE.platform} — сервис заказа спецтехники по всей России: исполнители со своей
              техникой рядом с вашим объектом и парк {SITE.name} в Набережных Челнах. Заявку видят
              все, вы выбираете цену и машину. {SITE.promise}.
            </p>
          </Reveal>
        </div>
        <div className="flex flex-col gap-4 lg:col-span-7">
          {ADVANTAGES.map((item, index) => (
            <Reveal key={item.title} delay={index * 80}>
              <div className="group flex items-start gap-5 border-b border-slate-200 pb-6">
                <span className="font-mono text-sm text-amber-700">0{index + 1}</span>
                <div>
                  <h3 className="text-2xl font-bold tracking-tight transition group-hover:text-amber-600 sm:text-3xl">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-slate-600">{item.text}</p>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="depth relative overflow-hidden rounded-[2rem] bg-slate-950 px-6 py-14 text-white sm:px-10">
        <div className="hero-grid opacity-40" aria-hidden />
        <div className="relative flex flex-col items-start gap-8 lg:flex-row lg:items-center">
          <Reveal className="flex-1">
            <div className="eyebrow text-amber-400">Чат на сайте</div>
            <h2 className="mt-3 text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl">
              Помощник на сайте
            </h2>
            <p className="mt-4 max-w-xl text-slate-300">
              Подскажет технику под задачу, покажет цены из каталога и статус ваших заявок и броней.
              Примет заявку в любое время — диспетчер перезвонит в рабочие часы.
            </p>
          </Reveal>
          <div className="cube-scene mx-auto shrink-0 lg:mx-12" aria-hidden>
            <div className="cube">
              {[...PUBLIC_AGENT_PROFILES.map((a) => a.name), 'Заявка', SITE.name].map((label) => (
                <div key={label} className="cube-face">
                  {label}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="relative mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PUBLIC_AGENT_PROFILES.map((agent, index) => (
            <Reveal key={agent.id} delay={index * 100}>
              <TiltCard dark>
                <div className="eyebrow text-[0.65rem] text-amber-400">{agent.role}</div>
                <h3 className="mt-2 text-lg font-bold">{agent.name}</h3>
                <p className="mt-2 text-sm text-slate-300">{agent.description}</p>
                <a
                  href={`/agents?agent=${agent.id}`}
                  className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold text-amber-400 hover:underline"
                >
                  Написать →
                </a>
              </TiltCard>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="grid gap-10 lg:grid-cols-12">
        <div className="lg:sticky lg:top-28 lg:col-span-5 lg:self-start">
          <Reveal>
            <div className="eyebrow text-amber-700">Как это работает</div>
            <h2 className="mt-3 text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl">
              Четыре шага до техники на объекте
            </h2>
          </Reveal>
        </div>
        <Reveal className="lg:col-span-7">
          <HowItWorks steps={STEPS} />
        </Reveal>
      </section>

      <CinemaBand
        machine="crane"
        clip="crane-dusk"
        eyebrow={offer.house.length > 0 ? 'Свободная техника есть' : 'Подача по заявке'}
        phrase={
          offer.house.length > 0
            ? 'Свободная техника есть — скажите, куда подать'
            : 'Скажите, куда подать технику'
        }
      />

      <ObjectPhotos />

      <div className="depth">
        <Faq items={HOME_FAQ} />
      </div>

      {/* The anchor sits on the form card itself (first on phones), so «Заказать
          технику» lands with the phone field mid-screen, not on the heading. No
          dolly tilt here: a tilted form is harder to tap and skews the jump. */}
      <section data-no-dolly className="flex flex-col gap-6">
        {/* Owner, 2026-10-18: «мою технику первым делом предлагай, а потом
            всех остальных, кто на линии» — right above the order form. */}
        <OfferNow house={offer.house} line={offer.line} formAnchor="callback" />
        <CallbackIris backdrop="/images/trench.jpg">
          <div className="grid grid-cols-1 gap-8 p-6 sm:p-10 lg:grid-cols-2">
            <div className="flex min-w-0 flex-col justify-center">
              <div className="eyebrow text-amber-400">Быстрый заказ</div>
              <h2 className="mt-3 text-4xl font-extrabold uppercase leading-[0.95] tracking-[-0.03em] sm:text-6xl">
                Нужна техника сегодня?
              </h2>
              <ul className="mt-6 space-y-2 text-slate-200">
                <li>✔ Подберём технику под задачу и бюджет</li>
                <li>✔ Назовём точную цену с доставкой</li>
                <li>✔ {SITE.reach}</li>
              </ul>
              <a
                href={SITE.phoneHref}
                className="mt-6 inline-flex items-center gap-2 text-2xl font-bold text-amber-400"
              >
                <Icon name="phone" className="h-6 w-6" />
                {SITE.phone}
              </a>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <TelegramButton page="home" dark />
                <span className="text-xs text-slate-400">
                  Цены и свободная техника — в Telegram ·{' '}
                  <a href="/privacy" className="underline">
                    политика
                  </a>
                </span>
              </div>
            </div>
            <div
              id="callback"
              // The cookie strip and the install button never lie on this card (lib/overlayClear.ts).
              data-fab-avoid
              className="order-first min-w-0 scroll-mt-28 rounded-3xl bg-slate-950/50 p-4 ring-1 ring-white/10 backdrop-blur sm:p-6 lg:order-none"
            >
              {/* The link is there only when the block above has machines to show. */}
              {(offer.house.length > 0 || offer.line.length > 0) && (
                <a
                  href="#offer-now"
                  className="mb-3 inline-flex min-h-[44px] items-center text-sm font-semibold text-amber-400 underline-offset-4 hover:underline"
                >
                  {offer.house.length > 0
                    ? `↑ Свободная техника ${SITE.name}`
                    : '↑ Кто сейчас на линии'}
                </a>
              )}
              <CallbackForm source="home" dark />
              {/* Owner, 2026-11-02: the person who answers is «Иван, начальник
                  отдела логистики»; nothing about the owner himself. A machine
                  photo, not a person's. */}
              <div className="mt-4 flex items-center gap-3 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10">
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl">
                  <MachinePhoto type="excavator" slot="dispatcher" sizes="56px" />
                </div>
                <p className="text-sm leading-snug text-slate-200">
                  Вам ответит <span className="font-bold text-white">Иван</span>, начальник отдела
                  логистики {SITE.name}. Подберёт технику и перезвонит за {CALLBACK_IN} в рабочее
                  время, Пн–Сб {SHIFT.from}:00–{SHIFT.to}:00.
                </p>
              </div>
              <p className="mt-3 text-xs text-slate-400">
                {SITE.legalName} · ИНН {SITE.inn} · Набережные Челны · работаем с НДС
              </p>
            </div>
          </div>
        </CallbackIris>
      </section>

      <Reveal>
        <section className="grid gap-6 rounded-[2rem] border border-amber-200 bg-gradient-to-br from-amber-50 to-orange-100 p-6 sm:grid-cols-2 sm:p-10">
          <div>
            <div className="eyebrow text-amber-700">Как «такси» для спецтехники</div>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight">
              Одна заявка — несколько предложений
            </h2>
            <p className="mt-3 text-slate-700">
              Войдите или зарегистрируйтесь и опишите задачу — её увидят исполнители со своей
              техникой и машинистами, включая парк {SITE.name}. Сравните цены и выберите
              предложение. Телефон компании виден на карте и в каталоге, пока исполнитель сам его не
              скрыл. {PHONE_VISIBILITY} {SITE.callbackWho} {SITE.promise}.
            </p>
            <a
              href="/orders"
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-md bg-amber-700 px-5 text-sm font-bold text-white transition-colors hover:bg-amber-800"
            >
              Оставить заявку
            </a>
          </div>
          <div className="flex flex-col gap-2 text-slate-700">
            <h3 className="font-semibold">Контакты</h3>
            <a href={SITE.phoneHref} className="text-2xl font-bold text-slate-900">
              {SITE.phone}
            </a>
            <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
            <span>
              {SITE.name}: {SITE.city}, {SITE.region}
            </span>
            <span className="text-sm">{SITE.workingHours}</span>
          </div>
        </section>
      </Reveal>
    </div>
  );
}
