import { beforeEach, describe, expect, it, vi } from 'vitest';

const bookingFindUnique = vi.fn();
const bidFindUnique = vi.fn();
const bidFindFirst = vi.fn();
const transaction = vi.fn();

vi.mock('@specai/database', () => ({
  prisma: {
    booking: { findUnique: bookingFindUnique },
    bid: { findUnique: bidFindUnique, findFirst: bidFindFirst },
    $transaction: transaction,
  },
}));

const { acceptChannelOffer } = await import('./channelOffers');

const BID = {
  id: 'bidAAAA',
  orderId: 'order1234',
  status: 'PENDING',
  equipmentId: 'eq1',
  price: 25500,
  currency: 'RUB',
  order: {
    id: 'order1234',
    status: 'OPEN',
    customerId: 'cust1',
    desiredStartDate: new Date('2027-01-15'),
    desiredEndDate: new Date('2027-01-15'),
    buyer: null,
  },
  equipment: { id: 'eq1', name: 'Кран', status: 'AVAILABLE' },
};

describe('acceptChannelOffer idempotency', () => {
  beforeEach(() => {
    bookingFindUnique.mockReset();
    bidFindUnique.mockReset();
    bidFindFirst.mockReset();
    transaction.mockReset();
    bidFindUnique.mockResolvedValue(BID);
  });

  it('returns already_booked when the same bid already won', async () => {
    bookingFindUnique.mockResolvedValue({ id: 'book1' });
    bidFindFirst.mockResolvedValue({ id: 'bidAAAA' });
    await expect(acceptChannelOffer('order1234', 'bidAAAA')).resolves.toEqual({
      ok: true,
      status: 'already_booked',
      bookingId: 'book1',
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns 409 when another bid already has the booking', async () => {
    bookingFindUnique.mockResolvedValue({ id: 'book1' });
    bidFindFirst.mockResolvedValue({ id: 'bidBBBB' });
    await expect(acceptChannelOffer('order1234', 'bidAAAA')).resolves.toEqual({
      ok: false,
      http: 409,
      error: 'conflict',
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns already_booked when a parallel accept of the same bid hits P2002', async () => {
    bookingFindUnique.mockResolvedValueOnce(null).mockResolvedValue({ id: 'book1' });
    bidFindFirst.mockResolvedValue({ id: 'bidAAAA' });
    transaction.mockRejectedValue({ code: 'P2002' });
    await expect(acceptChannelOffer('order1234', 'bidAAAA')).resolves.toEqual({
      ok: true,
      status: 'already_booked',
      bookingId: 'book1',
    });
  });

  it('returns already_booked when the overlapping booking is this same bid', async () => {
    bookingFindUnique.mockResolvedValueOnce(null).mockResolvedValue({ id: 'book1' });
    bidFindFirst.mockResolvedValue({ id: 'bidAAAA' });
    transaction.mockResolvedValue({ error: 'conflict' });
    await expect(acceptChannelOffer('order1234', 'bidAAAA')).resolves.toEqual({
      ok: true,
      status: 'already_booked',
      bookingId: 'book1',
    });
  });
});
