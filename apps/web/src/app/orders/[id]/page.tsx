import type { Metadata } from 'next';
import { buyerLine, parseBuyer } from '@/lib/buyerRequisites';
import { notFound, redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { prisma } from '@specai/database';
import { Card } from '@specai/ui';
import { ORDER_STATUS_LABELS } from '@specai/shared';
import { CancelOrderButton } from '@/components/CancelOrderButton';
import { authOptions } from '@/lib/auth';
import { BidForm } from '@/components/BidForm';
import { AcceptBidButton } from '@/components/AcceptBidButton';
import { formatMoney } from '@/lib/money';
import { isAdminRequest } from '@/lib/admin';
import { SiteConditions } from '@/components/SiteConditions';
import { houseFirstBids, isHouseEquipment, isHouseManager, isProvider } from '@/lib/fleet';
import { orderHousePriority } from '@/lib/orderHousePriority';
import { isSafeHttpUrl, maskContactsAndLinks, orderTextForViewer } from '@/lib/privacy';
import { companyBase, roughLocation, roughPlaceLine } from '@/lib/orderLocationPrivacy';
import { bookedProviderSees, contactsOpenFor } from '@/lib/bidPrivacy';
import { BookingActionButtons } from '@/components/BookingActionButtons';
import { CONTACTS_AFTER_CONFIRM } from '@/lib/customerPrivacy';
import { approvedComments } from '@/lib/commentAccess';
import { CommentForm, CommentList } from '@/components/Comments';
import { customerShortName } from '@/lib/customerPrivacy';
import { OrderTimeline } from '@/components/OrderTimeline';
import { ReliabilityBadges } from '@/components/ReliabilityBadges';
import { orderTimeline } from '@/lib/orderTimeline';
import { offerBreakdown } from '@/lib/offerBreakdown';
import { loadCompanyStats } from '@/lib/companyStats';
import { EMPTY_STATS, reliability } from '@/lib/reliability';
import { providerPath } from '@/lib/providerSeo';
import { pluralizeRu } from '@/lib/pluralize';
import { EraseOrderButton, RevealPhoneButton } from '@/components/ChatOrderContact';
import { CHAT_ORDER_REMOVAL, CHAT_ORDER_REMOVAL_HREF, maskPhone } from '@/lib/chatOrders';
import { SITE } from '@/lib/site';
import { OrderChat } from '@/components/OrderChat';
import { bidsLeftText, isLateBid } from '@/lib/bidWindow';
import { orderDays } from '@/lib/offerBreakdown';
import { CloseOrderButton } from '@/components/AdminIntegrations';
import { PhoneLink } from '@/components/admin/PhoneLink';
import { isRealEmail } from '@/lib/notifications/routing';
import { Hint } from '@/components/Hint';
import { CUSTOMER_MODE_HREF } from '@/lib/cabinetMode';
import { OrderPublicView } from '@/components/OrderPublicView';
import { ShareButtons } from '@/components/ShareButtons';
import { orderCardText, orderShareText, orderShareTitle } from '@/lib/orderCard';
import { siteUrl } from '@/lib/siteUrl';

export const dynamic = 'force-dynamic';

const msk = (date: Date) => date.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });

/**
 * Its own tab title («Заявка · Автокран · 20.10.2026»); never indexed. A shared
 * link gets a preview: «Нужен автокран · Елабуга · 20 октября» and the card
 * from opengraph-image.tsx — the kind of machine, the city and the day only.
 */
export async function generateMetadata(props: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const params = await props.params;
  const order = await prisma.order
    .findUnique({
      where: { id: params.id },
      select: {
        status: true,
        desiredStartDate: true,
        category: { select: { name: true } },
        location: { select: { city: true, latitude: true, longitude: true } },
      },
    })
    .catch(() => null);
  const robots = { index: false, follow: false };
  if (!order || order.status === 'PENDING_REVIEW') return { title: 'Заявка', robots };
  const preview = orderCardText({
    categoryName: order.category?.name,
    location: order.location,
    desiredStartDate: order.desiredStartDate,
  });
  const description = `Исполнители со своей техникой присылают цены, заказчик выбирает. ${SITE.promise}.`;
  return {
    title: `Заявка · ${order.category?.name ?? 'любая техника'} · ${msk(order.desiredStartDate)}`,
    description,
    robots,
    openGraph: {
      title: preview.line,
      description,
      url: `/orders/${encodeURIComponent(params.id)}`,
      type: 'website',
    },
  };
}

