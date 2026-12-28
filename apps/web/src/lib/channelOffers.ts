// Shared offer listing and atomic bid acceptance for messenger channels
// (MAX, Telegram, WeChat). Ownership is the chat that created the order
// (`<channel>:<chatId>:…`) or a linked NotificationSettings row. Competing
// providers' contacts stay masked; a duplicate accept of the same bid is
// idempotent, a second winner is a conflict.
import { prisma } from '@specai/database';
import { prismaErrorCode } from '@/lib/apiInput';
import {
  BLOCKING_BOOKING_STATUSES,
  checkBookingDates,
  toBookingDay,
  unavailableEquipmentMessage,
} from '@/lib/bookingRules';
import { findOverlappingBooking, lockEquipment } from '@/lib/bookingConflicts';
import { buyerJson, parseBuyer } from '@/lib/buyerRequisites';
import { offerBreakdown } from '@/lib/offerBreakdown';
import { maskContactsAndLinks } from '@/lib/privacy';

export type ChannelKind = 'max' | 'telegram' | 'wechat';

export interface ChannelOffer {
  bidId: string;
  status: string;
  companyName: string;
  equipmentName: string;
  currency: string;
  total: number;
  workTotal: number;
  deliveryTotal: number;
  roadTotal: number;
  hourly: ReturnType<typeof offerBreakdown>['hourly'];
  message: string | null;
}

export type AcceptOfferResult =
  | { ok: true; status: 'booked' | 'already_booked'; bookingId: string }
  | { ok: false; http: 404 | 409; error: string };

class AlreadyClosedError extends Error {}

const CHANNEL_FIELD: Record<ChannelKind, 'maxChatId' | 'telegramChatId' | 'wechatOpenId'> = {
  max: 'maxChatId',
  telegram: 'telegramChatId',
  wechat: 'wechatOpenId',
};

const OFFER_ACCEPT = /^offer_accept:([a-zA-Z0-9_-]{4,64}):([a-zA-Z0-9_-]{4,64})$/;

export function parseOfferAccept(
  payload: string | null | undefined,
): { orderId: string; bidId: string } | null {
  if (!payload) return null;
  const match = OFFER_ACCEPT.exec(payload.trim());
  return match ? { orderId: match[1]!, bidId: match[2]! } : null;
}

export function channelExternalPrefix(channel: ChannelKind, chatId: string): string {
  return `${channel}:${chatId}:`;
}

export async function callerOwnsOrder(args: {
  channel: ChannelKind;
  chatId: string;
  order: { customerId: string; externalId: string | null };
}): Promise<boolean> {
  const chatId = String(args.chatId);
  if (!chatId) return false;
  if (args.order.externalId?.startsWith(channelExternalPrefix(args.channel, chatId))) {
    return true;
  }
  const field = CHANNEL_FIELD[args.channel];
  const linked = await prisma.notificationSettings.findFirst({
    where: { userId: args.order.customerId, [field]: chatId },
    select: { id: true },
  });
  return Boolean(linked);
}

function partsOf(
  price: unknown,
  start: Date,
  end: Date,
  equipment: {
    name: string;
    companyId: string | null;
    hourlyRate: unknown;
    dailyRate: unknown;
    category: { name: string };
  },
  bid: {
    deliveryPrice?: unknown;
    shiftPrice?: unknown;
    shifts?: unknown;
    optionsNote?: string | null;
    actualHours?: unknown;
    minBillableHours?: unknown;
    hourlyRate?: unknown;
    roadHours?: unknown;
    billRoadHourly?: boolean | null;
  },
) {
  return offerBreakdown(
    price,
    start,
    end,
    {
      name: equipment.name,
      categoryName: equipment.category.name,
      companyId: equipment.companyId,
      hourlyRate: equipment.hourlyRate,
      dailyRate: equipment.dailyRate,
    },
    bid,
  );
}

export async function loadChannelOrder(orderId: string) {
  return prisma.order.findUnique({
    where: { id: orderId },
    include: {
      category: { select: { name: true } },
      bids: {
        include: {
          equipment: {
            select: {
              id: true,
              name: true,
              companyId: true,
              hourlyRate: true,
              dailyRate: true,
              company: { select: { name: true } },
              category: { select: { name: true } },
            },
          },
        },
        orderBy: { price: 'asc' },
        take: 50,
      },
    },
  });
}

export function formatChannelOffers(
  order: NonNullable<Awaited<ReturnType<typeof loadChannelOrder>>>,
): ChannelOffer[] {
  return order.bids.map((bid) => {
    const parts = partsOf(
      bid.price,
      order.desiredStartDate,
      order.desiredEndDate,
      bid.equipment,
      bid,
    );
    const workTotal = parts.hourly
      ? parts.hourly.workTotal
      : parts.shiftPrice && parts.shifts
        ? parts.shiftPrice * parts.shifts
        : parts.total;
    const deliveryTotal = parts.hourly ? parts.hourly.deliveryTotal : (parts.delivery ?? 0);
    const roadTotal = parts.hourly ? parts.hourly.roadTotal : 0;
    return {
      bidId: bid.id,
      status: bid.status,
      companyName: bid.equipment.company.name,
      equipmentName: bid.equipment.name,
      currency: bid.currency,
      total: parts.total,
      workTotal,
      deliveryTotal,
      roadTotal,
      hourly: parts.hourly,
      message: bid.message ? maskContactsAndLinks(bid.message) : null,
    };
  });
}

