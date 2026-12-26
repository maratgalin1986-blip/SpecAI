import { prisma, type OrderSource } from '@specai/database';
import { analyzeChatMessage } from '@specai/ai-service';
import { cityByName, parseEquipmentRequest, requestFingerprint } from '@specai/shared';
import { notifyTelegram } from '@/lib/notify';
import { bidsUntilFor } from '@/lib/bidWindow';
import { chatOrderNote, placeInText } from '@/lib/chatOrders';
import { notifyProvidersAboutOrder } from '@/lib/notifications/notifyUser';
import { autoModerateOrder } from '@/lib/orderModeration';
import { prismaErrorCode } from '@/lib/apiInput';
import { isSafeHttpUrl, maskContacts } from '@/lib/privacy';
import { SITE } from '@/lib/site';
import { siteUrl } from '@/lib/siteUrl';

// Turns a message from a Telegram/WhatsApp chat into an order on the site's
// bidding board ("на торги"). Confident requests are published right away;
// doubtful ones wait in /admin for review. Offers from other providers and
// chatter are ignored.

export interface IncomingMessage {
  source: OrderSource;
  /** Stable id of the message, e.g. "telegram:-100123:456". */
  externalId: string;
  text: string;
  chatTitle?: string;
  authorName?: string;
  authorPhone?: string;
  url?: string;
  /** A group or channel (the bot was added by its admins), not a private message. */
  openChat?: boolean;
}

export type IngestResult =
  | { status: 'created'; orderId: string; published: boolean }
  | { status: 'duplicate'; reason?: string; orderId?: string }
  | { status: 'ignored' | 'too_short'; reason?: string };

const PUBLISH_CONFIDENCE = 0.7;
const REPOST_WINDOW_DAYS = 7;

// Technical customer accounts (reserved .invalid addresses, no notifications):
// orders whose author has no account are filed under them, with the real
// contact in contactName/contactPhone (masked for providers, see lib/chatOrders.ts).
export const TECHNICAL_CUSTOMERS = {
  importer: { email: 'imported-orders@specplast16.invalid', name: 'Заявка из мессенджера' },
  guest: { email: 'site-guest-orders@specplast16.invalid', name: 'Заявка с сайта' },
} as const;

/** Id of a technical customer account, created on first use. */
export async function technicalUserId(kind: keyof typeof TECHNICAL_CUSTOMERS) {
  const account = TECHNICAL_CUSTOMERS[kind];
  const user = await prisma.user.upsert({
    where: { email: account.email },
    update: {},
    create: { email: account.email, name: account.name, role: 'CUSTOMER' },
  });
  return user.id;
}

export function importerUserId() {
  return technicalUserId('importer');
}

function parseDate(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** «ул. Строителей, 7» + «Елабуга» → «Елабуга, ул. Строителей, 7»; the town is not repeated. */
export function chatAddressLine(city: string | undefined, address: string): string {
  const street = maskContacts(address).replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!city || street.toLowerCase().includes(city.toLowerCase())) return street;
  return `${city}, ${street}`.slice(0, 200);
}

/**
 * The work site of a chat order. A street and a house the message names go to
 * a Location of their own (addressLine), never into the description: the
 * address is shown by lib/orderLocationPrivacy.ts. A message that names only
 * the town shares that town's row.
 */
async function locationFor(city: string | undefined, address?: string) {
  if (address?.trim()) {
    const created = await prisma.location.create({
      data: {
        addressLine: chatAddressLine(city, address),
        city: city ?? '',
        region: cityByName(city)?.region ?? null,
        country: 'Россия',
      },
    });
    return created.id;
  }
  if (!city) return undefined;
  const existing = await prisma.location.findFirst({ where: { city, addressLine: city } });
  if (existing) return existing.id;
  const created = await prisma.location.create({
    // The region of a known city («Самара» → Самарская область); none for a
    // town the list does not have — never a default region.
    data: { addressLine: city, city, region: cityByName(city)?.region ?? null, country: 'Россия' },
  });
  return created.id;
}