export default async function OrderDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);

  const order = await prisma.order.findUnique({
    where: { id: params.id },
    include: {
      category: true,
      customer: true,
      location: true,
      booking: { select: { id: true, status: true, equipment: { select: { companyId: true } } } },
      bids: {
        include: {
          equipment: { include: { company: true, category: { select: { name: true } } } },
        },
        orderBy: { price: 'asc' },
      },
    },
  });

  // Imported orders under review are visible only in /admin.
  if (!order || order.status === 'PENDING_REVIEW') {
    notFound();
  }

  const isOwner = session?.user.id === order.customerId;
  const isImported = order.source !== 'SITE';
  // Aggregator: an order is seen by its author, every provider and the admin.
  // Chat contacts are for СпецПласт16 and the admin; a provider sees only its
  // own bids and not the customer's name (competitors' prices stay private).
  const isAdmin = await isAdminRequest();
  const canSeeContact = isHouseManager(session?.user) || isAdmin;
  const seesAllBids = isOwner || isAdmin;
  // A visitor without an account (a shared link, the channel) sees the public
  // card with a sign-in button; another customer is shown the board instead
  // of a 404.
  if (!isOwner && !isAdmin && !isProvider(session?.user)) {
    if (!session?.user) {
      // Only what the public card reads, not the loaded rows (customer, bids).
      return (
        <OrderPublicView
          order={{
            id: order.id,
            status: order.status,
            description: order.description,
            desiredStartDate: order.desiredStartDate,
            desiredEndDate: order.desiredEndDate,
            createdAt: order.createdAt,
            bidsUntil: order.bidsUntil,
            source: order.source,
            category: order.category,
            customer: { name: order.customer.name },
            contactName: order.contactName,
            location: order.location,
            bidCount: order.bids.length,
          }}
        />
      );
    }
    redirect('/orders#board');
  }
  const house = order.bids.find((bid) => isHouseEquipment(bid.equipment))?.equipment.company;
  const housePriority = orderHousePriority(order.location, house ?? null);
  const visibleBids = houseFirstBids(
    seesAllBids
      ? order.bids
      : order.bids.filter((bid) => bid.equipment.companyId === session?.user.companyId),
    (bid) => bid.equipment.companyId,
    housePriority,
  );

  // A provider sees what other providers wrote about this customer (no name).
  const viewerIsProvider = !isOwner && isProvider(session?.user);
  const customerComments = viewerIsProvider
    ? await approvedComments({ targetUserId: order.customerId }, 10)
    : [];
  const providerHasBid = viewerIsProvider && visibleBids.length > 0;
  // The customer compares offers by trust signals as well as price.
  const trust = seesAllBids
    ? await loadCompanyStats(order.bids.map((bid) => bid.equipment.companyId))
    : new Map();
  const timeline = orderTimeline(
    {
      orderStatus: order.status,
      bidCount: order.bids.length,
      bookingStatus: order.booking?.status ?? null,
    },
    order.id,
  );
  // «Поделиться заявкой»: the kind, the city and the day only (lib/orderCard.ts).
  const shareCard = {
    categoryName: order.category?.name,
    location: order.location,
    desiredStartDate: order.desiredStartDate,
  };
  // The house bid leads the list (houseFirst), so the cheapest is not always first.
  const cheapest =
    visibleBids.length > 1 ? Math.min(...visibleBids.map((bid) => Number(bid.price))) : null;
  // One bid per company: a repeat updates the pending one.
  const ownPendingBid = viewerIsProvider
    ? visibleBids.find((bid) => bid.status === 'PENDING')
    : undefined;
  const viewerCompany =
    viewerIsProvider && session?.user.companyId
      ? await prisma.company.findUnique({
          where: { id: session.user.companyId },
          select: { baseLat: true, baseLon: true, deliveryPricePerKm: true },
        })
      : null;
  // The work site (REVIEW.md §1), as in GET /api/orders/[id]: the address and
  // the exact point for the customer, the platform's managers and the booked
  // company once confirmed; another provider reads the city and the distance
  // from its base in whole kilometres.
  const bookedSees = bookedProviderSees(order.booking, session?.user.companyId);
  const seesAddress = isOwner || isAdmin || isHouseManager(session?.user) || bookedSees;
  const rough = roughLocation(order.location, companyBase(viewerCompany));
  const roughPlace = seesAddress ? null : rough;
  // «Подача» prefilled from the same whole kilometres × the company's price per km.
  const suggestedDelivery =
    rough?.distanceKm != null && viewerCompany?.deliveryPricePerKm != null
      ? rough.distanceKm * Number(viewerCompany.deliveryPricePerKm)
      : null;
  const bidsLeft = order.status === 'OPEN' ? bidsLeftText(order.bidsUntil) : null;
  // The provider the customer chose: confirms the booking right here, and
  // reads the customer's contacts once it is confirmed (CLAUDE.md: contacts
  // only on CONFIRMED/ACTIVE/COMPLETED).
  const viewerBooking =
    viewerIsProvider &&
    order.booking &&
    session?.user.companyId &&
    order.booking.equipment.companyId === session.user.companyId
      ? order.booking
      : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">Заявка</h1>
          <p className="text-slate-500">
            {order.category?.name ?? 'Любая категория'} ·{' '}
            {order.desiredStartDate.toLocaleDateString('ru-RU')} –{' '}
            {order.desiredEndDate.toLocaleDateString('ru-RU')} ·{' '}
            {isImported
              ? `из ${order.source === 'WHATSAPP' ? 'WhatsApp' : order.source === 'MAX' ? 'MAX' : order.source === 'WECHAT' ? 'WeChat' : 'Telegram'}${order.sourceChat ? ` (${order.sourceChat})` : ''}`
              : `от ${seesAllBids ? order.customer.name : customerShortName(order.customer.name)}`}
          </p>
        </div>
        <span className="w-fit shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
          {ORDER_STATUS_LABELS[order.status]}
        </span>
      </div>
      {(isOwner || isAdmin) && <OrderTimeline timeline={timeline} />}
      {isOwner && (
        <p className="break-words text-sm text-slate-600">
          Заказываю от:{' '}
          {parseBuyer(order.buyer) ? buyerLine(parseBuyer(order.buyer)!) : 'как частное лицо'}
        </p>
      )}
      {isOwner && order.status === 'OPEN' && <Hint id="order-customer" />}
      {viewerIsProvider && order.status === 'OPEN' && <Hint id="order-provider" />}
      {isAdmin && (
        <Card className="border-amber-200 bg-amber-50">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="font-semibold">Контакты (видит только администратор)</h2>
            {order.status === 'OPEN' && <CloseOrderButton orderId={order.id} />}
          </div>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            <li>
              Заказчик: {order.contactName ?? order.customer.name} ·{' '}
              <PhoneLink phone={order.contactPhone ?? order.customer.phone} />
              {!isImported && isRealEmail(order.customer.email) && (
                <>
                  {' '}
                  ·{' '}
                  <a href={`mailto:${order.customer.email}`} className="underline">
                    {order.customer.email}
                  </a>
                </>
              )}
            </li>
            {houseFirstBids(order.bids, (bid) => bid.equipment.companyId, housePriority).map(
              (bid) => (
                <li key={bid.id}>
                  {bid.status === 'ACCEPTED' ? 'Выбран исполнитель' : 'Предложение'}: «
                  {bid.equipment.company.name}» · <PhoneLink phone={bid.equipment.company.phone} />
                </li>
              ),
            )}
          </ul>
        </Card>
      )}
      {isOwner && order.status === 'OPEN' && (
        // The customer may share the order by choice: a friend with machinery,
        // a work chat. The link previews as the card (opengraph-image.tsx).
        <ShareButtons
          url={`${siteUrl()}/orders/${encodeURIComponent(order.id)}`}
          text={orderShareText(shareCard)}
          title={orderShareTitle(shareCard)}
          label="Поделиться заявкой"
        />
      )}
      {isOwner && order.status === 'OPEN' && <CancelOrderButton orderId={order.id} />}
      {isOwner && order.status === 'MATCHED' && (
        <p className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Бронь создана — исполнитель подтвердит её, и вы увидите его телефон.{' '}
          <a
            href={
              // A provider's own order (customer mode): its bookings stay in that mode.
              isProvider(session?.user) ? `${CUSTOMER_MODE_HREF}#bookings` : '/dashboard#bookings'
            }
            className="font-semibold underline"
          >
            Мои брони
          </a>
        </p>
      )}
      {viewerBooking?.status === 'PENDING' && (
        <Card className="border-amber-300 bg-amber-50" id="confirm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <div className="min-w-0">
              <h2 className="font-semibold">Заказчик выбрал вас — подтвердите бронь</h2>
              <p className="mt-1 text-sm text-slate-700">
                {CONTACTS_AFTER_CONFIRM}. Бронь есть и в кабинете:{' '}
                <a href="/provider#bookings" className="font-semibold underline">
                  Бронирования
                </a>
                .
              </p>
            </div>
            <BookingActionButtons
              bookingId={viewerBooking.id}
              availableTransitions={['CONFIRMED', 'CANCELLED']}
            />
          </div>
        </Card>
      )}
      {viewerBooking && contactsOpenFor(viewerBooking.status) && (
        <Card className="border-green-200 bg-green-50" id="contacts">
          <h2 className="font-semibold">Контакты заказчика</h2>
          <p className="mt-2 text-sm">
            {order.contactName ?? order.customer.name} ·{' '}
            <PhoneLink phone={order.contactPhone ?? order.customer.phone} />
            {!isImported && isRealEmail(order.customer.email) && (
              <>
                {' '}
                ·{' '}
                <a href={`mailto:${order.customer.email}`} className="underline">
                  {order.customer.email}
                </a>
              </>
            )}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Бронь подтверждена — договоритесь о времени подачи. Статус брони:{' '}
            <a href="/provider#bookings" className="underline">
              в кабинете
            </a>
            .
          </p>
        </Card>
      )}

      <Card>
        <h2 className="font-semibold">Описание</h2>
        <p className="mt-2 whitespace-pre-line text-sm text-slate-600">
          {orderTextForViewer(order.description, {
            full: isOwner || isAdmin || bookedSees,
            address: seesAddress,
          })}
        </p>
        {roughPlace && (
          <p className="mt-3 text-sm text-slate-600" data-testid="order-place">
            {roughPlaceLine(roughPlace)}
          </p>
        )}
      </Card>

      {/* An async server component, awaited directly so the JSX types do not
          depend on the @types/react version the build happens to resolve. */}
      {await SiteConditions({
        date: order.desiredStartDate,
        location: order.location,
        categoryName: order.category?.name,
        showExact: seesAddress,
      })}

      {isImported && (
        <Card className="border-sky-200 bg-sky-50">
          <h2 className="font-semibold">Заявка из чата</h2>
          {canSeeContact ? (
            <div className="mt-2 flex flex-col gap-1 text-sm">
              {order.contactName && <p>Автор: {order.contactName}</p>}
              {order.contactPhone && (
                <p>
                  Телефон:{' '}
                  <a href={`tel:${order.contactPhone}`} className="font-semibold text-amber-700">
                    {order.contactPhone}
                  </a>
                </p>
              )}
              {order.sourceUrl && isSafeHttpUrl(order.sourceUrl) && (
                <a
                  href={order.sourceUrl}
                  target="_blank"
                  rel="noopener"
                  className="text-sky-700 underline"
                >
                  Открыть исходное сообщение
                </a>
              )}
              {order.rawText && order.rawText !== order.description && (
                <p className="mt-1 whitespace-pre-line text-slate-600">«{order.rawText}»</p>
              )}
            </div>
          ) : viewerIsProvider && order.contactPhone ? (
            <div className="mt-2">
              <RevealPhoneButton orderId={order.id} maskedPhone={maskPhone(order.contactPhone)} />
            </div>
          ) : null}
          <p className="mt-2 text-xs text-slate-500">
            {order.sourceChat?.startsWith('Личное сообщение')
              ? 'Отправлена личным сообщением боту площадки.'
              : 'Найдена в открытой группе мессенджера, к которой подключена площадка.'}{' '}
            {CHAT_ORDER_REMOVAL} (
            <a href={CHAT_ORDER_REMOVAL_HREF} className="underline">
              подробнее
            </a>
            ).
          </p>
          {isAdmin && (
            <div className="mt-2">
              <EraseOrderButton orderId={order.id} />
            </div>
          )}
        </Card>
      )}

      {!isImported && order.contactPhone && (viewerIsProvider || canSeeContact) && (
        <Card className="border-sky-200 bg-sky-50">
          <h2 className="font-semibold">Заявка с сайта без регистрации</h2>
          {canSeeContact ? (
            <p className="mt-2 text-sm">
              {order.contactName && <>Автор: {order.contactName} · </>}
              Телефон:{' '}
              <a href={`tel:${order.contactPhone}`} className="font-semibold text-amber-700">
                {order.contactPhone}
              </a>
            </p>
          ) : (
            <div className="mt-2">
              <RevealPhoneButton orderId={order.id} maskedPhone={maskPhone(order.contactPhone)} />
            </div>
          )}
        </Card>
      )}

      {order.status === 'OPEN' && !isOwner && (
        <section id="bid" className="scroll-mt-24">
          <h2 className="mb-3 text-lg font-semibold">Ваше предложение</h2>
          <p className="mb-3 text-sm text-slate-600">
            {bidsLeft
              ? `Предложить цену: ${bidsLeft}`
              : order.bidsUntil
                ? 'Срок приёма предложений истёк — предложение примут, но пометят как позднее'
                : null}
          </p>
          <Card className="max-w-xl">
            <BidForm
              orderId={order.id}
              suggestedDelivery={suggestedDelivery}
              days={orderDays(order.desiredStartDate, order.desiredEndDate)}
              existing={
                ownPendingBid
                  ? {
                      price: Number(ownPendingBid.price),
                      currency: ownPendingBid.currency,
                      message: ownPendingBid.message,
                      equipmentId: ownPendingBid.equipmentId,
                      deliveryPrice:
                        ownPendingBid.deliveryPrice === null
                          ? null
                          : Number(ownPendingBid.deliveryPrice),
                      shiftPrice:
                        ownPendingBid.shiftPrice === null ? null : Number(ownPendingBid.shiftPrice),
                      shifts: ownPendingBid.shifts,
                      optionsNote: ownPendingBid.optionsNote,
                    }
                  : undefined
              }
            />
          </Card>
        </section>
      )}

      {viewerIsProvider && providerHasBid && (
        <section id="chat" className="flex scroll-mt-24 flex-col gap-3">
          <h2 className="text-lg font-semibold">Чат с заказчиком</h2>
          <OrderChat orderId={order.id} defaultOpen />
        </section>
      )}

      {viewerIsProvider && order.source === 'SITE' && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Комментарии исполнителей о заказчике</h2>
          <CommentList comments={customerComments} empty="Комментариев пока нет." />
          {providerHasBid && (
            <CommentForm
              compact
              targetUserId={order.customerId}
              label="Оставить комментарий о заказчике"
            />
          )}
        </section>
      )}

      <section id="offers" className="scroll-mt-24">
        <h2 className="mb-3 text-lg font-semibold">
          {seesAllBids
            ? `Предложения исполнителей · ${order.bids.length}`
            : `Ваши предложения (всего по заявке: ${order.bids.length})`}
        </h2>
        {visibleBids.length === 0 ? (
          <p className="text-sm text-slate-600">
            {isOwner
              ? `Пока нет предложений. Исполнители видят заявку и пришлют цены сюда; срочно — ${SITE.phone}.`
              : 'Пока никто не предложил технику.'}
          </p>
        ) : (
          <div id={isOwner ? 'chat' : undefined} className="flex scroll-mt-24 flex-col gap-3">
            {visibleBids.map((bid) => (
              <Card
                key={bid.id}
                className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4"
              >
                <OfferBody
                  bid={{
                    ...bid,
                    message:
                      bid.message &&
                      !isAdmin &&
                      !(
                        ['CONFIRMED', 'ACTIVE', 'COMPLETED'].includes(
                          order.booking?.status ?? '',
                        ) && bid.status === 'ACCEPTED'
                      )
                        ? maskContactsAndLinks(bid.message)
                        : bid.message,
                  }}
                  start={order.desiredStartDate}
                  end={order.desiredEndDate}
                  trust={
                    seesAllBids
                      ? reliability(trust.get(bid.equipment.companyId) ?? EMPTY_STATS)
                      : null
                  }
                  cheapest={cheapest !== null && Number(bid.price) === cheapest}
                  featured={
                    housePriority &&
                    isHouseEquipment(bid.equipment) &&
                    (bid.status === 'PENDING' || bid.status === 'ACCEPTED')
                  }
                  late={isLateBid(order.bidsUntil, bid.createdAt)}
                />
                {isOwner && order.status === 'OPEN' && bid.status === 'PENDING' && (
                  <AcceptBidButton bidId={bid.id} />
                )}
                {isOwner && bid.status === 'ACCEPTED' && (
                  <CommentForm
                    compact
                    targetCompanyId={bid.equipment.companyId}
                    label="Комментарий о работе"
                  />
                )}
                {bid.status === 'ACCEPTED' && (
                  <span className="w-fit shrink-0 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800">
                    Принято
                  </span>
                )}
                {bid.status === 'REJECTED' && (
                  <span className="w-fit shrink-0 rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                    Отклонено
                  </span>
                )}
                {/* The customer talks to each bidder separately; the admin reads along. */}
                {(isOwner || isAdmin) && (
                  <div className="basis-full">
                    <OrderChat
                      orderId={order.id}
                      companyId={bid.equipment.companyId}
                      label={`Открыть чат с ${bid.equipment.company.name}`}
                      readOnly={!isOwner}
                    />
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** One offer: company and trust signals, machine, total and the price breakdown. */
function OfferBody({
  bid,
  start,
  end,
  trust,
  cheapest,
  featured,
  late = false,
}: {
  bid: {
    price: unknown;
    currency: string;
    message: string | null;
    deliveryPrice?: unknown;
    shiftPrice?: unknown;
    shifts?: number | null;
    optionsNote?: string | null;
    equipment: {
      id: string;
      name: string;
      hourlyRate: unknown;
      dailyRate: unknown;
      companyId: string;
      company: { name: string };
      category: { name: string };
    };
  };
  start: Date;
  end: Date;
  trust: ReturnType<typeof reliability> | null;
  cheapest: boolean;
  featured: boolean;
  /** Sent after the order's bid deadline (Order.bidsUntil). */
  late?: boolean;
}) {
  // The card rates are the machine page's numbers (customerRates): a house
  // machine never shows a lower price here than in the catalogue.
  const parts = offerBreakdown(
    bid.price,
    start,
    end,
    { ...bid.equipment, categoryName: bid.equipment.category.name },
    bid,
  );
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <a
          href={providerPath(bid.equipment.companyId)}
          className="break-words text-base font-bold text-graphite-950 hover:text-signal-700 hover:underline"
        >
          {bid.equipment.company.name}
        </a>
        {featured && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
            Парк {SITE.name} · приоритет в своей зоне
          </span>
        )}
        {cheapest && (
          <span className="rounded-full bg-signal-500 px-2 py-0.5 text-xs font-bold text-graphite-950">
            Лучшая цена
          </span>
        )}
        {late && (
          <span className="rounded-full bg-graphite-100 px-2 py-0.5 text-xs font-semibold text-graphite-600">
            Позднее предложение
          </span>
        )}
      </div>
      {trust && <ReliabilityBadges value={trust} />}
      <a
        href={`/equipment/${bid.equipment.id}`}
        className="break-words text-sm text-graphite-700 hover:underline"
      >
        {bid.equipment.name}
      </a>
      <p className="font-mono text-2xl font-bold text-graphite-950">
        {formatMoney(parts.total, bid.currency)}
        <span className="ml-2 font-sans text-xs font-medium text-graphite-500">
          за {pluralizeRu(parts.days, ['день', 'дня', 'дней'])}
        </span>
      </p>
      {parts.hourly !== null && (
        <dl
          className="grid grid-cols-3 gap-x-3 rounded-xl bg-graphite-50 px-3 py-2 text-xs text-graphite-700"
          data-hourly-breakdown
        >
          <div>
            <dt>
              Работа ({parts.hourly.payableHours} ч: факт {parts.hourly.actualHours} ч, мин.{' '}
              {parts.hourly.minHours} ч)
            </dt>
            <dd className="font-semibold text-graphite-900">
              {formatMoney(parts.hourly.workTotal, bid.currency)}
            </dd>
          </div>
          <div>
            <dt>Подача{parts.roadHours ? ` · дорога ${parts.roadHours} ч` : ''}</dt>
            <dd className="font-semibold text-graphite-900">
              {parts.hourly.deliveryTotal > 0
                ? formatMoney(parts.hourly.deliveryTotal, bid.currency)
                : parts.hourly.roadTotal > 0
                  ? formatMoney(parts.hourly.roadTotal, bid.currency)
                  : 'бесплатно'}
            </dd>
          </div>
          <div>
            <dt>Итого</dt>
            <dd className="font-semibold text-graphite-900">
              {formatMoney(parts.hourly.grandTotal, bid.currency)}
            </dd>
          </div>
        </dl>
      )}
      {parts.hourly === null && parts.shiftPrice !== null && parts.shifts !== null && (
        <dl className="grid grid-cols-3 gap-x-3 rounded-xl bg-graphite-50 px-3 py-2 text-xs text-graphite-700">
          <div>
            <dt>Подача</dt>
            <dd className="font-semibold text-graphite-900">
              {parts.delivery ? formatMoney(parts.delivery, bid.currency) : 'бесплатно'}
            </dd>
          </div>
          <div>
            <dt>Смены</dt>
            <dd className="font-semibold text-graphite-900">
              {parts.shifts} × {formatMoney(parts.shiftPrice, bid.currency)}
            </dd>
          </div>
          <div>
            <dt>Итого</dt>
            <dd className="font-semibold text-graphite-900">
              {formatMoney(parts.total, bid.currency)}
            </dd>
          </div>
        </dl>
      )}
      {parts.optionsNote && <p className="text-xs text-graphite-600">Опции: {parts.optionsNote}</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-graphite-600 sm:grid-cols-3">
        {parts.days > 1 && (
          <div>
            <dt className="inline">В день: </dt>
            <dd className="inline font-semibold text-graphite-800">
              {formatMoney(parts.perDay, bid.currency)}
            </dd>
          </div>
        )}
        {parts.cardHour !== null && (
          <div>
            <dt className="inline">По карточке: </dt>
            <dd className="inline font-semibold text-graphite-800">
              {formatMoney(parts.cardHour, bid.currency)}/ч
            </dd>
          </div>
        )}
        {parts.cardShift !== null && (
          <div>
            <dt className="inline">Смена: </dt>
            <dd className="inline font-semibold text-graphite-800">
              {formatMoney(parts.cardShift, bid.currency)}
            </dd>
          </div>
        )}
      </dl>
      {bid.message && (
        <p className="whitespace-pre-line rounded-xl bg-graphite-50 px-3 py-2 text-sm text-graphite-700">
          {bid.message}
        </p>
      )}
    </div>
  );
}
