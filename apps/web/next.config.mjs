import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import withSerwistInit from '@serwist/next';
import { PrismaPlugin } from '@prisma/nextjs-monorepo-workaround-plugin';

// New revision on every build so the precached offline page is refreshed.
const revision = randomUUID();

const withSerwist = withSerwistInit({
  swSrc: 'src/app/sw.ts',
  swDest: 'public/sw.js',
  // The offline fallback page must be precached; Next pages are not in the manifest by default.
  additionalPrecacheEntries: [{ url: '/~offline', revision }],
  cacheOnNavigation: false,
  reloadOnOnline: true,
  // The service worker is only built/registered for production bundles.
  disable: process.env.NODE_ENV === 'development',
});

// Links and search results from the public contact catalog keep working
// when this application starts serving the main domain.
const storefrontSlugs = [
  'ekskavator-pogruzchik',
  'avtokran',
  'frontalnyj-pogruzchik',
  'traktor',
  'gusenichnyj-ekskavator',
  'kolyosnyj-ekskavator-gidromolot',
  'manipulyator-kmu',
  'avtovyshka-agp',
  'vibrokatok',
  'samosval',
  'buldozer',
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The sitemap's lastmod of pages without a date of their own.
  env: { NEXT_PUBLIC_BUILD_DATE: new Date().toISOString() },
  // <title> and the meta tags stay inside <head> for every visitor: with
  // streamed metadata the dynamic pages (/map, /orders) sent them in <body>,
  // where link previews and some crawlers do not look.
  htmlLimitedBots: /.*/,
  images: {
    // AVIF first (a fifth to a third lighter than WebP on the machine photos).
    formats: ['image/avif', 'image/webp'],
  },
  // Media in /public rarely changes: a week in the browser and CDN cache makes
  // repeat visits from ads fast. Rename a file when replacing it.
  async headers() {
    const media = [
      { key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' },
    ];
    // Site-wide hardening. Only frame-ancestors in the CSP: a script policy
    // would break Yandex.Metrika and the inline scripts. Telegram may frame the
    // site (Mini App). Our own pages may use the location («Я на объекте» on
    // /map) and the microphone (voice questions on /stroyka); never the camera,
    // and never for other sites.
    const security = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      {
        key: 'Content-Security-Policy',
        value: "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org",
      },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(self)' },
    ];
    return [
      { source: '/:path*', headers: security },
      { source: '/video/:path*', headers: media },
      { source: '/film/:path*', headers: media },
      { source: '/images/:path*', headers: media },
      { source: '/audio/:path*', headers: media },
    ];
  },
  async redirects() {
    // «Поддержать проект» is gone (СпецПласт16 sells its own work, no donations);
    // old links, including the app's «О приложении», land on the home page.
    // Owner, 2026-10-11: the aggregator has customers and providers on the
    // site too — at sign-up one chooses «Заказать технику» or «Встать на
    // линию». The 2026-10-03 redirects of the account pages to the order form
    // are gone; /orders keeps the guest form, online payment stays off.
    // Owner, 2026-10-15: «Вход на стройку, смету и дизайн надо убрать» — the
    // film tour, the estimates and the design studio are off the site; old
    // links land on the home page.
    return [
      ...storefrontSlugs.flatMap((slug) =>
        [`/${slug}`, `/${slug}.html`].map((source) => ({
          source,
          destination: `/arenda/${slug}`,
          permanent: true,
        })),
      ),
      { source: '/support', destination: '/', permanent: true },
      { source: '/stroyka', destination: '/', permanent: true },
      { source: '/stroyka/:path*', destination: '/', permanent: true },
      { source: '/smeta', destination: '/', permanent: true },
      { source: '/kalkulyator', destination: '/', permanent: true },
      { source: '/dizain', destination: '/', permanent: true },
      { source: '/dizain/:path*', destination: '/', permanent: true },
    ];
  },
  transpilePackages: ['@specai/ui', '@specai/shared', '@specai/ai-service', '@specai/database'],
  // The monorepo root, so file tracing never guesses from a neighbouring
  // lockfile (Next 15 warns when it has to infer the workspace root).
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  // Belt and braces for the Prisma engine: ship it in every server function
  // at its own path, where packages/database/src/connection.ts
  // (locateQueryEngine) finds it even if the plugin below did not copy it —
  // which happened on a Vercel build that reused the build cache. Top-level
  // since Next 15 (was experimental.outputFileTracingIncludes).
  outputFileTracingIncludes: {
    '/**': ['../../packages/database/generated/client/libquery_engine-*'],
  },
  webpack(config, { isServer }) {
    // The Prisma client lives in packages/database and is bundled into the
    // server chunks, so its query engine (.so.node) and schema would be left
    // behind on Vercel ("could not locate the Query Engine"). The plugin copies
    // them next to the chunks.
    if (isServer) config.plugins = [...config.plugins, new PrismaPlugin()];
    return config;
  },
};

export default withSerwist(nextConfig);
