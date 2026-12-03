import { describe, expect, it } from 'vitest';
import { HOUSE_COMPANY_ID, houseFirstBids } from './fleet';
import { orderHousePriority } from './orderHousePriority';

const house = { baseLat: 55.7436, baseLon: 52.3959, deliveryRadiusKm: 100 };

describe('local house priority', () => {
  it('uses the work site and configured delivery radius', () => {
    expect(orderHousePriority({ city: 'Набережные Челны' }, house)).toBe(true);
    expect(orderHousePriority({ city: 'Нижнекамск' }, house)).toBe(true);
    expect(orderHousePriority({ city: 'Нижнекамск' }, { ...house, deliveryRadiusKm: 5 })).toBe(
      false,
    );
    expect(orderHousePriority({ city: 'Москва' }, house)).toBe(false);
    expect(
      orderHousePriority(
        { city: 'Набережные Челны', latitude: 55.7558, longitude: 37.6173 },
        house,
      ),
    ).toBe(false);
    expect(orderHousePriority({ addressLine: 'ул. Мира, 10' }, house)).toBe(false);
    expect(orderHousePriority(null, house)).toBe(false);
    expect(orderHousePriority({ city: 'Набережные Челны' }, null)).toBe(false);
  });

  it('features the trusted house only; does not displace live offers with rejected ones', () => {
    const bids = [
      { id: 'cheapest', companyId: 'other-a', name: 'СпецПласт16', status: 'PENDING' },
      {
        id: 'house-inactive',
        companyId: HOUSE_COMPANY_ID,
        name: 'СпецПласт16',
        status: 'REJECTED',
      },
      { id: 'other', companyId: 'other-b', name: 'Другая компания', status: 'PENDING' },
      { id: 'house', companyId: HOUSE_COMPANY_ID, name: 'СпецПласт16', status: 'PENDING' },
    ];
    const order = (location: { city: string } | null) =>
      houseFirstBids(bids, (bid) => bid.companyId, orderHousePriority(location, house)).map(
        (bid) => bid.id,
      );
    expect(order({ city: 'Набережные Челны' })).toEqual([
      'house',
      'cheapest',
      'other',
      'house-inactive',
    ]);
    expect(order({ city: 'Москва' })).toEqual(['cheapest', 'other', 'house', 'house-inactive']);
    expect(order(null)).toEqual(order({ city: 'Москва' }));
  });
});