export async function ingestMessage(message: IncomingMessage): Promise<IngestResult> {
  const text = message.text.trim();
  if (text.length < 12) return { status: 'too_short' };

  const already = await prisma.order.findFirst({ where: { externalId: message.externalId } });
  if (already) {
    return { status: 'duplicate', reason: 'same message', orderId: already.id };
  }

  const fingerprint = requestFingerprint(text);
  const since = new Date(Date.now() - REPOST_WINDOW_DAYS * 86_400_000);
  if (await prisma.order.findFirst({ where: { fingerprint, createdAt: { gte: since } } })) {
    return { status: 'duplicate', reason: 'repost' };
  }

  const heuristic = parseEquipmentRequest(text);
  let isRequest = heuristic.isRequest;
  let confidence = heuristic.confidence;
  let categorySlug = heuristic.categorySlug;
  let city = heuristic.city;
  let start = heuristic.startDate;
  let end = heuristic.endDate;
  let summary: string | undefined;
  let address: string | undefined;
  let phone = message.authorPhone ?? heuristic.phone;

  // With an API key, let the AI make the call (it handles slang and context).
  // Cheap pre-filter: only messages that mention equipment reach the AI.
  if (process.env.ANTHROPIC_API_KEY && heuristic.categorySlug) {
    try {
      const ai = await analyzeChatMessage(text, new Date().toISOString().slice(0, 10));
      isRequest = ai.is_request;
      confidence = ai.confidence;
      categorySlug = ai.category_slug ?? categorySlug;
      city = ai.city ?? city;
      start = parseDate(ai.start_date) ?? start;
      end = parseDate(ai.end_date) ?? end;
      if (end <= start) end = new Date(start.getTime() + 86_400_000);
      summary = ai.summary ?? undefined;
      address = ai.address ?? undefined;
      phone = phone ?? ai.phone ?? undefined;
    } catch (error) {
      console.error('[ingest] AI analysis failed, using the rule-based parser', error);
    }
  }

  if (!isRequest) return { status: 'ignored', reason: heuristic.signals.join('; ') };

  // A town the parsers do not know («в Бавлы») still gets a Location with its
  // name: only the house fleet and providers whose base names that town hear
  // of it (lib/geo.ts orderPoint has no point for it). An order with no place
  // at all reaches only the house fleet.
  city = city ?? placeInText(text) ?? undefined;

  const category = categorySlug
    ? await prisma.equipmentCategory.findUnique({ where: { slug: categorySlug } })
    : null;
  const published = confidence >= PUBLISH_CONFIDENCE;

  let order: { id: string };
  try {
    order = await prisma.order.create({
      data: {
        customerId: await importerUserId(),
        // The public description never carries phones, e-mails or @usernames
        // (152-ФЗ); the full text stays in rawText for admins and providers.
        // Orders from open chats say so, and that the author may ask to remove them.
        description: message.openChat
          ? `${maskContacts(summary ?? text).slice(0, 1850)}\n\n${chatOrderNote(message.chatTitle)}`
          : maskContacts(summary ?? text).slice(0, 2000),
        desiredStartDate: start,
        desiredEndDate: end,
        status: published ? 'OPEN' : 'PENDING_REVIEW',
        categoryId: category?.id,
        locationId: await locationFor(city, address),
        source: message.source,
        externalId: message.externalId,
        fingerprint,
        sourceChat: message.chatTitle?.slice(0, 200),
        sourceUrl: isSafeHttpUrl(message.url) ? message.url : undefined,
        contactName: message.authorName?.slice(0, 200),
        contactPhone: phone,
        rawText: text.slice(0, 4000),
        bidsUntil: bidsUntilFor(new Date(), start),
      },
    });
  } catch (error) {
    if (prismaErrorCode(error) === 'P2002') {
      const existing = await prisma.order.findFirst({
        where: { externalId: message.externalId },
      });
      if (existing) {
        return { status: 'duplicate', reason: 'same message', orderId: existing.id };
      }
    }
    throw error;
  }

  // Providers with this kind of machinery nearby hear about it at once.
  if (published) await notifyProvidersAboutOrder(order.id);
  // A doubtful one goes to the AI moderator at once (lib/orderModeration.ts),
  // which notifies providers itself when it publishes; if the AI cannot be
  // asked, the daily sweep retries it.
  const moderation = published
    ? null
    : await autoModerateOrder(order.id, { timeoutMs: 6_000 }).catch((error: unknown) => {
        console.error('[ingest] AI moderation failed, the sweep will retry', error);
        return { status: 'skipped', reason: 'error' } as const;
      });
  const live = published || moderation?.status === 'published';
  // The owner does not moderate orders himself (2026-10-17): he hears about
  // published orders, and about a doubtful one only when no AI decided on it
  // (the AI is off, its daily budget is spent or it could not be reached).
  const waitsForOwner =
    !live && moderation?.status === 'skipped' && moderation.reason !== 'not-pending';

  const sourceLabel =
    message.source === 'WHATSAPP'
      ? 'WhatsApp'
      : message.source === 'MAX'
        ? 'MAX'
        : message.source === 'WECHAT'
          ? 'WeChat'
          : 'Telegram';
  if (live || waitsForOwner)
    await notifyTelegram(
      [
        `${live ? '🆕 Новая заявка из чата' : '🕵️ Заявка на модерации'} — ${SITE.name}`,
        `Источник: ${sourceLabel}${message.chatTitle ? ` · ${message.chatTitle}` : ''}`,
        category ? `Техника: ${category.name}` : null,
        city ? `Где: ${city}` : null,
        `Текст: ${text.slice(0, 300)}`,
        message.authorName ? `Автор: ${message.authorName}` : null,
        phone ? `Телефон: ${phone}` : null,
        `${siteUrl()}${live ? `/orders/${order.id}` : '/admin'}`,
      ]
        .filter(Boolean)
        .join('\n'),
    );

  // `published`: on the board now, by the import or by the AI (the group bot
  // replies under such an order).
  return { status: 'created', orderId: order.id, published: live };
}
