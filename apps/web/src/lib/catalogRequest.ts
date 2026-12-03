/** Public catalog card URLs, kept stable when the marketplace replaces the static catalog. */
const CATALOG_CATEGORIES = {
  'ekskavator-pogruzchik': 'backhoe-loaders',
  avtokran: 'cranes',
  'frontalnyj-pogruzchik': 'loaders',
  traktor: 'tractors',
  'gusenichnyj-ekskavator': 'excavators',
  'kolyosnyj-ekskavator-gidromolot': 'wheeled-excavators',
  'manipulyator-kmu': 'crane-trucks',
  'avtovyshka-agp': 'aerial-platforms',
  vibrokatok: 'rollers',
  samosval: 'dump-trucks',
  buldozer: 'bulldozers',
} as const;

export function catalogCategorySlug(equipment: unknown): string | undefined {
  if (typeof equipment !== 'string' || !Object.hasOwn(CATALOG_CATEGORIES, equipment)) {
    return undefined;
  }
  return CATALOG_CATEGORIES[equipment as keyof typeof CATALOG_CATEGORIES];
}

export function catalogRequestHref(equipment: unknown): string {
  return typeof equipment === 'string' && catalogCategorySlug(equipment)
    ? `/request?equipment=${encodeURIComponent(equipment)}`
    : '/request';
}

export function marketplaceOrderHref(categoryId?: string): string {
  const params = new URLSearchParams({ mode: 'customer' });
  if (categoryId && /^[\w-]{1,64}$/.test(categoryId)) params.set('category', categoryId);
  return `/orders?${params}#new`;
}
