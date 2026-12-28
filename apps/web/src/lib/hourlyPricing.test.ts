import { verifyHourlyBid } from './offerBreakdown';
import { describe, expect, it } from 'vitest';
import { calculateHourlyOffer } from './hourlyPricing';

describe('calculateHourlyOffer', () => {
  it('matches TZ control case: 3h actual, 4h min, 3500 RUB/h + 2000 RUB delivery = 16000 RUB (no double road)', () => {
    const res = calculateHourlyOffer({
      actualHours: 3,
      minHours: 4,
      hourlyRate: 3500,
      deliveryPrice: 2000,
      roadHours: 1,
      billRoadHourly: false,
    });
    expect(res).toEqual({
      actualHours: 3,
      minHours: 4,
      payableHours: 4,
      hourlyRate: 3500,
      workTotal: 14000,
      deliveryTotal: 2000,
      roadTotal: 0,
      grandTotal: 16000,
    });
  });

  it('bills actual hours when actual exceeds minimum', () => {
    const res = calculateHourlyOffer({
      actualHours: 6,
      minHours: 4,
      hourlyRate: 3500,
      deliveryPrice: 2000,
    });
    expect(res.payableHours).toBe(6);
    expect(res.workTotal).toBe(21000);
    expect(res.grandTotal).toBe(23000);
  });

  it('supports hourly road billing only when flat delivery is excluded (never both)', () => {
    const res = calculateHourlyOffer({
      actualHours: 3,
      minHours: 4,
      hourlyRate: 3500,
      deliveryPrice: 2000,
      roadHours: 1,
      billRoadHourly: true,
    });
    expect(res.deliveryTotal).toBe(0);
    expect(res.roadTotal).toBe(3500);
    expect(res.grandTotal).toBe(17500);
  });
});

describe('verifyHourlyBid server-side validation', () => {
  it('accepts control case: 3h actual, 4h min, 3500/h, 2000 delivery, 1h road => 16000', () => {
    const res = verifyHourlyBid(16000, {
      actualHours: 3,
      minBillableHours: 4,
      hourlyRate: 3500,
      deliveryPrice: 2000,
      roadHours: 1,
    });
    expect(res.error).toBeUndefined();
    expect(res.breakdown).toMatchObject({
      payableHours: 4,
      workTotal: 14000,
      deliveryTotal: 2000,
      roadTotal: 0,
      grandTotal: 16000,
    });
  });

  it('rejects tampered client total (15000 instead of 16000)', () => {
    const res = verifyHourlyBid(15000, {
      actualHours: 3,
      minBillableHours: 4,
      hourlyRate: 3500,
      deliveryPrice: 2000,
      roadHours: 1,
    });
    expect(res.error).toContain('не сходится');
  });

  it('rejects incomplete hourly breakdown fields', () => {
    const res = verifyHourlyBid(16000, {
      actualHours: 3,
      hourlyRate: 3500,
    });
    expect(res.error).toContain('почасового расчёта');
  });
});
