import { describe, expect, it } from 'vitest';
import { formatOffersText, parseOfferAccept } from './channelOffers';

describe('parseOfferAccept', () => {
  it('reads offer_accept:<orderId>:<bidId>', () => {
    expect(parseOfferAccept('offer_accept:order1234:bid5678')).toEqual({
      orderId: 'order1234',
      bidId: 'bid5678',
    });
  });

  it('ignores funnel callbacks', () => {
    expect(parseOfferAccept('m|0|home')).toBeNull();
    expect(parseOfferAccept('offer_accept:short:x')).toBeNull();
  });
});

describe('formatOffersText', () => {
  it('shows work / delivery / total and hides contacts', () => {
    const text = formatOffersText(
      [
        {
          bidId: 'bid1',
          status: 'PENDING',
          companyName: 'Парк А',
          equipmentName: 'Автокран',
          currency: 'RUB',
          total: 25500,
          workTotal: 24500,
          deliveryTotal: 1000,
          roadTotal: 0,
          hourly: null,
          message: 'звоните +7 917 000-11-22',
        },
      ],
      'ru',
    );
    expect(text).toContain('Работа 24500');
    expect(text).toContain('Подача 1000');
    expect(text).toContain('Итого 25500');
    expect(text).toContain('контакты скрыты');
    expect(text).not.toContain('+7 917 000-11-22');
    expect(text).not.toContain('000-11-22');
  });
});