async function existingAcceptResult(
  orderId: string,
  bidId: string,
): Promise<AcceptOfferResult | null> {
  const existing = await prisma.booking.findUnique({ where: { orderId } });
  if (!existing) return null;
  const accepted = await prisma.bid.findFirst({
    where: { orderId, status: 'ACCEPTED' },
    select: { id: true },
  });
  // Booking has no bidId column: the winning offer is the ACCEPTED bid.
  if (accepted?.id === bidId) {
    return { ok: true, status: 'already_booked', bookingId: existing.id };
  }
  return { ok: false, http: 409, error: 'conflict' };
}

export async function acceptChannelOffer(
  orderId: string,
  bidId: string,
): Promise<AcceptOfferResult> {
  const bid = await prisma.bid.findUnique({
    where: { id: bidId },
    include: {
      order: true,
      equipment: { select: { id: true, name: true, status: true } },
    },
  });
  if (!bid || bid.orderId !== orderId) {
    return { ok: false, http: 404, error: 'offer_not_found' };
  }

  const already = await existingAcceptResult(orderId, bidId);
  if (already) return already;

  if (bid.order.status !== 'OPEN' || bid.status !== 'PENDING') {
    return (
      (await existingAcceptResult(orderId, bidId)) ?? { ok: false, http: 409, error: 'conflict' }
    );
  }

  const dates = checkBookingDates(bid.order.desiredStartDate, bid.order.desiredEndDate);
  if (!dates.ok) {
    return { ok: false, http: 409, error: 'conflict' };
  }
  const startDate = toBookingDay(bid.order.desiredStartDate);
  const endDate = toBookingDay(bid.order.desiredEndDate);

  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockEquipment(tx, bid.equipmentId);

      const equipment = await tx.equipment.findUnique({
        where: { id: bid.equipmentId },
        select: { status: true },
      });
      const unavailable = equipment ? unavailableEquipmentMessage(equipment.status) : 'unavailable';
      if (unavailable) {
        return { error: 'conflict' } as const;
      }

      const overlapping = await findOverlappingBooking(tx, {
        equipmentId: bid.equipmentId,
        startDate,
        endDate,
        statuses: BLOCKING_BOOKING_STATUSES,
      });
      if (overlapping) {
        return { error: 'conflict' } as const;
      }

      const closed = await tx.order.updateMany({
        where: { id: bid.orderId, status: 'OPEN' },
        data: { status: 'MATCHED' },
      });
      const accepted = await tx.bid.updateMany({
        where: { id: bid.id, status: 'PENDING' },
        data: { status: 'ACCEPTED' },
      });
      if (closed.count === 0 || accepted.count === 0) {
        throw new AlreadyClosedError();
      }
      await tx.bid.updateMany({
        where: { orderId: bid.orderId, id: { not: bid.id } },
        data: { status: 'REJECTED' },
      });

      const created = await tx.booking.create({
        data: {
          equipmentId: bid.equipmentId,
          customerId: bid.order.customerId,
          startDate,
          endDate,
          totalPrice: bid.price,
          currency: bid.currency,
          orderId: bid.orderId,
          buyer: buyerJson(parseBuyer(bid.order.buyer)),
        },
      });
      return { booking: created } as const;
    });
    if ('error' in result) {
      return (
        (await existingAcceptResult(orderId, bidId)) ?? { ok: false, http: 409, error: 'conflict' }
      );
    }
    return { ok: true, status: 'booked', bookingId: result.booking.id };
  } catch (error) {
    if (error instanceof AlreadyClosedError || prismaErrorCode(error) === 'P2002') {
      return (
        (await existingAcceptResult(orderId, bidId)) ?? { ok: false, http: 409, error: 'conflict' }
      );
    }
    throw error;
  }
}

export function offersKeyboard(orderId: string, offers: ChannelOffer[]) {
  return {
    inline_keyboard: offers
      .filter((offer) => offer.status === 'PENDING')
      .map((offer) => [
        {
          text: `${offer.equipmentName} · ${offer.total}`,
          callback_data: `offer_accept:${orderId}:${offer.bidId}`,
        },
      ]),
  };
}

type OfferLocale = 'ru' | 'zh' | 'en';

const OFFER_LABELS: Record<
  OfferLocale,
  { work: string; delivery: string; road: string; total: string; hidden: string; empty: string }
> = {
  ru: {
    work: 'Работа',
    delivery: 'Подача',
    road: 'Дорога',
    total: 'Итого',
    hidden: 'контакты скрыты до брони',
    empty: 'Пока нет предложений',
  },
  zh: {
    work: '作业费',
    delivery: '进出场',
    road: '路程',
    total: '合计',
    hidden: '确认前隐藏联系方式',
    empty: '暂无报价',
  },
  en: {
    work: 'Work',
    delivery: 'Delivery',
    road: 'Road',
    total: 'Total',
    hidden: 'contacts hidden until booking',
    empty: 'No offers yet',
  },
};

export function formatOffersText(offers: ChannelOffer[], locale: OfferLocale = 'ru'): string {
  const labels = OFFER_LABELS[locale];
  if (offers.length === 0) return labels.empty;
  return offers
    .map((offer, index) => {
      const road = offer.roadTotal > 0 ? ` · ${labels.road} ${offer.roadTotal}` : '';
      const note = offer.message ? `\n${maskContactsAndLinks(offer.message)}` : '';
      return (
        `${index + 1}. ${offer.companyName} · ${offer.equipmentName}\n` +
        `${labels.work} ${offer.workTotal} · ${labels.delivery} ${offer.deliveryTotal}${road} · ${labels.total} ${offer.total}` +
        `\n${labels.hidden}${note}`
      );
    })
    .join('\n\n');
}
