import { describe, expect, it } from 'vitest';
import { catalogCategorySlug, catalogRequestHref, marketplaceOrderHref } from './catalogRequest';

describe('the order links from the public catalog', () => {
  it('uses the marketplace categories for the public card links', () => {
    const categories = {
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
    };
    for (const [card, category] of Object.entries(categories)) {
      expect(catalogCategorySlug(card)).toBe(category);
      expect(catalogRequestHref(card)).toBe(`/request?equipment=${card}`);
    }
  });

  it('never sends a customer to a different website or lets a query inject a parameter', () => {
    for (const input of ['//example.org/', '__proto__', 'constructor', ['avtokran'], undefined]) {
      expect(catalogCategorySlug(input)).toBeUndefined();
      expect(catalogRequestHref(input)).toBe('/request');
    }
    expect(marketplaceOrderHref('foo&mode=provider')).toBe('/orders?mode=customer#new');
  });

  it('retains the selected category and opens the customer order form', () => {
    expect(marketplaceOrderHref('category-1')).toBe(
      '/orders?mode=customer&category=category-1#new',
    );
  });
});
